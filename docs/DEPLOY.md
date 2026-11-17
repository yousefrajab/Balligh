# نشر «بلّغ» على الإنترنت

دليل خطوة بخطوة لوضع المنصة على خادم حقيقي بعنوان `https://`. بعد النشر تعمل الإشعارات على الجوال، وتظهر صورة المعاينة عند مشاركة الرابط، ويستطيع أي شخص فتح الموقع من أي جهاز.

## كيف يعمل النشر؟

```
الإنترنت ──► Caddy (شهادة HTTPS تلقائية) ──► التطبيق (الموقع + الـ API معاً) ──► قاعدة البيانات MariaDB
                                                  │
                                                  └── مجلد الصور (يبقى عند التحديث)
```

ثلاث حاويات Docker يشغّلها أمر واحد: `docker compose up -d --build`. ملفاتها في جذر المشروع:

| الملف | دوره |
|---|---|
| `Dockerfile` | يبني الموقع ويشغّل الخادم. التطبيق نفسه يقدّم الموقع والـ API من عنوان واحد |
| `docker-compose.yml` | يجمع التطبيق وقاعدة البيانات وCaddy |
| `deploy/Caddyfile` | HTTPS بشهادة Let's Encrypt تتجدد وحدها |
| `deploy/production.env.example` | قالب الإعدادات والأسرار |
| `deploy/backup.sh` | نسخ احتياطي يومي لقاعدة البيانات والصور |

## ما تحتاجه (مرة واحدة)

1. **خادم Linux** (Ubuntu 24.04)، بذاكرة 1 GB على الأقل، ويفضّل 2 GB. خيارات:
   - **حزمة GitHub للطلاب** (مجانية للطالب الجامعي، كما كانت في نوفمبر 2026): **Microsoft Azure for Students** يعطي رصيد 100 دولار وخدمات مجانية دون بطاقة ائتمان (خادم Ubuntu)، و**Namecheap** يعطي نطاق `.me` مجاناً لسنة. سجّل من education.github.com ببريد الجامعة.
   - **Oracle Cloud Always Free**: خادم مجاني دائماً. يطلب بطاقة للتحقق من الهوية فقط ولا يقتطع منها.
   - **Hetzner** أو **DigitalOcean** مدفوع: من 4 إلى 6 دولارات شهرياً.
2. **اسم نطاق (Domain)**، مثل `balligh.me`. أو نطاق فرعي مجاني من duckdns.org مثل `balligh.duckdns.org`. اجعل سجل `A` يشير إلى عنوان IP الخادم.
3. **مفتاح Gemini** (المجاني يكفي للبداية).
4. **خدمة بريد SMTP** (اختيارية لكن مهمة): **Brevo** مجاني حتى 300 رسالة يومياً. بدونها لا تصل رسائل استعادة كلمة المرور والدعوات.

## خطوات النشر

**1. ادخل إلى الخادم وثبّت Docker:**

```bash
ssh root@SERVER_IP
```

```bash
curl -fsSL https://get.docker.com | sh
```

**1.5. أضف ذاكرة احتياطية (swap)** إن كانت ذاكرة الخادم 1 GB، كخادم الطلاب المجاني B1s. بدونها قد يتوقف بناء الموقع لنفاد الذاكرة:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

**2. افتح منافذ الويب** (إن كان على الخادم جدار حماية):

```bash
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

**3. نزّل المشروع** (المستودع خاص: استخدم رمز وصول من GitHub ← Settings ← Developer settings ← Fine-grained tokens، بصلاحية قراءة المستودع فقط):

```bash
git clone https://github.com/yousefrajab/Balligh.git /opt/balligh
```

```bash
cd /opt/balligh
```

**4. جهّز الإعدادات:** انسخ القالب، ثم املأه. تجد في القالب تعليقاً على كل سطر.

```bash
cp deploy/production.env.example .env && nano .env
```

ولد الأسرار هكذا (انسخ الناتج إلى `.env`):

```bash
openssl rand -hex 24
```

```bash
openssl rand -hex 48
```

```bash
docker run --rm node:24-slim npx -y web-push@3.6.7 generate-vapid-keys
```

**5. شغّل كل شيء:**

```bash
docker compose up -d --build
```

البناء الأول يأخذ بضع دقائق. ثم تحصل Caddy على شهادة HTTPS وحدها خلال دقيقة.

**6. أنشئ الفئات وحساب مدير النظام الأول** (من القيم `ADMIN_*` في `.env`):

```bash
docker compose exec app npm run db:setup
```

لا يُنشئ هذا الأمر أي حسابات تجربة ولا بيانات وهمية. يرفض كلمة مرور أقصر من 12 حرفاً، وإعادة تشغيله لا تغيّر شيئاً.

**7. تحقّق:** افتح `https://نطاقك`، وسجّل الدخول بحساب المدير، ثم افتح:

