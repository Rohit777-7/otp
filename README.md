# Rational House: invitation-only private preview

A premium, dark, invitation-only website. Visitors see a private preview page. To sign in, a visitor enters their
email and requests a code; the 6-digit code is emailed **only to the owner**, and the visitor must contact the owner
to get it. Everyone else can request access; admins approve, reject and revoke.

**Stack:** React 19, Vite, Tailwind CSS v4, React Router, Lucide · Supabase Edge Functions, Auth, Postgres and Row
Level Security · Resend · Vercel. Everything runs on free tiers and works on a free `*.vercel.app` address, with no
custom domain needed.

---

## Contents

1. [How it works](#1-how-it-works)
2. [Run it locally](#2-run-it-locally)
3. [Set up Supabase](#3-set-up-supabase) ← start here
4. [Owner codes: Resend + Edge Functions](#4-owner-codes-resend--edge-functions)
5. [Deploy to Vercel](#5-deploy-to-vercel)
6. [Day-to-day admin](#6-day-to-day-admin)
7. [Customize the brand and content](#7-customize-the-brand-and-content)
8. [Tests](#8-tests)
9. [Security model](#9-security-model)
10. [Project structure](#10-project-structure)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. How it works

| Who | What they can do |
|---|---|
| Anonymous visitor | See the preview page. Submit an access request. **Nothing else**: no table can be read. |
| Signed in, not approved | See their own status: *pending*, *no invitation found*, *not approved*, or *access ended*. |
| Approved member | Read private content in the members' room. |
| Admin | Everything above, plus review requests, approve/reject, grant access directly, revoke, restore. |

Sign-in flow (owner-controlled codes):

1. Visitor enters any email → **Request a code** → Edge Function `request-code` creates a random 6-digit code,
   stores only a keyed hash of it, and emails the code **to you (OWNER_EMAIL)** via Resend, along with who asked
   and their current status. Nothing is sent to the visitor.
2. The visitor contacts you (the code page shows `VITE_OWNER_CONTACT`). If you want them in, you give them the code.
3. They enter it → Edge Function `verify-code` checks it in the database (10-minute expiry, single use, 5 attempts)
   and creates a normal Supabase session for that email.
4. Giving someone a code counts as approving them: their email is added to `approved_emails` (switch off with
   `AUTO_APPROVE_ON_VERIFY=false`). **Revoked** members stay revoked until you restore them in Admin.
5. The app asks the database `get_my_access_status()` and routes to the members' room, admin, or a status page.

Pages: `/` preview · `/login` · `/verify` · `/request-access` · `/pending` · `/access-denied` · `/dashboard` ·
`/admin` · custom 404.

---

## 2. Run it locally

Requires Node 20+.

```bash
npm install
cp .env.example .env.local     # then fill in the two Supabase values (section 3, step 7)
npm run dev                    # http://localhost:5173
```

Without Supabase values the site still renders so you can review the design; forms show a "not connected" notice.

---

## 3. Set up Supabase

### Step 1: Create a project (free)
1. Go to <https://supabase.com/dashboard> and sign in.
2. Click **New project**. Choose your organization, enter a name, generate a strong database password (save it in
   your password manager), pick the region closest to your visitors, plan **Free**. Click **Create new project**.

### Step 2: Create the database (tables, functions, security rules)
1. In the left sidebar open **SQL Editor** and click **+ New query**.
2. Open [`supabase/migrations/20261210000000_invitation_access.sql`](supabase/migrations/20261210000000_invitation_access.sql),
   copy **all** of it, paste it into the editor, click **Run**. You should see "Success. No rows returned".
3. New query again; paste [`supabase/migrations/20261210000100_sample_private_content.sql`](supabase/migrations/20261210000100_sample_private_content.sql)
   and click **Run** (adds three sample entries for the members' room; edit or delete them later).
4. Check: **Table Editor** should list `access_requests`, `admin_users`, `approved_emails`, `private_content`,
   `user_profiles`, each marked as RLS enabled.

5. New query; paste [`supabase/migrations/20261211000000_owner_login_codes.sql`](supabase/migrations/20261211000000_owner_login_codes.sql)
   and click **Run** (owner-controlled codes + server-side session expiry). Tables `login_codes` and
   `login_code_attempts` appear, RLS enabled.

> Using the Supabase CLI instead? `npx supabase link --project-ref <ref>` then `npx supabase db push`.
> All migration files are safe to run again, **as long as you run them in order**.

### Step 3: Turn off Supabase's own email sign-up
Codes are issued by the Edge Functions, not by Supabase's built-in email sign-in, so close that door:

**Authentication → Sign In / Providers**
- **Allow new users to sign up**: **off**. Click **Save**. (The `verify-code` function creates accounts itself
  with the admin API, which this setting does not block.)
- **Email** provider: leave it **enabled** (sessions are issued through it).

**Authentication → Emails → SMTP Settings**: leave **custom SMTP off**. Supabase's built-in mailer only reaches your
own team's addresses, so nobody can get a Supabase-sent code. If you configured Gmail or Resend SMTP earlier,
disable it here.

### Step 4: Deploy the Edge Functions and Resend
See [section 4](#4-owner-codes-resend--edge-functions).

### Step 5: URL configuration
**Authentication → URL Configuration**
- **Site URL**: for now `http://localhost:5173`; after deploying, change it to your Vercel URL, e.g.
  `https://your-project.vercel.app`.
- **Redirect URLs**: click **Add URL** for each:
  - `http://localhost:5173/**`
  - `https://your-project.vercel.app/**` (after you deploy)
  - optional, for Vercel preview deployments: `https://*-your-vercel-team.vercel.app/**`

(The owner-code flow does not use redirects, but they keep any link-style auth email safe.)

### Step 6: Make yourself an admin
**SQL Editor → + New query**, paste [`supabase/snippets/make_admin.sql`](supabase/snippets/make_admin.sql),
change `you@example.com` to **your** email, click **Run**. You can do this before or after your first sign-in.
Admins automatically have member access too.

### Step 7: Copy the keys into the app
- **Project URL**: **Project Settings → Data API → Project URL** → put in `VITE_SUPABASE_URL`.
- **Publishable key**: **Project Settings → API Keys** → copy the **Publishable key** (`sb_publishable_…`) → put in
  `VITE_SUPABASE_PUBLISHABLE_KEY`. On older projects, the **Legacy API Keys** tab's **anon public** key also works.

> **Never** use the **secret** / **service_role** key in this app, in `.env` files, or in Vercel. The app refuses to
> start if a secret key is supplied by mistake.

### Step 8: Session lifetime (optional)
- Sign-ins expire after **7 days** no matter what, enforced in the database. To change it, edit
  `public.session_max_age()` in the third migration (e.g. `interval '1 day'`) and run that function again.
- **Project Settings → JWT Keys / JWT Settings → Access token expiry** (default 3600 s) controls how often the
  browser refreshes its token; sign-out takes effect for data **immediately** regardless.

---

## 4. Owner codes: Resend + Edge Functions

Free Resend accounts can send without a domain from `onboarding@resend.dev`, **but only to the email address the
Resend account was created with**. That is exactly what this flow needs: codes only ever go to you. So set
`OWNER_EMAIL` to your Resend sign-up address. (Later, with a verified domain, set `RESEND_FROM` to e.g.
`no-reply@mail.yourdomain.com`.)

### 4.1 Resend API key
1. <https://resend.com> → sign in → **API Keys** → **+ Create API Key**.
2. Name `Supabase codes`, permission **Sending access**, click **Add**. Copy the `re_…` key (shown once).
   Do not put it in `.env`, the code, Vercel or chat.

### 4.2 A hashing secret
Run this once in a terminal and copy the output (64 hex characters):
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 4.3 Edge Function secrets
Supabase → **Edge Functions → Secrets** → add each name/value, then **Save**:

| Name | Value |
|---|---|
| `RESEND_API_KEY` | the `re_…` key |
| `OWNER_EMAIL` | your Resend sign-up email (codes go here) |
| `OTP_HASH_SECRET` | the 64-character value from 4.2 |
| `ALLOWED_ORIGINS` | `https://your-project.vercel.app,http://localhost:5173,http://localhost:5174` |
| `SITE_NAME` (optional) | `Rational House` |
| `RESEND_FROM` (optional) | defaults to `onboarding@resend.dev` |
| `AUTO_APPROVE_ON_VERIFY` (optional) | `true` (default) or `false` |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically; never add them yourself.
A reference list is in [`supabase/functions/.env.example`](supabase/functions/.env.example).

### 4.4 Deploy the two functions (no tools needed)
For **each** of `request-code` and `verify-code`:
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. Name it exactly `request-code` (then `verify-code`).
3. Replace the editor contents with the whole file
   [`supabase/functions/request-code/index.ts`](supabase/functions/request-code/index.ts)
   (then [`supabase/functions/verify-code/index.ts`](supabase/functions/verify-code/index.ts)) → **Deploy function**.
4. Open the function → its settings/details → turn **off** "Verify JWT" (labelled *Enforce JWT verification* in
   some dashboard versions) → **Save**. Visitors aren't signed in yet; each function checks origin, input and
   rate limits itself.

Prefer the CLI? From the project folder:
```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase functions deploy request-code --no-verify-jwt --use-api
npx supabase functions deploy verify-code --no-verify-jwt --use-api
```

### 4.5 Contact details for visitors
Set `VITE_OWNER_CONTACT` (in `.env.local` and in Vercel), e.g. `WhatsApp +91 98xxxxxxxx` or an email address.
It's shown on the code page so visitors know how to ask you for their code.

### 4.6 Test it
1. On your site, enter any email → **Request a code**.
2. You receive "Rational House: sign-in code for …" at `OWNER_EMAIL` (check spam the first time). The visitor
   receives nothing.
3. Enter that code on the site → you're in. Each send appears in **Resend → Emails**; function logs are in
   **Supabase → Edge Functions → (function) → Logs**.

Free-tier limits: Resend 100 emails/day; the database caps codes at 50/hour overall, 10/hour per IP, 5/hour and
1/minute per email.

---

## 5. Deploy to Vercel

### Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit"
# create an EMPTY private repository on github.com (no README), then:
git remote add origin https://github.com/<you>/<repo>.git
git branch -M main
git push -u origin main
```
`.env.local` is git-ignored; double-check with `git status` that no `.env` file is staged.

### Import into Vercel (free Hobby plan)
1. <https://vercel.com/new> → **Import Git Repository** → pick the repo → **Import**.
2. Framework preset is detected as **Vite** (build `npm run build`, output `dist`), so leave as is.
3. Expand **Environment Variables** and add (for Production, Preview and Development):
   - `VITE_SUPABASE_URL` = your Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your publishable key
   - `VITE_OWNER_CONTACT` = how visitors reach you for a code
   - optional: `VITE_SITE_NAME`, `VITE_SITE_DESCRIPTION`, `VITE_CONTACT_EMAIL`
4. Click **Deploy**. You get a URL like `https://your-project.vercel.app`.

### Point Supabase at the live site
Supabase → **Authentication → URL Configuration**: set **Site URL** to the Vercel URL and add
`https://your-project.vercel.app/**` to **Redirect URLs** (section 3, step 5). Make sure the Vercel URL is in the
`ALLOWED_ORIGINS` Edge Function secret (section 4.3), or code requests from the live site are refused.

`VITE_*` values are baked in at build time: after changing them in Vercel, go to **Deployments → ⋯ → Redeploy**.

`vercel.json` already handles client-side routes (deep links like `/admin` work) and sets security headers
(Content-Security-Policy, HSTS, no framing, no indexing).

### Post-deploy check (5 minutes)
1. Open the site in a private window → enter a second email address → **Request a code**.
2. The code arrives in **your** inbox (OWNER_EMAIL). Type it in the private window → you land in the members' room.
3. Sign in with your admin email the same way → `/admin` → **Members** shows the second address as approved.
4. Back in admin → **Members** → **Revoke** that address → switch to the private window → it is moved to "access
   ended" on the next check (immediately on tab focus), and private content stops loading at once.

---

## 6. Day-to-day admin

Everything is in `/admin`:
- **Requests**: filter by status, search by name or email, open a request to read the reason, approve or reject
  (with an optional internal note). Rejected requests can be reconsidered and approved later.
- **Members**: active and revoked members; **Grant access** to invite someone directly (no request needed);
  **Revoke** / **Restore**.

Behaviour worth knowing:
- Every sign-in code arrives in your inbox with the visitor's email and status (unknown / pending / approved /
  revoked / admin). Share it only with people you recognise; ignoring it keeps them out.
- Requests are answered identically whether new, duplicate, already approved or recently rejected, so the form
  cannot be used to find out who is a member. Duplicates create no new row.
- A rejected email cannot submit a new request for 30 days. Revoked emails cannot re-request; restore them instead.
- Request limits: 5 per hour per IP address (stored only as a hash), 3 per day per email, 300 per hour overall.
- The app does **not** email people when they are approved. Let them know yourself, or add a Supabase Database
  Webhook later.
- Admins are managed only via SQL (`admin_users` table, see `supabase/snippets/make_admin.sql`); admins cannot be
  revoked from the UI.

Without the admin UI you can still manage everything in Supabase → **SQL Editor** (as the project owner), e.g.
`insert into approved_emails (email) values ('guest@example.com');`

---

## 7. Customize the brand and content

- **Brand text**: `VITE_SITE_NAME`, `VITE_SITE_TAGLINE`, `VITE_SITE_DESCRIPTION`, `VITE_SITE_FOOTER`,
  `VITE_CONTACT_EMAIL` (see `.env.example`). The monogram is generated from the name's initials.
- **Colors and fonts**: `src/index.css` (`@theme` block). Fonts are self-hosted (Cormorant Garamond + Manrope), so
  no Google requests are made.
- **Members' room content**: Supabase → **Table Editor → private_content**. Each row has a `title`, `category`,
  `summary`, `body` (blank lines start new paragraphs), `sort_order`, and `published` (unpublished rows are
  visible to admins only, marked "Draft").
- **Owner code email**: the `ownerEmail()` function in `supabase/functions/request-code/index.ts` (redeploy after
  editing). `supabase/templates/otp-email.html` is from the earlier Supabase-email flow and is no longer used.
- **Contact line on the code page**: `VITE_OWNER_CONTACT`.

---

## 8. Tests

```bash
npm run lint
npm run build
npm run test:db         # migrations + RLS: 93 checks on an embedded Postgres (PGlite). No Docker or account needed.
npm run test:functions  # 31 checks running the real Edge Function code (under Node) against the real SQL,
                        # with Supabase Auth and Resend simulated.
npm run test:e2e        # 57 browser checks of every flow against a mocked Supabase API, in your installed Chrome
                        # (set E2E_BROWSER_CHANNEL=msedge to use Edge). Screenshots go to tests/e2e/screenshots/.
```

- `test:db`: anonymous users can't read anything; users can't approve themselves or read others' data; revoked or
  rejected users lose content immediately; codes are single-use, expire, lock after 5 tries and are rate-limited;
  old or signed-out sessions are refused by the database.
- `test:functions`: codes go only to OWNER_EMAIL and never back to the visitor; only hashes are stored; other
  origins are refused; visitor input is HTML-escaped in your email; a failed email cancels the code; a correct code
  yields a session; reuse, lockout and expiry are enforced.
- `test:e2e`: serves the production build with the real `vercel.json` headers (so CSP problems surface) and walks
  through landing → request access → code → dashboard → revoke → sign-out, session expiry, pending → approval, and
  the admin workflows, on desktop and mobile sizes.

None of these replace one real run against your Supabase project and Resend (section 4.6).

---

## 9. Security model

- **The database is the security boundary.** RLS is enabled on every table; anonymous users have no table
  privileges at all. React route guards only decide what to *show*.
- **Owner-controlled codes.** Codes are generated with a cryptographic RNG inside the Edge Function and emailed
  only to `OWNER_EMAIL`. The database stores `HMAC-SHA256(OTP_HASH_SECRET, email:code)`, never the code. Only the
  newest code per email is valid; it expires in 10 minutes, works once, and locks after 5 wrong attempts.
- **Rate limits (database-enforced):** codes: 1/minute and 5/hour per email, 10/hour per IP, 50/hour overall.
  Verification: 20 failures per IP and 15 per email per 15 minutes. IPs are stored only as keyed hashes.
- **Secrets stay server-side.** `RESEND_API_KEY`, `OTP_HASH_SECRET` and the service-role key exist only in
  Supabase's Edge Function environment. The browser has only the URL and publishable key.
- **Edge Functions** accept only POST from `ALLOWED_ORIGINS`, validate and size-limit input, and HTML-escape
  visitor input in the owner email. The code tables can only be used by the functions (service role).
- **Sessions are checked by the database.** Every RLS check requires the JWT's `session_id` to exist in
  `auth.sessions` and be younger than 7 days, so **sign-out ends data access immediately** (even with a still-valid
  token) and old sessions expire. The app then signs the browser out and explains why.
- **No self-approval.** Users have no INSERT/UPDATE/DELETE rights on access-control tables. Approval, rejection,
  granting and revocation happen only in `SECURITY DEFINER` functions that check `is_admin()`, with a pinned
  `search_path`.
- **Revocation is immediate for data** and quick for the UI (status re-checked on tab focus and every 5 minutes).
- **Supabase's own email sign-in is closed** (sign-ups off, no custom SMTP), so nobody can obtain a code except
  from you.
- **Headers:** strict CSP (scripts, styles and fonts only from the site itself; network only to `*.supabase.co`),
  no framing, HSTS, `noindex`.

If you later use a Supabase **custom domain**, add it to `connect-src` in `vercel.json`.

---

## 10. Project structure

```
src/
  App.jsx                 routes
  config/site.js          brand + auth settings (from VITE_* env)
  lib/                    supabase client, validation, error messages, formatting
  services/               all Supabase calls (auth, access requests, content, admin)
  context/                AuthProvider: session + access status, re-validation
  hooks/                  useAuth, useCooldown, useAsyncData, useDebouncedValue, useDocumentTitle
  routes/guards.jsx       RequireMember / RequireAdmin / RequireStatus / RedirectIfSignedIn
  components/ui/          Button, TextField, OtpInput, Dialog, Alert, BrandMark, ...
  components/layout/      PreviewShell (public), AppShell (signed in), loaders, headings
  components/admin/       stats, requests panel, members panel, dialogs
  pages/                  one file per page
supabase/
  migrations/             schema, functions, RLS, sample content, owner login codes + session expiry
  functions/request-code  Edge Function: issue a code, email it to the owner (Resend)
  functions/verify-code   Edge Function: check the code, create the session
  config.toml             JWT verification off for the two functions (CLI deploys)
  snippets/make_admin.sql
tests/db, tests/functions, tests/e2e   automated tests
vercel.json               SPA routing + security headers
```

---

## 11. Troubleshooting

| Symptom | Fix |
|---|---|
| "We could not reach the owner just now" | Resend refused the email: check `RESEND_API_KEY`, and that `OWNER_EMAIL` is your Resend sign-up address when using `onboarding@resend.dev`. Details in **Edge Functions → request-code → Logs** and **Resend → Emails**. |
| "Something went wrong" on Request a code | Open the browser console: `origin_not_allowed` means add your site URL to `ALLOWED_ORIGINS`; `server_misconfigured` means a secret is missing or `OTP_HASH_SECRET` is shorter than 32 characters. |
| 401 errors calling the functions | "Verify JWT" is still on for that function: turn it off (section 4.4). |
| Code "not correct" although copied | Only the **newest** code for that email works; requesting again replaces the old one. |
| "Your session has ended" | The sign-in is older than 7 days or was signed out elsewhere. Request a new code. |
| Signed in but stuck on "No invitation found" | `AUTO_APPROVE_ON_VERIFY` is `false`, or the email was revoked: approve / restore it in Admin. |
| Admin page redirects to the members' room | Your email isn't in `admin_users`; run `supabase/snippets/make_admin.sql` with the exact address. |
| "Sign-in is not connected yet" | `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` missing; on Vercel add them and **Redeploy**. |
| Blank page on a deep link | Make sure `vercel.json` is committed (it provides the SPA rewrite). |
