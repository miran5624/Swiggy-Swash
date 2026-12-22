# Swiggy Swash

Mobile-first web app for pooled hostel-gate food deliveries at **NIT Jamshedpur**. Students join scheduled drop windows (`8:30 PM`, `9:45 PM`, `11:00 PM IST`, locking 20 minutes before drop) to split delivery fees across a shared batch.

- Restaurants and menus are fake **demo data**.
- Payments are **simulated** (no real money is charged).
- Unit economics defaults on `/economics` are illustrative **assumptions**, not Swiggy data.

## Routes

| Route | Role | Purpose |
| --- | --- | --- |
| `/` | Student | Gate selector, upcoming drop windows, lock countdown, live fee meter, WhatsApp share link, and arrival alert banner |
| `/menu` | Student | Cluster restaurants and items with quantity controls and sticky cart bar |
| `/cart` | Student | Cart breakdown, live fee tier, and **Simulate payment** (`place_order`) |
| `/order/:id` | Student | Order status, final fee, large 4-digit delivery PIN, cancel before lock, WhatsApp share |
| `/rider` | Rider | Passcode-gated manifest, handover progress, **Arriving in 5 minutes** alert, and PIN verification (`verify_pin`) |
| `/kitchen` | Admin | Passcode-gated aggregated restaurant tickets, bag list, **Lock window**, and admin **Demo panel** |
| `/economics` | Public | **Judge mode** side-by-side unit economics with editable sliders and break-even metrics |

## Stack

- React 18, Vite, TypeScript (`strict: true`), `react-router-dom`
- Plain CSS with custom properties (centered 430px phone shell on desktop, safe-area aware)
- `@supabase/supabase-js` (Postgres + Auth anonymous sign-in + RLS + Realtime broadcast)
- `vite-plugin-pwa` (installable PWA; caches app shell only, never Supabase responses)
- Vitest for unit, invariant, and route tests

## Local Setup

```powershell
npm install
Copy-Item .env.example .env.local
```

Set only public client values in `.env.local` (never put a `service_role` or secret key in frontend code or git):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-publishable-or-anon-key>
# Optional: used in WhatsApp invite links when running locally or on previews
VITE_PUBLIC_SITE_URL=https://<your-app>.vercel.app
```

Run checks and dev server:

```powershell
npm run dev
npm run typecheck
npm test
npm run build
```

## Supabase Setup

In **Supabase Dashboard → SQL Editor**, run the migrations in order, then `seed.sql`:

1. `supabase/migrations/20261222000100_init_schema.sql`
2. `supabase/migrations/20261222000200_rpc_functions.sql`
3. `supabase/migrations/20261222000300_realtime_window_counts.sql`
4. `supabase/migrations/20261222000400_ops_and_arrival_alert.sql`
5. `supabase/migrations/20261222000500_demo_panel.sql`
6. `supabase/migrations/20261222000600_security_hardening.sql`
7. `supabase/migrations/20261222000700_audit_polish.sql`
8. `supabase/seed.sql`

Then configure your own demo role passcodes directly in SQL (never commit real passcodes or hashes):

```sql
insert into public.demo_role_secrets (role, passcode_hash)
values
  ('rider', extensions.crypt('CHANGE_ME_RIDER', extensions.gen_salt('bf'))),
  ('admin', extensions.crypt('CHANGE_ME_ADMIN', extensions.gen_salt('bf')))
on conflict (role) do update
set passcode_hash = excluded.passcode_hash,
    updated_at = now();
```

Also enable **Authentication → Providers → Anonymous Sign-Ins**.

### SQL Tests

Both scripts run inside `begin; ... rollback;` and leave no test rows behind:

- `supabase/tests/rpc_and_rls.test.sql`
- `supabase/tests/security_audit.test.sql`

## Security & Domain Rules

- Money is stored and calculated as **integer paise** (never floats).
- Business rules live in Postgres (`SECURITY DEFINER` RPCs with fixed `search_path` and explicit auth/role checks).
- RLS is enabled on every table:
  - Students read only their own orders and 4-digit PINs.
  - Riders and admins can read orders/manifests but **never** PINs.
  - Clients cannot change roles or insert/update orders directly.
- `claim_demo_role` is rate-limited (`5 / 15 min` per user, `25 / 15 min` globally per role).
- `verify_pin` locks out after 5 failed attempts.
- Realtime broadcasts (`window-counts`, `window-alerts`) carry only aggregate counts/ETA — no personal data.
- Demo panel data is flagged `is_demo = true`; resetting removes only demo data and never touches real accounts or orders.

## Deployment (Vercel)

- `vercel.json` handles SPA route rewrites, `no-cache` for `/sw.js`, and `application/manifest+json` for `/manifest.webmanifest`.
- Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optionally `VITE_PUBLIC_SITE_URL` in Vercel **Settings → Environment Variables**.
- Add your production Vercel URL in Supabase **Authentication → URL Configuration**.

## Third-Party Notices

UI primitives in `src/components/ui/` and base neo-brutalist CSS tokens in `src/styles.css` are adapted from **Aashray (RaahatSetu)** under the MIT License. See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
