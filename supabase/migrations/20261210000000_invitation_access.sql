-- =============================================================================
--  Invitation-only access: schema, functions, and Row Level Security
-- =============================================================================
--  Security model
--  * Anonymous visitors have NO table privileges. They can only call
--    public.submit_access_request().
--  * Signed-in users can read only their own profile / request / approval row,
--    and can read private_content only while their email is actively approved.
--  * No user has INSERT/UPDATE/DELETE on access-control tables. All approval
--    changes go through SECURITY DEFINER functions that verify public.is_admin()
--    on the server, so nobody can approve themselves from the browser.
--  * Identity = the email in the verified JWT (proven by the email OTP).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Helpers
-- -----------------------------------------------------------------------------

create or replace function public.normalize_email(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(btrim(p_email)), '');
$$;

create or replace function public.is_valid_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_email is not null
     and length(p_email) <= 254
     and p_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$';
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

-- Administrators. Keyed by email so the first admin can be added before (or
-- after) they sign in for the first time.
create table if not exists public.admin_users (
  email       text primary key
              check (email = public.normalize_email(email) and public.is_valid_email(email)),
  user_id     uuid unique references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Requests submitted from the public "Request access" form.
create table if not exists public.access_requests (
  id           uuid primary key default gen_random_uuid(),
  full_name    text not null check (char_length(full_name) between 2 and 120),
  email        text not null
               check (email = public.normalize_email(email) and public.is_valid_email(email)),
  reason       text not null check (char_length(reason) between 20 and 1000),
  status       text not null default 'pending'
               check (status in ('pending', 'approved', 'rejected')),
  admin_note   text check (admin_note is null or char_length(admin_note) <= 1000),
  reviewed_by  uuid references auth.users (id) on delete set null,
  reviewed_at  timestamptz,
  ip_hash      text,               -- sha256 of the requester IP, for rate limiting only
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint access_requests_review_consistency
    check ((status = 'pending') = (reviewed_at is null))
);

-- At most one *pending* request per email.
create unique index if not exists access_requests_one_pending_per_email
  on public.access_requests (email) where status = 'pending';
create index if not exists access_requests_email_idx      on public.access_requests (email);
create index if not exists access_requests_status_idx     on public.access_requests (status, created_at desc);
create index if not exists access_requests_created_at_idx on public.access_requests (created_at desc);
create index if not exists access_requests_ip_hash_idx    on public.access_requests (ip_hash, created_at desc)
  where ip_hash is not null;

-- The allow-list. A row with status = 'active' grants access to that email.
create table if not exists public.approved_emails (
  email        text primary key
               check (email = public.normalize_email(email) and public.is_valid_email(email)),
  full_name    text check (full_name is null or char_length(full_name) <= 120),
  status       text not null default 'active' check (status in ('active', 'revoked')),
  request_id   uuid references public.access_requests (id) on delete set null,
  approved_by  uuid references auth.users (id) on delete set null,
  approved_at  timestamptz not null default now(),
  revoked_by   uuid references auth.users (id) on delete set null,
  revoked_at   timestamptz,
  note         text check (note is null or char_length(note) <= 1000),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint approved_emails_revocation_consistency
    check ((status = 'revoked') = (revoked_at is not null))
);
create index if not exists approved_emails_status_idx on public.approved_emails (status, approved_at desc);

-- One profile per auth user, created automatically on sign-up.
create table if not exists public.user_profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null,
  full_name     text check (full_name is null or char_length(full_name) <= 120),
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists user_profiles_email_idx on public.user_profiles (email);

-- Members-only content.
create table if not exists public.private_content (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title       text not null check (char_length(title) between 1 and 200),
  category    text not null default 'Note' check (char_length(category) between 1 and 60),
  summary     text check (summary is null or char_length(summary) <= 500),
  body        text not null default '',
  sort_order  integer not null default 0,
  published   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists private_content_published_idx
  on public.private_content (published, sort_order, created_at desc);

-- updated_at triggers
drop trigger if exists set_updated_at on public.admin_users;
create trigger set_updated_at before update on public.admin_users
  for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.access_requests;
create trigger set_updated_at before update on public.access_requests
  for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.approved_emails;
create trigger set_updated_at before update on public.approved_emails
  for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.user_profiles;
create trigger set_updated_at before update on public.user_profiles
  for each row execute function public.set_updated_at();
drop trigger if exists set_updated_at on public.private_content;
create trigger set_updated_at before update on public.private_content
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Identity / authorization helpers (used by RLS)
-- -----------------------------------------------------------------------------

-- Verified email of the current request's JWT, normalized.
create or replace function public.current_email()
returns text
language sql
stable
set search_path = ''
as $$
  select public.normalize_email(auth.jwt() ->> 'email');
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.admin_users a
       where a.email = public.current_email()
     );
$$;

-- True while the caller's email is actively approved (admins always have access).
create or replace function public.has_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and (
       public.is_admin()
       or exists (
         select 1 from public.approved_emails ae
         where ae.email = public.current_email()
           and ae.status = 'active'
       )
     );
$$;

-- What the signed-in user is allowed to do. Called by the app after sign-in.
--   admin | approved | revoked | rejected | pending | none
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
-- 3. Profile creation on sign-up
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, email, full_name)
  values (
    new.id,
    coalesce(public.normalize_email(new.email), ''),
    (select ar.full_name from public.access_requests ar
      where ar.email = public.normalize_email(new.email)
      order by ar.created_at desc limit 1)
  )
  on conflict (id) do nothing;

  -- Link an admin row that was created before the admin's first sign-in.
  update public.admin_users
     set user_id = new.id
   where email = public.normalize_email(new.email)
     and user_id is null;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Lets a signed-in user record activity on their own profile (and self-heal a
-- missing profile row for accounts created before this migration).
create or replace function public.touch_my_profile()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authorized' using errcode = '42501';
  end if;

  insert into public.user_profiles (id, email, last_seen_at)
  values (auth.uid(), coalesce(public.current_email(), ''), now())
  on conflict (id) do update
    set last_seen_at = now(),
        email = excluded.email;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Public: submit an access request
