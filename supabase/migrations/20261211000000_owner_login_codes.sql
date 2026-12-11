-- =============================================================================
--  Owner-controlled login codes + server-side session expiry
-- =============================================================================
--  Flow
--   1. Visitor enters an email. Edge Function `request-code` generates a code,
--      stores only its keyed hash here (login_code_issue), and emails the code
--      to the OWNER, never to the visitor.
--   2. The visitor gets the code from the owner and enters it. Edge Function
--      `verify-code` calls login_code_verify (atomic, single use, attempt-limited)
--      and, on success, mints a normal Supabase session for that email.
--  Security
--   * Tables below are reachable only through SECURITY DEFINER functions that
--     only the service_role (Edge Functions) may execute.
--   * Codes are stored as HMAC-SHA256(secret, email:code); the secret lives only
--     in the Edge Function environment.
--   * Every data access now also requires a live, non-expired auth session
--     (session_is_valid), so logout and expiry are enforced in the database.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table if not exists public.login_codes (
  id           uuid primary key default gen_random_uuid(),
  email        text not null
               check (email = public.normalize_email(email) and public.is_valid_email(email)),
  code_hash    text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  ip_hash      text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  attempts     integer not null default 0 check (attempts >= 0),
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists login_codes_email_idx   on public.login_codes (email, created_at desc);
create index if not exists login_codes_ip_idx      on public.login_codes (ip_hash, created_at desc) where ip_hash is not null;
create index if not exists login_codes_created_idx on public.login_codes (created_at);

create table if not exists public.login_code_attempts (
  id          bigint generated always as identity primary key,
  email       text not null,
  ip_hash     text,
  success     boolean not null,
  created_at  timestamptz not null default now()
);
create index if not exists login_code_attempts_ip_idx    on public.login_code_attempts (ip_hash, created_at desc) where ip_hash is not null;
create index if not exists login_code_attempts_email_idx on public.login_code_attempts (email, created_at desc);
create index if not exists login_code_attempts_created_idx on public.login_code_attempts (created_at);

alter table public.login_codes         enable row level security;
alter table public.login_code_attempts enable row level security;
-- No policies and no grants: browsers (anon / authenticated) can never touch these.
revoke all on table public.login_codes, public.login_code_attempts from anon, authenticated, public;

-- -----------------------------------------------------------------------------
-- 2. Issue a code (called by Edge Function `request-code` with the service role)
-- -----------------------------------------------------------------------------
--  Returns json: { result, id?, expires_at?, retry_after?, status?, full_name? }
--   result: ok | invalid_email | too_soon | rate_limited
create or replace function public.login_code_issue(
  p_email       text,
  p_code_hash   text,
  p_ip_hash     text default null,
  p_ttl_seconds integer default 600
)
returns json
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email   text := public.normalize_email(p_email);
  v_last    timestamptz;
  v_id      uuid;
  v_expires timestamptz;
  v_status  text;
  v_name    text;
begin
  if not public.is_valid_email(v_email) then
    return json_build_object('result', 'invalid_email');
  end if;
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_ttl_seconds not between 60 and 3600 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;

  -- Housekeeping: keep these tables small.
  delete from public.login_codes         where created_at < now() - interval '2 days';
  delete from public.login_code_attempts where created_at < now() - interval '2 days';

  -- One code per email per minute.
  select max(created_at) into v_last from public.login_codes where email = v_email;
  if v_last is not null and v_last > now() - interval '60 seconds' then
    return json_build_object(
      'result', 'too_soon',
      'retry_after', greatest(1, ceil(extract(epoch from (v_last + interval '60 seconds' - now())))::int)
    );
  end if;

  -- Hourly limits: per email, per IP, and overall (protects the owner's inbox).
  if (select count(*) from public.login_codes
       where email = v_email and created_at > now() - interval '1 hour') >= 5
     or (p_ip_hash is not null and (select count(*) from public.login_codes
       where ip_hash = p_ip_hash and created_at > now() - interval '1 hour') >= 10)
     or (select count(*) from public.login_codes
       where created_at > now() - interval '1 hour') >= 50
  then
    return json_build_object('result', 'rate_limited');
  end if;

  -- A new code replaces any earlier unused code for this email.
  update public.login_codes
     set expires_at = now()
   where email = v_email and consumed_at is null and expires_at > now();

  v_expires := now() + make_interval(secs => p_ttl_seconds);
  insert into public.login_codes (email, code_hash, ip_hash, expires_at)
  values (v_email, p_code_hash, p_ip_hash, v_expires)
  returning id into v_id;

  -- Context for the owner's email (who is asking, and what is their status).
  v_status := case
    when exists (select 1 from public.admin_users where email = v_email) then 'admin'
    else coalesce(
      (select case status when 'active' then 'approved' else 'revoked' end
         from public.approved_emails where email = v_email),
      (select ar.status from public.access_requests ar
        where ar.email = v_email order by ar.created_at desc limit 1),
      'unknown')
  end;
  select ar.full_name into v_name from public.access_requests ar
   where ar.email = v_email order by ar.created_at desc limit 1;
  if v_name is null then
    select ae.full_name into v_name from public.approved_emails ae where ae.email = v_email;
  end if;

  return json_build_object(
    'result', 'ok', 'id', v_id, 'expires_at', v_expires, 'status', v_status, 'full_name', v_name
  );
end;
$$;

-- Used when the owner email could not be sent, so the code is never usable.
create or replace function public.login_code_cancel(p_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.login_codes set expires_at = now() where id = p_id and consumed_at is null;
$$;

-- -----------------------------------------------------------------------------
-- 3. Verify a code (called by Edge Function `verify-code` with the service role)
-- -----------------------------------------------------------------------------
--  Returns: ok | invalid | expired | locked | rate_limited
--  Single use: the matching row is locked (FOR UPDATE) and consumed atomically.
create or replace function public.login_code_verify(
  p_email        text,
  p_code_hash    text,
  p_ip_hash      text default null,
  p_max_attempts integer default 5,
  p_auto_approve boolean default true
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := public.normalize_email(p_email);
  v_code  public.login_codes%rowtype;
  v_name  text;
begin
  if not public.is_valid_email(v_email) then
    return 'invalid';
  end if;

  -- Brute-force protection across codes: per IP and per email, 15-minute window.
  if (p_ip_hash is not null and (select count(*) from public.login_code_attempts
        where ip_hash = p_ip_hash and not success and created_at > now() - interval '15 minutes') >= 20)
     or (select count(*) from public.login_code_attempts
        where email = v_email and not success and created_at > now() - interval '15 minutes') >= 15
  then
    return 'rate_limited';
  end if;

  -- Only the newest code for this email can ever be valid.
  select * into v_code
    from public.login_codes
   where email = v_email
   order by created_at desc
   limit 1
   for update;

  if not found or v_code.consumed_at is not null then
    insert into public.login_code_attempts (email, ip_hash, success) values (v_email, p_ip_hash, false);
    return 'invalid';
  end if;
  if v_code.attempts >= p_max_attempts then
    insert into public.login_code_attempts (email, ip_hash, success) values (v_email, p_ip_hash, false);
    return 'locked';
  end if;
  if v_code.expires_at <= now() then
    insert into public.login_code_attempts (email, ip_hash, success) values (v_email, p_ip_hash, false);
    return 'expired';
  end if;

  if v_code.code_hash <> p_code_hash then
    update public.login_codes
       set attempts = attempts + 1,
           expires_at = case when attempts + 1 >= p_max_attempts then now() else expires_at end
     where id = v_code.id;
    insert into public.login_code_attempts (email, ip_hash, success) values (v_email, p_ip_hash, false);
    return case when v_code.attempts + 1 >= p_max_attempts then 'locked' else 'invalid' end;
  end if;

  -- Correct code: consume it.
  update public.login_codes set consumed_at = now() where id = v_code.id;
  insert into public.login_code_attempts (email, ip_hash, success) values (v_email, p_ip_hash, true);

  -- The owner handing out a code is an approval, unless access was revoked
  -- (revoked members must be restored explicitly from the admin dashboard).
  if p_auto_approve and not exists (
    select 1 from public.approved_emails where email = v_email and status = 'revoked'
  ) then
    select ar.full_name into v_name from public.access_requests ar
     where ar.email = v_email order by ar.created_at desc limit 1;

    insert into public.approved_emails (email, full_name, status, approved_at, note)
    values (v_email, v_name, 'active', now(), 'Approved by owner-issued login code')
    on conflict (email) do nothing;

    update public.access_requests
       set status = 'approved',
           reviewed_at = now(),
           admin_note = coalesce(admin_note, 'Approved by owner-issued login code')
     where email = v_email and status = 'pending';
  end if;

  return 'ok';
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Server-side session validity (logout + absolute expiry)
-- -----------------------------------------------------------------------------

-- Maximum age of a sign-in. Change the interval here to shorten / lengthen it.
create or replace function public.session_max_age()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '7 days';
$$;

-- True only while the caller's auth session still exists (not signed out or
-- revoked) and is younger than session_max_age().
create or replace function public.session_is_valid()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (
       select 1 from auth.sessions s
        where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
          and s.user_id = auth.uid()
          and s.created_at > now() - public.session_max_age()
          and (s.not_after is null or s.not_after > now())
     );
$$;

-- Re-define the access helpers so every RLS check also requires a live session.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.session_is_valid()
     and exists (
       select 1 from public.admin_users a
       where a.email = public.current_email()
     );
$$;

create or replace function public.has_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.session_is_valid()
     and (
       public.is_admin()
       or exists (
         select 1 from public.approved_emails ae
         where ae.email = public.current_email()
           and ae.status = 'active'
       )
     );
$$;

--   admin | approved | revoked | rejected | pending | none | expired
create or replace function public.get_my_access_status()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email    text := public.current_email();
  v_approval text;
  v_request  text;
begin
  if auth.uid() is null or v_email is null then
    return 'none';
  end if;

  if not public.session_is_valid() then
    return 'expired';
  end if;

  if public.is_admin() then
    return 'admin';
  end if;

  select ae.status into v_approval
  from public.approved_emails ae
  where ae.email = v_email;

  if v_approval = 'active' then
    return 'approved';
  elsif v_approval = 'revoked' then
    return 'revoked';
  end if;

  select ar.status into v_request
  from public.access_requests ar
  where ar.email = v_email
  order by ar.created_at desc
  limit 1;

  return case v_request
    when 'pending'  then 'pending'
    when 'rejected' then 'rejected'
    else 'none'
  end;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Function privileges
-- -----------------------------------------------------------------------------

revoke execute on function
  public.login_code_issue(text, text, text, integer),
  public.login_code_cancel(uuid),
  public.login_code_verify(text, text, text, integer, boolean),
  public.session_is_valid()
from public, anon, authenticated;

grant execute on function
  public.login_code_issue(text, text, text, integer),
  public.login_code_cancel(uuid),
  public.login_code_verify(text, text, text, integer, boolean)
to service_role;

grant execute on function public.session_is_valid() to authenticated;
