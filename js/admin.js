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

  async function verifyAdminAccess() {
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
    await Promise.all([loadIssues(), loadMessages(), loadSettings()]);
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
            ${m.email ? `<span class="en-font" style="color:var(--text-muted);font-size:0.84rem;margin-right:0.5rem;">(${escapeHtml(m.email)})</span>` : ''}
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
