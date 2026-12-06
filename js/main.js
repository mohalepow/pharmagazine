(function () {
  const { client, isConfigured, SAMPLE_ISSUE, DEFAULT_SETTINGS } = window.PharmagDB;
  let allIssues = [];
  let activeCategory = 'all';

  // Theme management
  const root = document.documentElement;
  const themeToggle = document.getElementById('themeToggle');
  const sunIcon = document.getElementById('sunIcon');
  const moonIcon = document.getElementById('moonIcon');

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    localStorage.setItem('pharmag_theme', theme);
    sunIcon.style.display = theme === 'dark' ? 'block' : 'none';
    moonIcon.style.display = theme === 'dark' ? 'none' : 'block';
  }

  applyTheme(localStorage.getItem('pharmag_theme') || 'light');
  themeToggle.addEventListener('click', () => {
    applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  // Mobile Drawer
  const mobileDrawer = document.getElementById('mobileDrawer');
  const setDrawer = (open) => {
    mobileDrawer.classList.toggle('open', open);
    mobileDrawer.setAttribute('aria-hidden', String(!open));
    document.body.style.overflow = open ? 'hidden' : '';
  };

  document.getElementById('mobileMenuBtn').addEventListener('click', () => setDrawer(true));
  document.getElementById('closeDrawerBtn').addEventListener('click', () => setDrawer(false));
  document.getElementById('drawerBackdrop').addEventListener('click', () => setDrawer(false));
  document.querySelectorAll('.drawer-link').forEach((l) => l.addEventListener('click', () => setDrawer(false)));

  const yearEl = document.getElementById('currentYear');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNumber(n) {
    const num = Number(n) || 0;
    if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(num);
  }

  function formatDate(dateStr) {
    if (!dateStr) return '';
    try {
      return new Date(dateStr).toLocaleDateString('ar-SA', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return dateStr;
    }
  }

  function applySettingsToDOM(s) {
    if (s.announcement_active && s.announcement) {
      document.getElementById('announcementText').textContent = s.announcement;
      document.getElementById('announcementBar').classList.remove('hidden');
    }
    if (s.university) {
      document.getElementById('heroUniversity').textContent = `${s.university} • ${s.arabic_title || 'نادي الصيدلة الطلابي'}`;
    }
    if (s.bio) {
      document.getElementById('heroBio').textContent = s.bio;
      document.getElementById('aboutBioText').textContent = s.bio;
    }
    if (s.x_url) {
      document.getElementById('heroXLink').href = s.x_url;
      document.getElementById('contactXLink').href = s.x_url;
    }
    if (s.x_handle) {
      document.getElementById('heroXLink').textContent = s.x_handle;
      document.getElementById('contactXHandle').textContent = s.x_handle;
    }
    if (s.email) {
      document.getElementById('contactEmailLink').href = `mailto:${s.email}`;
      document.getElementById('contactEmailText').textContent = s.email;
    }
    if (s.location) {
      document.getElementById('contactLocation').textContent = s.location;
    }
  }

  async function loadSettings() {
    applySettingsToDOM(DEFAULT_SETTINGS);
    if (!isConfigured) return;
    try {
      const { data, error } = await client.from('pharmag_settings').select('*').eq('id', 1).maybeSingle();
      if (!error && data) applySettingsToDOM(data);
    } catch (err) {
      console.error('Settings error:', err);
    }
  }

  function renderCategories() {
    const container = document.getElementById('categoryPills');
    const categories = ['all', ...new Set(allIssues.map((i) => i.category).filter(Boolean))];
    container.innerHTML = categories
      .map(
        (cat) => `
      <button class="pill-btn ${cat === activeCategory ? 'active' : ''}" data-category="${escapeHtml(cat)}">
        ${cat === 'all' ? 'الكل' : escapeHtml(cat)}
      </button>
    `
      )
      .join('');

    container.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.category;
        renderCategories();
        renderIssues();
      });
    });
  }

  function renderIssues() {
    const grid = document.getElementById('issuesGrid');
    const q = (document.getElementById('searchInput').value || '').trim().toLowerCase();

    const filtered = allIssues.filter((issue) => {
      const matchCat = activeCategory === 'all' || issue.category === activeCategory;
      const haystack = `${issue.title} ${issue.subtitle} ${issue.description} ${issue.issue_number} ${issue.category}`.toLowerCase();
      return matchCat && (!q || haystack.includes(q));
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3 style="margin-bottom:0.4rem;">لا توجد إصدارات مطابقة</h3>
          <p>جرّب البحث بكلمة أخرى أو أضف إصداراً جديداً من لوحة التحكم.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered
      .map((issue) => {
        const readerUrl = `./reader.html?id=${encodeURIComponent(issue.id)}`;
        const pagesText = issue.page_count ? `${issue.page_count} صفحة` : issue.type === 'pdf' ? 'ملف PDF تفاعلي' : '';
        return `
        <article class="issue-card">
          <a href="${readerUrl}" class="issue-cover-wrap">
            <img src="${escapeHtml(issue.cover_url || './assets/logo.jpg')}" alt="${escapeHtml(issue.title)}" loading="lazy" />
            <div class="issue-badges">
              <span class="badge badge-navy">العدد ${escapeHtml(issue.issue_number || '-')}</span>
              ${issue.featured ? '<span class="badge badge-featured">⭐ الإصدار المميز</span>' : ''}
            </div>
            <div class="issue-overlay-cta">
              <span class="btn btn-accent" style="padding:0.55rem 1.15rem;font-size:0.88rem;">
                📖 تصفح ككتاب حقيقي
              </span>
            </div>
          </a>
          <div class="issue-body">
            <div class="issue-meta">
              <span>${escapeHtml(issue.category || 'إصدار دوري')}</span>
              <span>${formatDate(issue.publish_date)}</span>
            </div>
            <h3 class="issue-title">
              <a href="${readerUrl}">${escapeHtml(issue.title)}</a>
            </h3>
            <p class="issue-desc">${escapeHtml(issue.description || issue.subtitle || 'تصفح هذا الإصدار التفاعلي من مجلة نادي الصيدلة الطلابي بجامعة أم القرى.')}</p>
            <div class="issue-footer">
              <div class="issue-views">
                <span>👁️ ${formatNumber(issue.views)}</span>
                ${pagesText ? `<span>• ${escapeHtml(pagesText)}</span>` : ''}
              </div>
              <a href="${readerUrl}" class="btn btn-primary" style="padding:0.48rem 1rem;font-size:0.85rem;">
                اقرأ الآن
              </a>
            </div>
          </div>
        </article>
      `;
      })
      .join('');
  }

  async function loadIssues() {
    try {
      if (isConfigured) {
        const { data, error } = await client
          .from('pharmag_issues')
          .select('*')
          .eq('published', true)
          .order('featured', { ascending: false })
          .order('publish_date', { ascending: false })
          .order('created_at', { ascending: false });

        if (!error && data && data.length > 0) {
          allIssues = data;
        } else {
          allIssues = [SAMPLE_ISSUE];
        }
      } else {
        allIssues = [SAMPLE_ISSUE];
      }

      const totalViews = allIssues.reduce((sum, i) => sum + (i.views || 0), 0);
      document.getElementById('statIssues').textContent = String(allIssues.length);
      document.getElementById('statViews').textContent = formatNumber(totalViews);

      const featured = allIssues.find((i) => i.featured) || allIssues[0];
      if (featured) {
        const readerUrl = `./reader.html?id=${encodeURIComponent(featured.id)}`;
        document.getElementById('featuredReadBtn').href = readerUrl;
        document.getElementById('featuredCoverImg').src = featured.cover_url || './assets/logo.jpg';
        document.getElementById('featuredBookTitle').textContent = featured.title;

        const bookCard = document.getElementById('featuredBookCard');
        const go = () => {
          window.location.href = readerUrl;
        };
        bookCard.onclick = go;
        bookCard.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            go();
          }
        };
      }

      renderCategories();
      renderIssues();
    } catch (err) {
      console.error('Issues load error:', err);
      allIssues = [SAMPLE_ISSUE];
      renderCategories();
      renderIssues();
    }
  }

  document.getElementById('searchInput').addEventListener('input', renderIssues);

  // Contact Form -> Supabase messages table
  const contactForm = document.getElementById('contactForm');
  const formStatus = document.getElementById('formStatus');
  const sendMsgBtn = document.getElementById('sendMsgBtn');

  contactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formStatus.textContent = '';
    formStatus.className = 'form-status';

    if (!isConfigured) {
      formStatus.textContent = 'يرجى ربط Supabase أولاً في js/config.js لتفعيل استقبال الرسائل.';
      formStatus.classList.add('error');
      return;
    }

    sendMsgBtn.disabled = true;
    sendMsgBtn.textContent = 'جاري الإرسال...';

    try {
      const { error } = await client.from('pharmag_messages').insert({
        name: document.getElementById('msgName').value.trim(),
        email: document.getElementById('msgEmail').value.trim(),
        type: document.getElementById('msgType').value,
        message: document.getElementById('msgContent').value.trim(),
      });
      if (error) throw error;
      formStatus.textContent = 'تم إرسال رسالتك بنجاح! شكراً لتواصلك مع PHARMagazine ✨';
      formStatus.classList.add('success');
      contactForm.reset();
    } catch (err) {
      formStatus.textContent = err.message || 'حدث خطأ أثناء الإرسال.';
      formStatus.classList.add('error');
    } finally {
      sendMsgBtn.disabled = false;
      sendMsgBtn.textContent = 'إرسال الرسالة';
    }
  });

  loadSettings();
  loadIssues();
})();
