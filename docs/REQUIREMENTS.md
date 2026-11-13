# Requirements traceability — research document, chapter 4

This file links every requirement in chapter 4 of the research document ("Requirements Analysis and System
Design") to where it is implemented and to the automated tests that verify it (section 4.14:
*"A requirement is considered satisfied only when its corresponding behavior has been implemented and verified"*).

- **API tests**: `apps/api/test/*.test.ts` (Vitest + Supertest on a separate test database). Run with `npm test -w @balligh/api`.
- **Browser tests**: `e2e/*.spec.ts` (Playwright, real Chromium, desktop and phone). Run with `npm run test:e2e`.
- `apps/api/test/requirements.test.ts` holds tests named after requirement IDs.

Status legend: ✅ implemented and tested · ➕ implemented beyond what the document asks.

Last full run: 145 API tests and 21 browser tests, all passing.

---

## 1. Functional requirements (4.9)

| ID | Requirement | Status | Where | Tests |
|---|---|---|---|---|
| FR-01 | Administrator login / logout | ✅ | `routes/auth.ts` (`/login`, `/logout`, `/logout-all`), JWT in an httpOnly cookie with a revocable session id, bcrypt hashes | `auth.test.ts` › "logs in, returns the session user… and logs out"; `security.test.ts` › "logging out really ends the session"; `e2e/7-logout.spec.ts`; `e2e/helpers.ts` login used by every staff test |
| FR-02 | Role-based access | ✅ | `lib/auth.ts` (`requireAuth`, `requireReviewer`, `requireAdmin`), `services/review.ts` (`reviewScope`), `auth/guards.tsx` | `review.test.ts` › "is closed to citizens"; `security.test.ts`; `e2e/3-staff` › "a resident cannot open staff pages" |
| FR-03 | Visitors submit a report (text, image, location) | ✅ | `POST /public/reports` (no account), `/report` page; signed-in users use `POST /reports` | `requirements.test.ts` › FR-03; `e2e/6-guest.spec.ts`; `e2e/2-report-journey` |
| FR-04 | Validate required fields, image format, file size | ✅ | `packages/shared/src/schemas.ts` (`createReportSchema`), `lib/upload.ts` (images only, 8 MB, 4 files), images re-encoded with sharp | `requirements.test.ts` › FR-04; `reports.test.ts` › "requires … a photo and a real description", "rejects files that are not images" |
| FR-05 | Store report + image reference in MySQL / file storage | ✅ | `services/reports.ts` `createReport`, `services/images.ts` (files under `uploads/`, path in `report_images`) | `reports.test.ts` › "stores the report, strips photo GPS…" |
| FR-06 | Send image + description to Gemini, receive category + structured info | ✅ | `services/ai/classify.ts` (structured JSON output), stored in `ai_analyses` | `reports.test.ts` › "…runs the analysis"; `requirements.test.ts` (analysis `DONE`) |
| FR-07 | Image-only analysis mode for the research | ✅ | Experiment method `IMAGE` (`services/experiments.ts`) | `experiments.test.ts` › "runs every sample under every condition" |
| FR-08 | Image + description mode on the same samples | ✅ | Experiment method `IMAGE_TEXT` (also `TEXT`); same samples, prompt, model, temperature 0 | `experiments.test.ts`; `e2e/3-staff` › "runs a research experiment…" |
| FR-09 | Admins inspect and correct AI category **and extracted information** | ✅ | `PATCH /review/reports/:id` (category, severity, summary); review page cards | `requirements.test.ts` › FR-09; `review.test.ts` › "corrects category and severity…" |
| FR-10 | Potential duplicates by text, location and time; never merged automatically | ✅ | `services/duplicates.ts` (distance, time, category, text, image), reviewer decides on `/app/review/duplicates` | `duplicates.test.ts` (detection + "reviewer decisions") |
| FR-11 | Suggested priority with documented criteria, editable by admins | ✅ | `services/priority.ts` (formula in docs/SPEC.md §8), manual override with a reason | `logic.test.ts` › "follows the documented formula"; `review.test.ts` › "…manual priority with a reason" |
| FR-12 | Reports with valid coordinates on an interactive map | ✅ | Leaflet: public map, operations map, home map | `reports.test.ts` › "public map…"; `duplicates.test.ts` › "operations map"; `e2e/1-public`, `e2e/2-report-journey` |
| FR-13 | Filter by category, status, date range, area | ✅ | Review queue filters (`GET /review/reports`), public map filters | `review.test.ts` › "sorts the queue by priority and filters it" |
| FR-14 | Update status and record status history | ✅ | `POST /review/reports/:id/status`, table `report_status_history` | `review.test.ts` › "enforces the status workflow…"; `requirements.test.ts` › 4.6.1 |
| FR-15 | Admin dashboard: reports, AI results, duplicates, statuses | ✅ | `/app/admin`, `/app/review`, `/app/review/duplicates`, report review page | `e2e/3-staff` › "every admin page opens"; `admin.test.ts` › "summarises the platform" |
| FR-16 | Statistics computed from stored records only | ✅ | `services/analytics.ts` (every number is a database count) | `analytics.test.ts` |
| FR-17 | Keep the saved report if Gemini fails; say so clearly | ✅ | Analysis runs after the report is saved; failure stored as `aiStatus = FAILED` and shown to reviewers ("فشل التحليل الآلي… صنّف البلاغ يدوياً") | `reports.test.ts`; `logic.test.ts` › "mock analysis" |

