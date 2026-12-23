(function () {
  if (window.__NPB_STUDIO_BOOTED__) return;
  window.__NPB_STUDIO_BOOTED__ = true;
  const $ = (id) => document.getElementById(id);
  const isHttp = location.protocol === 'http:' || location.protocol === 'https:';

  const canvas = $('previewCanvas');
  const photoInput = $('photoInput');
  const headlineInput = $('headlineInput');
  const captionOutput = $('captionOutput');
  const copyCaptionBtn = $('copyCaptionBtn');
  const dropzone = $('dropzone');
  const dzTitle = $('dzTitle');
  const resetBtn = $('resetPhoto');
  const regenBtn = $('regenCaptionBtn');
  const topicBadge = $('topicBadge');

  let activeMode = 'manual';
  let adminToken = sessionStorage.getItem('npb_admin_token') || '';
  let adminVerified = false;
  let pendingPinCallback = null;

  let captionEditedManually = false;
  let debounceTimer = null;
  let activeController = null;

  const manualState = {
    photo: null,
    photoCandidates: [],
    headline: '',
    zoom: 1,
    panX: 0,
    panY: 0,
  };

  const queueState = {
    items: [],
    stockPhotos: [],
    filter: 'pending_review',
    selectedId: null,
    activePhotoImg: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    autoFetchTime: '07:00',
    dailyTarget: 20,
    fbConnected: false,
  };

  const assets = { fullWhite: null };

  const params = new URLSearchParams(location.search);
  if (params.get('headline')) {
    headlineInput.value = params.get('headline');
    manualState.headline = headlineInput.value;
  }

  if (window.NPB_ASSETS) {
    $('brandThumb').src = window.NPB_ASSETS.badge;
  }

  function getActiveCanvasState() {
    if (activeMode === 'auto') {
      const sel = queueState.items.find((it) => it.id === queueState.selectedId);
      return {
        photo: queueState.activePhotoImg,
        headline: sel ? sel.headline : 'Pilih Berita di Antrean Kiri untuk *Pratinjau Frame*',
        zoom: queueState.zoom,
        panX: queueState.panX,
        panY: queueState.panY,
      };
    }
    return manualState;
  }

  function renderCanvas() {
    const st = getActiveCanvasState();
    window.BeritaKilat.render(canvas, st, assets, 'bogor-kilat');
    if (activeMode === 'manual') {
      resetBtn.hidden = !manualState.photo || (manualState.zoom === 1 && manualState.panX === 0 && manualState.panY === 0);
    }
  }

  function setMode(mode) {
    activeMode = mode;
    $('tabManualBtn').classList.toggle('active', mode === 'manual');
    $('tabAutoBtn').classList.toggle('active', mode === 'auto');
    $('manualPane').hidden = mode !== 'manual';
    $('autoPane').hidden = mode !== 'auto';
    if (mode === 'auto' && isHttp) refreshQueue();
    renderCanvas();
  }

  $('tabManualBtn').addEventListener('click', () => setMode('manual'));
  $('tabAutoBtn').addEventListener('click', () => setMode('auto'));
  if (params.get('tab') === 'auto') setMode('auto');

  function showToast(msg, isErr = false) {
    const el = $('autoToast');
    el.textContent = msg;
    el.className = isErr ? 'toast err' : 'toast';
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => (el.hidden = true), 4500);
  }

  function loadImageUrl(url) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  function updateAdminBadgeUI() {
    const btn = $('adminLockBtn');
    if (adminVerified) {
      btn.textContent = '🔓 Verified';
      btn.classList.add('verified');
    } else {
      btn.textContent = '🔒 PIN';
      btn.classList.remove('verified');
    }
  }

  async function checkAuthStatus() {
    if (!isHttp) return;
    try {
      const resp = await fetch('/api/auth/status', { headers: { 'X-Admin-Token': adminToken } });
      const data = await resp.json();
      adminVerified = Boolean(data.verified);
      queueState.fbConnected = Boolean(data.fbConnected);
      queueState.autoFetchTime = data.autoFetchTime || '07:00';
      queueState.dailyTarget = data.dailyTarget || 20;
      $('pinHint').innerHTML = data.isDefaultPin
        ? 'PIN awal localhost adalah <b>1234</b> (bisa diganti di menu ⚙ Jadwal &amp; FB).'
        : 'Masukkan PIN Admin yang sudah Anda atur.';
      if ($('aiKeyBanner') && typeof data === 'object' && data && 'hasAiKey' in data) { $('aiKeyBanner').hidden = Boolean(data.hasAiKey); }
      updateAdminBadgeUI();
      updateAutoHeaderUI();
    } catch {}
  }

  function ensureAdminVerified(onSuccess) {
    if (!isHttp) {
      showToast('Jalankan melalui jalankan-localhost.bat / node server.js untuk memakai fitur otomasi.', true);
      return;
    }
    if (adminVerified && adminToken) {
      onSuccess();
      return;
    }
    pendingPinCallback = onSuccess;
    $('pinInput').value = '';
    $('pinModal').hidden = false;
    setTimeout(() => $('pinInput').focus(), 60);
  }

  $('adminLockBtn').addEventListener('click', () => {
    if (adminVerified) {
      adminToken = '';
      adminVerified = false;
      sessionStorage.removeItem('npb_admin_token');
      if ($('aiKeyBanner') && typeof data === 'object' && data && 'hasAiKey' in data) { $('aiKeyBanner').hidden = Boolean(data.hasAiKey); }
      updateAdminBadgeUI();
      showToast('Sesi verifikasi Admin dikunci kembali.');
    } else {
      ensureAdminVerified(() => showToast('Verifikasi Admin aktif.'));
    }
  });

  $('closePinModalBtn').addEventListener('click', () => {
    $('pinModal').hidden = true;
    pendingPinCallback = null;
  });

  async function submitPinVerification() {
    const pin = $('pinInput').value.trim();
    if (!pin) return;
    try {
      const resp = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        const msg = data.error || data.errorMessage || `Gagal verifikasi (HTTP ${resp.status})`;
        $('pinHint').innerHTML = `<b style="color:#dc2626">${msg}</b>`;
        return;
      }
      adminToken = data.token;
      adminVerified = true;
      sessionStorage.setItem('npb_admin_token', adminToken);
      if ($('aiKeyBanner') && typeof data === 'object' && data && 'hasAiKey' in data) { $('aiKeyBanner').hidden = Boolean(data.hasAiKey); }
      updateAdminBadgeUI();
      $('pinModal').hidden = true;
      const cb = pendingPinCallback;
      pendingPinCallback = null;
      if (cb) cb();
    } catch {
      $('pinHint').textContent = 'Gagal menghubungi server.';
    }
  }

  $('submitPinBtn').addEventListener('click', submitPinVerification);
  $('pinInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitPinVerification();
  });

  $('manualAutoPhotoBtn').addEventListener('click', async () => {
    if (!isHttp) {
      alert('Jalankan aplikasi lewat jalankan-localhost.bat (http://localhost:3000) agar pencari foto otomatis aktif.');
      return;
    }
    const q = manualState.headline.trim();
    if (!q) {
      headlineInput.focus();
      return;
    }
    const btn = $('manualAutoPhotoBtn');
    const old = btn.textContent;
    btn.textContent = '⏳ Mencari foto...';
    try {
      const resp = await fetch(`/api/photo-search?q=${encodeURIComponent(q)}`);
      const data = await resp.json();
      if (data.ok && data.candidates && data.candidates.length) {
        manualState.photoCandidates = data.candidates;
        const strip = $('manualPhotoStrip');
        strip.innerHTML = '';
        strip.hidden = false;
        data.candidates.forEach((url, i) => {
          const im = document.createElement('img');
          im.src = url;
          im.className = 'stock-thumb' + (i === 0 ? ' active' : '');
          im.addEventListener('click', async () => {
            strip.querySelectorAll('.stock-thumb').forEach((t) => t.classList.remove('active'));
            im.classList.add('active');
            const loaded = await loadImageUrl(url);
            if (loaded) {
              manualState.photo = loaded;
              manualState.zoom = 1;
              manualState.panX = 0;
              manualState.panY = 0;
              dzTitle.textContent = 'Foto otomatis sesuai headline aktif';
              renderCanvas();
            }
          });
          strip.appendChild(im);
        });
        for (const candUrl of data.candidates) {
          const loaded = await loadImageUrl(candUrl);
          if (loaded) {
            manualState.photo = loaded;
            manualState.zoom = 1;
            manualState.panX = 0;
            manualState.panY = 0;
            dzTitle.textContent = 'Foto otomatis sesuai headline aktif';
            renderCanvas();
            break;
          }
        }
      }
    } finally {
      btn.textContent = old;
    }
  });

  $('manualGenZBtn').addEventListener('click', async () => {
    const raw = headlineInput.value.trim();
    if (!raw || !isHttp) return;
    const btn = $('manualGenZBtn');
    const old = btn.textContent;
    btn.textContent = '✦ Menyusun hook...';
    try {
      const resp = await fetch('/api/rewrite-headline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headline: raw }),
      });
      const data = await resp.json();
      if (data.ok && data.headline) {
        headlineInput.value = data.headline;
        manualState.headline = data.headline;
        renderCanvas();
        scheduleAICaption();
      }
    } finally {
      btn.textContent = old;
    }
  });

  function updateAutoHeaderUI() {
    const ft = queueState.autoFetchTime || '07:00';
    const dt = Number(queueState.dailyTarget) || 20;
    $('scheduleInfoLabel').innerHTML = `⏰ Update Pagi: <b>${ft} WIB</b> (${dt} berita/hari)`;
    const fbEl = $('fbStatusBadge');
    if (queueState.fbConnected) {
      fbEl.className = 'dot-status live';
      fbEl.innerHTML = '<i></i><span>FB Page Terhubung</span>';
    } else {
      fbEl.className = 'dot-status';
      fbEl.innerHTML = '<i></i><span>Mode Simulasi Lokal</span>';
    }
  }

  function toLocalDatetimeValue(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatHourWib(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function renderStockStrip(item) {
    const strip = $('stockStrip');
    strip.innerHTML = '';
    const urls = [];
    const seen = new Set();

    if (item && Array.isArray(item.photoCandidates)) {
      item.photoCandidates.forEach((u) => {
        if (u && !seen.has(u)) {
          seen.add(u);
          urls.push({ url: u, title: 'Foto media massa / Google sesuai berita' });
        }
      });
    }
    if (item && item.photoUrl && !seen.has(item.photoUrl)) {
      seen.add(item.photoUrl);
      urls.unshift({ url: item.photoUrl, title: 'Foto terpilih' });
    }
    queueState.stockPhotos.forEach((sp) => {
      if (!seen.has(sp.url)) {
        seen.add(sp.url);
        urls.push({ url: sp.url, title: `Stok Lokal: ${sp.filename}` });
      }
    });

    urls.forEach((entry) => {
      const im = document.createElement('img');
      im.src = entry.url;
      im.title = entry.title;
      im.className = 'stock-thumb' + (item && entry.url === item.photoUrl ? ' active' : '');
      im.addEventListener('click', () => selectPhotoForActiveQueueItem(entry.url));
      strip.appendChild(im);
    });
  }

  async function selectQueueItem(id) {
    queueState.selectedId = id;
    queueState.zoom = 1;
    queueState.panX = 0;
    queueState.panY = 0;
    renderQueueList();

    const item = queueState.items.find((it) => it.id === id);
    const insp = $('itemInspector');
    if (!item) {
      insp.hidden = true;
      queueState.activePhotoImg = null;
      renderCanvas();
      return;
    }

    insp.hidden = false;
    $('inspSourceName').textContent = `Sumber Fakta: ${item.sourceName || 'Media Nasional'}${item.trusted ? ' ✓' : ''}`;
    $('inspSourceLink').href = item.sourceLink || '#';
    $('inspRawOrigin').textContent = item.rawTitle ? `Judul asal sumber: "${item.rawTitle}"` : '';
    $('inspHeadline').value = item.headline || '';
    $('inspCaption').value = item.caption || '';
    $('inspScheduleTime').value = toLocalDatetimeValue(item.scheduledFor);
    renderStockStrip(item);

    let loadedImg = await loadImageUrl(item.photoUrl);
    if (!loadedImg && Array.isArray(item.photoCandidates)) {
      for (const candUrl of item.photoCandidates) {
        if (candUrl === item.photoUrl) continue;
        loadedImg = await loadImageUrl(candUrl);
        if (loadedImg) {
          item.photoUrl = candUrl;
          renderStockStrip(item);
          break;
        }
      }
    }
    queueState.activePhotoImg = loadedImg;
    renderCanvas();
  }

  async function selectPhotoForActiveQueueItem(photoUrl) {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    item.photoUrl = photoUrl;
    renderStockStrip(item);
    queueState.activePhotoImg = await loadImageUrl(photoUrl);
    renderCanvas();
    if (adminVerified) {
      fetch('/api/news/item', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
        body: JSON.stringify({ id: item.id, photoUrl }),
      }).catch(() => {});
    }
  }

  $('inspRefindPhotoBtn').addEventListener('click', async () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item || !isHttp) return;
    const btn = $('inspRefindPhotoBtn');
    const old = btn.textContent;
    btn.textContent = '⏳ Mencari...';
    try {
      const resp = await fetch(
        `/api/photo-search?q=${encodeURIComponent(item.headline)}&raw=${encodeURIComponent(item.rawTitle || '')}`
      );
      const data = await resp.json();
      if (data.ok && data.candidates && data.candidates.length) {
        item.photoCandidates = data.candidates;
        await selectPhotoForActiveQueueItem(data.candidates[0]);
      }
    } finally {
      btn.textContent = old;
    }
  });

  $('inspRewriteHeadBtn').addEventListener('click', async () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item || !isHttp) return;
    const btn = $('inspRewriteHeadBtn');
    const old = btn.textContent;
    btn.textContent = '✦ Menyusun...';
    try {
      const resp = await fetch('/api/rewrite-headline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          headline: item.rawTitle || item.headline,
          context: item.articleExcerpt || '',
        }),
      });
      const data = await resp.json();
      if (data.ok && data.headline) {
        item.headline = data.headline;
        $('inspHeadline').value = data.headline;
        renderCanvas();
        renderQueueList();
      }
    } finally {
      btn.textContent = old;
    }
  });

  function getFilteredQueueItems() {
    if (queueState.filter === 'approved') {
      return queueState.items.filter((it) => it.status === 'scheduled' || it.status === 'published');
    }
    return queueState.items.filter((it) => it.status === queueState.filter);
  }

  function renderQueueList() {
    const pendingCount = queueState.items.filter((it) => it.status === 'pending_review').length;
    const approvedCount = queueState.items.filter((it) => it.status === 'scheduled' || it.status === 'published').length;
    const rejectedCount = queueState.items.filter((it) => it.status === 'rejected').length;

    $('pendingBadge').textContent = String(pendingCount);
    $('fltPending').textContent = `Menunggu (${pendingCount})`;
    $('fltApproved').textContent = `Terjadwal (${approvedCount})`;
    $('fltRejected').textContent = `Ditolak (${rejectedCount})`;

    $('batchApproveWrap').hidden = !(queueState.filter === 'pending_review' && pendingCount > 1);
    $('approveAllBtn').textContent = `✓ Verifikasi & Jadwalkan Semua (${pendingCount} Berita)`;

    const listEl = $('queueList');
    const filtered = getFilteredQueueItems();
    listEl.innerHTML = '';

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'q-empty';
      empty.innerHTML =
        queueState.filter === 'pending_review'
          ? 'Belum ada draft menunggu verifikasi.<br>Klik <b>🔄 Tarik Berita Relatable &amp; Cari Foto Otomatis</b> di atas (atau tunggu update otomatis pukul 07:00 WIB).'
          : 'Belum ada berita pada tab ini.';
      listEl.appendChild(empty);
      return;
    }

    const statusLabel = {
      pending_review: 'Menunggu Izin',
      scheduled: 'Terjadwal',
      published: 'Tayang',
      rejected: 'Ditolak',
    };

    filtered.forEach((it) => {
      const card = document.createElement('div');
      card.className = 'q-card' + (it.id === queueState.selectedId ? ' selected' : '');
      card.innerHTML = `
        <div class="q-meta">
          <span>📅 ${formatHourWib(it.scheduledFor)} • ${it.topic || 'Relatable'}</span>
          <span class="q-badge ${it.status}">${statusLabel[it.status] || it.status}</span>
        </div>
        <div class="q-title">${(it.headline || '').replace(/\*/g, '')}</div>
      `;
      card.addEventListener('click', () => selectQueueItem(it.id));
      listEl.appendChild(card);
    });
  }

  document.querySelectorAll('.pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      queueState.filter = btn.dataset.filter;
      const filtered = getFilteredQueueItems();
      renderQueueList();
      selectQueueItem(filtered[0] ? filtered[0].id : null);
    });
  });

  async function refreshQueue() {
    if (!isHttp) return;
    try {
      const resp = await fetch('/api/news/queue');
      const data = await resp.json();
      if (!data.ok) return;
      queueState.items = data.items || [];
      queueState.stockPhotos = data.stockPhotos || [];
      queueState.autoFetchTime = data.autoFetchTime || '07:00';
      queueState.dailyTarget = data.dailyTarget || 20;
      queueState.fbConnected = Boolean(data.fbConnected);
      updateAutoHeaderUI();
      renderQueueList();

      const filtered = getFilteredQueueItems();
      if (!queueState.selectedId || !filtered.some((it) => it.id === queueState.selectedId)) {
        await selectQueueItem(filtered[0] ? filtered[0].id : null);
      } else {
        await selectQueueItem(queueState.selectedId);
      }
    } catch {}
  }

  $('fetchNowBtn').addEventListener('click', () => {
    ensureAdminVerified(async () => {
      const btn = $('fetchNowBtn');
      const old = btn.textContent;
      btn.disabled = true;
      const baseScope = $('newsScopeSelect').value || 'all';
      const targetTotal = Math.max(1, Math.min(25, Number(queueState.dailyTarget) || 20));
      const batchSize = 4;
      let totalFetched = 0;

      try {
        for (let offset = 0; offset < targetTotal; offset += batchSize) {
          const isAppend = offset > 0;
          const want = Math.min(batchSize, targetTotal - offset);
          btn.textContent = `⏳ Menyiapkan berita & foto (${totalFetched}/${targetTotal})...`;

          const resp = await fetch('/api/news/fetch-now', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Admin-Token': adminToken,
            },
            body: JSON.stringify({
              count: want,
              scope: isAppend ? `${baseScope}+append` : baseScope,
            }),
          });
          const data = await resp.json();
          if (resp.status === 401) {
            adminVerified = false;
            updateAdminBadgeUI();
            throw new Error('Sesi PIN berakhir, silakan klik lagi untuk verifikasi.');
          }
          if (!resp.ok || !data.ok) throw new Error(data.error || 'Gagal menarik berita');

          const got = Number(data.fetchedCount) || 0;
          totalFetched += got;
          queueState.items = data.items || [];
          queueState.stockPhotos = data.stockPhotos || queueState.stockPhotos;
          queueState.filter = 'pending_review';
          document.querySelectorAll('.pill-btn').forEach((b) => b.classList.toggle('active', b.dataset.filter === 'pending_review'));
          renderQueueList();

          if (!isAppend) {
            const first = getFilteredQueueItems()[0];
            if (first) await selectQueueItem(first.id);
          }

          if (got < want) break;
        }

        showToast(`Berhasil menyiapkan ${totalFetched} berita ringan Gen-Z beserta kronologi & foto media!`);
      } catch (err) {
        if (totalFetched > 0) {
          showToast(`Berhasil memuat ${totalFetched} berita (sebagian batch terhenti: ${err.message}).`);
        } else {
          showToast(err.message, true);
        }
      } finally {
        btn.disabled = false;
        btn.textContent = old;
      }
    });
  });

  $('inspHeadline').addEventListener('input', () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    item.headline = $('inspHeadline').value;
    renderCanvas();
    renderQueueList();
  });

  $('inspCaption').addEventListener('input', () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    item.caption = $('inspCaption').value;
  });

  $('inspScheduleTime').addEventListener('change', () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item || !$('inspScheduleTime').value) return;
    item.scheduledFor = new Date($('inspScheduleTime').value).toISOString();
    renderQueueList();
  });

  $('inspPhotoUpload').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = async (ev) => {
      await selectPhotoForActiveQueueItem(ev.target.result);
    };
    r.readAsDataURL(file);
  });

  $('inspAiRewriteBtn').addEventListener('click', async () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    const btn = $('inspAiRewriteBtn');
    const old = btn.textContent;
    btn.textContent = '✦ AI sedang menulis...';
    try {
      const res = await window.BeritaKilatSEO.generateWithAI(item.headline, {
        bypassCache: true,
        context: item.articleExcerpt || item.rawTitle || '',
      });
      if (res.caption) {
        item.caption = res.caption;
        if (res.topic) item.topic = res.topic;
        $('inspCaption').value = res.caption;
        renderQueueList();
      }
    } finally {
      btn.textContent = old;
    }
  });

  async function renderQueueItemToPngDataUrl(item) {
    const off = document.createElement('canvas');
    off.width = 1080;
    off.height = 1350;
    let photoImg =
      item.id === queueState.selectedId && queueState.activePhotoImg
        ? queueState.activePhotoImg
        : await loadImageUrl(item.photoUrl);

    if (!photoImg && Array.isArray(item.photoCandidates)) {
      for (const u of item.photoCandidates) {
        photoImg = await loadImageUrl(u);
        if (photoImg) break;
      }
    }

    window.BeritaKilat.render(
      off,
      {
        photo: photoImg,
        headline: item.headline,
        zoom: item.id === queueState.selectedId ? queueState.zoom : 1,
        panX: item.id === queueState.selectedId ? queueState.panX : 0,
        panY: item.id === queueState.selectedId ? queueState.panY : 0,
      },
      assets,
      'bogor-kilat'
    );
    return off.toDataURL('image/png');
  }

  async function approveItem(item, publishNow = false) {
    const pngDataUrl = await renderQueueItemToPngDataUrl(item);
    const resp = await fetch('/api/news/approve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken,
      },
      body: JSON.stringify({
        id: item.id,
        headline: item.headline,
        caption: item.caption,
        scheduledFor: item.scheduledFor,
        publishNow,
        renderedPngDataUrl: pngDataUrl,
      }),
    });
    const data = await resp.json();
    if (resp.status === 401) {
      adminVerified = false;
      if ($('aiKeyBanner') && typeof data === 'object' && data && 'hasAiKey' in data) { $('aiKeyBanner').hidden = Boolean(data.hasAiKey); }
      updateAdminBadgeUI();
      throw new Error('Verifikasi PIN diperlukan ulang.');
    }
    if (!resp.ok || !data.ok) throw new Error(data.error || 'Gagal menyetujui berita');
    const idx = queueState.items.findIndex((x) => x.id === item.id);
    if (idx !== -1) queueState.items[idx] = data.item;
    return data;
  }

  $('approveItemBtn').addEventListener('click', () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    ensureAdminVerified(async () => {
      const btn = $('approveItemBtn');
      btn.disabled = true;
      try {
        const res = await approveItem(item, false);
        showToast(res.message);
        renderQueueList();
        const next = getFilteredQueueItems()[0];
        await selectQueueItem(next ? next.id : null);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  });

  $('publishNowBtn').addEventListener('click', () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    ensureAdminVerified(async () => {
      const btn = $('publishNowBtn');
      btn.disabled = true;
      try {
        const res = await approveItem(item, true);
        showToast(res.message);
        renderQueueList();
        const next = getFilteredQueueItems()[0];
        await selectQueueItem(next ? next.id : null);
      } catch (err) {
        showToast(err.message, true);
      } finally {
        btn.disabled = false;
      }
    });
  });

  $('rejectItemBtn').addEventListener('click', () => {
    const item = queueState.items.find((it) => it.id === queueState.selectedId);
    if (!item) return;
    ensureAdminVerified(async () => {
      try {
        const resp = await fetch('/api/news/item', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
          body: JSON.stringify({ id: item.id, status: 'rejected' }),
        });
        const data = await resp.json();
        if (resp.ok && data.ok) {
          item.status = 'rejected';
          showToast('Berita dipindahkan ke daftar Ditolak.');
          renderQueueList();
          const next = getFilteredQueueItems()[0];
          await selectQueueItem(next ? next.id : null);
        }
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  $('approveAllBtn').addEventListener('click', () => {
    ensureAdminVerified(async () => {
      const pending = queueState.items.filter((it) => it.status === 'pending_review');
      if (!pending.length) return;
      const btn = $('approveAllBtn');
      btn.disabled = true;
      let okCount = 0;
      try {
        for (let i = 0; i < pending.length; i++) {
          btn.textContent = `⏳ Menjadwalkan (${i + 1}/${pending.length})...`;
          await approveItem(pending[i], false);
          okCount++;
        }
        showToast(`Berhasil menyetujui & menjadwalkan ${okCount} berita!`);
        renderQueueList();
        await selectQueueItem(null);
      } catch (err) {
        showToast(`Berhenti pada berita ke-${okCount + 1}: ${err.message}`, true);
        renderQueueList();
      } finally {
        btn.disabled = false;
      }
    });
  });

  $('openAdminSettingsBtn').addEventListener('click', () => {
    ensureAdminVerified(async () => {
      try {
        const resp = await fetch('/api/auth/status', { headers: { 'X-Admin-Token': adminToken } });
        const st = await resp.json();
        $('cfgFetchTime').value = st.autoFetchTime || '07:00';
        $('cfgDailyTarget').value = st.dailyTarget || 20;
        $('cfgFbPageId').value = st.fbPageId || '';
        $('cfgFbToken').value = st.fbConnected ? '***' : '';
        $('cfgNewPin').value = '';
      } catch {}
      $('adminSettingsModal').hidden = false;
    });
  });

  $('closeAdminSettingsBtn').addEventListener('click', () => ($('adminSettingsModal').hidden = true));

  $('saveAdminSettingsBtn').addEventListener('click', async () => {
    try {
      const resp = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
        body: JSON.stringify({
          autoFetchTime: $('cfgFetchTime').value,
          dailyTarget: Number($('cfgDailyTarget').value) || 20,
          fbPageId: $('cfgFbPageId').value.trim(),
          fbPageAccessToken: $('cfgFbToken').value.trim(),
          newAdminPin: $('cfgNewPin').value.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan');
      if (data.token) {
        adminToken = data.token;
        sessionStorage.setItem('npb_admin_token', adminToken);
      }
      if (data.fbConnected !== undefined) queueState.fbConnected = Boolean(data.fbConnected);
      if (data.autoFetchTime) queueState.autoFetchTime = data.autoFetchTime;
      if (data.dailyTarget) queueState.dailyTarget = Number(data.dailyTarget) || 20;
      updateAutoHeaderUI();
      $('adminSettingsModal').hidden = true;
      showToast(data.message || 'Pengaturan berhasil disimpan.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('uploadStockInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        $('stockUploadStatus').textContent = 'Mengunggah foto...';
        const resp = await fetch('/api/stock/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
          body: JSON.stringify({
            filename: file.name,
            category: $('stockCatSelect').value,
            dataUrl: ev.target.result,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || 'Gagal unggah');
        queueState.stockPhotos = data.stockPhotos;
        $('stockUploadStatus').innerHTML = `✓ Tersimpan sebagai <b>${data.photo.filename}</b>.`;
        const sel = queueState.items.find((it) => it.id === queueState.selectedId);
        if (sel) renderStockStrip(sel);
      } catch (err) {
        $('stockUploadStatus').textContent = err.message;
      }
    };
    reader.readAsDataURL(file);
  });

  async function runAICaption({ force = false, bypassCache = false } = {}) {
    if (captionEditedManually && !force) return;
    captionEditedManually = false;

    const clean = window.BeritaKilatSEO.cleanHeadline(manualState.headline);
    if (activeController) {
      activeController.abort();
      activeController = null;
    }

    if (!clean) {
      captionOutput.value = '';
      copyCaptionBtn.disabled = true;
      regenBtn.hidden = true;
      topicBadge.classList.remove('loading');
      topicBadge.textContent = '✦ Menunggu headline...';
      return;
    }

    if (clean.length < 8) {
      topicBadge.classList.remove('loading');
      topicBadge.textContent = '✦ Ketik lebih lengkap...';
      return;
    }

    const controller = new AbortController();
    activeController = controller;
    topicBadge.classList.add('loading');
    topicBadge.textContent = '✦ AI menyusun caption...';

    try {
      const res = await window.BeritaKilatSEO.generateWithAI(manualState.headline, {
        signal: controller.signal,
        bypassCache,
      });
      if (controller.signal.aborted) return;

      captionOutput.value = res.caption || '';
      copyCaptionBtn.disabled = !res.caption;
      regenBtn.hidden = !res.caption;
      topicBadge.classList.remove('loading');
      topicBadge.textContent = res.isAI ? `✦ AI • ${res.topic}` : `Offline • ${res.topic}`;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      topicBadge.classList.remove('loading');
      topicBadge.textContent = 'Gagal memuat AI';
    }
  }

  function scheduleAICaption() {
    clearTimeout(debounceTimer);
    const clean = window.BeritaKilatSEO.cleanHeadline(manualState.headline);
    if (!clean) {
      runAICaption({ force: true });
      return;
    }
    if (!captionEditedManually) {
      topicBadge.classList.add('loading');
      topicBadge.textContent = '✦ Menunggu selesai mengetik...';
    }
    debounceTimer = setTimeout(() => runAICaption(), 650);
  }

  function loadManualPhotoFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        if (activeMode === 'auto' && queueState.selectedId) {
          selectPhotoForActiveQueueItem(e.target.result);
          return;
        }
        manualState.photo = img;
        manualState.zoom = 1;
        manualState.panX = 0;
        manualState.panY = 0;
        dzTitle.textContent = file.name || 'Foto berhasil dimuat';
        renderCanvas();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  photoInput.addEventListener('change', (e) => loadManualPhotoFile(e.target.files[0]));

  ['dragenter', 'dragover'].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    })
  );
  ['dragleave', 'drop'].forEach((ev) =>
    dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
    })
  );
  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      loadManualPhotoFile(e.dataTransfer.files[0]);
    }
  });

  window.addEventListener('paste', (e) => {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    const imgItem = Array.from(items).find((it) => it.type.startsWith('image/'));
    if (imgItem) loadManualPhotoFile(imgItem.getAsFile());
  });

  headlineInput.addEventListener('input', () => {
    manualState.headline = headlineInput.value;
    renderCanvas();
    scheduleAICaption();
  });

  captionOutput.addEventListener('input', () => {
    captionEditedManually = Boolean(captionOutput.value.trim());
    regenBtn.hidden = !captionOutput.value.trim() && !manualState.headline.trim();
    copyCaptionBtn.disabled = !captionOutput.value.trim();
    if (captionEditedManually) {
      topicBadge.classList.remove('loading');
      topicBadge.textContent = 'Diedit manual';
    }
  });

  regenBtn.addEventListener('click', () => {
    captionEditedManually = false;
    runAICaption({ force: true, bypassCache: true });
  });

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  canvas.addEventListener('pointerdown', (e) => {
    const hasImg = activeMode === 'auto' ? queueState.activePhotoImg : manualState.photo;
    if (!hasImg) {
      if (activeMode === 'manual') photoInput.click();
      return;
    }
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.classList.add('dragging');
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    const hasImg = activeMode === 'auto' ? queueState.activePhotoImg : manualState.photo;
    if (!dragging || !hasImg) return;
    const target = activeMode === 'auto' ? queueState : manualState;
    const rect = canvas.getBoundingClientRect();
    const dx = (e.clientX - lastX) / rect.width;
    const dy = (e.clientY - lastY) / rect.height;
    lastX = e.clientX;
    lastY = e.clientY;
    target.panX = Math.max(-1, Math.min(1, target.panX + dx * 2.4));
    target.panY = Math.max(-1, Math.min(1, target.panY + dy * 2.4));
    renderCanvas();
  });

  const stopDrag = () => {
    dragging = false;
    canvas.classList.remove('dragging');
  };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  canvas.addEventListener('wheel', (e) => {
    const hasImg = activeMode === 'auto' ? queueState.activePhotoImg : manualState.photo;
    if (!hasImg) return;
    e.preventDefault();
    const target = activeMode === 'auto' ? queueState : manualState;
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    target.zoom = Math.max(1, Math.min(2.8, +(target.zoom + delta).toFixed(2)));
    renderCanvas();
  }, { passive: false });

  resetBtn.addEventListener('click', () => {
    manualState.zoom = 1;
    manualState.panX = 0;
    manualState.panY = 0;
    renderCanvas();
  });

  const aiModal = $('aiModal');
  const providerSelect = $('aiProviderSelect');

  function syncModalFieldVisibility() {
    const v = providerSelect.value;
    $('geminiFields').hidden = !(v === 'auto' || v === 'gemini');
    $('openaiFields').hidden = v !== 'groq';
    $('ollamaFields').hidden = v !== 'ollama';
  }
  providerSelect.addEventListener('change', syncModalFieldVisibility);

  async function openAiModal() {
    const local = window.BeritaKilatSEO.getLocalSettings();
    providerSelect.value = local.provider || 'auto';
    $('geminiModelInput').value = local.geminiModel || 'gemini-2.5-flash';
    $('geminiKeyInput').value = local.geminiKey || '';
    $('openaiBaseInput').value = local.openaiBaseUrl || 'https://api.groq.com/openai/v1';
    $('openaiModelInput').value = local.openaiModel || 'llama-3.3-70b-versatile';
    $('openaiKeyInput').value = local.openaiKey || '';
    $('ollamaBaseInput').value = local.ollamaBaseUrl || 'http://127.0.0.1:11434';
    $('ollamaModelInput').value = local.ollamaModel || 'llama3.2';

    if (isHttp) {
      try {
        const resp = await fetch('/api/ai-config');
        if (resp.ok) {
          const srv = await resp.json();
          providerSelect.value = srv.provider || 'auto';
          $('geminiModelInput').value = srv.geminiModel || 'gemini-2.5-flash';
          $('geminiKeyInput').value = srv.hasGeminiKey ? '***' : '';
          $('openaiBaseInput').value = srv.openaiBaseUrl || 'https://api.groq.com/openai/v1';
          $('openaiModelInput').value = srv.openaiModel || 'llama-3.3-70b-versatile';
          $('openaiKeyInput').value = srv.hasOpenaiKey ? '***' : '';
          $('ollamaBaseInput').value = srv.ollamaBaseUrl || 'http://127.0.0.1:11434';
          $('ollamaModelInput').value = srv.ollamaModel || 'llama3.2';
        }
      } catch {}
    }

    syncModalFieldVisibility();
    aiModal.hidden = false;
  }

  if ($('aiKeyBanner')) {
    $('aiKeyBanner').addEventListener('click', openAiModal);
  }
  $('openAiModalBtn').addEventListener('click', openAiModal);
  $('closeAiModalBtn').addEventListener('click', () => (aiModal.hidden = true));

  $('saveAiModalBtn').addEventListener('click', async () => {
    const payload = {
      provider: providerSelect.value,
      geminiModel: $('geminiModelInput').value.trim(),
      geminiKey: $('geminiKeyInput').value.trim(),
      openaiBaseUrl: $('openaiBaseInput').value.trim(),
      openaiModel: $('openaiModelInput').value.trim(),
      openaiKey: $('openaiKeyInput').value.trim(),
      ollamaBaseUrl: $('ollamaBaseInput').value.trim(),
      ollamaModel: $('ollamaModelInput').value.trim(),
    };

    const localUpdate = { ...payload };
    if (localUpdate.geminiKey === '***') delete localUpdate.geminiKey;
    if (localUpdate.openaiKey === '***') delete localUpdate.openaiKey;
    window.BeritaKilatSEO.saveLocalSettings(localUpdate);

    if (isHttp) {
      try {
        await fetch('/api/ai-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        checkAuthStatus();
      } catch {}
    }

    aiModal.hidden = true;
    if (manualState.headline.trim()) {
      captionEditedManually = false;
      runAICaption({ force: true, bypassCache: true });
    }
  });

  copyCaptionBtn.addEventListener('click', async () => {
    if (!captionOutput.value) return;
    try {
      await navigator.clipboard.writeText(captionOutput.value);
      const old = copyCaptionBtn.textContent;
      copyCaptionBtn.textContent = '✓ Caption Tersalin';
      setTimeout(() => (copyCaptionBtn.textContent = old), 2000);
    } catch {
      captionOutput.select();
      document.execCommand('copy');
    }
  });

  $('downloadBtn').addEventListener('click', () => {
    renderCanvas();
    const st = getActiveCanvasState();
    const slug = (st.headline || 'narasi-bogor')
      .replace(/\*/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 42) || 'narasi-bogor';

    canvas.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nb-${slug}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
  });

  $('copyImgBtn').addEventListener('click', () => {
    const btn = $('copyImgBtn');
    canvas.toBlob(async (blob) => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        const old = btn.textContent;
        btn.textContent = '✓ Tersalin';
        setTimeout(() => (btn.textContent = old), 2000);
      } catch {
        btn.textContent = 'Gunakan Unduh';
        setTimeout(() => (btn.textContent = 'Salin Foto'), 2000);
      }
    }, 'image/png');
  });

  checkAuthStatus();
  renderQueueList();
  if (isHttp) refreshQueue();
  renderCanvas();
  if (manualState.headline.trim()) runAICaption({ force: true });
  if (document.fonts) document.fonts.ready.then(renderCanvas);

  // ======================== TAHAP 2: TOOLS UJI KONEKSI FB & GENERATOR TOKEN PERMANEN ========================
  (function injectTahap2FacebookTools() {
    const tokenInput = $('cfgFbToken');
    if (!tokenInput || $('fbToolsBox')) return;

    const box = document.createElement('div');
    box.id = 'fbToolsBox';
    box.style.cssText = 'margin-top:8px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;display:flex;flex-direction:column;gap:8px';
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn-secondary" id="testFbConnBtn" style="padding:7px 11px;font-size:11.5px">🔌 Uji Koneksi Halaman Facebook</button>
        <button type="button" class="link-btn" id="togglePermTokenBtn">🔑 Ubah Token 1 Jam Jadi Permanen</button>
      </div>
      <div id="fbConnResult" class="hint" style="margin:0" hidden></div>
      <div id="permTokenPanel" style="border-top:1px dashed #cbd5e1;padding-top:8px;margin-top:2px" hidden>
        <div class="hint" style="margin:0 0 8px">Masukkan App ID, App Secret, &amp; User Token singkat dari <b>Meta Graph API Explorer</b> untuk mengambil <b>Token Halaman Permanen (Never-Expiring)</b> otomatis:</div>
        <div class="row-2" style="margin-bottom:7px">
          <input type="text" id="exAppId" placeholder="Meta App ID" style="padding:7px 9px;font-size:12px">
          <input type="password" id="exAppSecret" placeholder="Meta App Secret" style="padding:7px 9px;font-size:12px">
        </div>
        <input type="password" id="exShortToken" placeholder="User Access Token singkat (EAAG...)" style="padding:7px 9px;font-size:12px;margin-bottom:7px">
        <button type="button" class="btn-primary" id="runExchangeTokenBtn" style="width:100%;padding:8px 12px;font-size:11.5px">⚡ Ambil Page ID &amp; Token Permanen Otomatis</button>
      </div>
    `;
    tokenInput.parentElement.appendChild(box);

    $('togglePermTokenBtn').addEventListener('click', () => {
      $('permTokenPanel').hidden = !$('permTokenPanel').hidden;
    });

    $('testFbConnBtn').addEventListener('click', async () => {
      const resEl = $('fbConnResult');
      resEl.hidden = false;
      resEl.style.color = '#334155';
      resEl.textContent = '⏳ Menghubungi Meta Graph API...';
      try {
        const resp = await fetch('/api/fb/verify-connection', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
          body: JSON.stringify({
            fbPageId: $('cfgFbPageId').value.trim(),
            fbPageAccessToken: $('cfgFbToken').value.trim(),
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || 'Koneksi gagal');
        resEl.style.color = '#15803d';
        const fol = data.followers !== null ? ` (${Number(data.followers).toLocaleString('id-ID')} pengikut)` : '';
        resEl.innerHTML = `✓ <b>Terhubung!</b> Halaman: <b>${data.pageName}</b>${fol} — ID: <code>${data.pageId}</code>`;
      } catch (err) {
        resEl.style.color = '#dc2626';
        resEl.textContent = `✕ ${err.message}`;
      }
    });

    $('runExchangeTokenBtn').addEventListener('click', async () => {
      const resEl = $('fbConnResult');
      resEl.hidden = false;
      resEl.style.color = '#334155';
      resEl.textContent = '⏳ Menukar token permanen ke server Meta...';
      try {
        const resp = await fetch('/api/fb/exchange-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Token': adminToken },
          body: JSON.stringify({
            appId: $('exAppId').value.trim(),
            appSecret: $('exAppSecret').value.trim(),
            shortUserToken: $('exShortToken').value.trim(),
            targetPageId: $('cfgFbPageId').value.trim(),
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || 'Gagal menukar token');
        $('cfgFbPageId').value = data.pageId;
        $('cfgFbToken').value = data.permanentPageToken;
        $('permTokenPanel').hidden = true;
        resEl.style.color = '#15803d';
        resEl.innerHTML = `✓ Token Permanen Halaman <b>${data.pageName}</b> berhasil diambil! Klik <b>Simpan Pengaturan</b> di bawah untuk menyimpannya.`;
      } catch (err) {
        resEl.style.color = '#dc2626';
        resEl.textContent = `✕ ${err.message}`;
      }
    });
  })();
})();