```bash
curl https://YOUR_DOMAIN/api/v1/health
```

يجب أن يظهر `"database":"ok"`.

**8. الخدمات المرتبطة بالعنوان الجديد:**
- **Google:** في Google Cloud Console ← Clients ← العميل نفسه، أضف رابط العودة `https://نطاقك/api/v1/auth/google/callback`. ثم من Audience اضغط **Publish app** ليدخل أي شخص، لا مستخدمو التجربة فقط.
- **تيليجرام:** مع `TELEGRAM_WEBHOOK_SECRET` يسجّل الخادم عنوانه لدى تيليجرام وحده عند التشغيل. استخدم بوتاً منفصلاً لجهازك.
- **Gmail:** تعمل كلمة مرور التطبيقات نفسها.

## النسخ الاحتياطي (مهم)

```bash
chmod +x deploy/backup.sh && ./deploy/backup.sh
```

جدوله يومياً الساعة 3:15 فجراً:

```bash
(crontab -l 2>/dev/null; echo "15 3 * * * cd /opt/balligh && ./deploy/backup.sh >> backups/backup.log 2>&1") | crontab -
```

النسخ تُحفظ في `backups/` وتبقى 14 يوماً. طريقة الاستعادة مكتوبة في آخر `deploy/backup.sh`. انسخ مجلد `backups` دورياً خارج الخادم أيضاً.

## التحديث التلقائي مع GitHub (مثل Vercel)

الملف `.github/workflows/ci.yml` يعمل مع كل رفع إلى GitHub:

1. **الفحوص:** يفحص الكود، ويبني الموقع، ويتأكد أن كل نص مترجم، ويشغّل كل اختبارات السيرفر على MariaDB حقيقية.
2. **النشر:** فقط على `main` وفقط إن نجحت الفحوص كلها. يدخل GitHub إلى الخادم ويحدّث الموقع وحده. إن فشل أي اختبار **لا يُنشر شيء**.

يبقى النشر نائماً حتى تضيف في GitHub ← Settings ← Secrets and variables ← Actions هذه القيم:

| الاسم | القيمة |
|---|---|
| `DEPLOY_HOST` | عنوان IP الخادم |
| `DEPLOY_USER` | اسم المستخدم على الخادم (مثل `azureuser`) |
| `DEPLOY_SSH_KEY` | مفتاح SSH **خاص** مخصص للنشر فقط، ومفتاحه العام مضاف في `~/.ssh/authorized_keys` على الخادم |
| `DEPLOY_KNOWN_HOSTS` | ناتج `ssh-keyscan عنوان_الخادم`، ليتأكد GitHub أنه يكلّم خادمك فعلاً |

## التحديث بعد أي تعديل

```bash
cd /opt/balligh && git pull && docker compose up -d --build
```

ترحيلات قاعدة البيانات تُطبَّق تلقائياً عند التشغيل. الصور وقاعدة البيانات في مجلدات دائمة (volumes) لا تُمسح عند التحديث.

## أوامر مفيدة

| تريد | الأمر |
|---|---|
| حالة الخدمات | `docker compose ps` |
| سجل التطبيق | `docker compose logs -f app` |
| سجل الشهادة وHTTPS | `docker compose logs caddy` |
| إعادة التشغيل | `docker compose restart app` |
| الإيقاف | `docker compose down` (البيانات تبقى) |

## مشاكل شائعة

| المشكلة | الحل |
|---|---|
| الموقع لا يفتح بـ https | تأكد أن سجل `A` للنطاق يشير إلى IP الخادم وأن المنفذين 80 و443 مفتوحان، ثم `docker compose logs caddy` |
| «تعذّر الاتصال بالخادم» | `docker compose logs app`. غالباً قيمة ناقصة في `.env` (التطبيق يذكر اسمها عند التشغيل) |
| لا تصل رسائل البريد | راجع `SMTP_URL`. وفي Brevo يجب تأكيد عنوان المرسل في `MAIL_FROM` |
| الذكاء الاصطناعي لا يعمل | `AI_MODE=live` ومفتاح صحيح. المفتاح المجاني محدود بنحو 20 طلباً يومياً لكل نموذج |

## الأمان في الإنتاج (مفعّل تلقائياً)

- HTTPS إلزامي، مع HSTS لمدة 180 يوماً، وكوكي الجلسة `Secure` و`HttpOnly`.
- سياسة أمان المحتوى (CSP): المتصفح لا يشغّل إلا كود الموقع نفسه.
- قاعدة البيانات غير مكشوفة للإنترنت، يصلها التطبيق فقط. والتطبيق يعمل بمستخدم غير مدير داخل الحاوية.
- الأسرار في `.env` على الخادم فقط، ولا تدخل صورة Docker ولا GitHub.
- التفاصيل الكاملة في [SECURITY.md](SECURITY.md).