## 2. Non-functional requirements (4.10)

| ID | Requirement | Status | How | Tests / evidence |
|---|---|---|---|---|
| NFR-01 | Usability | ✅ | Four-step wizard with AI-drafted description, clear Arabic messages, empty states | `e2e/2-report-journey`, `e2e/6-guest` |
| NFR-02 | Arabic + RTL | ✅ ➕ | Arabic right-to-left by default; full English interface (left-to-right) with one click: `src/i18n` (`t()` dictionaries, `tr()` page text with en-strings.ts), logical CSS properties, mirrored direction icons | all browser tests run in Arabic; `e2e/8-language.spec.ts` |
| NFR-03 | Mobile / tablet / desktop | ✅ | Responsive layout, bottom navigation on phones, installable app (PWA) | `e2e/mobile.spec.ts` (Pixel 7) |
| NFR-04 | Gemini key on the server only | ✅ | Key read from `apps/api/.env` (git-ignored); the browser never calls Gemini | docs/SECURITY.md |
| NFR-05 | Auth + RBAC; visitors only reach public submission | ✅ | `requireAuth` on every non-public router; `sameOriginWrites` | `requirements.test.ts` › NFR-05; `auth.test.ts` › "blocks guests from protected actions" |
| NFR-06 | Server-side validation of inputs and files | ✅ | Zod schemas on every route; files decoded and re-encoded (EXIF/GPS stripped) | `reports.test.ts`, `requirements.test.ts` › FR-04 |
| NFR-07 | Privacy: minimal data, restricted access | ✅ | Public positions rounded (~100 m), no reporter identity in public views or CSV, visitors need no account, chat privacy warning, account deletion | `reports.test.ts` › "publishes only…without the author"; `account.test.ts`; `chat.test.ts` › "privacy check" |
| ➕ | Before / after and closing the loop | ➕ | The team adds “after” photos (separate table, never fed to analysis or duplicate detection); Gemini checks same place / problem gone (verified: refuses a reused photo and a different place); the reporter (or visitor via the tracking link) confirms with a 1–5 rating or reopens with a reason, which notifies the team; satisfaction in analytics | `resolution.test.ts`; `e2e/95-resolution.spec.ts` |
| ➕ | Voice reporting (any Arabic dialect) | ➕ | Live speech recognition in the browser, then Gemini writes a clear description, removes names and phone numbers and suggests the category; audio fallback where the browser has no recognition; the recording is never stored; origin recorded as `VOICE` | `voice.test.ts`; `e2e/9-voice.spec.ts` |
| ➕ | Notifications on the device with the site closed | ➕ | Web Push (`services/push.ts`, `public/sw.js`), per-group "on the device" switch, test notification; verified end-to-end in Microsoft Edge | `push.test.ts` |
| NFR-08 | No loss of a saved report on Gemini or network failure | ✅ ➕ | Report saved before analysis; offline reports kept on the device and sent later | `e2e/5-offline.spec.ts` |
| NFR-09 | Performance | ✅ | Pages loaded on demand, database indexes, AI interactive calls at low thinking (≈3–9 s) | build output; measured latency stored per analysis |
| NFR-10 | AI output shown as recommendations | ✅ | "Suggested" labels, confidence, **"needs human review" flag with reasons**, duplicates and priority shown as suggestions | `requirements.test.ts` › 4.6.2 / NFR-10 |
| NFR-11 | Modular code + version control | ✅ | Monorepo (api / web / shared), services and pages split into modules, Git + GitHub | repository |
| NFR-12 | Data integrity | ✅ | Foreign keys and cascades in `prisma/schema.prisma`, unique references, migrations | `prisma/migrations/` |
| NFR-13 | Handle Gemini unavailability | ✅ | Retries with backoff, quota detection, research runner pauses on the daily quota | `experiments.test.ts` › "quota handling", "daily quota" |

