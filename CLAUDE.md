# Balligh (بلّغ)

Arabic-first web platform for reporting neighbourhood / displacement-site problems (photo + description + location),
classified by Gemini, reviewed by organizations, shown on a map. Graduation project; the owner builds it alone.
**Source of truth: `docs/SPEC.md`** (roles, 43 pages, data model, AI/duplicate/priority logic, research experiment, phases).
Update it when behaviour changes.

## Layout
- npm workspaces: `apps/api` (Express 5 + Prisma 7 + MariaDB adapter), `apps/web` (React 19 + Vite 8 + Tailwind 4 + React Router
  + TanStack Query), `packages/shared` (constants + Zod 4 schemas, imported as `@balligh/shared` from TS source).
- Local DB: XAMPP MariaDB 10.4, databases `balligh` (dev) and `balligh_test` (tests only). `apps/api/.env` (from `.env.example`).
- Run: `npm run dev:api` (port 4000) and `npm run dev:web` (port 5173; Vite proxies `/api` and `/uploads` to 4000).

## Conventions
- Prisma 7: config in `apps/api/prisma.config.ts`; client generated to `apps/api/src/generated/prisma` (git-ignored) —
  run `npm run db:generate -w @balligh/api` after schema changes; create migrations with `db:migrate`.
  The runtime client uses `PrismaMariaDb` (URL scheme rewritten mysql: → mariadb: in `src/db.ts`).
- API is under `/api/v1`. Errors are `{ error: "<translation.key>" }` via `HttpError`; validation errors are 422 with `fields`.
  Never send internal error text to the client.
- The Gemini key lives only in the API's env. `AI_MODE=mock` gives deterministic answers for development and tests.
- UI is Arabic RTL first (`<html dir="rtl">`); use logical Tailwind utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`,
  `text-start`) — never left/right. Colours come from the tokens in `apps/web/src/index.css` (`bg-surface`, `text-muted`,
  `border-line`, `brand-*`); dark mode via the `dark` class.
- Public views must never expose a reporter's identity or the exact location (use `publicLatitude/publicLongitude`).
- npm 11 blocks install scripts: approve new ones explicitly with `npm approve-scripts <pkg>` after checking them.
