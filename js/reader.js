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
  let useRtlReversed = false; // Reversed array ONLY on desktop 2-page RTL spreads; natural order on mobile so Next/Prev animations are always forward/backward!
  let hasPaddingPage = false;
  let totalBookSlots = 0;
  let currentZoom = 1;
  let baseBookWidth = 360;
  let baseBookHeight = 510;
  let soundEnabled = true;
  let isPseudoFullscreen = false;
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

      const duration = 0.13;
      const bufferSize = Math.floor(audioCtx.sampleRate * duration);
      const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        const env = Math.sin((i / bufferSize) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env * 0.12;
      }

      const noise = audioCtx.createBufferSource();
      noise.buffer = buffer;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100, audioCtx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(2400, audioCtx.currentTime + duration);
      filter.Q.value = 1.1;

      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.28, audioCtx.currentTime);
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
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function getIssueId() {
    return new URLSearchParams(window.location.search).get('id');
  }

  function realPageToSlot(realPage) {
    const clamped = Math.max(1, Math.min(totalRealPages, realPage));
    return useRtlReversed ? totalBookSlots - clamped : clamped - 1;
  }

  function slotToRealPage(slotIdx) {
    const page = useRtlReversed ? totalBookSlots - slotIdx : slotIdx + 1;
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
      const targetWidth = window.innerWidth < 768 ? 1000 : 1250;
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
    const isFs = document.getElementById('readerShell').classList.contains('is-fullscreen');
    const padX = isMobile ? (isFs ? 12 : 18) : isFs ? 40 : 124;
    const padY = isMobile ? (isFs ? 74 : 20) : isFs ? 76 : 32;
    const availW = Math.max(240, stage.clientWidth - padX);
    const availH = Math.max(320, stage.clientHeight - padY);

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
    document.getElementById('fsPageIndicator').textContent = `${realPage} / ${totalRealPages}`;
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
    // On mobile (useRtlReversed=false): flipNext() plays forward page-peel animation!
    // On desktop RTL spread (useRtlReversed=true): flipPrev() turns left page right to next spread!
    if (useRtlReversed) pageFlip.flipPrev('top');
    else pageFlip.flipNext('top');
  }

  function prevPage() {
    if (!pageFlip) return;
    if (useRtlReversed) pageFlip.flipNext('top');
    else pageFlip.flipPrev('top');
  }

  function applyZoom(z) {
    currentZoom = Math.max(1, Math.min(2.4, Number(z.toFixed(2))));
    const stage = document.getElementById('readerStage');
    const spacer = document.getElementById('zoomSpacer');
    const container = document.getElementById('zoomContainer');

    if (currentZoom > 1.01) {
      stage.classList.add('is-zoomed');
      spacer.style.width = `${Math.round(baseBookWidth * currentZoom)}px`;
      spacer.style.height = `${Math.round(baseBookHeight * currentZoom)}px`;
      container.style.width = `${baseBookWidth}px`;
      container.style.height = `${baseBookHeight}px`;
      container.style.transform = `scale(${currentZoom})`;
    } else {
      currentZoom = 1;
      stage.classList.remove('is-zoomed');
      spacer.style.width = '';
      spacer.style.height = '';
      container.style.width = '';
      container.style.height = '';
      container.style.transform = 'scale(1)';
    }

    document.getElementById('zoomResetBtn').textContent = `${Math.round(currentZoom * 100)}%`;
  }

  function initFlipbookInstance(startRealPage = 1) {
    if (pageFlip) {
      try {
        pageFlip.destroy();
      } catch {}
      pageFlip = null;
    }

    applyZoom(1);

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

    const { width, height, isMobile } = computeBookDimensions();
    baseBookWidth = isMobile ? width : width * 2;
    baseBookHeight = height;

    // Key fix for Issue 1:
    // Mobile single-page portrait uses natural order so "التالي" ALWAYS plays forward peel animation
    // and "السابق" ALWAYS plays backward return animation.
    // Desktop 2-page spread uses authentic RTL book order (P2 right, P3 left).
    useRtlReversed = isRtl && !isMobile;

    pageSlotElements = [];
    renderedPdfPages.clear();
    const pagesArr = Array.isArray(issue.pages) ? issue.pages : [];

    hasPaddingPage = useRtlReversed && totalRealPages % 2 === 1;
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
        inner.style.background = '#0F223D';
        inner.innerHTML = `<div style="color:#8ECAE6;font-weight:700;font-size:0.9rem;opacity:0.7;">PHARMagazine</div>`;
      } else {
        const realPage = useRtlReversed ? totalBookSlots - slot : slot + 1;
        if (issue.type === 'images') {
          const img = document.createElement('img');
          img.src = pagesArr[realPage - 1];
          img.alt = `صفحة ${realPage}`;
          inner.appendChild(img);
        } else {
          inner.innerHTML = `<div class="page-loading-placeholder"><div class="spinner" style="width:26px;height:26px;border-width:2px;border-color:rgba(15,34,61,0.16);border-top-color:#0f223d;"></div><span>صفحة ${realPage}</span></div>`;
        }
      }

      const shadow = document.createElement('div');
      shadow.className = 'page-spine-shadow';
      pageDiv.appendChild(inner);
      pageDiv.appendChild(shadow);
      flipbookEl.appendChild(pageDiv);
      pageSlotElements.push(pageDiv);
    }

    pageFlip = new window.St.PageFlip(flipbookEl, {
      width,
      height,
      size: 'fixed',
      minWidth: 220,
      maxWidth: 1200,
      minHeight: 300,
      maxHeight: 1600,
      maxShadowOpacity: 0.44,
      showCover: true,
      mobileScrollSupport: false,
      usePortrait: isMobile,
      startPage: realPageToSlot(startRealPage),
      flippingTime: 720,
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
    }, 4500);
  }

  // Fullscreen toggle (works on iOS Safari, Android Chrome, and Desktop!)
  function setFullscreenState(enable) {
    const shell = document.getElementById('readerShell');
    const currentReal = pageFlip ? slotToRealPage(pageFlip.getCurrentPageIndex()) : 1;

    isPseudoFullscreen = enable;
    shell.classList.toggle('is-fullscreen', enable);

    if (enable) {
      const reqFs = shell.requestFullscreen || shell.webkitRequestFullscreen;
      if (reqFs && !document.fullscreenElement && !document.webkitFullscreenElement) {
        try {
          const p = reqFs.call(shell);
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {}
      }
    } else {
      const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
      if (exitFs && (document.fullscreenElement || document.webkitFullscreenElement)) {
        try {
          const p = exitFs.call(document);
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {}
      }
    }

    // Recalculate book size after bars hide/show so the page fills the full mobile screen!
    setTimeout(() => {
      if (issue) initFlipbookInstance(currentReal);
    }, 120);
  }

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && isPseudoFullscreen) {
      setFullscreenState(false);
    }
  });

  function toggleThumbs(force) {
    const drawer = document.getElementById('thumbsDrawer');
    const willOpen = typeof force === 'boolean' ? force : !drawer.classList.contains('open');
    drawer.classList.toggle('open', willOpen);
    drawer.setAttribute('aria-hidden', String(!willOpen));
  }

  // Two-finger pinch-to-zoom on mobile
  const stageEl = document.getElementById('readerStage');
  let pinchStartDist = 0;
  let pinchStartZoom = 1;

  stageEl.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDist = Math.hypot(dx, dy);
        pinchStartZoom = currentZoom;
      }
    },
    { passive: true }
  );

  stageEl.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const nextZoom = pinchStartZoom * (dist / pinchStartDist);
        applyZoom(nextZoom);
      }
    },
    { passive: true }
  );

  stageEl.addEventListener('touchend', () => {
    pinchStartDist = 0;
  });

  // Wire controls
  document.getElementById('nextPageBtn').addEventListener('click', nextPage);
  document.getElementById('prevPageBtn').addEventListener('click', prevPage);
  document.getElementById('nextArrow').addEventListener('click', nextPage);
  document.getElementById('prevArrow').addEventListener('click', prevPage);
  document.getElementById('fsNextBtn').addEventListener('click', nextPage);
  document.getElementById('fsPrevBtn').addEventListener('click', prevPage);
  document.getElementById('fsExitBtn').addEventListener('click', () => setFullscreenState(false));
  document.getElementById('fullscreenBtn').addEventListener('click', () => setFullscreenState(!isPseudoFullscreen));

  document.getElementById('firstPageBtn').addEventListener('click', () => goToRealPage(1));
  document.getElementById('lastPageBtn').addEventListener('click', () => goToRealPage(totalRealPages));
  document.getElementById('pageSlider').addEventListener('input', (e) => goToRealPage(Number(e.target.value)));
  document.getElementById('zoomInBtn').addEventListener('click', () => applyZoom(currentZoom + 0.25));
  document.getElementById('zoomOutBtn').addEventListener('click', () => applyZoom(currentZoom - 0.25));
  document.getElementById('zoomResetBtn').addEventListener('click', () => applyZoom(1));
  document.getElementById('thumbsToggleBtn').addEventListener('click', () => toggleThumbs());
  document.getElementById('closeThumbsBtn').addEventListener('click', () => toggleThumbs(false));

  document.getElementById('soundToggleBtn').addEventListener('click', function () {
    soundEnabled = !soundEnabled;
    this.classList.toggle('active', soundEnabled);
    document.getElementById('soundOnIcon').style.display = soundEnabled ? 'block' : 'none';
    document.getElementById('soundOffIcon').style.display = soundEnabled ? 'none' : 'block';
    showToast(soundEnabled ? 'تم تفعيل صوت تقليب الصفحات' : 'تم كتم الصوت');
  });

  document.getElementById('shareBtn').addEventListener('click', async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: issue ? issue.title : 'PHARMagazine', url: window.location.href });
      } else {
        await navigator.clipboard.writeText(window.location.href);
        showToast('تم نسخ رابط العدد');
      }
    } catch {
      showToast('تم نسخ الرابط');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isPseudoFullscreen) {
      setFullscreenState(false);
    } else if (e.key === 'ArrowLeft') {
      isRtl ? nextPage() : prevPage();
    } else if (e.key === 'ArrowRight') {
      isRtl ? prevPage() : nextPage();
    } else if (e.key === '+' || e.key === '=') {
      applyZoom(currentZoom + 0.2);
    } else if (e.key === '-') {
      applyZoom(currentZoom - 0.2);
    } else if (e.key === '0') {
      applyZoom(1);
    }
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
        if (error || !data) throw new Error('لم يتم العثور على هذا العدد.');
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

      if (isConfigured && !issue.is_sample && issue.id) {
        client.rpc('pharmag_increment_views', { target_id: issue.id }).then(() => {});
      }

      if (issue.type === 'pdf' && issue.pdf_url) {
        loaderText.textContent = 'جاري تحميل ملف العدد (PDF)...';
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
        throw new Error('لا توجد صفحات صالحة للعرض في هذا العدد.');
      }

      loader.classList.add('hidden');
    } catch (err) {
      loader.innerHTML = `
        <div style="font-weight:700;font-size:1.05rem;">${err.message || 'تعذر فتح العدد'}</div>
        <a href="./index.html" class="back-btn" style="margin-top:0.5rem;">العودة إلى الأرشيف</a>
      `;
    }
  }

  boot();
})();
