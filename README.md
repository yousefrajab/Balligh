<div align="center">

# بلّغ · Balligh

### AI-assisted civic issue reporting for neighbourhoods and displacement sites
### منصة عربية ذكية لرصد مشكلات الأحياء ومواقع النزوح وتوثيقها

![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Node](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma)
![MySQL](https://img.shields.io/badge/MySQL%20%2F%20MariaDB-4479A1?logo=mysql&logoColor=white)
![Gemini](https://img.shields.io/badge/Google%20Gemini-AI-8E75B2?logo=googlegemini&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-offline--ready-5A0FC8?logo=pwa)

**English** · [العربية](#-بلّغ--بالعربية)

</div>

---

## The problem

In neighbourhoods and displacement camps, residents see the same hazards every day: garbage piling up, standing water, blocked drains, exposed electrical wires. But there is no structured way to get those reports to the responsible body with an exact location and a photo, and no way to tell which problems are the most serious or the most repeated.

## The solution

Balligh is a mobile-first, Arabic-first (RTL) web platform where a resident **takes a photo**, and the system does the rest:

1. **Report** – the resident photographs the problem. Gemini drafts the description and suggests a category and severity; the location is captured from GPS with metre-level accuracy.
2. **Route** – the report reaches the organisation responsible for that area (municipality, charity, camp committee), **ranked by priority**, with **duplicate detection** so ten photos of the same pothole become one case.
3. **Resolve** – a reviewer verifies or rejects it and **chats with the reporter inside the platform** (AI suggests replies). The reporter is notified at every step until the case is closed.
4. **Publish** – verified reports appear on a **public map** with a deliberately blurred location to protect privacy, plus statistics and exportable reports for organisations.
5. **Measure** – a built-in **research experiment** tests whether adding a text description to a photo improves AI classification accuracy.

## Highlights

| Area | What is built |
|---|---|
| **AI** | Gemini for image classification, description drafts, reply suggestions and semantic duplicate scoring. Quota-aware: a 429 is retried after the delay Gemini suggests instead of being counted as a wrong answer. Key lives server-side only. |
| **Maps & GPS** | Leaflet, multi-reading GPS that keeps the most accurate fix (stops at ±10 m), satellite view for manual pin adjustment, privacy-blurred public map. |
| **Roles & scope** | Reporter / Reviewer / Organisation admin / System admin. A reviewer only sees their organisation's areas. Out-of-scope requests return *not found*, not *forbidden*, so report IDs cannot be guessed. |
| **Security** | scrypt password hashing (OWASP parameters), TOTP **2FA** (secret encrypted with AES-256-GCM, single-use codes, hashed backup codes), mandatory 2FA for staff in production, HttpOnly/SameSite cookies, server-side session revocation, rate limiting, audit log with before/after values. |
| **Sign-in** | Email + Google OAuth 2.0 with PKCE, entirely server-side (no Google script loaded in the page). |
| **Notifications** | In-app (live via SSE), Web Push, email and Telegram (`/reports`, `/stop`). |
| **Offline** | PWA with a Service Worker and IndexedDB: reports are saved offline and sent when the connection returns. Voice input supported. |
| **Quality** | 29 test files (Vitest) + Playwright end-to-end tests, 22 database migrations, 31 Prisma models, 39+ pages. Every security claim in [`docs/SECURITY.md`](docs/SECURITY.md) maps to an automated test. |

## Architecture

```
 Phone / desktop browser
        │   React 19 + TypeScript + Tailwind   (apps/web)
        │   Arabic RTL UI · Leaflet maps · dark mode · PWA
        ▼
   /api/v1   (HTTPS in production)
        │   Node.js + Express 5 + TypeScript   (apps/api)
        │   permissions · validation · rate limits · audit log · SSE
        ├────────► MySQL / MariaDB via Prisma   (data)
        ├────────► image store (location metadata stripped)
        └────────► Google Gemini                (classification, drafts, replies, similarity)

 packages/shared: Zod schemas and constants shared by web and api
```

A monorepo (npm workspaces). TypeScript on both sides means one set of types and the same validation rules everywhere.

## Quick start

Requires Node.js 22+ and MySQL or MariaDB (XAMPP is enough).

```bash
npm install
cp apps/api/.env.example apps/api/.env      # set JWT_SECRET and DATABASE_URL
npm run db:migrate  -w @balligh/api         # create tables
npm run db:generate -w @balligh/api         # generate Prisma client
npm run db:seed     -w @balligh/api         # categories, settings, demo accounts
npm run db:demo     -w @balligh/api         # optional: ~40 demo reports incl. duplicates (no Gemini calls)
npm run dev:api                             # http://localhost:4000/api/v1
npm run dev:web                             # http://localhost:5173
```

It runs **without a Gemini key** in mock mode (`AI_MODE=mock`). For real analysis, create a key in Google AI Studio, set `GEMINI_API_KEY` and `AI_MODE=live`.

**Try it from a phone (real GPS needs HTTPS):** run `npm run dev:api` and `npm run dev:phone`, then open the `Network` URL on a phone on the same Wi-Fi.

| Command | Purpose |
|---|---|
| `npm test` | run all tests |
| `npm run typecheck` | type-check every package |
| `npm run build` | production build of the web app |

**Demo accounts** (after `db:seed`; password for all: `Balligh@2026` — development only):

| Role | Email |
|---|---|
| System admin | `admin@balligh.test` |
| Organisation admin | `org@balligh.test` |
| Reviewer | `reviewer@balligh.test` |
| Reporter | `citizen@balligh.test` |

## Documentation

| Doc | Content |
|---|---|
| [`docs/GUIDE.md`](docs/GUIDE.md) | Project walkthrough (Arabic) |
| [`docs/SPEC.md`](docs/SPEC.md) | Full spec: roles, pages, data model, AI, research experiment |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Security and privacy, each item tied to a test |
| [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) | Requirements traced to code and tests |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) · [`docs/LOAD-TEST.md`](docs/LOAD-TEST.md) | Deployment and load testing |
| [`docs/QUICKSTART.ar.md`](docs/QUICKSTART.ar.md) | Original Arabic quick start |

## Author

**Yousef R. A. Al Khateeb** · Computer Systems Engineer · Gaza, Palestine
[GitHub](https://github.com/yousefrajab) · [LinkedIn](https://www.linkedin.com/in/yousef-al-khateeb) · [Portfolio](https://yousefrajab.github.io/portfolio/) · yousefrajab2018@gmail.com

---

<div dir="rtl" align="right">

## 🇵🇸 بلّغ — بالعربية

**منصة ويب عربية ذكية لرصد المشكلات في الأحياء ومواقع النزوح وتوثيقها:** صورة + وصف + موقع، يحلّلها Gemini، وتُعرض على خريطة، وتُراجَع وتُتابَع حتى الإغلاق.

### المشكلة
في الأحياء والمخيمات تتكرر مشكلات يراها الجميع: نفايات متراكمة، مياه راكدة، مصارف مسدودة، أسلاك مكشوفة. لكن لا توجد طريقة منظّمة توصلها للجهة المسؤولة بمكانها الدقيق وصورتها، ولا طريقة لمعرفة الأخطر والأكثر تكراراً.

### الحل
1. **المواطن يصوّر المشكلة**: الذكاء الاصطناعي يكتب مسودة الوصف ويقترح النوع والخطورة، والموقع من GPS بدقة أمتار.
2. **يصل البلاغ للمنظمة المسؤولة** عن المنطقة (بلدية، جمعية، لجنة مخيم) **مرتباً حسب الأولوية**، مع **كشف البلاغات المكررة**.
3. **المراجع يوثّقه أو يرفضه ويتحدث مع المُبلّغ** داخل المنصة، والمُبلّغ يتلقى إشعاراً بكل خطوة.
4. **خريطة عامة** بموقع تقريبي يحمي الخصوصية، مع إحصائيات وتقارير للمنظمات.
5. **تجربة بحثية مدمجة** تقيس: هل يحسّن الوصف النصي دقة تصنيف الصور؟

### أبرز ما فيه
- **ذكاء اصطناعي (Gemini):** تصنيف الصور، مسودات الوصف، اقتراح الردود، وتشابه دلالي لكشف التكرار. مفتاح Gemini على الخادم فقط.
- **خرائط وGPS:** عدة قراءات تُبقي أدقها (يتوقف عند ±10 م)، وعرض قمر صناعي لتعديل الدبوس، وخريطة عامة بموقع مموّه.
- **أمان:** تشفير كلمات المرور بـ scrypt، **تحقق بخطوتين TOTP** (السر مشفّر AES-256-GCM)، إلزامه لفريق العمل في الإنتاج، إنهاء الجلسات من الخادم، حدود معدل، وسجل عمليات بالقيم قبل وبعد.
- **عمل دون اتصال (PWA):** تُحفظ البلاغات على الجهاز وتُرسل عند عودة الإنترنت، مع الإدخال الصوتي.
- **إشعارات:** داخل المنصة لحظياً (SSE)، Web Push، بريد، وتيليجرام.
- **جودة:** 29 ملف اختبار (Vitest) + اختبارات Playwright شاملة، و22 ترحيلاً لقاعدة البيانات، و31 نموذجاً، وأكثر من 39 صفحة.

### التشغيل محلياً
الأوامر في قسم **Quick start** أعلاه. المنصة تعمل دون مفتاح Gemini بوضع تجريبي (`AI_MODE=mock`). الدليل الكامل بالعربي: [`docs/GUIDE.md`](docs/GUIDE.md)، والمواصفات: [`docs/SPEC.md`](docs/SPEC.md)، والأمان: [`docs/SECURITY.md`](docs/SECURITY.md).

> حسابات التجربة وهمية بالكامل وكلمة مرورها للتطوير فقط.

</div>