-- -----------------------------------------------------------------------------
--  Always answers 'received' for valid input, whether or not a row was written,
--  so the form cannot be used to discover who is approved, pending, or rejected.
--  * already active / revoked / pending         -> no new row
--  * rejected within the last 30 days           -> no new row
--  * > 5 requests per hashed IP per hour,
--    > 3 per email per day, > 300 overall/hour  -> 'rate_limited'
create or replace function public.submit_access_request(
  p_full_name text,
  p_email     text,
  p_reason    text
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email   text := public.normalize_email(p_email);
  v_name    text := btrim(regexp_replace(coalesce(p_full_name, ''), '[[:space:]]+', ' ', 'g'));
  v_reason  text := btrim(coalesce(p_reason, ''));
  v_ip      text;
  v_ip_hash text;
  v_headers json;
begin
  -- Validate
  if not public.is_valid_email(v_email) then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if char_length(v_reason) < 20 or char_length(v_reason) > 1000 then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;

  -- Requester IP (set by Supabase's edge / API gateway), hashed: raw IPs are
  -- never stored. cf-connecting-ip is overwritten by the edge, so it cannot be
  -- spoofed by the client; the others are fallbacks.
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
    v_ip := btrim(split_part(coalesce(
              v_headers ->> 'cf-connecting-ip',
              v_headers ->> 'x-real-ip',
              v_headers ->> 'x-forwarded-for',
              ''), ',', 1));
  exception when others then
    v_ip := null;
  end;
  if v_ip is not null and v_ip <> '' then
    v_ip_hash := encode(sha256(convert_to('access-request:' || v_ip, 'UTF8')), 'hex');
  end if;

  -- Rate limits
  if v_ip_hash is not null and (
    select count(*) from public.access_requests
    where ip_hash = v_ip_hash and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  if (
    select count(*) from public.access_requests
    where email = v_email and created_at > now() - interval '1 day'
  ) >= 3 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  if (
    select count(*) from public.access_requests
    where created_at > now() - interval '1 hour'
  ) >= 300 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;

  -- Duplicate handling (silent)
  if exists (select 1 from public.approved_emails where email = v_email) then
    return 'received';
  end if;

  if exists (
    select 1 from public.access_requests
    where email = v_email
      and (status = 'pending'
           or (status = 'rejected' and reviewed_at > now() - interval '30 days'))
  ) then
    return 'received';
  end if;

  begin
    insert into public.access_requests (full_name, email, reason, ip_hash)
    values (v_name, v_email, v_reason, v_ip_hash);
  exception when unique_violation then
    -- A concurrent submission already created the pending row.
    null;
  end;

  return 'received';
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Admin-only operations
-- -----------------------------------------------------------------------------

create or replace function public.assert_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.admin_get_stats()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_admin();
  return json_build_object(
    'total',    (select count(*) from public.access_requests),
    'pending',  (select count(*) from public.access_requests where status = 'pending'),
    'rejected', (select count(*) from public.access_requests where status = 'rejected'),
    'approved', (select count(*) from public.approved_emails where status = 'active'),
    'revoked',  (select count(*) from public.approved_emails where status = 'revoked')
  );
end;
$$;

create or replace function public.admin_approve_request(p_request_id uuid, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_req public.access_requests%rowtype;
begin
  perform public.assert_admin();

  select * into v_req from public.access_requests where id = p_request_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_req.status = 'approved' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  update public.access_requests
     set status = 'approved',
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         admin_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_request_id;

  insert into public.approved_emails (email, full_name, status, request_id, approved_by, approved_at, note)
  values (v_req.email, v_req.full_name, 'active', v_req.id, auth.uid(), now(), nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (email) do update
    set status      = 'active',
        full_name   = coalesce(excluded.full_name, public.approved_emails.full_name),
        request_id  = excluded.request_id,
        approved_by = excluded.approved_by,
        approved_at = now(),
        revoked_by  = null,
        revoked_at  = null,
        note        = coalesce(excluded.note, public.approved_emails.note);
end;
$$;

create or replace function public.admin_reject_request(p_request_id uuid, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  perform public.assert_admin();

  select status into v_status from public.access_requests where id = p_request_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'pending' then
    raise exception 'invalid_state' using errcode = 'P0001';
  end if;

  update public.access_requests
     set status = 'rejected',
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         admin_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_request_id;
end;
$$;

-- Directly grant access to an email (no request needed), or restore a revoked one.
create or replace function public.admin_grant_access(
  p_email     text,
  p_full_name text default null,
  p_note      text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := public.normalize_email(p_email);
  v_name  text := nullif(btrim(coalesce(p_full_name, '')), '');
begin
  perform public.assert_admin();

  if not public.is_valid_email(v_email) then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_name is not null and char_length(v_name) > 120 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  insert into public.approved_emails (email, full_name, status, approved_by, approved_at, note)
  values (v_email, v_name, 'active', auth.uid(), now(), nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (email) do update
    set status      = 'active',
        full_name   = coalesce(excluded.full_name, public.approved_emails.full_name),
        approved_by = excluded.approved_by,
        approved_at = now(),
        revoked_by  = null,
        revoked_at  = null,
        note        = coalesce(excluded.note, public.approved_emails.note);

  -- Close any pending request for this email as approved.
  update public.access_requests
     set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
   where email = v_email and status = 'pending';
end;
$$;

create or replace function public.admin_revoke_access(p_email text, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := public.normalize_email(p_email);
begin
  perform public.assert_admin();

  if exists (select 1 from public.admin_users where email = v_email) then
    raise exception 'cannot_revoke_admin' using errcode = 'P0001';
  end if;

  update public.approved_emails
     set status     = 'revoked',
         revoked_by = auth.uid(),
         revoked_at = now(),
         note       = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note)
   where email = v_email
     and status = 'active';

  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Row Level Security
-- -----------------------------------------------------------------------------

alter table public.admin_users     enable row level security;
alter table public.access_requests enable row level security;
alter table public.approved_emails enable row level security;
alter table public.user_profiles   enable row level security;
alter table public.private_content enable row level security;

-- Defense in depth: start from zero privileges, then grant only what is needed.
revoke all on table public.admin_users, public.access_requests, public.approved_emails,
                    public.user_profiles, public.private_content
  from anon, authenticated, public;

grant select on table public.admin_users, public.access_requests, public.approved_emails,
                      public.user_profiles, public.private_content
  to authenticated;
grant update (full_name) on table public.user_profiles to authenticated;

-- admin_users: an admin can see the admin list; others see nothing.
drop policy if exists "admins read admin list" on public.admin_users;
create policy "admins read admin list" on public.admin_users
  for select to authenticated
  using ((select public.is_admin()));

-- access_requests: own requests, or everything for admins. No write policies.
drop policy if exists "read own or all as admin" on public.access_requests;
create policy "read own or all as admin" on public.access_requests
  for select to authenticated
  using (email = (select public.current_email()) or (select public.is_admin()));

-- approved_emails: own row, or everything for admins. No write policies.
drop policy if exists "read own or all as admin" on public.approved_emails;
create policy "read own or all as admin" on public.approved_emails
  for select to authenticated
  using (email = (select public.current_email()) or (select public.is_admin()));

-- user_profiles: read own (admins read all); update own full_name only.
drop policy if exists "read own or all as admin" on public.user_profiles;
create policy "read own or all as admin" on public.user_profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "update own profile" on public.user_profiles;
create policy "update own profile" on public.user_profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- private_content: only while access is active. Admins also see drafts.
drop policy if exists "approved members read published content" on public.private_content;
create policy "approved members read published content" on public.private_content
  for select to authenticated
  using (((select public.has_access()) and published) or (select public.is_admin()));

-- -----------------------------------------------------------------------------
-- 7. Function privileges (Postgres grants EXECUTE to PUBLIC by default)
-- -----------------------------------------------------------------------------

revoke execute on function
  public.current_email(),
  public.is_admin(),
  public.has_access(),
  public.get_my_access_status(),
  public.handle_new_user(),
  public.touch_my_profile(),
  public.submit_access_request(text, text, text),
  public.assert_admin(),
  public.admin_get_stats(),
  public.admin_approve_request(uuid, text),
  public.admin_reject_request(uuid, text),
  public.admin_grant_access(text, text, text),
  public.admin_revoke_access(text, text)
from public, anon, authenticated;

grant execute on function public.submit_access_request(text, text, text) to anon, authenticated;

grant execute on function
  public.current_email(),
  public.is_admin(),
  public.has_access(),
  public.get_my_access_status(),
  public.touch_my_profile(),
  public.admin_get_stats(),
  public.admin_approve_request(uuid, text),
  public.admin_reject_request(uuid, text),
  public.admin_grant_access(text, text, text),
  public.admin_revoke_access(text, text)
to authenticated;
