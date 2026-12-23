/**
 * Hybrid Storage Adapter (Supabase Cloud PostgreSQL/Storage + Local JSON Fallback)
 * - Di Netlify (ketika SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY terpasang): menyimpan antrean
 *   dan gambar PNG secara permanen ke Supabase via REST API (tanpa perlu npm install package berat!).
 * - Di Localhost (jika Supabase belum diisi): otomatis memakai penyimpanan lokal QueueStore.
 */
const crypto = require('crypto');
const LocalStore = require('./queue-store.js');

function normalizeSupabaseBaseUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return '';
  const dashMatch = s.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dashMatch) return `https://${dashMatch[1]}.supabase.co`;
  try {
    return new URL(s).origin;
  } catch {
    return s.replace(/\/+$/, '').replace(/\/(rest|storage|auth)\/v1$/i, '');
  }
}

function isSupabaseConfigured(env = process.env) {
  return Boolean(
    normalizeSupabaseBaseUrl(env.SUPABASE_URL) &&
    (env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  );
}

// Token Verifikasi Admin STATELESS (berbasis HMAC dari ADMIN_PIN sehingga bekerja stabil di Serverless Netlify!)
function createStatelessAdminToken(pin) {
  const ts = Date.now();
  const payload = `nbadmin:${ts}`;
  const sig = crypto
    .createHmac('sha256', `narasi-bogor-auth:${pin}`)
    .update(payload)
    .digest('hex');
  return Buffer.from(`${payload}:${sig}`).toString('base64url');
}

function verifyStatelessAdminToken(token, currentPin) {
  if (!token || !currentPin) return false;
  try {
    const decoded = Buffer.from(String(token), 'base64url').toString('utf8');
    const [prefix, tsStr, sig] = decoded.split(':');
    if (prefix !== 'nbadmin' || !tsStr || !sig) return false;
    const ts = Number(tsStr);
    if (!ts || Date.now() - ts > 12 * 3600 * 1000) return false;
    const expected = crypto
      .createHmac('sha256', `narasi-bogor-auth:${currentPin}`)
      .update(`${prefix}:${tsStr}`)
      .digest('hex');
    if (sig.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

function sbHeaders(serviceKey, extra = {}) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function rowToItem(r) {
  return {
    id: r.id,
    status: r.status,
    headline: r.headline,
    rawTitle: r.raw_title || '',
    topic: r.topic || '',
    stockCategory: r.stock_category || 'kota',
    photoUrl: r.photo_url || '',
    photoCandidates: Array.isArray(r.photo_candidates) ? r.photo_candidates : [],
    photoQuery: r.photo_query || '',
    articleExcerpt: r.article_excerpt || '',
    caption: r.caption || '',
    sourceName: r.source_name || '',
    sourceLink: r.source_link || '',
    trusted: r.trusted !== false,
    publishedAt: r.published_at,
    scheduledFor: r.scheduled_for,
    createdAt: r.created_at,
    verifiedAt: r.verified_at,
    renderedPngUrl: r.rendered_png_url || null,
    fbPostId: r.fb_post_id || null,
    publishMode: r.publish_mode || null,
    publishMessage: r.publish_message || null,
  };
}

function itemToRow(it) {
  const row = {};
  if (it.id !== undefined) row.id = it.id;
  if (it.status !== undefined) row.status = it.status;
  if (it.headline !== undefined) row.headline = it.headline;
  if (it.rawTitle !== undefined) row.raw_title = it.rawTitle;
  if (it.topic !== undefined) row.topic = it.topic;
  if (it.stockCategory !== undefined) row.stock_category = it.stockCategory;
  if (it.photoUrl !== undefined) row.photo_url = it.photoUrl;
  if (it.photoCandidates !== undefined) row.photo_candidates = it.photoCandidates;
  if (it.photoQuery !== undefined) row.photo_query = it.photoQuery;
  if (it.articleExcerpt !== undefined) row.article_excerpt = it.articleExcerpt;
  if (it.caption !== undefined) row.caption = it.caption;
  if (it.sourceName !== undefined) row.source_name = it.sourceName;
  if (it.sourceLink !== undefined) row.source_link = it.sourceLink;
  if (it.trusted !== undefined) row.trusted = it.trusted;
  if (it.publishedAt !== undefined) row.published_at = it.publishedAt;
  if (it.scheduledFor !== undefined) row.scheduled_for = it.scheduledFor;
  if (it.createdAt !== undefined) row.created_at = it.createdAt;
  if (it.verifiedAt !== undefined) row.verified_at = it.verifiedAt;
  if (it.renderedPngUrl !== undefined) row.rendered_png_url = it.renderedPngUrl;
  if (it.fbPostId !== undefined) row.fb_post_id = it.fbPostId;
  if (it.publishMode !== undefined) row.publish_mode = it.publishMode;
  if (it.publishMessage !== undefined) row.publish_message = it.publishMessage;
  return row;
}

async function loadQueueState(env = process.env) {
  if (!isSupabaseConfigured(env)) {
    return { mode: 'local', ...LocalStore.loadState() };
  }

  const base = normalizeSupabaseBaseUrl(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();

  const [itemsResp, metaResp] = await Promise.all([
    fetch(`${base}/rest/v1/news_queue?select=*&order=created_at.desc&limit=100`, {
      headers: sbHeaders(key),
    }),
    fetch(`${base}/rest/v1/system_meta?key=eq.scheduler_state&select=value`, {
      headers: sbHeaders(key),
    }),
  ]);

  if (!itemsResp.ok) {
    const errTxt = await itemsResp.text();
    throw new Error(`Supabase error (${itemsResp.status}): ${errTxt.slice(0, 160)}`);
  }

  const rows = await itemsResp.json();
  const metaRows = metaResp.ok ? await metaResp.json() : [];
  const meta = (metaRows[0] && metaRows[0].value) || {};

  return {
    mode: 'supabase',
    lastAutoFetchDate: meta.lastAutoFetchDate || null,
    lastFetchAt: meta.lastFetchAt || null,
    dailyTarget: Number(env.DAILY_TARGET) || 20,
    autoFetchHour: env.AUTO_FETCH_TIME || '07:00',
    items: rows.map(rowToItem),
  };
}

async function replacePendingWithFreshItems(
  fetchedList,
  slots,
  { markAutoDate = null, append = false, env = process.env } = {}
) {
  if (!isSupabaseConfigured(env)) {
    if (append) {
      const s = LocalStore.loadState();
      const added = fetchedList.map((item, idx) => ({
        id: `npb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        status: 'pending_review',
        headline: item.headline,
        rawTitle: item.rawTitle,
        topic: item.topic,
        stockCategory: item.stockCategory,
        photoUrl: item.photoUrl || LocalStore.pickStockPhotoForCategory(item.stockCategory),
        photoCandidates: Array.isArray(item.photoCandidates) ? item.photoCandidates : [],
        photoQuery: item.photoQuery || '',
        articleExcerpt: item.articleExcerpt || '',
        caption: item.caption,
        sourceName: item.sourceName,
        sourceLink: item.sourceLink,
        trusted: item.trusted,
        publishedAt: item.publishedAt,
        scheduledFor: slots[idx] || new Date(Date.now() + (idx + 1) * 3600 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
        verifiedAt: null,
        fbPostId: null,
        publishMode: null,
      }));
      s.items = [...s.items, ...added].slice(0, 120);
      s.lastFetchAt = new Date().toISOString();
      if (markAutoDate) s.lastAutoFetchDate = markAutoDate;
      LocalStore.saveState(s);
      return { addedCount: added.length, state: s };
    }
    const res = LocalStore.addFetchedItemsToQueue(fetchedList, slots);
    if (markAutoDate) {
      const s = LocalStore.loadState();
      s.lastAutoFetchDate = markAutoDate;
      LocalStore.saveState(s);
    }
    return { addedCount: res.addedCount, state: LocalStore.loadState() };
  }

  const base = normalizeSupabaseBaseUrl(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const nowIso = new Date().toISOString();

  // 1. Bersihkan draft pending_review lama yang belum disetujui (kecuali mode append batch bertahap)
  if (!append) {
    await fetch(`${base}/rest/v1/news_queue?status=eq.pending_review`, {
      method: 'DELETE',
      headers: sbHeaders(key),
    });
  }

  // 2. Masukkan batch berita baru
  const newRows = fetchedList.map((item, idx) =>
    itemToRow({
      id: `nb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: 'pending_review',
      headline: item.headline,
      rawTitle: item.rawTitle,
      topic: item.topic,
      stockCategory: item.stockCategory,
      photoUrl: item.photoUrl || '',
      photoCandidates: Array.isArray(item.photoCandidates) ? item.photoCandidates : [],
      photoQuery: item.photoQuery || '',
      articleExcerpt: item.articleExcerpt || '',
      caption: item.caption,
      sourceName: item.sourceName,
      sourceLink: item.sourceLink,
      trusted: item.trusted !== false,
      publishedAt: item.publishedAt,
      scheduledFor: slots[idx] || new Date(Date.now() + (idx + 1) * 3600 * 1000).toISOString(),
      createdAt: nowIso,
    })
  );

  if (newRows.length > 0) {
    const insResp = await fetch(`${base}/rest/v1/news_queue`, {
      method: 'POST',
      headers: sbHeaders(key, { Prefer: 'return=minimal' }),
      body: JSON.stringify(newRows),
    });
    if (!insResp.ok) {
      const errTxt = await insResp.text();
      throw new Error(`Gagal menyimpan draft ke Supabase: ${errTxt.slice(0, 160)}`);
    }
  }

  // 3. Catat waktu fetch terakhir di system_meta
  const metaPayload = {
    key: 'scheduler_state',
    value: {
      lastFetchAt: nowIso,
      lastAutoFetchDate: markAutoDate || null,
    },
    updated_at: nowIso,
  };
  await fetch(`${base}/rest/v1/system_meta`, {
    method: 'POST',
    headers: sbHeaders(key, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(metaPayload),
  });

  const updatedState = await loadQueueState(env);
  return { addedCount: newRows.length, state: updatedState };
}

async function patchItem(id, patch, env = process.env) {
  if (!isSupabaseConfigured(env)) {
    return LocalStore.updateQueueItem(id, patch);
  }
  const base = normalizeSupabaseBaseUrl(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const rowPatch = itemToRow(patch);

  const resp = await fetch(`${base}/rest/v1/news_queue?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: sbHeaders(key, { Prefer: 'return=representation' }),
    body: JSON.stringify(rowPatch),
  });
  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Gagal update item Supabase: ${errTxt.slice(0, 160)}`);
  }
  const rows = await resp.json();
  if (!rows[0]) throw new Error('Item berita tidak ditemukan di database.');
  return rowToItem(rows[0]);
}

async function removeItem(id, env = process.env) {
  if (!isSupabaseConfigured(env)) {
    return LocalStore.deleteQueueItem(id);
  }
  const base = normalizeSupabaseBaseUrl(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  await fetch(`${base}/rest/v1/news_queue?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: sbHeaders(key),
  });
  return loadQueueState(env);
}

async function storeRenderedPng(itemId, pngDataUrl, env = process.env) {
  const m = /^data:image\/png;base64,(.+)$/i.exec(pngDataUrl || '');
  if (!m) throw new Error('Format gambar PNG hasil render tidak valid');
  const buffer = Buffer.from(m[1], 'base64');

  if (!isSupabaseConfigured(env)) {
    return LocalStore.saveRenderedPostPng(itemId, pngDataUrl);
  }

  const base = normalizeSupabaseBaseUrl(env.SUPABASE_URL);
  const key = env.SUPABASE_SERVICE_ROLE_KEY.trim();
  const fileName = `post-${itemId}.png`;

  const upResp = await fetch(`${base}/storage/v1/object/scheduled-posts/${encodeURIComponent(fileName)}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'image/png',
      'x-upsert': 'true',
    },
    body: buffer,
  });

  const publicUrl = upResp.ok
    ? `${base}/storage/v1/object/public/scheduled-posts/${encodeURIComponent(fileName)}`
    : null;

  return {
    fileName,
    publicUrl,
    buffer,
  };
}

module.exports = {
  isSupabaseConfigured,
  createStatelessAdminToken,
  verifyStatelessAdminToken,
  loadQueueState,
  replacePendingWithFreshItems,
  patchItem,
  removeItem,
  storeRenderedPng,
  listLocalStockPhotos: LocalStore.listStockPhotos,
  pickLocalStockForCategory: LocalStore.pickStockPhotoForCategory,
};
