# RAKSHA v2.0 — Complete Production Deployment Guide

This guide covers deploying **RAKSHA v2.0** across **Supabase**, **Render** (Express + FastAPI), **Vercel** (React + Vite), and **Gmail SMTP**.

Repository root: `AURA/AURA/` (contains `frontend/`, `backend/`, `supabase/`, `render.yaml`).

---

## 1. Supabase Setup (Database & Authentication)

1. Open your Supabase project dashboard.
2. Go to **Authentication → Providers** and ensure **Email** is enabled.
3. Go to **SQL Editor**, paste the contents of `supabase/migrations/001_initial_schema.sql`, and click **Run**.
   - Creates `user_preferences`, `trusted_contacts`, `secret_phrases`, `emergency_alerts`, `emergency_acknowledgements`, and `emergency_activity_logs`.
   - Enables Row Level Security (`auth.uid() = user_id`), revokes `anon` access, and grants `service_role` and `authenticated` permissions.
   - Creates the atomic `confirm_emergency_acknowledgement` RPC and enables Supabase Realtime.
4. Once your Vercel frontend URL is known (e.g. `https://raksha-v2.vercel.app`), go to **Authentication → URL Configuration** and add it to **Site URL** and **Redirect URLs**.

---

## 2. Gmail App Password Setup

1. Enable **2-Step Verification** on your Google Account.
2. Visit **Google Account → Security → App passwords** (`https://myaccount.google.com/apppasswords`).
3. Create an App Password for **Mail** and copy the 16-character password.
4. Enter `GMAIL_USER` and `GMAIL_APP_PASS` (or `GMAIL_APP_PASSWORD`) into Render's Express service environment variables. Never commit this password to Git or place it in frontend env vars.

---

## 3. Render Deployment (Two Web Services)

Both services live in the `backend/` directory of the repository and can be deployed via `render.yaml` (Blueprint) or manually as two separate Web Services:

### Service 1: Express Dispatch & SSE Backend
- **Root Directory**: `backend`
- **Runtime**: Node
- **Build Command**: `npm ci`
- **Start Command**: `npm start` (runs `node server.js`, binds `0.0.0.0:$PORT`)
- **Health Check Path**: `/health`
- **Environment Variables**:
  - `NODE_ENV=production`
  - `FRONTEND_URL=https://<your-vercel-domain>.vercel.app`
  - `FRONTEND_ORIGINS=https://<your-vercel-domain>.vercel.app`
  - `ACK_TOKEN_TTL_MINUTES=60`
  - `SUPABASE_URL=https://<your-project-ref>.supabase.co`
  - `SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>`
  - `GMAIL_USER=<your-gmail-address>`
  - `GMAIL_APP_PASS=<your-16-char-app-password>`
  - `FAST2SMS_API_KEY=<your-fast2sms-key>` *(optional if SMS enabled)*

### Service 2: FastAPI Audio Analysis Backend
- **Root Directory**: `backend`
- **Runtime**: Python
- **Build Command**: `pip install -r requirements.txt`
- **Start Command**: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path**: `/health`
- **Environment Variables**:
  - `WHISPER_MODEL=tiny` *(recommended for Render 512 MB–2 GB instances; use `base` on larger instances)*
  - `FRONTEND_ORIGINS=https://<your-vercel-domain>.vercel.app`

---

## 4. Vercel Deployment (React + Vite Frontend)

1. Import your GitHub repository in Vercel.
2. Set **Root Directory** to `frontend`.
3. **Framework Preset**: `Vite`
4. **Build Command**: `npm run build`
5. **Output Directory**: `dist`
6. `frontend/vercel.json` is included so nested routes like `/acknowledge/:token` work on page refresh.
7. Add **Environment Variables** in Vercel:
   - `VITE_DISPATCH_URL=https://<your-express-service>.onrender.com`
   - `VITE_API_URL=https://<your-fastapi-service>.onrender.com`
   - `VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>`
8. Deploy, then copy your production `https://...vercel.app` URL back into `FRONTEND_URL` and `FRONTEND_ORIGINS` on both Render services (and Supabase URL Configuration) and redeploy Render if needed.

---

## 5. Production Testing Checklist

- [ ] `GET https://<express-url>/health` returns `{"status":"ok","service":"raksha-express-backend","supabase":"configured"}`.
- [ ] `GET https://<fastapi-url>/health` returns `{"status":"ok"}`.
- [ ] Vercel frontend loads without console errors; refreshing `/acknowledge/test` renders the acknowledgement page (not a 404).
- [ ] Sign up / sign in works via Supabase Auth; existing `localStorage` contacts/phrases/sensitivity migrate to Supabase without duplicates.
- [ ] Triggering a test alert with a test contact creates rows in `emergency_alerts` and `emergency_acknowledgements` and sends the email.
- [ ] Opening the `🛡️ ACKNOWLEDGE EMERGENCY` link in another browser shows **ACTION REQUIRED** without auto-acknowledging.
- [ ] Clicking **🛡️ CONFIRM ACKNOWLEDGEMENT** updates Supabase and immediately updates the original dashboard via SSE.

---

## 6. Troubleshooting

- **CORS error in browser**: Ensure `FRONTEND_ORIGINS` on both Render services matches your exact `https://...vercel.app` origin with no trailing slash.
- **`permission denied for table ...`**: Re-run `supabase/migrations/001_initial_schema.sql` in the Supabase SQL Editor to apply `GRANT` and RLS policies.
- **FastAPI out-of-memory on Render**: Set `WHISPER_MODEL=tiny` in Render environment variables.
- **404 on `/acknowledge/:token` refresh**: Verify Vercel Root Directory is `frontend` so `frontend/vercel.json` is active.
