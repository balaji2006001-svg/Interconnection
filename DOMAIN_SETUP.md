# Branded Domain Setup Checklist (`meshly.com`)

Target architecture:
- **Frontend (Vercel):** `https://app.meshly.com`
- **Backend API & Socket.IO (Render Free Plan):** `https://api.meshly.com`
- **Database:** Neon PostgreSQL
- **Email (Brevo HTTPS API):** `noreply@meshly.com`

---

## (a) Add `app.meshly.com` in Vercel

1. Open your **Vercel Dashboard** → select your **Meshly client project**.
2. Go to **Settings → Domains**.
3. Type `app.meshly.com` and click **Add**.
4. Vercel will display the exact DNS record needed (usually a `CNAME` record for `app`). **Copy and save the exact value Vercel shows you** — you will enter it at your domain registrar in step (d).

---

## (b) Add `api.meshly.com` in Render

1. Open your **Render Dashboard** → select your **Meshly backend Web Service**.
2. Go to **Settings → Custom Domains** → click **Add Custom Domain**.
3. Enter `api.meshly.com` and save.
4. Render will display the exact DNS record (`CNAME`) and/or verification record to add at your registrar. **Copy and save the exact value Render shows you** for step (d).
5. Note: Render automatically provisions a free TLS/SSL certificate once DNS propagates.

---

## (c) Authenticate `meshly.com` in Brevo

