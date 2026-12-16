# Mira on Supabase + Vercel

The same Mira app, running on your own Supabase database and hosted on Vercel.
The claude.ai link stays as a backup.

| Part | Where it runs |
|---|---|
| Pages, circle, guide, doctor list | `index.html` + `shim.js` on Vercel |
| Login, posts, replies, private data | Supabase (Auth + one `docs` table with row-level security) |
| Ask AI | `api/ask.js`, a Vercel function that holds the Claude API key |
| Settings | `api/config.js`, reads Vercel environment variables |

## 1. Supabase (about 10 minutes)

1. Go to supabase.com, sign in, and click **New project**. Pick the **Mumbai (ap-south-1)** region. Save the database password somewhere safe.
2. When the project is ready, open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and click **Run**.
3. Optional, so the circle isn't empty: new query, paste `supabase/seed.sql`, **Run**.
4. Open **Project Settings → API** (or **Data API**). Copy:
   - **Project URL**, e.g. `https://abcd1234.supabase.co`
   - **anon public** key. This one is safe in a browser.
   - Never copy or share the **service_role** key.
5. Login, pick one:
   - **Demo code (works today):** open **Authentication → Sign In / Providers** and turn on **Allow anonymous sign-ins**. The app shows the OTP on screen, like the claude.ai version, and each tester gets a private Supabase account.
   - **Real phone OTP:** open **Authentication → Sign In / Providers → Phone**, turn it on and choose an SMS provider (Twilio, MessageBird, Vonage or Textlocal). For a demo without sending SMS, add test numbers in **Test phone numbers and OTPs**, for example `919876543210=123456`. Real SMS to Indian numbers needs DLT registration with your provider.

## 2. Claude API key (for Ask AI)

1. Go to console.anthropic.com, sign in, add a little credit, and create an API key.
2. Don't paste it in any chat. You'll put it straight into Vercel in step 3.

Without a key the app still works; Ask AI shows "not available" and everything else runs.

## 3. Vercel

1. Put this folder in a GitHub repository.
2. On vercel.com: **Add New → Project → Import** that repository. Framework preset: **Other**. No build command.
3. Under **Environment Variables** add:

| Name | Value |
|---|---|
| `SUPABASE_URL` | the Project URL |
| `SUPABASE_ANON_KEY` | the anon public key |
| `AUTH_MODE` | `demo` (on-screen code) or `phone` (real or test phone OTP) |
| `ANTHROPIC_API_KEY` | your Claude API key |

4. Click **Deploy**. Open the `.vercel.app` link on your phone.

After changing an environment variable, redeploy (**Deployments → ⋯ → Redeploy**).

## Updating the app

`source.html` is the claude.ai version of the app. After replacing it with a newer copy, run `node build.mjs` to regenerate `index.html`, then push.

## What's protected

- A woman can read the shared circle (posts, replies) and only her own profile, saved questions and AI history.
- She can't edit or delete anyone else's posts. Reports and feedback can be written but not read from the app.
- Her phone number stays in Supabase Auth and is never stored with posts.
- Ask AI only answers signed-in users, at most 8 questions a minute each, and keeps the strict IUI/IVF scope.
