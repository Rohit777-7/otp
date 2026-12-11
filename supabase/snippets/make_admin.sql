-- Make an email address an administrator.
-- Run in Supabase > SQL Editor. Replace the address below with your own.
-- The person can sign in before or after this runs; either way works.
insert into public.admin_users (email)
values (lower(trim('rohityadavit45@gmail.com')))
on conflict (email) do nothing;

-- Link to an existing account, if this email has already signed in once.
update public.admin_users a
   set user_id = u.id
  from auth.users u
 where lower(u.email) = a.email
   and a.user_id is null;

-- To remove an admin later:
-- delete from public.admin_users where email = 'you@example.com';