1. Open your **Brevo Dashboard** → click your account name (top-right) → **Senders, Domains & Dedicated IPs**.
2. Go to the **Domains** tab → click **Add a domain** → enter `meshly.com` and save.
3. Brevo will show you DNS records to prove ownership and enable DKIM/DMARC authentication. **Copy the exact record names and values Brevo shows you**.
4. After DNS records propagate (step d), click **Verify** / **Authenticate this domain** in Brevo until all checks show green/authenticated.
5. Go to the **Senders** tab → **Add a sender**:
   - **From Name:** `Meshly`
   - **From Email:** `noreply@meshly.com`
   - Save (if Brevo asks to confirm the sender, follow its domain/mailbox prompt — once `meshly.com` is authenticated, domain senders don't bounce on DMARC).
6. Go to **SMTP & API → API Keys** → create or copy a **Brevo API key** for `BREVO_API_KEY` on Render (never commit or paste this key into code or Git).

---

## (d) DNS Records to Add at Your Domain Registrar

Log in to your domain registrar's DNS management page for `meshly.com` (e.g. Namecheap, GoDaddy, Cloudflare, Porkbun, Squarespace Domains) and add the exact records shown in steps (a)–(c).

> **Important:** Use **DNS Only** (gray cloud, proxy **OFF**) if you manage DNS in Cloudflare while Vercel and Render verify your domain and issue SSL certificates.

| Purpose | Type | Host / Name | Value / Target | TTL |
|---|---|---|---|---|
| Vercel Frontend | `CNAME` | `app` | `<value shown by Vercel>` | Auto / 300 |
| Render Backend | `CNAME` | `api` | `<value shown by Render>` | Auto / 300 |
| Brevo Domain Verification / Code | `<type shown by Brevo>` | `<host shown by Brevo>` | `<value shown by Brevo>` | Auto / 300 |
| Brevo DKIM Record(s) | `<type shown by Brevo>` | `<selector/host shown by Brevo>` | `<DKIM value shown by Brevo>` | Auto / 300 |
| DMARC Record (recommended by Brevo) | `TXT` | `_dmarc` (or `<host shown by Brevo>`) | `<DMARC value shown by Brevo>` | Auto / 300 |

Notes:
- Some registrars append `.meshly.com` automatically: if your registrar asks for only the subdomain prefix, enter `app` (not `app.meshly.com`) and `api` (not `api.meshly.com`). Check how existing records in your registrar are formatted.
- Never invent DNS targets or IP addresses — always copy the exact values displayed inside Vercel, Render, and Brevo.
- DNS changes usually take **5–30 minutes** (occasionally up to 24 hours).

---

## (e) Environment Variables to Update Afterwards

### 1. Render (Backend Web Service → Environment)

Once `api.meshly.com` and `app.meshly.com` have green SSL certificates:

| Variable | Value to set | Notes |
|---|---|---|
| `CLIENT_URL` | `https://app.meshly.com,https://interconnection-ecru.vercel.app,https://localhost,http://localhost:5173` | Comma-separated allowed origins for CORS & Socket.IO (no trailing slashes) |
| `COOKIE_DOMAIN` | `.meshly.com` | Enables same-site session cookies across `app.meshly.com` and `api.meshly.com` (falls back cleanly for other origins + Bearer token fallback) |
| `BREVO_API_KEY` | `<your Brevo v3 API key>` | Secret — keep in Render Environment only |
| `MAIL_FROM_NAME` | `Meshly` | Sender display name |
| `MAIL_FROM_ADDRESS` | `noreply@meshly.com` | Verified sender email on `meshly.com` |
| `DATABASE_URL` | `<your Neon postgresql:// pooled connection string>` | Secret — no quotes or `psql` prefix |
| `CODE_HASH_SECRET` | `<your 64-char hex secret>` | Secret |

Save changes on Render (Render will restart/redeploy the backend service).

### 2. Vercel (Frontend Project → Settings → Environment Variables)

| Variable | Value to set | Type / Scope |
|---|---|---|
| `VITE_API_URL` | `https://api.meshly.com` | **Config / Plaintext (NOT Secret)** — apply to **Production** (and **Preview** if desired) |

> **Critical:**
> 1. In Vercel, **`VITE_API_URL` MUST be stored as a normal Config / Environment Variable, NOT a Secret**, because Vite embeds `VITE_*` variables into the client JavaScript bundle at build time.
> 2. **You MUST redeploy Vercel after changing `VITE_API_URL`** (open **Deployments → ... → Redeploy**, or push a commit) so the rebuilt frontend picks up `https://api.meshly.com`.

---

## (f) Post-Setup Verification Checklist

1. **DNS & HTTPS check (API):**
   - Open `https://api.meshly.com/api/health` in your browser → should load over valid HTTPS (no certificate warning) and return `{"status":"ok","app":"Meshly","database":"neon-postgres"}`.
2. **Render startup logs:**
   - Verify Render logs show:
     - `[DB] Using DATABASE_URL -> protocol: postgresql, hostname: <your-neon-host>`
     - `CLIENT_URL` includes `https://app.meshly.com`, `https://interconnection-ecru.vercel.app`, `https://localhost`, `http://localhost:5173`
     - `COOKIE_DOMAIN : .meshly.com`
3. **Frontend & SPA refresh:**
   - Open `https://app.meshly.com` → verify the app loads and network requests go to `https://api.meshly.com`.
   - Navigate to `https://app.meshly.com/login` and press browser **Refresh** → must render the login page without a Vercel `404`.
4. **Brevo email verification:**
   - Register a test user with a real inbox on `https://app.meshly.com/register`.
   - Confirm the 6-digit verification email arrives in the inbox from **`Meshly <noreply@meshly.com>`** (check spam too on first send) and complete verification.
5. **Same-site cookies & Bearer fallback:**
   - On desktop Chrome at `https://app.meshly.com`, log in and verify `/api/auth/me` works after refreshing the page (both `Domain=.meshly.com; SameSite=Lax; Secure` cookie and `Authorization: Bearer` header work).
   - Test on **iPhone Safari** (log in, refresh page, send a message/post) → should remain signed in via first-party cookie + Bearer fallback.
   - Test in the **Capacitor Android app** (rebuilt with `VITE_API_URL=https://api.meshly.com`) → log in and check real-time Socket.IO online status and chat/channels.
6. **Backward compatibility (optional transition check):**
   - Open your previous `https://interconnection-ecru.vercel.app` deployment and verify CORS/Bearer login still works against `https://api.meshly.com`.
