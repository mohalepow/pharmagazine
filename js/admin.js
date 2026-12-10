(function () {
  const { client, isConfigured, bucket } = window.PharmagDB;

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.js';
  }

  let uploadMode = 'pdf';
  let autoCoverBlob = null;
  let detectedPageCount = 0;
  let issuesCache = [];

  const loginScreen = document.getElementById('loginScreen');
  const adminLayout = document.getElementById('adminLayout');

  // Night Mode / Dark Theme toggle (synced with storefront pharmag_theme)
  function applyAdminTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.body.classList.toggle('dark-mode', theme === 'dark');
    localStorage.setItem('pharmag_theme', theme);
    const label = theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي';
    const b1 = document.getElementById('adminThemeToggle');
    const b2 = document.getElementById('loginThemeToggle');
    if (b1) b1.textContent = label;
    if (b2) b2.textContent = label;
  }

  applyAdminTheme(localStorage.getItem('pharmag_theme') || 'light');
  ['adminThemeToggle', 'loginThemeToggle'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.addEventListener('click', () => {
        const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        applyAdminTheme(next);
      });
    }
  });

  document.getElementById('issueDate').value = new Date().toISOString().slice(0, 10);

  if (!isConfigured) {
    document.getElementById('setupNotice').style.display = 'block';
    document.getElementById('loginBtn').disabled = true;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function randomId() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function showDashboard() {
    loginScreen.classList.add('hidden');
    adminLayout.classList.remove('hidden');
    loadDashboardData();
  }

  function showLogin() {
    adminLayout.classList.add('hidden');
    loginScreen.classList.remove('hidden');
  }

  let currentAdminEmail = '';

  async function verifyAdminAccess() {
    const { data: userData } = await client.auth.getUser();
    currentAdminEmail = (userData && userData.user && userData.user.email ? userData.user.email : '').toLowerCase();
    const { data, error } = await client.rpc('pharmag_is_admin');
    if (error || !data) {
      await client.auth.signOut();
      return false;
    }
    return true;
  }

  async function checkSession() {
    if (!isConfigured) return;
    const { data } = await client.auth.getSession();
    if (data && data.session) {
      const ok = await verifyAdminAccess();
      if (ok) showDashboard();
      else showLogin();
    } else {
      showLogin();
    }
  }

  // Login with Supabase Auth + pharmag_admins check
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isConfigured) return;
    const errEl = document.getElementById('loginError');
    const loginBtn = document.getElementById('loginBtn');
    errEl.textContent = '';
    loginBtn.disabled = true;
    loginBtn.textContent = 'جاري الدخول...';

    try {
      const { error } = await client.auth.signInWithPassword({
        email: document.getElementById('emailInput').value.trim(),
        password: document.getElementById('passwordInput').value,
      });
      if (error) throw new Error('بيانات الدخول غير صحيحة. تأكد من البريد وكلمة المرور في Supabase Auth.');
      const isAdmin = await verifyAdminAccess();
      if (!isAdmin) {
        throw new Error('هذا الحساب غير مضاف في جدول pharmag_admins ولا يملك صلاحية إدارة المجلة.');
      }
      document.getElementById('passwordInput').value = '';
      showDashboard();
    } catch (err) {
      errEl.textContent = err.message;
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'تسجيل الدخول';
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    if (isConfigured) await client.auth.signOut();
    showLogin();
  });

  // Sidebar Tabs
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.tab;
      document.querySelectorAll('.tab-panel').forEach((panel) => {
        panel.classList.toggle('hidden', panel.id !== target);
      });
    });
  });

  // Upload Mode Switcher
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.mode-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      uploadMode = tab.dataset.mode;
      document.getElementById('pdfUploadSection').style.display = uploadMode === 'pdf' ? 'flex' : 'none';
      document.getElementById('imagesUploadSection').style.display = uploadMode === 'images' ? 'flex' : 'none';
    });
  });

  // Auto-extract Page 1 cover & page count from selected PDF
  const pdfInput = document.getElementById('pdfInput');
  const pdfDropzone = document.getElementById('pdfDropzone');

  async function handlePdfSelection(file) {
    if (!file) return;
    document.getElementById('pdfFileLabel').textContent = `✅ ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
    autoCoverBlob = null;
    detectedPageCount = 0;

    if (!window.pdfjsLib) return;
    try {
      const arrayBuf = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: arrayBuf }).promise;
      detectedPageCount = pdf.numPages;

      const page1 = await pdf.getPage(1);
      const vp = page1.getViewport({ scale: 1 });
      const scale = Math.min(1.5, 650 / vp.width);
      const renderVp = page1.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = renderVp.width;
      canvas.height = renderVp.height;
      await page1.render({ canvasContext: canvas.getContext('2d'), viewport: renderVp }).promise;

      document.getElementById('coverPreviewImg').src = canvas.toDataURL('image/jpeg', 0.85);
      document.getElementById('coverPreviewText').textContent = 'تم استخراج الغلاف تلقائياً من الصفحة الأولى للـ PDF';
      document.getElementById('detectedPagesText').textContent = `عدد الصفحات المكتشف: ${detectedPageCount} صفحة`;
      document.getElementById('coverPreviewBox').style.display = 'flex';

      autoCoverBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    } catch (err) {
      console.error('PDF preview extraction failed:', err);
    }
  }

  pdfInput.addEventListener('change', (e) => handlePdfSelection(e.target.files[0]));
  pdfDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    pdfDropzone.classList.add('dragover');
  });
  pdfDropzone.addEventListener('dragleave', () => pdfDropzone.classList.remove('dragover'));
  pdfDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    pdfDropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      pdfInput.files = e.dataTransfer.files;
      handlePdfSelection(e.dataTransfer.files[0]);
    }
  });

  const pagesInput = document.getElementById('pagesInput');
  pagesInput.addEventListener('change', () => {
    const count = pagesInput.files.length;
    document.getElementById('pagesFileLabel').textContent =
      count > 0 ? `✅ تم اختيار ${count} صفحة جاهزة للرفع` : 'اضغط لاختيار جميع صور الصفحات';
    if (count > 0) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        document.getElementById('coverPreviewImg').src = ev.target.result;
        document.getElementById('coverPreviewText').textContent = 'سيتم استخدام الصورة الأولى كغلاف';
        document.getElementById('detectedPagesText').textContent = `عدد الصفحات: ${count} صفحة`;
        document.getElementById('coverPreviewBox').style.display = 'flex';
      };
      reader.readAsDataURL(pagesInput.files[0]);
    }
  });

  document.getElementById('coverInput').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      document.getElementById('coverPreviewImg').src = ev.target.result;
      document.getElementById('coverPreviewText').textContent = `غلاف مخصص: ${f.name}`;
      document.getElementById('coverPreviewBox').style.display = 'flex';
    };
    reader.readAsDataURL(f);
  });

  async function uploadToStorage(path, fileOrBlob, contentType) {
    const { error } = await client.storage.from(bucket).upload(path, fileOrBlob, {
      contentType,
      upsert: false,
    });
    if (error) throw error;
    const { data } = client.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl;
  }

  function setProgress(pct, label) {
    const wrap = document.getElementById('uploadProgressWrap');
    wrap.classList.add('show');
    document.getElementById('uploadProgressFill').style.width = `${pct}%`;
    document.getElementById('uploadProgressText').textContent = `${pct}%`;
    if (label) document.getElementById('uploadStepLabel').textContent = label;
  }

  // Publish New Issue to Supabase Storage + Database
  document.getElementById('uploadIssueForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const statusEl = document.getElementById('uploadStatus');
    const publishBtn = document.getElementById('publishBtn');
    const progressWrap = document.getElementById('uploadProgressWrap');

    statusEl.className = '';
    statusEl.textContent = '';

    const title = document.getElementById('issueTitle').value.trim();
    const issueNumber = document.getElementById('issueNumber').value.trim();
    const category = document.getElementById('issueCategory').value.trim() || 'إصدار دوري';
    const publishDate = document.getElementById('issueDate').value || new Date().toISOString().slice(0, 10);
    const direction = document.getElementById('issueDirection').value;
    const subtitle = document.getElementById('issueSubtitle').value.trim();
    const description = document.getElementById('issueDesc').value.trim();
    const featured = document.getElementById('issueFeatured').checked;
    const published = document.getElementById('issuePublished').checked;
    const allowDownload = document.getElementById('issueAllowDownload').checked;

    const pdfFile = pdfInput.files[0];
    const pageFiles = Array.from(pagesInput.files || []).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true })
    );

    if (uploadMode === 'pdf' && !pdfFile) {
      statusEl.className = 'error-msg';
      statusEl.textContent = 'يرجى اختيار ملف PDF للمجلة أولاً.';
      return;
    }
    if (uploadMode === 'images' && pageFiles.length === 0) {
      statusEl.className = 'error-msg';
      statusEl.textContent = 'يرجى اختيار صور صفحات المجلة أولاً.';
      return;
    }

    publishBtn.disabled = true;

    try {
      const batchId = randomId();
      let pdfUrl = null;
      let pdfPath = null;
      let coverUrl = null;
      let coverPath = null;
      let pages = [];
      let pagePaths = [];
      let pageCount = 0;

      // 1. Upload Cover if provided or auto-extracted
      const customCover = document.getElementById('coverInput').files[0];
      if (customCover) {
        setProgress(15, 'جاري رفع صورة الغلاف...');
        const ext = (customCover.name.split('.').pop() || 'jpg').toLowerCase();
        coverPath = `covers/${batchId}.${ext}`;
        coverUrl = await uploadToStorage(coverPath, customCover, customCover.type || 'image/jpeg');
      } else if (uploadMode === 'pdf' && autoCoverBlob) {
        setProgress(15, 'جاري رفع الغلاف المستخرج تلقائياً...');
        coverPath = `covers/${batchId}.jpg`;
        coverUrl = await uploadToStorage(coverPath, autoCoverBlob, 'image/jpeg');
      }

      // 2. Upload PDF or Page Images
      if (uploadMode === 'pdf') {
        setProgress(45, 'جاري رفع ملف الـ PDF إلى Supabase Storage...');
        pdfPath = `pdfs/${batchId}.pdf`;
        pdfUrl = await uploadToStorage(pdfPath, pdfFile, 'application/pdf');
        pageCount = detectedPageCount || 0;
        setProgress(85, 'جاري حفظ بيانات الإصدار...');
      } else {
        pageCount = pageFiles.length;
        for (let i = 0; i < pageFiles.length; i++) {
          const f = pageFiles[i];
          const pct = Math.round(20 + ((i + 1) / pageFiles.length) * 65);
          setProgress(pct, `جاري رفع الصفحة ${i + 1} من ${pageFiles.length}...`);
          const ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
          const pPath = `pages/${batchId}/${String(i + 1).padStart(3, '0')}.${ext}`;
          const pUrl = await uploadToStorage(pPath, f, f.type || 'image/jpeg');
          pages.push(pUrl);
          pagePaths.push(pPath);
        }
        if (!coverUrl && pages[0]) coverUrl = pages[0];
      }

      // 3. Unset featured on existing issues if this one is featured
      if (featured) {
        await client.from('pharmag_issues').update({ featured: false }).eq('featured', true);
      }

      // 4. Insert row into public.pharmag_issues
      setProgress(95, 'جاري النشر...');
      const { error: insertError } = await client.from('pharmag_issues').insert({
        issue_number: issueNumber,
        title,
        subtitle,
        description,
        publish_date: publishDate,
        category,
        type: uploadMode,
        pdf_url: pdfUrl,
        pdf_path: pdfPath,
        cover_url: coverUrl || './assets/logo.jpg',
        cover_path: coverPath,
        pages,
        page_paths: pagePaths,
        page_count: pageCount,
        direction,
        featured,
        published,
        allow_download: uploadMode === 'pdf' ? allowDownload : false,
      });

      if (insertError) throw insertError;

      setProgress(100, 'تم النشر بنجاح!');
      statusEl.className = 'success-msg';
      statusEl.textContent = '🎉 تم رفع ونشر الإصدار في Supabase بنجاح!';

      document.getElementById('uploadIssueForm').reset();
      document.getElementById('issueDate').value = new Date().toISOString().slice(0, 10);
      document.getElementById('pdfFileLabel').textContent = 'اضغط هنا لاختيار ملف PDF أو اسحبه وأفلته';
      document.getElementById('pagesFileLabel').textContent = 'اضغط لاختيار جميع صور الصفحات';
      document.getElementById('coverPreviewBox').style.display = 'none';
      autoCoverBlob = null;
      detectedPageCount = 0;

      await loadDashboardData();
    } catch (err) {
      console.error('Upload error:', err);
      statusEl.className = 'error-msg';
      statusEl.textContent = err.message || 'حدث خطأ أثناء الرفع.';
    } finally {
      publishBtn.disabled = false;
      setTimeout(() => progressWrap.classList.remove('show'), 900);
    }
  });

  async function loadDashboardData() {
    await Promise.all([loadIssues(), loadMessages(), loadSettings(), loadAdminTweets(), loadCommittee()]);
  }

  async function loadIssues() {
    const container = document.getElementById('adminIssuesList');
    const { data, error } = await client
      .from('pharmag_issues')
      .select('*')
      .order('featured', { ascending: false })
      .order('publish_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      container.innerHTML = `<div class="error-msg">${escapeHtml(error.message)}</div>`;
      return;
    }

    issuesCache = data || [];
    const publishedCount = issuesCache.filter((i) => i.published !== false).length;
    const totalViews = issuesCache.reduce((sum, i) => sum + (i.views || 0), 0);

    document.getElementById('statTotalIssues').textContent = issuesCache.length;
    document.getElementById('statPublishedIssues').textContent = publishedCount;
    document.getElementById('statTotalViews').textContent = totalViews;

    if (issuesCache.length === 0) {
      container.innerHTML =
        '<div style="text-align:center;color:var(--text-muted);padding:2rem;">لا توجد إصدارات في قاعدة البيانات بعد. ارفع أول ملف PDF من النموذج أعلاه!</div>';
      return;
    }

    container.innerHTML = issuesCache
      .map(
        (issue) => `
      <div class="issue-row">
        <div class="issue-row-main">
          <img src="${escapeHtml(issue.cover_url || './assets/logo.jpg')}" alt="${escapeHtml(issue.title)}" class="issue-row-cover" />
          <div>
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.25rem;">
              <strong style="font-size:1rem;">${escapeHtml(issue.title)}</strong>
              <span class="pill-tag">العدد ${escapeHtml(issue.issue_number || '-')}</span>
              ${issue.featured ? '<span class="pill-tag featured">⭐ مميز</span>' : ''}
              ${issue.published === false ? '<span class="pill-tag draft">مسودة مخفية</span>' : ''}
            </div>
            <div style="font-size:0.82rem;color:var(--text-muted);">
              ${issue.type === 'pdf' ? 'PDF تفاعلي' : `${issue.page_count || 0} صفحة صور`} •
              👁️ ${issue.views || 0} قراءة •
              📅 ${escapeHtml(issue.publish_date || '')}
            </div>
          </div>
        </div>
        <div class="issue-row-actions">
          <a href="./reader.html?id=${encodeURIComponent(issue.id)}" target="_blank" class="btn btn-outline btn-sm">📖 معاينة</a>
          <button type="button" class="btn btn-outline btn-sm" data-edit="${escapeHtml(issue.id)}">✏️ تعديل</button>
          <button type="button" class="btn btn-danger btn-sm" data-delete="${escapeHtml(issue.id)}">🗑️ حذف</button>
        </div>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openEditModal(b.dataset.edit)));
    container.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => deleteIssue(b.dataset.delete)));
  }

  document.getElementById('refreshIssuesBtn').addEventListener('click', loadDashboardData);

  async function deleteIssue(id) {
    if (!confirm('هل أنت متأكد من حذف هذا الإصدار وملفاته نهائياً من Supabase؟')) return;
    const issue = issuesCache.find((i) => i.id === id);
    const { error } = await client.from('pharmag_issues').delete().eq('id', id);
    if (error) {
      alert(error.message);
      return;
    }

    // Clean up storage objects
    if (issue) {
      const pathsToRemove = [];
      if (issue.pdf_path) pathsToRemove.push(issue.pdf_path);
      if (issue.cover_path) pathsToRemove.push(issue.cover_path);
      if (Array.isArray(issue.page_paths)) pathsToRemove.push(...issue.page_paths);
      if (pathsToRemove.length > 0) {
        await client.storage.from(bucket).remove(pathsToRemove);
      }
    }
    await loadDashboardData();
  }

  // Edit Issue Modal
  const editModal = document.getElementById('editModal');
  function openEditModal(id) {
    const issue = issuesCache.find((i) => i.id === id);
    if (!issue) return;
    document.getElementById('editId').value = issue.id;
    document.getElementById('editTitle').value = issue.title || '';
    document.getElementById('editNumber').value = issue.issue_number || '';
    document.getElementById('editCategory').value = issue.category || '';
    document.getElementById('editDate').value = issue.publish_date || '';
    document.getElementById('editDirection').value = issue.direction || 'rtl';
    document.getElementById('editDesc').value = issue.description || '';
    document.getElementById('editFeatured').checked = !!issue.featured;
    document.getElementById('editPublished').checked = issue.published !== false;
    document.getElementById('editAllowDownload').checked = !!issue.allow_download;
    document.getElementById('editCover').value = '';
    editModal.classList.add('open');
  }

  const closeEditModal = () => editModal.classList.remove('open');
  document.getElementById('closeEditModal').addEventListener('click', closeEditModal);
  document.getElementById('cancelEditBtn').addEventListener('click', closeEditModal);

  document.getElementById('editIssueForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('editId').value;
    const isFeatured = document.getElementById('editFeatured').checked;

    try {
      if (isFeatured) {
        await client.from('pharmag_issues').update({ featured: false }).eq('featured', true);
      }

      const updates = {
        title: document.getElementById('editTitle').value.trim(),
        issue_number: document.getElementById('editNumber').value.trim(),
        category: document.getElementById('editCategory').value.trim(),
        publish_date: document.getElementById('editDate').value,
        direction: document.getElementById('editDirection').value,
        description: document.getElementById('editDesc').value.trim(),
        featured: isFeatured,
        published: document.getElementById('editPublished').checked,
        allow_download: document.getElementById('editAllowDownload').checked,
      };

      const newCover = document.getElementById('editCover').files[0];
      if (newCover) {
        const ext = (newCover.name.split('.').pop() || 'jpg').toLowerCase();
        const coverPath = `covers/${randomId()}.${ext}`;
        updates.cover_url = await uploadToStorage(coverPath, newCover, newCover.type || 'image/jpeg');
        updates.cover_path = coverPath;
      }

      const { error } = await client.from('pharmag_issues').update(updates).eq('id', id);
      if (error) throw error;
      closeEditModal();
      await loadDashboardData();
    } catch (err) {
      alert(err.message || 'تعذر حفظ التعديلات.');
    }
  });

  // Messages
  async function loadMessages() {
    const container = document.getElementById('messagesList');
    const { data, error } = await client.from('pharmag_messages').select('*').order('created_at', { ascending: false });
    if (error) return;
    const msgs = data || [];
    document.getElementById('statTotalMessages').textContent = msgs.length;

    const unreadCount = msgs.filter((m) => !m.read).length;
    const badge = document.getElementById('unreadBadge');
    if (unreadCount > 0) {
      badge.textContent = unreadCount;
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }

    if (msgs.length === 0) {
      container.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:2rem;">لا توجد رسائل واردة حالياً.</div>';
      return;
    }

    container.innerHTML = msgs
      .map(
        (m) => `
      <div class="msg-card ${m.read ? '' : 'unread'}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.45rem;">
          <div>
            <strong>${escapeHtml(m.name)}</strong>
            ${m.phone ? `<a href="tel:${escapeHtml(m.phone)}" class="en-font" style="color:var(--logo-blue);font-size:0.84rem;margin-right:0.5rem;font-weight:700;text-decoration:none;" dir="ltr">${escapeHtml(m.phone)}</a>` : ''}
            ${m.email ? `<span class="en-font" style="color:var(--muted);font-size:0.84rem;margin-right:0.5rem;">(${escapeHtml(m.email)})</span>` : ''}
            <span class="pill-tag" style="margin-right:0.4rem;">${escapeHtml(m.type)}</span>
          </div>
          <div style="display:flex;gap:0.4rem;">
            ${!m.read ? `<button class="btn btn-outline btn-sm" data-read-msg="${escapeHtml(m.id)}">تحديد كمقروء</button>` : ''}
            <button class="btn btn-danger btn-sm" data-del-msg="${escapeHtml(m.id)}">حذف</button>
          </div>
        </div>
        <p style="font-size:0.94rem;white-space:pre-wrap;">${escapeHtml(m.message)}</p>
        <small style="color:var(--text-muted);display:block;margin-top:0.4rem;">${new Date(m.created_at).toLocaleString('ar-SA')}</small>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('[data-read-msg]').forEach((b) =>
      b.addEventListener('click', async () => {
        await client.from('pharmag_messages').update({ read: true }).eq('id', b.dataset.readMsg);
        loadMessages();
      })
    );

    container.querySelectorAll('[data-del-msg]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('حذف هذه الرسالة؟')) return;
        await client.from('pharmag_messages').delete().eq('id', b.dataset.delMsg);
        loadMessages();
      })
    );
  }

  // Settings
  async function loadSettings() {
    const { data } = await client.from('pharmag_settings').select('*').eq('id', 1).maybeSingle();
    if (!data) return;
    document.getElementById('setAnnouncement').value = data.announcement || '';
    document.getElementById('setAnnouncementActive').checked = !!data.announcement_active;
    document.getElementById('setBio').value = data.bio || '';
    document.getElementById('setEmail').value = data.email || '';
    document.getElementById('setXUrl').value = data.x_url || '';
  }

  // ==================== TWEETS MANAGEMENT ====================
  let tweetsCache = [];

  function setDefaultTweetDateTime() {
    const dt = document.getElementById('tweetDate');
    if (!dt) return;
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    dt.value = now.toISOString().slice(0, 16);
  }
  setDefaultTweetDateTime();

  // Fetch tweet text automatically via X official oEmbed JSONP
  const fetchTweetTextBtn = document.getElementById('fetchTweetTextBtn');
  if (fetchTweetTextBtn) {
    fetchTweetTextBtn.addEventListener('click', () => {
      const rawUrl = document.getElementById('tweetUrl').value.trim();
      const status = document.getElementById('addTweetStatus');
      if (!rawUrl) {
        status.className = 'error-msg';
        status.textContent = 'الصق رابط التغريدة أولاً.';
        return;
      }
      status.className = '';
      status.textContent = 'جاري جلب نص التغريدة...';
      fetchTweetTextBtn.disabled = true;

      const cbName = `pharmagOembed_${Date.now()}`;
      const script = document.createElement('script');
      const cleanup = () => {
        delete window[cbName];
        if (script.parentNode) script.parentNode.removeChild(script);
        fetchTweetTextBtn.disabled = false;
      };

      const timer = setTimeout(() => {
        cleanup();
        status.className = 'error-msg';
        status.textContent = 'تعذر الجلب التلقائي — يمكنك لصق النص يدوياً.';
      }, 8000);

      window[cbName] = (data) => {
        clearTimeout(timer);
        cleanup();
        if (data && data.html) {
          const tmp = document.createElement('div');
          tmp.innerHTML = data.html;
          const p = tmp.querySelector('p');
          if (p) {
            // Preserve line breaks
            p.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
            const extracted = (p.textContent || '').trim();
            if (extracted) {
              document.getElementById('tweetText').value = extracted;
              status.className = 'success-msg';
              status.textContent = 'تم جلب نص التغريدة بنجاح.';
              return;
            }
          }
        }
        status.className = 'error-msg';
        status.textContent = 'لم يتم العثور على نص في الرابط — يمكنك كتابته يدوياً.';
      };

      script.src = `https://publish.twitter.com/oembed?url=${encodeURIComponent(rawUrl)}&omit_script=true&callback=${cbName}`;
      script.onerror = () => {
        clearTimeout(timer);
        cleanup();
        status.className = 'error-msg';
        status.textContent = 'تعذر الاتصال بخدمة X — يمكنك لصق النص يدوياً.';
      };
      document.body.appendChild(script);
    });
  }

  // Publish new tweet to Supabase pharmag_tweets
  const addTweetForm = document.getElementById('addTweetForm');
  if (addTweetForm) {
    addTweetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('addTweetStatus');
      const btn = document.getElementById('publishTweetBtn');
      status.textContent = '';
      btn.disabled = true;

      try {
        const tweetUrl = document.getElementById('tweetUrl').value.trim();
        const text = document.getElementById('tweetText').value.trim();
        const dateVal = document.getElementById('tweetDate').value;
        const postedAt = dateVal ? new Date(dateVal).toISOString() : new Date().toISOString();

        let imageUrl = document.getElementById('tweetImageUrl').value.trim() || null;
        let imagePath = null;

        const imgFile = document.getElementById('tweetImageFile').files[0];
        if (imgFile) {
          const ext = (imgFile.name.split('.').pop() || 'jpg').toLowerCase();
          imagePath = `tweets/${randomId()}.${ext}`;
          imageUrl = await uploadToStorage(imagePath, imgFile, imgFile.type || 'image/jpeg');
        }

        const { error } = await client.from('pharmag_tweets').insert({
          tweet_url: tweetUrl,
          text,
          image_url: imageUrl,
          image_path: imagePath,
          posted_at: postedAt,
        });

        if (error) throw error;

        status.className = 'success-msg';
        status.textContent = 'تم نشر التغريدة وستظهر الآن كأحدث تغريدة في الموقع.';
        addTweetForm.reset();
        setDefaultTweetDateTime();
        await loadAdminTweets();
      } catch (err) {
        status.className = 'error-msg';
        status.textContent = err.message || 'تأكد من تشغيل كود supabase/add-tweets.sql في Supabase أولاً.';
      } finally {
        btn.disabled = false;
      }
    });
  }

  async function loadAdminTweets() {
    const container = document.getElementById('adminTweetsList');
    if (!container) return;
    const { data, error } = await client
      .from('pharmag_tweets')
      .select('*')
      .order('posted_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      container.innerHTML =
        '<div style="color:var(--muted);text-align:center;padding:1.2rem;">لتفعيل إدارة التغريدات، نفّذ ملف <code class="en-font">supabase/add-tweets.sql</code> في Supabase SQL Editor.</div>';
      return;
    }

    tweetsCache = data || [];
    if (tweetsCache.length === 0) {
      container.innerHTML =
        '<div style="color:var(--muted);text-align:center;padding:1.5rem;">لا توجد تغريدات مضافة في قاعدة البيانات بعد. أضف أول تغريدة من النموذج أعلاه.</div>';
      return;
    }

    container.innerHTML = tweetsCache
      .map(
        (t, idx) => `
      <div class="issue-row">
        <div class="issue-row-main">
          ${t.image_url ? `<img src="${escapeHtml(t.image_url)}" alt="صورة التغريدة" class="issue-row-cover" style="height:56px;width:56px;" />` : ''}
          <div>
            <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.2rem;">
              ${idx === 0 ? '<span class="pill-tag featured">أحدث تغريدة</span>' : idx < 3 ? '<span class="pill-tag">تظهر في الرئيسية</span>' : '<span class="pill-tag draft">أرشيف</span>'}
              <small style="color:var(--muted);">${new Date(t.posted_at || t.created_at).toLocaleString('ar-SA')}</small>
            </div>
            <p style="font-size:0.9rem;white-space:pre-line;max-width:56ch;">${escapeHtml(t.text)}</p>
          </div>
        </div>
        <div class="issue-row-actions">
          <a href="${escapeHtml(t.tweet_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">عرض على X</a>
          <button type="button" class="btn btn-outline btn-sm" data-edit-tweet="${escapeHtml(t.id)}">تعديل</button>
          <button type="button" class="btn btn-danger btn-sm" data-del-tweet="${escapeHtml(t.id)}">حذف</button>
        </div>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('[data-edit-tweet]').forEach((btn) =>
      btn.addEventListener('click', () => openEditTweetModal(btn.dataset.editTweet))
    );

    container.querySelectorAll('[data-del-tweet]').forEach((btn) =>
      btn.addEventListener('click', () => deleteAdminTweet(btn.dataset.delTweet))
    );
  }

  // Edit Tweet Modal
  const editTweetModal = document.getElementById('editTweetModal');
  function openEditTweetModal(id) {
    const t = tweetsCache.find((item) => item.id === id);
    if (!t || !editTweetModal) return;
    document.getElementById('editTweetId').value = t.id;
    document.getElementById('editTweetUrl').value = t.tweet_url || '';
    document.getElementById('editTweetText').value = t.text || '';
    document.getElementById('editTweetImageUrl').value = t.image_url || '';
    document.getElementById('editTweetImageFile').value = '';
    document.getElementById('editTweetRemoveImage').checked = false;

    const dt = document.getElementById('editTweetDate');
    if (t.posted_at) {
      const d = new Date(t.posted_at);
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      dt.value = d.toISOString().slice(0, 16);
    } else {
      dt.value = '';
    }
    editTweetModal.classList.add('open');
  }

  function closeEditTweetModal() {
    if (editTweetModal) editTweetModal.classList.remove('open');
  }

  const closeEditTweetBtn = document.getElementById('closeEditTweetModal');
  const cancelEditTweetBtn = document.getElementById('cancelEditTweetBtn');
  if (closeEditTweetBtn) closeEditTweetBtn.addEventListener('click', closeEditTweetModal);
  if (cancelEditTweetBtn) cancelEditTweetBtn.addEventListener('click', closeEditTweetModal);

  const editTweetForm = document.getElementById('editTweetForm');
  if (editTweetForm) {
    editTweetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('editTweetId').value;
      const saveBtn = document.getElementById('saveEditTweetBtn');
      const existing = tweetsCache.find((item) => item.id === id);
      saveBtn.disabled = true;

      try {
        const dateVal = document.getElementById('editTweetDate').value;
        const updates = {
          tweet_url: document.getElementById('editTweetUrl').value.trim(),
          text: document.getElementById('editTweetText').value.trim(),
          posted_at: dateVal ? new Date(dateVal).toISOString() : existing?.posted_at || new Date().toISOString(),
        };

        const removeImg = document.getElementById('editTweetRemoveImage').checked;
        const newImgFile = document.getElementById('editTweetImageFile').files[0];
        const manualImgUrl = document.getElementById('editTweetImageUrl').value.trim();

        if (removeImg) {
          if (existing && existing.image_path) {
            await client.storage.from(bucket).remove([existing.image_path]);
          }
          updates.image_url = null;
          updates.image_path = null;
        } else if (newImgFile) {
          const ext = (newImgFile.name.split('.').pop() || 'jpg').toLowerCase();
          const newPath = `tweets/${randomId()}.${ext}`;
          updates.image_url = await uploadToStorage(newPath, newImgFile, newImgFile.type || 'image/jpeg');
          updates.image_path = newPath;
          if (existing && existing.image_path) {
            await client.storage.from(bucket).remove([existing.image_path]);
          }
        } else {
          updates.image_url = manualImgUrl || null;
        }

        const { error } = await client.from('pharmag_tweets').update(updates).eq('id', id);
        if (error) throw error;

        closeEditTweetModal();
        await loadAdminTweets();
      } catch (err) {
        alert(err.message || 'تعذر حفظ تعديل التغريدة.');
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  async function deleteAdminTweet(id) {
    if (!confirm('حذف هذه التغريدة؟')) return;
    const item = tweetsCache.find((t) => t.id === id);
    const { error } = await client.from('pharmag_tweets').delete().eq('id', id);
    if (error) {
      alert(error.message);
      return;
    }
    if (item && item.image_path) {
      await client.storage.from(bucket).remove([item.image_path]);
    }
    await loadAdminTweets();
  }

  const refreshTweetsBtn = document.getElementById('refreshTweetsBtn');
  if (refreshTweetsBtn) refreshTweetsBtn.addEventListener('click', loadAdminTweets);

  // ==================== COMMITTEE / ADMINS MANAGEMENT ====================
  async function loadCommittee() {
    const container = document.getElementById('committeeList');
    const countEl = document.getElementById('committeeCount');
    if (!container) return;

    const { data, error } = await client
      .from('pharmag_admins')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) {
      container.innerHTML =
        '<div style="color:var(--muted);text-align:center;padding:1.2rem;">لتفعيل قائمة اللجنة من الموقع، نفّذ ملف <code class="en-font">supabase/add-committee.sql</code> في Supabase SQL Editor.</div>';
      return;
    }

    const list = data || [];
    if (countEl) countEl.textContent = String(list.length);

    if (list.length === 0) {
      container.innerHTML = '<div style="color:var(--muted);text-align:center;padding:1.5rem;">لا يوجد أعضاء مسجلون.</div>';
      return;
    }

    container.innerHTML = list
      .map((member) => {
        const isMe = member.email.toLowerCase() === currentAdminEmail;
        return `
        <div class="issue-row">
          <div class="issue-row-main">
            <div>
              <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.2rem;">
                <strong>${escapeHtml(member.full_name || member.email)}</strong>
                <span class="pill-tag">${escapeHtml(member.role || 'عضو لجنة التحرير')}</span>
                ${isMe ? '<span class="pill-tag featured">حسابك الحالي</span>' : ''}
              </div>
              <div class="en-font" style="font-size:0.82rem;color:var(--muted);" dir="ltr">
                ${escapeHtml(member.email)}
              </div>
            </div>
          </div>
          <div class="issue-row-actions">
            ${
              isMe
                ? '<span style="font-size:0.78rem;color:var(--muted);">لا يمكن حذف حسابك</span>'
                : `<button type="button" class="btn btn-danger btn-sm" data-del-admin="${escapeHtml(member.email)}">إزالة الصلاحية</button>`
            }
          </div>
        </div>
      `;
      })
      .join('');

    container.querySelectorAll('[data-del-admin]').forEach((btn) =>
      btn.addEventListener('click', () => removeCommitteeMember(btn.dataset.delAdmin))
    );
  }

  async function removeCommitteeMember(email) {
    if (!confirm(`هل أنت متأكد من إزالة صلاحية الإدارة عن (${email})؟`)) return;
    const { error } = await client.from('pharmag_admins').delete().eq('email', email);
    if (error) {
      alert(error.message || 'تعذرت إزالة العضو.');
      return;
    }
    await loadCommittee();
  }

  const addAdminForm = document.getElementById('addAdminForm');
  if (addAdminForm) {
    addAdminForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('addAdminStatus');
      const btn = document.getElementById('addAdminBtn');
      status.textContent = '';
      btn.disabled = true;

      try {
        const fullName = document.getElementById('adminNameInput').value.trim();
        const role = document.getElementById('adminRoleInput').value.trim() || 'عضو لجنة التحرير';
        const email = document.getElementById('adminEmailInput').value.trim().toLowerCase();
        const password = document.getElementById('adminPassInput').value;

        // 1. Add email to pharmag_admins table
        const { error: dbErr } = await client
          .from('pharmag_admins')
          .upsert({ email, full_name: fullName, role }, { onConflict: 'email' });

        if (dbErr) throw dbErr;

        // 2. If password provided, create their Supabase Auth account using a temporary non-persistent client
        // so the current admin stays logged in!
        let authNote = '';
        if (password) {
          const cfg = window.PHARMAG_CONFIG || {};
          const tempClient = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          });
          const { data: signUpData, error: signUpErr } = await tempClient.auth.signUp({ email, password });
          if (signUpErr) {
            if (/already registered|exists/i.test(signUpErr.message)) {
              authNote = ' (الحساب موجود مسبقاً في Auth وتم منحه صلاحية الإدارة).';
            } else {
              authNote = ` (تمت إضافته للجنة، لكن تنبيه Auth: ${signUpErr.message}).`;
            }
          } else if (signUpData && signUpData.user && !signUpData.session) {
            authNote = ' — تم إنشاء الحساب (إذا كان تأكيد البريد مفعّلاً سيصله رابط التفعيل، أو فعّله من Authentication → Users).';
          } else {
            authNote = ' — تم إنشاء حساب الدخول بنجاح ويمكنه الدخول فوراً!';
          }
        }

        status.className = 'success-msg';
        status.textContent = `تمت إضافة (${email}) إلى لجنة الإدارة بنجاح${authNote}`;
        addAdminForm.reset();
        document.getElementById('adminRoleInput').value = 'عضو لجنة التحرير';
        await loadCommittee();
      } catch (err) {
        status.className = 'error-msg';
        status.textContent = err.message || 'تأكد من تشغيل supabase/add-committee.sql في Supabase أولاً.';
      } finally {
        btn.disabled = false;
      }
    });
  }

  const refreshCommitteeBtn = document.getElementById('refreshCommitteeBtn');
  if (refreshCommitteeBtn) refreshCommitteeBtn.addEventListener('click', loadCommittee);

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = document.getElementById('settingsStatus');
    status.textContent = '';
    const { error } = await client
      .from('pharmag_settings')
      .upsert({
        id: 1,
        announcement: document.getElementById('setAnnouncement').value.trim(),
        announcement_active: document.getElementById('setAnnouncementActive').checked,
        bio: document.getElementById('setBio').value.trim(),
        email: document.getElementById('setEmail').value.trim(),
        x_url: document.getElementById('setXUrl').value.trim(),
        updated_at: new Date().toISOString(),
      });

    if (error) {
      status.className = 'error-msg';
      status.textContent = error.message;
    } else {
      status.className = 'success-msg';
      status.textContent = '✅ تم حفظ الإعدادات بنجاح';
    }
  });

  document.getElementById('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = document.getElementById('passwordStatus');
    status.textContent = '';
    const { error } = await client.auth.updateUser({
      password: document.getElementById('newPass').value,
    });
    if (error) {
      status.className = 'error-msg';
      status.textContent = error.message;
    } else {
      status.className = 'success-msg';
      status.textContent = '✅ تم تحديث كلمة المرور بنجاح';
      document.getElementById('passwordForm').reset();
    }
  });

  checkSession();
})();
