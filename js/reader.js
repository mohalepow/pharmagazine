(function () {
  const { client, isConfigured, SAMPLE_ISSUE } = window.PharmagDB;

  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.js';
  }

  let issue = null;
  let pageFlip = null;
  let pdfDoc = null;
  let totalRealPages = 0;
  let isRtl = true;
  let hasPaddingPage = false;
  let totalBookSlots = 0;
  let currentZoom = 1;
  let soundEnabled = true;
  let aspectRatio = 800 / 1130;
  let renderedPdfPages = new Set();
  let pageSlotElements = [];

  // Paper flip audio synthesizer
  let audioCtx = null;
  function playPageFlipSound() {
    if (!soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const duration = 0.14;
      const bufferSize = Math.floor(audioCtx.sampleRate * duration);
      const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const env = Math.sin((i / bufferSize) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env * 0.14;
      }

      const noise = audioCtx.createBufferSource();
      noise.buffer = buffer;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100, audioCtx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(2400, audioCtx.currentTime + duration);
      filter.Q.value = 1.1;

      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.32, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      noise.start();
    } catch {}
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function getIssueId() {
    const params = new URLSearchParams(window.location.search);
    return params.get('id');
  }

  function realPageToSlot(realPage) {
    const clamped = Math.max(1, Math.min(totalRealPages, realPage));
    return isRtl ? totalBookSlots - clamped : clamped - 1;
  }

  function slotToRealPage(slotIdx) {
    const page = isRtl ? totalBookSlots - slotIdx : slotIdx + 1;
    return Math.max(1, Math.min(totalRealPages, page));
  }

  async function renderPdfPage(realPageNum) {
    if (!pdfDoc || realPageNum < 1 || realPageNum > totalRealPages) return;
    if (renderedPdfPages.has(realPageNum)) return;
    renderedPdfPages.add(realPageNum);

    const slotIdx = realPageToSlot(realPageNum);
    const slotEl = pageSlotElements[slotIdx];
    if (!slotEl) return;

    try {
      const page = await pdfDoc.getPage(realPageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = window.innerWidth < 768 ? 900 : 1200;
      const scale = Math.min(2.2, Math.max(1.2, targetWidth / baseViewport.width));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;

      const inner = slotEl.querySelector('.page-sheet-inner');
      inner.innerHTML = '';
      inner.appendChild(canvas);

      const thumbImgBox = document.querySelector(`.thumb-item[data-page="${realPageNum}"] .thumb-preview`);
      if (thumbImgBox) {
        thumbImgBox.innerHTML = `<img src="${canvas.toDataURL('image/jpeg', 0.55)}" alt="صفحة ${realPageNum}" />`;
      }
    } catch (err) {
      console.error(`Error rendering PDF page ${realPageNum}:`, err);
      renderedPdfPages.delete(realPageNum);
    }
  }

  function renderNearbyPdfPages(centerRealPage) {
    if (!pdfDoc) return;
    [centerRealPage, centerRealPage + 1, centerRealPage - 1, centerRealPage + 2, centerRealPage + 3, centerRealPage - 2]
      .filter((p) => p >= 1 && p <= totalRealPages)
      .forEach((p) => renderPdfPage(p));
  }

  function computeBookDimensions() {
    const stage = document.getElementById('readerStage');
    const isMobile = window.innerWidth < 768;
    const availW = Math.max(260, stage.clientWidth - (isMobile ? 20 : 128));
    const availH = Math.max(340, stage.clientHeight - (isMobile ? 24 : 36));

    let pageH = availH;
    let pageW = pageH * aspectRatio;
    if (isMobile) {
      if (pageW > availW) {
        pageW = availW;
        pageH = pageW / aspectRatio;
      }
    } else if (pageW * 2 > availW) {
      pageW = availW / 2;
      pageH = pageW / aspectRatio;
    }

    return { width: Math.floor(pageW), height: Math.floor(pageH), isMobile };
  }

  function updatePageUI() {
    if (!pageFlip) return;
    const realPage = slotToRealPage(pageFlip.getCurrentPageIndex());
    document.getElementById('pageIndicator').textContent = `صفحة ${realPage} من ${totalRealPages}`;
    document.getElementById('pageSlider').value = String(realPage);
    document.querySelectorAll('.thumb-item').forEach((item) => {
      item.classList.toggle('active', Number(item.dataset.page) === realPage);
    });
    renderNearbyPdfPages(realPage);
  }

  function buildThumbnails() {
    const grid = document.getElementById('thumbsGrid');
    grid.innerHTML = '';
    const pagesArr = Array.isArray(issue.pages) ? issue.pages : [];

    for (let p = 1; p <= totalRealPages; p++) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'thumb-item';
      item.dataset.page = String(p);

      const preview = document.createElement('div');
      preview.className = 'thumb-preview';
      if (issue.type === 'images' && pagesArr[p - 1]) {
        preview.innerHTML = `<img src="${pagesArr[p - 1]}" alt="صفحة ${p}" loading="lazy" />`;
      } else {
        preview.textContent = String(p);
      }

      const label = document.createElement('div');
      label.className = 'thumb-label';
      label.textContent = p === 1 ? 'الغلاف (1)' : `صفحة ${p}`;

      item.appendChild(preview);
      item.appendChild(label);
      item.addEventListener('click', () => {
        goToRealPage(p);
        toggleThumbs(false);
      });
      grid.appendChild(item);
    }
  }

  function goToRealPage(realPage) {
    if (!pageFlip) return;
    pageFlip.turnToPage(realPageToSlot(realPage));
    updatePageUI();
  }

  function nextPage() {
    if (!pageFlip) return;
    if (isRtl) pageFlip.flipPrev('top');
    else pageFlip.flipNext('top');
  }

  function prevPage() {
    if (!pageFlip) return;
    if (isRtl) pageFlip.flipNext('top');
    else pageFlip.flipPrev('top');
  }

  function initFlipbookInstance(startRealPage = 1) {
    if (pageFlip) {
      try {
        pageFlip.destroy();
      } catch {}
      pageFlip = null;
    }

    const zoomContainer = document.getElementById('zoomContainer');
    let flipbookEl = document.getElementById('flipbook');
    if (!flipbookEl) {
      flipbookEl = document.createElement('div');
      flipbookEl.id = 'flipbook';
      zoomContainer.innerHTML = '';
      zoomContainer.appendChild(flipbookEl);
    } else {
      flipbookEl.innerHTML = '';
    }

    pageSlotElements = [];
    renderedPdfPages.clear();
    const pagesArr = Array.isArray(issue.pages) ? issue.pages : [];

    hasPaddingPage = isRtl && totalRealPages % 2 === 1;
    totalBookSlots = totalRealPages + (hasPaddingPage ? 1 : 0);

    for (let slot = 0; slot < totalBookSlots; slot++) {
      const pageDiv = document.createElement('div');
      pageDiv.className = 'page-sheet';
      if (slot === 0 || slot === totalBookSlots - 1) {
        pageDiv.dataset.density = 'hard';
        pageDiv.classList.add('--hard');
      }

      const inner = document.createElement('div');
      inner.className = 'page-sheet-inner';

      if (hasPaddingPage && slot === 0) {
        inner.style.background = '#0B1F3A';
        inner.innerHTML = `<div style="color:#8ECAE6;font-weight:700;font-size:0.9rem;opacity:0.7;">PHARMagazine</div>`;
      } else {
        const realPage = isRtl ? totalBookSlots - slot : slot + 1;
        if (issue.type === 'images') {
          const img = document.createElement('img');
          img.src = pagesArr[realPage - 1];
          img.alt = `صفحة ${realPage}`;
          inner.appendChild(img);
        } else {
          inner.innerHTML = `<div class="page-loading-placeholder"><div class="spinner" style="width:28px;height:28px;border-width:2.5px;"></div><span>صفحة ${realPage}</span></div>`;
        }
      }

      const shadow = document.createElement('div');
      shadow.className = 'page-spine-shadow';
      pageDiv.appendChild(inner);
      pageDiv.appendChild(shadow);
      flipbookEl.appendChild(pageDiv);
      pageSlotElements.push(pageDiv);
    }

    const { width, height, isMobile } = computeBookDimensions();
    pageFlip = new window.St.PageFlip(flipbookEl, {
      width,
      height,
      size: 'fixed',
      minWidth: 240,
      maxWidth: 1200,
      minHeight: 320,
      maxHeight: 1600,
      maxShadowOpacity: 0.48,
      showCover: true,
      mobileScrollSupport: false,
      usePortrait: isMobile,
      startPage: realPageToSlot(startRealPage),
      flippingTime: 780,
      drawShadow: true,
      useMouseEvents: true,
      swipeDistance: 28,
      showPageCorners: true,
    });

    pageFlip.loadFromHTML(pageSlotElements);
    pageFlip.on('flip', () => {
      playPageFlipSound();
      updatePageUI();
    });

    const slider = document.getElementById('pageSlider');
    slider.min = '1';
    slider.max = String(totalRealPages);
    slider.value = String(startRealPage);
    updatePageUI();

    setTimeout(() => {
      const hint = document.getElementById('flipHint');
      if (hint) hint.classList.add('fade');
    }, 5200);
  }

  function applyZoom(z) {
    currentZoom = Math.max(0.75, Math.min(2.2, Number(z.toFixed(2))));
    document.getElementById('zoomContainer').style.transform = `scale(${currentZoom})`;
    document.getElementById('zoomResetBtn').textContent = `${Math.round(currentZoom * 100)}%`;
  }

  function toggleThumbs(force) {
    const drawer = document.getElementById('thumbsDrawer');
    const willOpen = typeof force === 'boolean' ? force : !drawer.classList.contains('open');
    drawer.classList.toggle('open', willOpen);
    drawer.setAttribute('aria-hidden', String(!willOpen));
  }

  document.getElementById('nextPageBtn').addEventListener('click', nextPage);
  document.getElementById('prevPageBtn').addEventListener('click', prevPage);
  document.getElementById('nextArrow').addEventListener('click', nextPage);
  document.getElementById('prevArrow').addEventListener('click', prevPage);
  document.getElementById('firstPageBtn').addEventListener('click', () => goToRealPage(1));
  document.getElementById('lastPageBtn').addEventListener('click', () => goToRealPage(totalRealPages));
  document.getElementById('pageSlider').addEventListener('input', (e) => goToRealPage(Number(e.target.value)));
  document.getElementById('zoomInBtn').addEventListener('click', () => applyZoom(currentZoom + 0.2));
  document.getElementById('zoomOutBtn').addEventListener('click', () => applyZoom(currentZoom - 0.2));
  document.getElementById('zoomResetBtn').addEventListener('click', () => applyZoom(1));
  document.getElementById('thumbsToggleBtn').addEventListener('click', () => toggleThumbs());
  document.getElementById('closeThumbsBtn').addEventListener('click', () => toggleThumbs(false));

  document.getElementById('soundToggleBtn').addEventListener('click', function () {
    soundEnabled = !soundEnabled;
    this.classList.toggle('active', soundEnabled);
    document.getElementById('soundIcon').textContent = soundEnabled ? '🔊' : '🔇';
    showToast(soundEnabled ? 'تم تفعيل صوت تقليب الصفحات' : 'تم كتم الصوت');
  });

  document.getElementById('shareBtn').addEventListener('click', async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: issue ? issue.title : 'PHARMagazine', url: window.location.href });
      } else {
        await navigator.clipboard.writeText(window.location.href);
        showToast('تم نسخ رابط الإصدار بنجاح! 🔗');
      }
    } catch {
      showToast('تم نسخ الرابط');
    }
  });

  document.getElementById('fullscreenBtn').addEventListener('click', () => {
    const shell = document.getElementById('readerShell');
    if (!document.fullscreenElement) shell.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') isRtl ? nextPage() : prevPage();
    else if (e.key === 'ArrowRight') isRtl ? prevPage() : nextPage();
    else if (e.key === '+' || e.key === '=') applyZoom(currentZoom + 0.15);
    else if (e.key === '-') applyZoom(currentZoom - 0.15);
    else if (e.key === '0') applyZoom(1);
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!pageFlip || !issue) return;
      const currentReal = slotToRealPage(pageFlip.getCurrentPageIndex());
      initFlipbookInstance(currentReal);
    }, 260);
  });

  async function boot() {
    const loader = document.getElementById('readerLoader');
    const loaderText = document.getElementById('loaderText');

    try {
      const id = getIssueId();

      if (!id || id === SAMPLE_ISSUE.id || !isConfigured) {
        if (isConfigured && !id) {
          const { data } = await client
            .from('pharmag_issues')
            .select('*')
            .eq('published', true)
            .order('featured', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          issue = data || SAMPLE_ISSUE;
        } else {
          issue = SAMPLE_ISSUE;
        }
      } else {
        const { data, error } = await client.from('pharmag_issues').select('*').eq('id', id).maybeSingle();
        if (error || !data) throw new Error('لم يتم العثور على هذا الإصدار.');
        issue = data;
      }

      document.title = `${issue.title} | PHARMagazine`;
      document.getElementById('issueTitle').textContent = issue.title;
      document.getElementById('issueSubtitle').textContent = `العدد ${issue.issue_number || '-'} • PHARMagazine`;
      isRtl = issue.direction !== 'ltr';

      if (issue.allow_download && issue.pdf_url) {
        const dl = document.getElementById('downloadBtn');
        dl.href = issue.pdf_url;
        dl.style.display = 'inline-flex';
      }

      // Increment view counter in Supabase (non-sample issues)
      if (isConfigured && !issue.is_sample && issue.id) {
        client.rpc('pharmag_increment_views', { target_id: issue.id }).then(() => {});
      }

      if (issue.type === 'pdf' && issue.pdf_url) {
        loaderText.textContent = 'جاري تحميل ملف المجلة (PDF)...';
        pdfDoc = await window.pdfjsLib.getDocument({ url: issue.pdf_url, withCredentials: false }).promise;
        totalRealPages = pdfDoc.numPages;

        const firstPage = await pdfDoc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        aspectRatio = vp.width / vp.height;

        buildThumbnails();
        initFlipbookInstance(1);
        await renderPdfPage(1);
        if (totalRealPages >= 2) renderPdfPage(2);
        if (totalRealPages >= 3) renderPdfPage(3);
      } else if (Array.isArray(issue.pages) && issue.pages.length > 0) {
        totalRealPages = issue.pages.length;
        await new Promise((resolve) => {
          const probe = new Image();
          probe.onload = () => {
            if (probe.naturalWidth && probe.naturalHeight) {
              aspectRatio = probe.naturalWidth / probe.naturalHeight;
            }
            resolve();
          };
          probe.onerror = resolve;
          probe.src = issue.pages[0];
        });

        buildThumbnails();
        initFlipbookInstance(1);
      } else {
        throw new Error('لا توجد صفحات صالحة للعرض في هذا الإصدار.');
      }

      loader.classList.add('hidden');
    } catch (err) {
      loader.innerHTML = `
        <div style="font-size:2.4rem;">📖</div>
        <div style="font-weight:800;font-size:1.1rem;">${err.message || 'تعذر فتح الإصدار'}</div>
        <a href="./index.html" class="back-btn" style="margin-top:0.5rem;">العودة إلى الرئيسية</a>
      `;
    }
  }

  boot();
})();
