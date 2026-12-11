# Rational House: invitation-only private preview

A premium, dark, invitation-only website. Visitors see a private preview page; approved members sign in with a
one-time code sent to their email; everyone else can request access; admins approve, reject and revoke.

**Stack:** React 19, Vite, Tailwind CSS v4, React Router, Lucide · Supabase Auth (email OTP), Postgres and Row Level
Security · Vercel. Everything runs on free tiers and works on a free `*.vercel.app` address.

---

## Contents

1. [How it works](#1-how-it-works)
2. [Run it locally](#2-run-it-locally)
3. [Set up Supabase](#3-set-up-supabase) ← start here
4. [Email delivery (SMTP)](#4-email-delivery-smtp)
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

Sign-in flow: email → **Send me a code** → 6-digit code by email → verified by Supabase → the app asks the
database `get_my_access_status()` → routed to the dashboard, the pending page, or the access-denied page.
Signing in **never** implies approval: approval lives in the `approved_emails` table, which only admins can change.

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

> Using the Supabase CLI instead? `supabase link --project-ref <ref>` then `supabase db push` applies the same files.
> Both migration files are safe to run more than once.

### Step 3: Configure email sign-in
**Authentication → Sign In / Providers → Email**
- **Enable Email provider**: on
- **Confirm email**: on (default)
- **Email OTP Expiration**: `600` (10 minutes; must match `VITE_OTP_EXPIRY_MINUTES=10`)
- **Email OTP Length**: `6` (must match `VITE_OTP_LENGTH=6`)
- Click **Save**.

Leave **Allow new users to sign up** **on**: people who have requested access need to sign in to see their
"pending" status. Signing up grants nothing by itself; access is decided by `approved_emails`.

### Step 4: Make the emails contain a code instead of a link
By default Supabase emails a magic link. This app uses a typed code.

**Authentication → Emails → Templates**. Do this for **both** the **Magic Link** template and the
**Confirm signup** template (first-time sign-ins use the second one):
- **Subject**: `Your sign-in code: {{ .Token }}`
- **Body**: paste the contents of [`supabase/templates/otp-email.html`](supabase/templates/otp-email.html)
  (replace "Rational House" in it with your brand name).
- Click **Save changes**.

The template must contain `{{ .Token }}`; that is what puts the code in the email.

### Step 5: URL configuration
**Authentication → URL Configuration**
- **Site URL**: for now `http://localhost:5173`; after deploying, change it to your Vercel URL, e.g.
  `https://your-project.vercel.app`.
- **Redirect URLs**: click **Add URL** for each:
  - `http://localhost:5173/**`
  - `https://your-project.vercel.app/**` (after you deploy)
  - optional, for Vercel preview deployments: `https://*-your-vercel-team.vercel.app/**`

(The code flow does not need redirects, but they keep any link-style email safe and working.)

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

### Step 8: Optional hardening
- **Authentication → Rate Limits**: review limits for emails sent and OTP verifications (editable once custom SMTP
  is configured).
- **Authentication → Sessions**: optionally set inactivity timeout / time-box for sessions.

---

## 4. Email delivery (SMTP)

**Important:** Supabase's built-in email service is for testing only. It only delivers to email addresses of
members of your Supabase organization (e.g. you) and allows only a few emails per hour. To invite real people you
need custom SMTP. Free options:

| Option | Custom domain needed? | Free limit | Notes |
|---|---|---|---|
| Supabase built-in | No | very low | Only delivers to your own team's addresses. Fine for first tests. |
| **Gmail + App Password** | **No** | ~500/day | Easiest real option without a domain. Sends from your Gmail address. |
| Brevo | No (verify a single sender address) | 300/day | Deliverability can suffer without a domain. |
| Resend | **Yes** | 3,000/month, 100/day | Best option once you own a domain. Without one, Resend only sends to your own account email. |

### Option A: Gmail (no domain)
1. Turn on 2-Step Verification for the Google account: <https://myaccount.google.com/security>.
2. Create an App Password: <https://myaccount.google.com/apppasswords>; name it "Supabase", copy the 16-character password.
3. Supabase → **Authentication → Emails → SMTP Settings** → **Enable custom SMTP**:
   - Sender email: your Gmail address · Sender name: your brand name
   - Host: `smtp.gmail.com` · Port: `587`
   - Username: your full Gmail address · Password: the App Password
   - Click **Save changes**.

### Option B: Resend (when you have a domain)
1. Create an account at <https://resend.com>, go to **Domains → Add Domain**, add the DNS records it shows at your
   domain registrar, wait for **Verified**.
2. **API Keys → Create API Key** (permission: *Sending access*). Copy it.
3. Supabase → **Authentication → Emails → SMTP Settings** → **Enable custom SMTP**:
   - Sender email: e.g. `no-reply@yourdomain.com` · Sender name: your brand name
   - Host: `smtp.resend.com` · Port: `465`
   - Username: `resend` · Password: the Resend API key
   - Click **Save changes**.

After enabling custom SMTP, revisit **Authentication → Rate Limits** and raise "emails sent per hour" to suit you
(e.g. 30–100).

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
   - optional: `VITE_SITE_NAME`, `VITE_SITE_DESCRIPTION`, `VITE_CONTACT_EMAIL`, `VITE_OTP_LENGTH`, `VITE_OTP_EXPIRY_MINUTES`
4. Click **Deploy**. You get a URL like `https://your-project.vercel.app`.

### Point Supabase at the live site
Supabase → **Authentication → URL Configuration**: set **Site URL** to the Vercel URL and add
`https://your-project.vercel.app/**` to **Redirect URLs** (section 3, step 5).

`VITE_*` values are baked in at build time: after changing them in Vercel, go to **Deployments → ⋯ → Redeploy**.

`vercel.json` already handles client-side routes (deep links like `/admin` work) and sets security headers
(Content-Security-Policy, HSTS, no framing, no indexing).

### Post-deploy check (5 minutes)
1. Open the site in a private window → request access with a second email address you own.
2. Sign in with your admin email → `/admin` shows the request → **Approve**.
3. In the private window, sign in with the second address → you land in the members' room.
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
- **Email**: `supabase/templates/otp-email.html`.

---

## 8. Tests

```bash
npm run lint
npm run build
npm run test:db    # migration + RLS: 60 checks on an embedded Postgres (PGlite). No Docker or account needed.
npm run test:e2e   # 53 browser checks of every flow against a mocked Supabase API, in your installed Chrome
                   # (set E2E_BROWSER_CHANNEL=msedge to use Edge). Screenshots go to tests/e2e/screenshots/.
```

`test:db` proves the security rules: anonymous users can't read anything, users can't approve themselves or read
others' data, revoked/rejected users lose content immediately, rate limits work, admins can't bypass functions.
`test:e2e` serves the production build with the real `vercel.json` headers (so CSP problems surface) and walks
through landing → request → OTP → dashboard → revoke → sign-out, pending → approval, and the admin workflows,
on desktop and mobile sizes.

Neither replaces one real end-to-end run against your Supabase project (section 5, "Post-deploy check"), since
actual email delivery can only be tested there.

---

## 9. Security model

- **The database is the security boundary.** RLS is enabled on every table; anonymous users have no table
  privileges at all. React route guards only decide what to *show*.
- **No self-approval.** Users have no INSERT/UPDATE/DELETE rights on access-control tables. Approval, rejection,
  granting and revocation happen only in `SECURITY DEFINER` functions that check `is_admin()` server-side, with a
  pinned `search_path`.
- **Identity = verified email.** Approval is keyed by the email in the Supabase JWT, which the OTP proves.
- **Revocation is immediate for data** (RLS reads `approved_emails` on every query) and quick for the UI (status
  re-checked on tab focus and every 5 minutes).
- **OTP abuse:** Supabase server-side rate limits + a 60s resend cooldown + 5 wrong attempts forces a new code.
- **Request abuse:** database-side rate limits, silent duplicate handling, and a honeypot field for bots.
- **Sessions:** persisted by Supabase in local storage with automatic refresh; a token rejected by the server
  signs the user out locally; **Sign out** revokes the session on all devices.
- **Secrets:** only the public URL + publishable key are used in the browser. `.env*` files are git-ignored.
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
  migrations/             schema, functions, RLS (+ sample content)
  snippets/make_admin.sql
  templates/otp-email.html
tests/db, tests/e2e       automated tests
vercel.json               SPA routing + security headers
```

---

## 11. Troubleshooting

| Symptom | Fix |
|---|---|
| Email contains a link, not a code | Edit **both** "Magic Link" and "Confirm signup" templates to include `{{ .Token }}` (section 3, step 4). |
| "Too many attempts" right away / no email arrives | Built-in Supabase email only reaches your team's addresses and is heavily rate-limited: set up custom SMTP (section 4). Check spam. |
| Code always "expired or not valid" | Use the newest email only (each resend invalidates older codes); check OTP length matches `VITE_OTP_LENGTH`. |
| Signed in but stuck on "No invitation found" | The email isn't in `approved_emails` (or is revoked). Approve the request or use **Grant access**. |
| Admin page redirects to the members' room | Your email isn't in `admin_users`; run `supabase/snippets/make_admin.sql` with the exact address. |
| "Sign-in is not connected yet" | `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` missing; on Vercel add them and **Redeploy**. |
| Blank page on a deep link | Make sure `vercel.json` is committed (it provides the SPA rewrite). |
