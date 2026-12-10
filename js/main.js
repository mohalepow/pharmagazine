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
      return new Date(dateStr).toLocaleDateString('ar-SA', { year: 'numeric', month: 'long' });
    } catch {
      return dateStr;
    }
  }

  function applySettingsToDOM(s) {
    const ann = document.getElementById('announcementText');
    if (ann && s.announcement_active && s.announcement) {
      ann.textContent = s.announcement;
      ann.classList.remove('hidden');
    }
    if (s.university) {
      document.getElementById('heroUniversity').textContent = `${s.university} • مكة المكرمة`;
    }
    if (s.bio) {
      document.getElementById('heroBio').textContent = s.bio;
      document.getElementById('aboutBioText').textContent = s.bio;
    }
    if (s.x_url) {
      const topX = document.getElementById('topXLink');
      if (topX) topX.href = s.x_url;
      document.getElementById('contactXLink').href = s.x_url;
    }
    if (s.x_handle) {
      const topX = document.getElementById('topXLink');
      if (topX) topX.textContent = s.x_handle;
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

  let activeTweetsFeedUrl = '';

  async function loadSettings() {
    applySettingsToDOM(DEFAULT_SETTINGS);
    if (!isConfigured) return;
    try {
      const { data, error } = await client.from('pharmag_settings').select('*').eq('id', 1).maybeSingle();
      if (!error && data) {
        applySettingsToDOM(data);
        activeTweetsFeedUrl = (data.tweets_feed_url || '').trim();
      }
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
          <h3 style="margin-bottom:0.35rem;color:var(--ink-strong);">لا توجد أعداد مطابقة</h3>
          <p>جرّب البحث بكلمة أخرى أو تصفح جميع الأعداد.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered
      .map((issue) => {
        const readerUrl = `./reader.html?id=${encodeURIComponent(issue.id)}`;
        const pagesText = issue.page_count ? `${issue.page_count} صفحة` : '';
        return `
        <article class="issue-card">
          <a href="${readerUrl}" class="issue-cover-wrap">
            <img src="${escapeHtml(issue.cover_url || './assets/logo.jpg')}" alt="${escapeHtml(issue.title)}" loading="lazy" />
            <div class="book-spine-crease"></div>
          </a>
          <div class="issue-body">
            <div class="issue-meta">
              <span class="issue-num-tag">العدد ${escapeHtml(issue.issue_number || '-')}</span>
              <span>${formatDate(issue.publish_date)}</span>
            </div>
            <h3 class="issue-title">
              <a href="${readerUrl}">${escapeHtml(issue.title)}</a>
            </h3>
            <p class="issue-desc">${escapeHtml(issue.description || issue.subtitle || 'إصدار من مجلة نادي الصيدلة الطلابي بجامعة أم القرى.')}</p>
            <div class="issue-footer">
              <span class="issue-views">
                ${formatNumber(issue.views)} قراءة${pagesText ? ` • ${escapeHtml(pagesText)}` : ''}
              </span>
              <a href="${readerUrl}" class="read-link">تصفح العدد ←</a>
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

        allIssues = !error && data && data.length > 0 ? data : [SAMPLE_ISSUE];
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

        const go = () => {
          window.location.href = readerUrl;
        };
        const bookCard = document.getElementById('featuredBookCard');
        const hintBtn = document.getElementById('featuredOpenHint');
        bookCard.onclick = go;
        if (hintBtn) hintBtn.onclick = go;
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

  // Contact Form -> Supabase pharmag_messages table
  const contactForm = document.getElementById('contactForm');
  const formStatus = document.getElementById('formStatus');
  const sendMsgBtn = document.getElementById('sendMsgBtn');

  contactForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formStatus.textContent = '';
    formStatus.className = 'form-status';

    if (!isConfigured) {
      formStatus.textContent = 'يرجى ربط Supabase في js/config.js لتفعيل استقبال الرسائل.';
      formStatus.classList.add('error');
      return;
    }

    sendMsgBtn.disabled = true;
    sendMsgBtn.textContent = 'جاري الإرسال...';

    try {
      const name = document.getElementById('msgName').value.trim();
      const phone = (document.getElementById('msgPhone')?.value || '').trim();
      const email = document.getElementById('msgEmail').value.trim();
      const type = document.getElementById('msgType').value;
      const message = document.getElementById('msgContent').value.trim();

      let { error } = await client.from('pharmag_messages').insert({
        name,
        phone,
        email,
        type,
        message,
      });

      // Fallback if the phone column hasn't been added to Supabase yet
      if (error && /phone|column/i.test(error.message || '')) {
        const fallbackMsg = phone ? `رقم الجوال: ${phone}\n\n${message}` : message;
        ({ error } = await client.from('pharmag_messages').insert({
          name,
          email,
          type,
          message: fallbackMsg,
        }));
      }

      if (error) throw error;
      formStatus.textContent = 'تم استلام رسالتك بنجاح. شكراً لتواصلك مع هيئة التحرير.';
      formStatus.classList.add('success');
      contactForm.reset();
    } catch (err) {
      formStatus.textContent = err.message || 'تعذر الإرسال.';
      formStatus.classList.add('error');
    } finally {
      sendMsgBtn.disabled = false;
      sendMsgBtn.textContent = 'إرسال لهيئة التحرير';
    }
  });

  function formatTweetTime(isoStr) {
    if (!isoStr) return '';
    try {
      const date = new Date(isoStr);
      const diffMs = Date.now() - date.getTime();
      const diffMin = Math.floor(diffMs / 60000);
      if (diffMin >= 0 && diffMin < 60) return `منذ ${Math.max(1, diffMin)} دقيقة`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr >= 1 && diffHr < 24) return `منذ ${diffHr} ساعة`;
      const diffDay = Math.floor(diffHr / 24);
      if (diffDay >= 1 && diffDay <= 7) return `منذ ${diffDay} أيام`;
      return date.toLocaleDateString('ar-SA', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return '';
    }
  }

  const FALLBACK_TWEETS = [
    {
      id: '2129929482266157258',
      url: 'https://x.com/pharmagazine1/status/2129929482266157258',
      text: '#PHARMagazine10',
      createdAt: '2026-12-07T13:22:15.000Z',
      imageUrl: 'https://pbs.twimg.com/media/HY8HklWXkAAcsS9?format=jpg',
      isPinned: false,
    },
    {
      id: '2129619397966749790',
      url: 'https://x.com/pharmagazine1/status/2129619397966749790',
      text: '#PHARMagazine10 ⏳⏳',
      createdAt: '2026-12-06T16:50:05.000Z',
      imageUrl: 'https://pbs.twimg.com/media/HY3tjXwW8AAFSrX?format=jpg',
      isPinned: false,
    },
    {
      id: '2104585715699069328',
      url: 'https://x.com/pharmagazine1/status/2104585715699069328',
      text: 'وها نحن اليوم نُتمّ هذه الرحلة بتدشين العدد التاسع من PharMAgazine، ونضع بين أيديكم ثمرةَ ما اجتمعت عليه الأقلام، وتآلفت من أجله الجهود.\n\nonline.fliphtml5.com/Suha0612/mhox/\n\n#PHARMagazine9',
      createdAt: '2026-09-28T14:55:10.000Z',
      imageUrl: 'https://pbs.twimg.com/media/HTT9jSsXsAAEcHU?format=jpg',
      isPinned: true,
    },
  ];

  function renderTweetCard(tweet, isLatest) {
    const hasMedia = Boolean(tweet.imageUrl);
    const cardClass = isLatest
      ? `tweet-card tweet-featured${hasMedia ? '' : ' no-media'}`
      : 'tweet-card';
    const safeUrl = escapeHtml(tweet.url || 'https://x.com/pharmagazine1');
    const safeText = escapeHtml(tweet.text || '').replace(
      /(#[^\s#.,!?]+)/g,
      '<span style="color:var(--logo-blue);font-weight:600;">$1</span>'
    );

    const mediaHtml = hasMedia
      ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="tweet-media">
           <img src="${escapeHtml(tweet.imageUrl)}" alt="صورة مرفقة في التغريدة" loading="lazy" />
         </a>`
      : '';

    return `
      <article class="${cardClass}">
        <div class="tweet-content">
          <div class="tweet-header">
            <div class="tweet-author">
              <img src="./assets/logo.jpg" alt="PHARMagazine" />
              <div>
                <span class="tweet-author-name">PHARMagazine</span>
                <span class="tweet-author-handle">@pharmagazine1</span>
              </div>
            </div>
            ${isLatest ? '<span class="tweet-tag-latest">أحدث تغريدة</span>' : ''}
          </div>
          <p class="tweet-body">${safeText}</p>
          <div class="tweet-footer">
            <span>${formatTweetTime(tweet.createdAt)}</span>
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="tweet-link">عرض على X ←</a>
          </div>
        </div>
        ${mediaHtml}
      </article>
    `;
  }

  function renderTweetsList(tweets) {
    const container = document.getElementById('tweetsLayout');
    if (!container) return;
    const list = Array.isArray(tweets) && tweets.length > 0 ? tweets.slice(0, 3) : FALLBACK_TWEETS;
    const [latest, ...previousTwo] = list;
    const prevHtml =
      previousTwo.length > 0
        ? `<div class="tweets-subgrid">${previousTwo.map((t) => renderTweetCard(t, false)).join('')}</div>`
        : '';
    container.innerHTML = renderTweetCard(latest, true) + prevHtml;
  }

  async function fetchFromRssOrJsonFeed(feedUrl) {
    const sep = feedUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${feedUrl}${sep}_t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Feed fetch failed');
    const text = await res.text();
    const trimmed = text.trim();

    // 1. JSON Feed (e.g. rss.app/feeds/v1.1/xxxx.json)
    if (trimmed.startsWith('{')) {
      const json = JSON.parse(trimmed);
      const items = Array.isArray(json.items) ? json.items : [];
      return items.slice(0, 3).map((item) => {
        const plainText = (item.content_text || item.title || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        let img = item.image || null;
        if (!img && Array.isArray(item.attachments) && item.attachments[0]) {
          img = item.attachments[0].url || null;
        }
        return {
          url: item.url || item.id || 'https://x.com/pharmagazine1',
          text: plainText,
          createdAt: item.date_published || item.date_modified || '',
          imageUrl: img,
        };
      });
    }

    // 2. XML RSS Feed
    const doc = new DOMParser().parseFromString(trimmed, 'text/xml');
    const nodes = Array.from(doc.querySelectorAll('item')).slice(0, 3);
    return nodes.map((node) => {
      const link = node.querySelector('link')?.textContent?.trim() || 'https://x.com/pharmagazine1';
      const pubDate = node.querySelector('pubDate')?.textContent?.trim() || '';
      const rawDesc = node.querySelector('description')?.textContent || node.querySelector('title')?.textContent || '';
      const tmp = document.createElement('div');
      tmp.innerHTML = rawDesc;
      const img =
        node.querySelector('enclosure')?.getAttribute('url') ||
        tmp.querySelector('img')?.getAttribute('src') ||
        null;
      const plainText = (tmp.textContent || '').replace(/\s+/g, ' ').trim();
      return {
        url: link,
        text: plainText,
        createdAt: pubDate ? new Date(pubDate).toISOString() : '',
        imageUrl: img,
      };
    });
  }

  async function loadTweets() {
    const container = document.getElementById('tweetsLayout');
    if (!container) return;

    // Priority 1: Automatic Live RSS.app JSON/RSS Feed URL (if set in Admin Dashboard)
    if (activeTweetsFeedUrl) {
      try {
        const feedTweets = await fetchFromRssOrJsonFeed(activeTweetsFeedUrl);
        if (feedTweets && feedTweets.length > 0) {
          renderTweetsList(feedTweets);
          return;
        }
      } catch (err) {
        console.warn('Live feed fallback:', err.message);
      }
    }

    // Priority 2: Supabase pharmag_tweets table (instant publish from Admin Dashboard)
    if (isConfigured) {
      try {
        const { data, error } = await client
          .from('pharmag_tweets')
          .select('*')
          .order('posted_at', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(3);

        if (!error && data && data.length > 0) {
          renderTweetsList(
            data.map((t) => ({
              url: t.tweet_url,
              text: t.text,
              createdAt: t.posted_at || t.created_at,
              imageUrl: t.image_url,
            }))
          );
          return;
        }
      } catch (err) {
        console.warn('Supabase tweets fallback:', err.message);
      }
    }

    // Priority 3: Local data/tweets.json -> Priority 4: FALLBACK_TWEETS
    try {
      const res = await fetch(`./data/tweets.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('No tweets feed');
      const data = await res.json();
      renderTweetsList(data && data.tweets ? data.tweets : FALLBACK_TWEETS);
    } catch (err) {
      console.warn('Using fallback tweets:', err.message);
      renderTweetsList(FALLBACK_TWEETS);
    }
  }

  (async function initPage() {
    await loadSettings();
    loadIssues();
    loadTweets();
    setInterval(loadTweets, 5 * 60 * 1000);
  })();
})();
