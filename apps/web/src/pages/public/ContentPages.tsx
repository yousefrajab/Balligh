/** Text pages for visitors: about, how it works, FAQ, privacy, terms. */
import { ChevronDown, Eye, EyeOff, Lock, Target, Users2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { buttonClass } from '../../components/ui';
import { numberFormat, t, tr } from '../../i18n';

function PageHero({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <section className="border-b border-line bg-surface">
      <div className="mx-auto max-w-4xl px-4 py-14 text-center sm:px-6">
        <h1 className="text-4xl font-bold">{title}</h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-ink-2">{subtitle}</p>
      </div>
    </section>
  );
}

function Prose({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-2xl [&_h2]:font-bold [&_li]:mt-2 [&_p]:mt-3 [&_p]:leading-8 [&_p]:text-ink-2 [&_ul]:list-disc [&_ul]:ps-6 [&_ul]:text-ink-2">
      {children}
    </div>
  );
}

// ───────── About ─────────
export function AboutPage() {
  const values = [
    { Icon: Target, title: tr('الهدف'), text: tr('جمع المعلومات المتفرقة عن المشكلات الخدمية والبيئية في مكان واحد، مرتبطة بمواقعها، ومنظّمة بشكل يساعد على الفهم والمتابعة.') },
    { Icon: Users2, title: tr('لمن؟'), text: tr('لسكان الأحياء ومواقع النزوح، وللبلديات والجمعيات ولجان المخيمات التي تحتاج صورة واضحة عن احتياجات مناطقها.') },
    { Icon: Lock, title: tr('كيف نحمي الناس؟'), text: tr('لا ننشر هويات المُبلّغين ولا مواقعهم الدقيقة، ولا نعتبر أي بلاغ غير متحقق منه دليلاً قاطعاً.') },
  ];
  return (
    <>
      <PageHero title={tr('عن بلّغ')} subtitle={tr('منصة عربية لرصد المشكلات في الأحياء ومواقع النزوح وتوثيقها ومتابعتها.')} />
      <section className="mx-auto grid max-w-6xl gap-6 px-4 py-14 sm:px-6 md:grid-cols-3">
        {values.map(({ Icon, title, text }) => (
          <article key={title} className="rounded-card border border-line bg-surface p-6">
            <Icon className="mb-4 size-8 text-brand-600 dark:text-brand-400" />
            <h2 className="text-xl font-semibold">{title}</h2>
            <p className="mt-2 leading-7 text-ink-2">{text}</p>
          </article>
        ))}
      </section>
      <Prose>
        <h2>{tr('المشكلة')}</h2>
        <p>
          {tr('تتوزع المعلومات عن المشكلات اليومية — النفايات، وتجمّع المياه، وانسداد المصارف، وتضرّر الممرات — بين الصور والمنشورات والرسائل. يصعب جمعها، وتحديد أماكنها، ومعرفة تكرارها، ومتابعة تطورها. كما أن تصنيف أعداد كبيرة من البلاغات يدوياً يستهلك وقتاً.')}
        </p>
        <h2>{tr('ما الذي نفعله؟')}</h2>
        <p>
          {tr('يتيح بلّغ إرسال بلاغ بصورة ووصف وموقع وتاريخ. يحلّل نموذج Gemini من Google الصورة والوصف معاً ليقترح فئة المشكلة ودرجة خطورتها ويلخّصها، ثم يقارن النظام البلاغ بالبلاغات السابقة لاكتشاف التكرار، ويرتّبه حسب أولوية واضحة المعايير. يراجع المختصون الاقتراح قبل اعتماده، وتظهر البلاغات الموثّقة على خريطة وفي تقارير.')}
        </p>
        <h2>{tr('ما الذي لا نفعله؟')}</h2>
        <p>
          {tr('بلّغ لا يفترض أن جهة ما ستعالج كل بلاغ تلقائياً، ولا يحل محل الجهات المختصة. دوره جمع المعلومات المتاحة وتنظيمها وتحليلها وعرضها بوضوح لمن يستطيع المساعدة.')}
        </p>
        <h2>{tr('الجانب البحثي')}</h2>
        <p>
          {tr('ندرس أثر دمج الصورة مع الوصف النصي في دقة تصنيف المشكلات، بمقارنة تحليل الصورة وحدها بتحليل الصورة مع الوصف على مجموعة اختبار معروفة الإجابات، باستخدام مقاييس Accuracy وPrecision وRecall وF1.')}
        </p>
      </Prose>
    </>
  );
}

// ───────── How it works ─────────
export function HowItWorksPage() {
  const stages = [
    { title: tr('إرسال البلاغ'), text: tr('تلتقط صورة (حتى 4 صور) وتكتب وصفاً، وتحدد الموقع من هاتفك أو على الخريطة. إن كان الاتصال ضعيفاً، يُحفظ البلاغ على جهازك ويُرسل لاحقاً.') },
    { title: tr('التصنيف التلقائي'), text: tr('يرسل الخادم الصورة والوصف إلى Gemini بتعليمات ثابتة، ويستقبل اقتراحاً منظّماً: الفئة، ودرجة الثقة، والخطورة، وملخصاً، والمخاطر الظاهرة. يُعرض عليك الاقتراح لتؤكده أو تصححه.') },
    { title: tr('اكتشاف التكرار'), text: tr('يبحث النظام عن بلاغات قريبة (150 متراً) وحديثة (14 يوماً)، ويقارن الفئة والنص والصورة. إن وُجد بلاغ مشابه يُعرض عليك لتؤكده بدل إنشاء بلاغ جديد، ويُعرض على المراجع ليقرر.') },
    { title: tr('حساب الأولوية'), text: tr('تُحسب درجة من 100 بحسب الخطورة، ونوع المشكلة، وعدد التأكيدات، وحداثة البلاغ، وحساسية الموقع (مواقع النزوح أعلى). هي تقدير مساعد يستطيع المراجع تعديله.') },
    { title: tr('المراجعة والتوثيق'), text: tr('يراجع عضو من المنظمة المسؤولة عن المنطقة البلاغ: يصحح التصنيف إن لزم، ويغيّر حالته إلى قيد المراجعة ثم موثّق، أو يرفضه أو يربطه ببلاغ أصلي مكرر.') },
    { title: tr('المتابعة والإغلاق'), text: tr('تصلك إشعارات بكل تغيير. عند انتهاء المشكلة يُغلق البلاغ مع ذكر السبب، ويبقى في السجل والتقارير.') },
  ];
  const statuses = [
    [tr('جديد'), tr('وصل البلاغ وحُلّل آلياً بانتظار المراجعة'), 'bg-sky-100 text-sky-800'],
    [tr('قيد المراجعة'), tr('يعمل عليه مراجع من المنظمة'), 'bg-amber-100 text-amber-800'],
    [tr('موثّق'), tr('تأكد المراجع من صحته وتصنيفه'), 'bg-emerald-100 text-emerald-800'],
    [tr('مغلق'), tr('انتهت متابعته'), 'bg-slate-200 text-slate-800'],
    [tr('مكرر'), tr('رُبط ببلاغ أصلي عن المشكلة نفسها'), 'bg-violet-100 text-violet-800'],
    [tr('مرفوض'), tr('غير صالح، مع ذكر السبب'), 'bg-red-100 text-red-800'],
  ];
  return (
    <>
      <PageHero title={tr('كيف يعمل بلّغ؟')} subtitle={tr('من لحظة رؤية المشكلة حتى إغلاقها: ما يحدث لبلاغك في كل خطوة.')} />
      <section className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <ol className="relative space-y-8 border-s-2 border-brand-200 ps-8 dark:border-brand-800">
          {stages.map((s, i) => (
            <li key={s.title} className="relative">
              <span className="absolute -start-[49px] flex size-8 items-center justify-center rounded-full bg-brand-600 text-sm font-bold text-white">
                {numberFormat.format(i + 1)}
              </span>
              <h2 className="text-xl font-semibold">{s.title}</h2>
              <p className="mt-2 leading-7 text-ink-2">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="bg-surface py-14">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <h2 className="mb-6 text-2xl font-bold">{tr('حالات البلاغ')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {statuses.map(([name, text, cls]) => (
              <div key={name} className="flex items-center gap-3 rounded-xl border border-line p-4">
                <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${cls}`}>{name}</span>
                <span className="text-ink-2">{text}</span>
              </div>
            ))}
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-line p-5">
              <h3 className="mb-2 flex items-center gap-2 font-semibold"><Eye className="size-5 text-brand-600" />{' '}{tr('ما يراه العامة')}</h3>
              <p className="text-ink-2">{tr('البلاغات الموثّقة فقط، بموقع تقريبي (نحو 100 متر)، دون اسم المُبلّغ، ودون صور فيها أشخاص.')}</p>
            </div>
            <div className="rounded-xl border border-line p-5">
              <h3 className="mb-2 flex items-center gap-2 font-semibold"><EyeOff className="size-5 text-brand-600" />{' '}{tr('ما لا يراه العامة')}</h3>
              <p className="text-ink-2">{tr('هويتك وبيانات تواصلك والموقع الدقيق والملاحظات الداخلية — هذه للمراجعين المخوّلين فقط.')}</p>
            </div>
          </div>
          <div className="mt-10 text-center">
            <Link to="/report" className={buttonClass('primary', 'lg')}>{t('nav.report')}</Link>
          </div>
        </div>
      </section>
    </>
  );
}

// ───────── FAQ ─────────
const faqs: [string, string][] = [
  [tr('هل التسجيل مجاني؟'), tr('نعم، إنشاء الحساب وإرسال البلاغات مجاني بالكامل.')],
  [tr('هل يظهر اسمي مع البلاغ؟'), tr('لا. لا يظهر اسمك ولا بيانات تواصلك للعامة. يراها فقط المراجعون المخوّلون في المنظمة المسؤولة عن المنطقة عند الحاجة للتحقق.')],
  [tr('هل سيُحَل كل بلاغ أرسله؟'), tr('بلّغ ينظّم المعلومات ويعرضها للمنظمات المشاركة، لكنه لا يضمن أن جهة ما ستعالج كل مشكلة. كلما كان البلاغ أوضح وأكثر تأكيداً، زادت فرص الاهتمام به.')],
  [tr('ما دور الذكاء الاصطناعي؟'), tr('يقترح فئة المشكلة ودرجة خطورتها ويلخّص البلاغ، اعتماداً على الصورة والوصف. الاقتراح لا يُعتمد إلا بعد مراجعة بشرية، ويمكنك تصحيحه عند الإرسال.')],
  [tr('ماذا لو كان الإنترنت ضعيفاً؟'), tr('يمكنك حفظ البلاغ على جهازك، وسيُرسل تلقائياً عند عودة الاتصال. أما التحليل بالذكاء الاصطناعي فيحدث بعد وصول البلاغ إلى الخادم.')],
  [tr('أرى بلاغاً عن المشكلة نفسها، هل أرسل بلاغاً جديداً؟'), tr('الأفضل أن تؤكد البلاغ الموجود بزر "أرى المشكلة نفسها". هذا يرفع أولويته دون تكرار. وإن أرسلت بلاغاً جديداً سيقترح النظام ربطه بالموجود.')],
  [tr('ما الصور المناسبة؟'), tr('صورة واضحة للمشكلة نفسها، يفضَّل دون وجوه أشخاص. لا ترسل صوراً فيها بيانات شخصية أو أطفال بشكل واضح.')],
  [tr('كيف تنضم منظمتنا؟'), tr('راسلنا من صفحة "تواصل معنا" باسم المنظمة ونوعها والمناطق التي تعمل فيها، وسنضيفها ونعطي أعضاءها صلاحيات المراجعة.')],
  [tr('هل يمكنني حذف حسابي؟'), tr('نعم، من صفحة الملف الشخصي. تبقى البلاغات الموثّقة في السجل دون أي ربط بهويتك.')],
];

export function FaqPage() {
  return (
    <>
      <PageHero title={t('nav.faq')} subtitle={tr('إجابات عن أكثر ما يسألنا عنه الناس والمنظمات.')} />
      <section className="mx-auto max-w-3xl space-y-3 px-4 py-14 sm:px-6">
        {faqs.map(([q, a]) => (
          <details key={q} className="group rounded-xl border border-line bg-surface p-5 open:shadow-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
              {q}
              <ChevronDown className="size-5 shrink-0 text-muted transition group-open:rotate-180" />
            </summary>
            <p className="mt-3 leading-7 text-ink-2">{a}</p>
          </details>
        ))}
        <p className="pt-6 text-center text-ink-2">
          {tr('لم تجد إجابتك؟')}{' '}<Link to="/contact" className="font-semibold text-brand-700 dark:text-brand-300">{tr('تواصل معنا')}</Link>
        </p>
      </section>
    </>
  );
}

// ───────── Privacy ─────────
export function PrivacyPage() {
  return (
    <>
      <PageHero title={tr('سياسة الخصوصية')} subtitle={tr('ما نجمعه، وما نعرضه، وكيف نحمي الناس والأماكن.')} />
      <Prose>
        <h2>{tr('البيانات التي نجمعها')}</h2>
        <ul>
          <li>{tr('بيانات الحساب: الاسم، والبريد الإلكتروني، ورقم الهاتف إن أضفته.')}</li>
          <li>{tr('محتوى البلاغ: الصور، والوصف، والموقع الجغرافي، وتاريخ المشكلة.')}</li>
          <li>{tr('بيانات تقنية محدودة لحماية المنصة، مثل عنوان IP في سجل العمليات الإدارية.')}</li>
        </ul>
        <h2>{tr('ما يُعرض للعامة')}</h2>
        <p>
          {tr('البلاغات الموثّقة فقط: الفئة، والملخص، والحالة، وموقع تقريبي مقرّب إلى نحو 100 متر. لا نعرض اسم المُبلّغ ولا بيانات تواصله ولا موقعه الدقيق، ولا الصور التي يظهر فيها أشخاص.')}
        </p>
        <h2>{tr('الصور والمواقع')}</h2>
        <p>
          {tr('نزيل بيانات EXIF من كل صورة عند رفعها، بما فيها إحداثيات الكاميرا. مواقع النزوح حساسة، لذلك لا تُعرض مواقع البلاغات الدقيقة إلا للمراجعين المخوّلين في المنظمة المسؤولة عن المنطقة.')}
        </p>
        <h2>{tr('الذكاء الاصطناعي')}</h2>
        <p>
          {tr('تُرسل صورة البلاغ ووصفه إلى خدمة Gemini من Google لتحليلها. لا نرسل اسمك ولا بريدك ولا الموقع الدقيق مع الطلب. نتائج التحليل اقتراحات تُراجَع قبل اعتمادها.')}
        </p>
        <h2>{tr('حقوقك')}</h2>
        <ul>
          <li>{tr('تعديل بياناتك في أي وقت من الملف الشخصي.')}</li>
          <li>{tr('حذف حسابك؛ تبقى البلاغات الموثّقة دون ربط بهويتك.')}</li>
          <li>{tr('طلب نسخة من بياناتك أو الاستفسار عنها عبر صفحة تواصل معنا.')}</li>
        </ul>
      </Prose>
    </>
  );
}

// ───────── Terms ─────────
export function TermsPage() {
  return (
    <>
      <PageHero title={tr('شروط الاستخدام')} subtitle={tr('قواعد بسيطة تحافظ على فائدة المنصة وسلامة الجميع.')} />
      <Prose>
        <h2>{tr('الاستخدام المقبول')}</h2>
        <ul>
          <li>{tr('أرسل بلاغات صادقة عن مشكلات رأيتها فعلاً، وبوصف واضح.')}</li>
          <li>{tr('لا ترسل صوراً تنتهك خصوصية الآخرين أو فيها محتوى مسيء.')}</li>
          <li>{tr('لا تستخدم المنصة للإساءة أو التحريض أو نشر معلومات مضللة.')}</li>
        </ul>
        <h2>{tr('طبيعة المعلومات')}</h2>
        <p>
          {tr('البلاغات يرسلها المستخدمون، ونتائج الذكاء الاصطناعي تقديرات مساعدة. لا تُعتبر البلاغات غير المتحقق منها دليلاً قاطعاً على وجود مشكلة حالية، ولا تضمن المنصة معالجة أي بلاغ.')}
        </p>
        <h2>{tr('المحتوى والمراجعة')}</h2>
        <p>
          {tr('يحق لمراجعي المنظمات ومديري المنصة رفض أي بلاغ مخالف أو ربطه ببلاغ مكرر، وإيقاف الحسابات التي تسيء الاستخدام.')}
        </p>
        <h2>{tr('التعديلات')}</h2>
        <p>{tr('قد نحدّث هذه الشروط عند تطوير المنصة، وسننشر أي تغيير مهم على هذه الصفحة.')}</p>
      </Prose>
    </>
  );
}