## 3. Roles and permissions (4.4, 4.11, 4.13)

| Document role | Platform role | What it can do |
|---|---|---|
| Report Submitter (visitor) | No account needed (`/report`) | Submit a report with image, description, location; see the confirmation; follow it with a private link (`/track/…`) |
| Report Submitter (with account) ➕ | `USER` | All of the above, plus "my reports", notifications, chat with the responsible team, confirming a neighbour's report |
| Reviewer (4.13) | Organization member `REVIEWER` | Review queue for the organization's areas, review AI analysis, duplicates, status changes, notes, operations map |
| Administrator | `ADMIN` (platform) and `ORG_ADMIN` (organization) ➕ | Everything a reviewer does, plus users, organizations, areas, categories, settings, audit log, analytics, research experiments |

## 4. Database design (4.6) → actual tables

| Document table / field | Implemented as |
|---|---|
| Reports: `report_id`, `user_id` (nullable), `description`, `image_path`, `latitude`, `longitude`, `category_id`, `status`, `created_at`, `updated_at` | `reports`: `id`, `authorId` (nullable: visitors), `description`, `latitude`/`longitude` DECIMAL(10,7), `categoryId`, `status`, `createdAt`, `updatedAt`. Images in `report_images` (several per report, path + thumbnail). |
| Statuses: Pending, Under Review, In Progress, Resolved, Rejected | `NEW` (Pending), `UNDER_REVIEW`, `IN_PROGRESS`, `CLOSED` (Resolved, with the reason), `REJECTED`; plus `VERIFIED` (confirmed and published) and `DUPLICATE` ➕ |
| AIAnalysis: `model_name`, `suggested_category`, `extracted_information` JSON, `needs_human_review`, `analysis_result` | `ai_analyses`: `model`, `categoryCode`, `summary` / `hazards` / `keywords` / `severity` / `imageTextConsistent` / `containsPeople`, `needsHumanReview` + `reviewReasons`, `rawResponse` (full response), `error`, `latencyMs`, `method` |
| Categories: `category_name`, `description` | `categories`: `nameAr`, `nameEn`, `descriptionAr`, color, icon, severity weight, active flag |
| Users: `full_name`, `email` (unique), `password_hash`, `role` | `users`: `name`, `email` (unique), `passwordHash` (bcrypt), `role` + organization memberships |
| ReportStatusHistory: `old_status`, `new_status`, `changed_by`, `change_note`, `changed_at` | `report_status_history`: `fromStatus`, `toStatus`, `userId`, `reason`, `createdAt` |

## 5. Duplicate identification (4.7), priority (4.7.1), geography (4.8)

- **4.7** Text, distance and time are all used (plus category and image similarity). Pairs above a threshold are shown to the reviewer; nothing is merged without a reviewer's decision, and a merge can be undone. ✅
- **4.7.1** Priority is a suggestion computed from severity, category, confirmations, recency and location type, and an administrator can override it with a reason. ✅ The platform uses **four** levels (Low, Medium, High, **Urgent**): "Urgent" separates immediate danger to life (e.g. electrical hazards) from other high-priority reports.
- **4.8** Coordinates stored as DECIMAL(10,7) in MySQL; markers with details on Leaflet maps; nearby reports found by distance; no PostGIS. ✅

## 6. Constraints and assumptions (4.12)

All respected. The optional enhancement *"offline report drafting or deferred upload"* is implemented ➕ (installable app + reports kept on the device).

## 7. Suggested wording updates for the research document

These points are in the document as proposals; the implementation goes a little further. Updating the text keeps the report and the system consistent:

1. **4.6.1 statuses**: add *Verified* (confirmed and published on the public map) and *Duplicate* (linked to an earlier report).
2. **4.7.1 priority**: four levels (add *Urgent* for immediate danger to life), computed by a documented weighted formula.
3. **4.6.2 confidence**: the stored confidence is the probability Gemini reports for its own answer. It is used only as a threshold (below 50% the category is not pre-filled and the analysis is flagged for human review), never as proof.
4. **4.4 roles**: mention the *Reviewer* role (already used in 4.13) and the optional citizen account (follow reports, notifications, chat with the responsible team).
5. **4.6 tables**: the platform also stores organizations, areas, report images, notes, confirmations, duplicate candidates, conversations, notifications, the audit log and the research experiments.
