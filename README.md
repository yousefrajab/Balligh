# بلّغ — Balligh

منصة ويب عربية ذكية لرصد المشكلات في الأحياء ومواقع النزوح وتوثيقها: صورة + وصف + موقع، يحللها Gemini، وتُعرض على خريطة، وتُراجَع وتُتابَع حتى إغلاقها.

المواصفات الكاملة (الأدوار، والصفحات الـ 43، ونموذج البيانات، والذكاء الاصطناعي، والتجربة البحثية): [docs/SPEC.md](docs/SPEC.md)

## البنية

```
apps/
  api/       خادم Node.js + Express + Prisma (MySQL/MariaDB) + Gemini
  web/       واجهة React + TypeScript + Vite + Tailwind
packages/
  shared/    الثوابت وقواعد التحقق المشتركة بين الواجهة والخادم
docs/        المواصفات والتوثيق
```

## التشغيل محلياً

المتطلبات: Node.js 22+ و MySQL أو MariaDB (XAMPP يكفي).

```bash
npm install
cp apps/api/.env.example apps/api/.env      # ثم عدّل JWT_SECRET و DATABASE_URL
npm run db:migrate -w @balligh/api          # إنشاء الجداول
npm run db:generate -w @balligh/api         # توليد Prisma Client
npm run db:seed -w @balligh/api             # الفئات والإعدادات وحسابات التجربة
npm run db:demo -w @balligh/api             # (اختياري) ~40 بلاغاً تجريبياً مع مكررات، بتحليل تجريبي دون استهلاك Gemini
npm run dev:api                             # الخادم على http://localhost:4000/api/v1
npm run dev:web                             # الواجهة على http://localhost:5173
```

يعمل المشروع دون مفتاح Gemini بوضع تجريبي (`AI_MODE=mock`). لتفعيل التحليل الحقيقي: أنشئ مفتاحاً من Google AI Studio، وضعه في `GEMINI_API_KEY`، واجعل `AI_MODE=live`.

## الأوامر

| الأمر | الوظيفة |
|---|---|
| `npm run dev:api` / `npm run dev:web` | التشغيل للتطوير |
| `npm run build` | بناء الواجهة للإنتاج |
| `npm test` | تشغيل كل الاختبارات |
| `npm run typecheck` | فحص الأنواع في كل الأجزاء |

## حسابات التجربة (بعد `db:seed`)

كلمة المرور لكل الحسابات: `Balligh@2026` (للتطوير فقط).

| الدور | البريد |
|---|---|
| مدير النظام | admin@balligh.test |
| مدير منظمة (بلدية تجريبية) | org@balligh.test |
| مراجع (بلدية تجريبية) | reviewer@balligh.test |
| مُبلّغ | citizen@balligh.test |

لا توجد خدمة بريد بعد: روابط تأكيد البريد وإعادة تعيين كلمة المرور تُطبع في سجل الخادم أثناء التطوير.
