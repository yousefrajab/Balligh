/** Arabic UI text. Keys are also used by the API for errors (e.g. "auth.invalidCredentials"). */
export const ar = {
  app: {
    name: 'بلّغ',
    tagline: 'منصة لرصد المشكلات في الأحياء ومواقع النزوح وتوثيقها',
  },
  nav: {
    home: 'الرئيسية', about: 'عن المنصة', how: 'كيف تعمل؟', organizations: 'المنظمات', faq: 'الأسئلة الشائعة',
    contact: 'تواصل معنا', privacy: 'الخصوصية', terms: 'شروط الاستخدام', login: 'تسجيل الدخول', register: 'إنشاء حساب',
    report: 'بلّغ عن مشكلة', dashboard: 'لوحتي', profile: 'الملف الشخصي', logout: 'تسجيل الخروج', menu: 'القائمة',
    theme: 'تبديل الوضع الليلي', skip: 'تخطّ إلى المحتوى', map: 'الخريطة', stats: 'الإحصائيات', newReport: 'بلاغ جديد', myReports: 'بلاغاتي',
  },
  roles: { USER: 'مُبلّغ', ADMIN: 'مدير النظام', REVIEWER: 'مراجع', ORG_ADMIN: 'مدير منظمة' },
  orgTypes: { MUNICIPALITY: 'بلدية', NGO: 'جمعية / منظمة أهلية', CAMP_COMMITTEE: 'لجنة مخيم', OTHER: 'أخرى' },
  areaTypes: { NEIGHBORHOOD: 'حي', CAMP: 'مخيم', DISPLACEMENT_SITE: 'موقع نزوح' },
  common: {
    loading: 'جارٍ التحميل…', save: 'حفظ', saving: 'جارٍ الحفظ…', send: 'إرسال', sending: 'جارٍ الإرسال…', cancel: 'إلغاء',
    back: 'رجوع', retry: 'إعادة المحاولة', soon: 'قريباً', optional: 'اختياري', learnMore: 'اعرف المزيد', yes: 'نعم', no: 'لا',
    close: 'إغلاق', edit: 'تعديل', delete: 'حذف', add: 'إضافة', create: 'إنشاء', active: 'نشط', suspended: 'موقوف',
    showPassword: 'إظهار كلمة المرور', hidePassword: 'إخفاء كلمة المرور', or: 'أو', home: 'العودة للرئيسية',
  },
  auth: {
    loginTitle: 'مرحباً بعودتك', loginSubtitle: 'سجّل الدخول لمتابعة بلاغاتك.', email: 'البريد الإلكتروني', password: 'كلمة المرور',
    remember: 'تذكّرني', forgot: 'نسيت كلمة المرور؟', submitLogin: 'تسجيل الدخول', noAccount: 'ليس لديك حساب؟',
    registerTitle: 'أنشئ حسابك', registerSubtitle: 'حساب واحد لإرسال البلاغات ومتابعتها.', name: 'الاسم الكامل', phone: 'رقم الهاتف',
    passwordHint: '8 أحرف على الأقل، فيها حرف ورقم.', submitRegister: 'إنشاء الحساب', haveAccount: 'لديك حساب؟',
    agree: 'بإنشائك الحساب فإنك توافق على', and: 'و',
    forgotTitle: 'نسيت كلمة المرور؟', forgotSubtitle: 'أدخل بريدك وسنرسل لك رابطاً لتعيين كلمة مرور جديدة.', sendLink: 'أرسل الرابط',
    forgotSent: 'إن كان البريد مسجّلاً لدينا فستصلك رسالة خلال دقائق. تحقق من صندوق الوارد والبريد غير المرغوب.',
    resetTitle: 'كلمة مرور جديدة', resetSubtitle: 'اختر كلمة مرور جديدة لحسابك.', newPassword: 'كلمة المرور الجديدة',
    submitReset: 'حفظ كلمة المرور', resetDone: 'تم تغيير كلمة المرور. يمكنك تسجيل الدخول الآن.',
    verifyTitle: 'تأكيد البريد الإلكتروني', verifying: 'جارٍ تأكيد بريدك…', verified: 'تم تأكيد بريدك الإلكتروني. شكراً لك!',
    verifyBanner: 'لم تؤكد بريدك الإلكتروني بعد.', resend: 'أعد إرسال رابط التأكيد', resent: 'أرسلنا رابطاً جديداً إلى بريدك.',
    backToLogin: 'العودة لتسجيل الدخول', missingToken: 'الرابط غير مكتمل. افتح الرابط من رسالة البريد مباشرة.',
    devAccounts: 'حسابات التجربة',
    // Error codes returned by the API
    invalidCredentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    emailTaken: 'هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.',
    suspended: 'هذا الحساب موقوف. تواصل مع إدارة المنصة.',
    invalidToken: 'الرابط غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.',
    wrongCurrentPassword: 'كلمة المرور الحالية غير صحيحة.',
  },
  status: { NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر' },
  severity: { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', CRITICAL: 'حرجة' },
  priority: { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' },
  reports: {
    // API error codes
    imageRequired: 'أضف صورة واحدة على الأقل للمشكلة.', invalidImage: 'الملف ليس صورة صالحة (JPG أو PNG أو WEBP أو HEIC).',
    imageTooLarge: 'حجم الصورة أكبر من 8 ميغابايت.', tooManyImages: 'يمكنك إضافة 4 صور كحد أقصى.',
    tooManyReports: 'أرسلت بلاغات كثيرة خلال ساعة. حاول لاحقاً.', unknownCategory: 'الفئة غير موجودة.',
    notFound: 'البلاغ غير موجود أو ليست لديك صلاحية لعرضه.', alreadyReviewed: 'لا يمكن التعديل بعد بدء مراجعة البلاغ.',
    cannotConfirmOwn: 'لا يمكنك تأكيد بلاغك بنفسك.', analysisRunning: 'التحليل جارٍ بالفعل.',
  },
  review: {
    // API error codes
    invalidTransition: 'لا يمكن نقل البلاغ إلى هذه الحالة من حالته الحالية.',
    reasonRequired: 'اكتب سبباً لهذا الإجراء، فهو يظهر لصاحب البلاغ.',
    // Actions by target status
    action: {
      UNDER_REVIEW: 'بدء المراجعة', VERIFIED: 'توثيق ونشر', REJECTED: 'رفض', CLOSED: 'إغلاق (تمت المعالجة)', NEW: 'إعادة إلى جديد',
    },
    actionHint: {
      UNDER_REVIEW: 'يعرف صاحب البلاغ أن بلاغه قيد المراجعة.',
      VERIFIED: 'يُنشر البلاغ على الخريطة العامة بموقع تقريبي ودون اسم صاحبه.',
      REJECTED: 'يُخفى البلاغ عن العامة، ويصل السبب إلى صاحبه.',
      CLOSED: 'تمت معالجة المشكلة. يبقى البلاغ ظاهراً كمشكلة محلولة.',
      NEW: 'يعود البلاغ إلى قائمة الانتظار.',
    },
  },
  org: {
    alreadyMember: 'هذا الشخص عضو في المنظمة بالفعل.', userSuspended: 'هذا الحساب موقوف من إدارة النظام.',
    notYourself: 'لا يمكنك تغيير صلاحياتك أنت. اطلب ذلك من مدير آخر.', lastAdmin: 'يجب أن يبقى للمنظمة مدير نشط واحد على الأقل.',
  },
  invitations: {
    invalid: 'رابط الدعوة غير صالح أو أُلغي.', used: 'استُخدمت هذه الدعوة من قبل.', expired: 'انتهت صلاحية الدعوة. اطلب دعوة جديدة.',
    wrongAccount: 'هذه الدعوة لبريد آخر. سجّل الدخول بالحساب الذي وصلته الدعوة.',
  },
  areas: {
    selfIntersecting: 'حدود المنطقة تتقاطع مع نفسها. ارسمها بترتيب النقاط حول المحيط.',
    badSize: 'مساحة المنطقة غير منطقية (صغيرة جداً أو كبيرة جداً).',
  },
  admin: {
    notYourself: 'لا يمكنك تغيير حسابك أنت من هنا.', lastAdmin: 'لا بد من مدير نظام نشط واحد على الأقل.',
    codeTaken: 'هذا الرمز مستخدم لفئة أخرى.', otherRequired: 'فئة «أخرى» مطلوبة دائماً ولا يمكن إيقافها.',
  },
  audit: {
    'report.status': 'تغيير حالة بلاغ', 'report.edit': 'تعديل تصنيف/أولوية بلاغ', 'duplicate.merge': 'دمج بلاغ مكرر', 'duplicate.reject': 'حسم «ليسا مكررين»',
    'member.add': 'إضافة عضو', 'member.invite': 'دعوة عضو', 'member.inviteRevoke': 'إلغاء دعوة', 'member.join': 'قبول دعوة', 'member.update': 'تعديل عضو', 'member.remove': 'إزالة عضو',
    'area.create': 'إنشاء منطقة', 'area.update': 'تعديل منطقة', 'area.delete': 'حذف منطقة',
    'organization.create': 'إنشاء منظمة', 'organization.update': 'تعديل منظمة', 'organization.suspend': 'إيقاف منظمة', 'organization.activate': 'تفعيل منظمة',
    'export.csv': 'تصدير CSV', 'experiment.create': 'إنشاء تجربة', 'experiment.import': 'استيراد عينات', 'experiment.run': 'تشغيل تجربة',
    'experiment.delete': 'حذف تجربة', 'report.aiDraft': 'مسودة آلية لبلاغ', 'chat.aiSuggest': 'رد مقترح آلياً', 'user.update': 'تعديل مستخدم', 'category.create': 'إضافة فئة', 'category.update': 'تعديل فئة', 'settings.update': 'تعديل الإعدادات',
    'auth.login': 'تسجيل دخول', 'auth.register': 'إنشاء حساب', 'auth.passwordReset': 'استعادة كلمة المرور', 'auth.passwordChanged': 'تغيير كلمة المرور',
  },
  experiments: {
    noSamples: 'أضف عينات قبل التشغيل.', running: 'التجربة قيد التشغيل بالفعل.',
    locked: 'لا يمكن تعديل الإعدادات أو العينات بعد بدء التشغيل؛ النتائج تعتمد عليها. أنشئ تجربة جديدة.',
  },
  duplicates: {
    alreadyDecided: 'حُسم هذا الزوج من قبل.', originalClosed: 'البلاغ الأصلي مغلق أو مرفوض، لا يمكن الدمج فيه.',
    alreadyDuplicate: 'هذا البلاغ مُعلَّم كمكرر بالفعل.',
  },
  notifications: {
    chatMessage: 'رسالة جديدة من {team} بخصوص بلاغك {reference}.',
    orgAdded: 'أُضفت إلى «{organization}» بدور {role}. ستجد أدوات المراجعة في القائمة الجانبية.',
    statusChanged: 'تغيّرت حالة بلاغك {reference} إلى «{to}».',
    categoryChanged: 'صحّح مراجع تصنيف بلاغك {reference} إلى «{category}».',
    confirmed: 'أكّد شخص آخر بلاغك {reference}. عدد التأكيدات الآن {count}.',
    analysisDone: 'اكتمل التصنيف التلقائي لبلاغك {reference}.',
    markedDuplicate: 'تبيّن أن بلاغك {reference} يخص المشكلة نفسها في البلاغ {original}، فأُضيف إليه كتأكيد. شكراً لك.',
    analysisDoneWithCategory: 'اكتمل التصنيف التلقائي لبلاغك {reference}: يبدو أنه «{category}».',
  },
  profile: {
    title: 'الملف الشخصي', subtitle: 'بياناتك وكلمة المرور.', details: 'البيانات الشخصية', saved: 'تم حفظ التغييرات.',
    passwordTitle: 'تغيير كلمة المرور', currentPassword: 'كلمة المرور الحالية', changePassword: 'تغيير كلمة المرور',
    passwordChanged: 'تم تغيير كلمة المرور.', memberships: 'عضوياتي في المنظمات', noMemberships: 'لست عضواً في أي منظمة.',
  },
  dashboard: {
    hello: 'مرحباً، {name}', citizenSubtitle: 'من هنا ترسل البلاغات وتتابع حالتها.',
    reviewerSubtitle: 'البلاغات التي تنتظر مراجعتك في مناطق منظمتك.', adminSubtitle: 'نظرة عامة على المنصة.',
    nextStep: 'المرحلة القادمة', nextStepText: 'إرسال البلاغات بالصور والموقع وتحليلها بالذكاء الاصطناعي قيد البناء الآن.',
  },
  contact: {
    title: 'تواصل معنا', subtitle: 'سؤال، اقتراح، أو رغبة منظمتك بالانضمام؟ اكتب لنا.', name: 'الاسم', email: 'البريد الإلكتروني',
    subject: 'الموضوع', body: 'الرسالة', sent: 'وصلت رسالتك، شكراً لك. سنرد عليك في أقرب وقت.',
  },
  validation: {
    required: 'هذا الحقل مطلوب.', email: 'أدخل بريداً إلكترونياً صحيحاً.', nameMin: 'الاسم قصير جداً.', nameMax: 'الاسم طويل جداً.',
    passwordMin: 'كلمة المرور 8 أحرف على الأقل.', passwordMax: 'كلمة المرور طويلة جداً.', passwordLetter: 'يجب أن تحتوي كلمة المرور على حرف.',
    passwordDigit: 'يجب أن تحتوي كلمة المرور على رقم.', messageMin: 'الرسالة قصيرة جداً.', descriptionMin: 'اكتب وصفاً أوضح (10 أحرف على الأقل).',
    descriptionMax: 'الوصف طويل جداً.', messageMax: 'الرسالة طويلة جداً.', url: 'أدخل رابطاً صحيحاً يبدأ بـ https://', code: 'الرمز بأحرف إنجليزية كبيرة وأرقام و _ فقط.',
    icon: 'اسم أيقونة غير صالح.', color: 'اختر لوناً صحيحاً.', polygonPoints: 'ارسم ثلاث نقاط على الأقل.', polygonClosed: 'يجب إغلاق حدود المنطقة.',
    weightsZero: 'يجب أن يكون أحد الأوزان أكبر من صفر.', dateOrder: 'تاريخ البداية بعد تاريخ النهاية.', futureDate: 'لا يمكن أن يكون التاريخ في المستقبل.',
  },
  errors: {
    network: 'تعذّر الاتصال بالخادم. تحقق من الإنترنت وحاول مجدداً.', server: 'حدث خطأ غير متوقع. حاول مرة أخرى.',
    validation: 'راجع الحقول المحددة.', unauthorized: 'سجّل الدخول للمتابعة.', forbidden: 'ليست لديك صلاحية لهذا الإجراء.',
    notFound: 'لم نجد ما تبحث عنه.', routeNotFound: 'لم نجد ما تبحث عنه.', conflict: 'تعارض في البيانات.', badRequest: 'طلب غير صالح.',
    tooManyRequests: 'محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.',
    pageNotFound: 'الصفحة غير موجودة', pageNotFoundText: 'ربما تغيّر الرابط أو حُذفت الصفحة.',
  },
} as const;
