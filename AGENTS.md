# Swiggy Swash — Project Rules

**Swiggy Swash** is a concept prototype for a case competition: students at NIT Jamshedpur pool food orders into scheduled deliveries to a hostel gate. Solo developer project.

## Stack
- React 18, Vite, TypeScript (`strict: true`), `react-router-dom`, plain CSS with custom properties (variables), `@supabase/supabase-js`.
- Mobile-first web app only (no native build).
- Hosting target (later): Vercel.

## Working Rules
- Do only what the current prompt asks. Show a short plan first, then implement.
- After each task, run typecheck (`npm run typecheck`), tests (`npm test`), and build (`npm run build`), and fix all errors.
- Keep `reference/` ignored in git, TypeScript, and builds. Do not import from `reference/`.

## Domain & Security Rules
- Money is stored as integer paise (never floats).
- Business rules live in the database, not only in the UI.
- Never put a Supabase service role or secret key in frontend code or git. Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` belong in client env files.
- No Swiggy logo or assets. Use an orange accent palette, labelled **"Concept prototype"**.
- Payments are simulated. All restaurants and menus are fake and labelled **demo data**.

## Third-Party / Reference Code
- UI primitives in `src/components/ui/` (`MobileShell`, `TopBar`, `BottomNav`, `Primitives`, `Icons`) and base layout/component tokens in `src/styles.css` were copied and adapted from Aashray (RaahatSetu) under the MIT License. See `THIRD_PARTY_NOTICES.md`.
- Do not copy any AWS, map, or relief-domain code from `reference/`.
