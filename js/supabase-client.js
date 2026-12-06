(function () {
  const cfg = window.PHARMAG_CONFIG || {};
  const isConfigured =
    Boolean(cfg.SUPABASE_URL) &&
    Boolean(cfg.SUPABASE_ANON_KEY) &&
    !cfg.SUPABASE_URL.includes('YOUR_PROJECT_ID') &&
    !cfg.SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY');

  let client = null;
  if (isConfigured && window.supabase && typeof window.supabase.createClient === 'function') {
    client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  }

  // Fallback sample issue shown before Supabase is configured or when DB has no issues yet
  const SAMPLE_ISSUE = {
    id: 'issue-9-sample',
    issue_number: '9',
    title: 'الإصدار التاسع — آفاق الصيدلة الحديثة',
    subtitle: 'نسخة استعراضية جاهزة للتجربة ككتاب حقيقي',
    description:
      'يتناول هذا الإصدار أحدث مستجدات المجال الصحي والصيدلاني، والذكاء الاصطناعي في تطوير الدواء، وتغطية خاصة لأنشطة نادي الصيدلة الطلابي بجامعة أم القرى مع مقالات علمية وتوعوية مميزة.',
    publish_date: '2025-09-28',
    category: 'الإصدار السنوي',
    type: 'images',
    pdf_url: null,
    cover_url: './sample-issue/page-01.svg',
    pages: [
      './sample-issue/page-01.svg',
      './sample-issue/page-02.svg',
      './sample-issue/page-03.svg',
      './sample-issue/page-04.svg',
      './sample-issue/page-05.svg',
      './sample-issue/page-06.svg',
      './sample-issue/page-07.svg',
      './sample-issue/page-08.svg',
    ],
    page_count: 8,
    direction: 'rtl',
    featured: true,
    published: true,
    allow_download: false,
    views: 1240,
    is_sample: true,
  };

  const DEFAULT_SETTINGS = {
    site_name: 'PHARMagazine',
    arabic_title: 'مجلة نادي الصيدلة الطلابي',
    university: 'جامعة أم القرى • كلية الصيدلة',
    bio: 'مجلة نادي الصيدلة الطلابي بجامعة أم القرى. هُنا نطرح آخر أخبار المجال الصحي مع مواضيع شيقة ومتنوعة لأجلكم ✨',
    location: 'جامعة أم القرى - مكة المكرمة',
    email: 'pharmagazine1@gmail.com',
    x_handle: '@pharmagazine1',
    x_url: 'https://x.com/pharmagazine1',
    announcement: 'ترقبوا الإصدار العاشر قريباً ✨ #PHARMagazine10',
    announcement_active: true,
  };

  window.PharmagDB = {
    client,
    isConfigured: Boolean(client),
    bucket: cfg.STORAGE_BUCKET || 'pharmag-files',
    SAMPLE_ISSUE,
    DEFAULT_SETTINGS,
  };
})();
