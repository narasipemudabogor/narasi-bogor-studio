/**
 * Netlify Serverless API Function (/.netlify/functions/api)
 * Menangani seluruh endpoint /api/* ketika di-hosting gratis di Netlify + Supabase + Meta Graph API!
 */
const Persona = require('../../templates/ai-persona.js');
const NewsFetcher = require('../../services/logical-news-engine.js');
const PhotoFinder = require('../../services/photo-finder.js');
const CloudStore = require('../../services/cloud-store.js');
const FbPublisher = require('../../services/fb-publisher.js');
const Runtime = require('../../services/cloud-runtime.js');

function jsonRes(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
}

exports.handler = async (event) => {
  const cfg = Runtime.getRuntimeConfig();
  let rawPath = event.path || '';
  if (event.rawUrl) {
    try {
      rawPath = new URL(event.rawUrl).pathname;
    } catch {}
  }
  const urlPath =
    rawPath
      .replace(/^\/\.netlify\/functions\/api/, '/api')
      .replace(/^\/api\/api(\/|$)/, '/api$1')
      .replace(/\/+$/, '') || '/api';
  const method = (event.httpMethod || 'GET').toUpperCase();
  const query = event.queryStringParameters || {};
  const headers = Object.fromEntries(
    Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
  );

  const parseBody = () => {
    if (!event.body) return {};
    const str = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    return JSON.parse(str);
  };

  const checkAdmin = () => {
    const tok = headers['x-admin-token'] || '';
    return CloudStore.verifyStatelessAdminToken(tok, cfg.ADMIN_PIN);
  };

  try {
    if (urlPath === '/api/health' && method === 'GET') {
      return jsonRes(200, {
        ok: true,
        hosting: 'netlify-serverless',
        database: CloudStore.isSupabaseConfigured(cfg) ? 'supabase' : 'ephemeral-warning',
        fbConnected: Boolean(cfg.FB_PAGE_ID && cfg.FB_PAGE_ACCESS_TOKEN),
        hasAiKey: Boolean(cfg.GEMINI_API_KEY || cfg.OPENAI_API_KEY),
      });
    }

    // Image Proxy Anti-CORS di Serverless Netlify (dikembalikan dalam base64 binary)
    if (urlPath === '/api/photo-proxy' && method === 'GET') {
      const target = query.url || '';
      if (!/^https?:\/\//i.test(target)) {
        return { statusCode: 400, body: 'URL foto tidak valid' };
      }
      const originReferer = new URL(target).origin + '/';
      const upstream = await fetch(target, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
          Referer: originReferer,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(9500),
      });
      const ctype = upstream.headers.get('content-type') || '';
      if (!upstream.ok || !ctype.startsWith('image/')) {
        return { statusCode: 502, body: 'Gagal memuat gambar sumber' };
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      return {
        statusCode: 200,
        headers: {
          'Content-Type': ctype,
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=3600',
        },
        body: buf.toString('base64'),
        isBase64Encoded: true,
      };
    }

    if (urlPath === '/api/photo-search' && method === 'GET') {
      const found = await PhotoFinder.findPhotosForNews({
        headline: query.q || '',
        rawTitle: query.raw || query.q || '',
        fallbackLocalUrl: CloudStore.pickLocalStockForCategory('kota'),
      });
      return jsonRes(200, { ok: true, ...found });
    }

    if (urlPath === '/api/auth/status' && method === 'GET') {
      return jsonRes(200, {
        ok: true,
        verified: checkAdmin(),
        cloudMode: CloudStore.isSupabaseConfigured(cfg) ? 'supabase' : 'local',
        hasAiKey: Boolean(cfg.GEMINI_API_KEY || cfg.OPENAI_API_KEY),
        fbConnected: Boolean(cfg.FB_PAGE_ID && cfg.FB_PAGE_ACCESS_TOKEN),
        fbPageId: cfg.FB_PAGE_ID || '',
        autoFetchTime: cfg.AUTO_FETCH_TIME || '07:00',
        dailyTarget: Number(cfg.DAILY_TARGET) || 20,
        isDefaultPin: cfg.ADMIN_PIN === '1234',
      });
    }

    if (urlPath === '/api/auth/verify' && method === 'POST') {
      const body = parseBody();
      const expectedPin = String(cfg.ADMIN_PIN || '1234').trim();
      if (String(body.pin || '').trim() !== expectedPin) {
        const hint =
          expectedPin === '1234'
            ? 'PIN salah (masih memakai PIN standar 1234).'
            : `PIN salah (masukkan PIN ${expectedPin.length} karakter yang Anda atur di ADMIN_PIN Netlify).`;
        return jsonRes(403, { ok: false, error: hint });
      }
      return jsonRes(200, { ok: true, token: CloudStore.createStatelessAdminToken(expectedPin) });
    }

    // Uji Koneksi Halaman Facebook & Tukar Token Permanen
    if (urlPath === '/api/fb/verify-connection' && method === 'POST') {
      if (!checkAdmin()) return jsonRes(401, { ok: false, needAuth: true, error: 'PIN diperlukan.' });
      const body = parseBody();
      const pageId = (body.fbPageId || '').trim() || cfg.FB_PAGE_ID;
      const token =
        body.fbPageAccessToken && body.fbPageAccessToken !== '***'
          ? body.fbPageAccessToken.trim()
          : cfg.FB_PAGE_ACCESS_TOKEN;
      const info = await FbPublisher.verifyFacebookPageConnection({
        fbPageId: pageId,
        fbPageAccessToken: token,
      });
      return jsonRes(200, info);
    }

    if (urlPath === '/api/fb/exchange-token' && method === 'POST') {
      if (!checkAdmin()) return jsonRes(401, { ok: false, needAuth: true, error: 'PIN diperlukan.' });
      const body = parseBody();
      const exchanged = await FbPublisher.exchangeForPermanentPageToken({
        appId: body.appId,
        appSecret: body.appSecret,
        shortUserToken: body.shortUserToken,
        targetPageId: body.targetPageId,
      });
      return jsonRes(200, { ok: true, ...exchanged });
    }

    // Endpoint Webhook Cron Eksternal (misal GitHub Actions pukul 07:00 WIB dengan CRON_SECRET)
    if (urlPath === '/api/cron/morning-fetch' && (method === 'POST' || method === 'GET')) {
      const secret = headers['x-cron-secret'] || query.secret || '';
      if (!cfg.CRON_SECRET || secret !== cfg.CRON_SECRET) {
        if (!checkAdmin()) return jsonRes(401, { ok: false, error: 'CRON_SECRET tidak valid' });
      }
      const todayWib = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
      const resFetch = await Runtime.executeNewsFetchAndStore({
        count: Number(query.count) || Number(cfg.DAILY_TARGET) || 20,
        scope: query.scope || 'all',
        markAutoDate: todayWib,
        cfg,
      });
      return jsonRes(200, { ok: true, fetchedCount: resFetch.fetchedCount });
    }

    if (urlPath === '/api/news/queue' && method === 'GET') {
      const state = await CloudStore.loadQueueState(cfg);
      state.items = (state.items || []).map((it) => ({
        ...it,
        headline: NewsFetcher.normalizeNotAllCaps(it.headline || ''),
      }));
      return jsonRes(200, {
        ok: true,
        cloudMode: state.mode,
        autoFetchTime: cfg.AUTO_FETCH_TIME || '07:00',
        dailyTarget: Number(cfg.DAILY_TARGET) || 20,
        fbConnected: Boolean(cfg.FB_PAGE_ID && cfg.FB_PAGE_ACCESS_TOKEN),
        stockPhotos: CloudStore.listLocalStockPhotos(),
        ...state,
      });
    }

    if (urlPath === '/api/news/fetch-now' && method === 'POST') {
      if (!checkAdmin()) return jsonRes(401, { ok: false, needAuth: true, error: 'Verifikasi PIN Admin diperlukan.' });
      const body = parseBody();
      // Di Netlify Free (timeout ketat), default per klik batch 10-20; batasi aman agar selesai cepat
      const resFetch = await Runtime.executeNewsFetchAndStore({
        count: body.count || 12,
        scope: body.scope || 'all',
        cfg,
      });
      return jsonRes(200, {
        ok: true,
        fetchedCount: resFetch.fetchedCount,
        stockPhotos: CloudStore.listLocalStockPhotos(),
        ...resFetch.state,
      });
    }

    if (urlPath === '/api/news/item' && method === 'PATCH') {
      if (!checkAdmin()) return jsonRes(401, { ok: false, needAuth: true, error: 'PIN diperlukan.' });
      const body = parseBody();
      const allowed = {};
      for (const k of ['headline', 'caption', 'photoUrl', 'photoCandidates', 'scheduledFor', 'status', 'topic']) {
        if (body[k] !== undefined) allowed[k] = body[k];
      }
      const updated = await CloudStore.patchItem(body.id, allowed, cfg);
      return jsonRes(200, { ok: true, item: updated });
    }

    if (urlPath === '/api/news/item' && method === 'DELETE') {
      if (!checkAdmin()) return jsonRes(401, { ok: false, needAuth: true, error: 'PIN diperlukan.' });
      const body = parseBody();
      const state = await CloudStore.removeItem(body.id, cfg);
      return jsonRes(200, { ok: true, items: state.items });
    }

    if (urlPath === '/api/news/approve' && method === 'POST') {
      if (!checkAdmin()) return jsonRes(401, { ok: false, needAuth: true, error: 'Verifikasi PIN Admin diperlukan.' });
      const body = parseBody();
      if (!body.id || !body.renderedPngDataUrl) {
        return jsonRes(400, { ok: false, error: 'ID berita dan gambar hasil render diperlukan.' });
      }
      const storedPng = await CloudStore.storeRenderedPng(body.id, body.renderedPngDataUrl, cfg);

      const pubResult = await FbPublisher.publishOrScheduleToFacebook({
        pngBuffer: storedPng.buffer,
        publicPngUrl: storedPng.publicUrl,
        caption: body.caption || '',
        scheduledForIso: body.scheduledFor,
        publishNow: Boolean(body.publishNow),
        fbPageId: cfg.FB_PAGE_ID,
        fbPageAccessToken: cfg.FB_PAGE_ACCESS_TOKEN,
      });

      const updated = await CloudStore.patchItem(
        body.id,
        {
          headline: body.headline,
          caption: body.caption,
          scheduledFor: pubResult.effectiveScheduleIso,
          status: body.publishNow ? 'published' : 'scheduled',
          verifiedAt: new Date().toISOString(),
          renderedPngUrl: storedPng.publicUrl,
          fbPostId: pubResult.fbPostId,
          publishMode: pubResult.mode,
          publishMessage: pubResult.message,
        },
        cfg
      );

      return jsonRes(200, {
        ok: true,
        item: updated,
        simulated: pubResult.simulated,
        message: pubResult.message,
      });
    }

    if (urlPath === '/api/rewrite-headline' && method === 'POST') {
      const body = parseBody();
      const raw = String(body.headline || '').trim();
      const context = String(body.context || '').trim();
      if (!raw) return jsonRes(400, { ok: false, error: 'Headline kosong' });
      try {
        const prompt = `${Persona.HEADLINE_AND_CAPTION_ITEM_PROMPT}\n\nUbah judul ini menjadi headline baru yang logis, selaras dengan konteks peristiwanya, bikin orang berhenti scroll & relate, TIDAK CAPSLOCK SEMUA, dan beri 1 tanda *...* pada frasa inti.\nBalas HANYA JSON: {"headline": "..."}\n\nJudul Asli: "${raw}"${context ? `\nKonteks Berita: "${context}"` : ''}`;
        const obj = await Runtime.callCloudAIJson(prompt, cfg);
        if (obj && obj.headline) {
          return jsonRes(200, {
            ok: true,
            headline: NewsFetcher.validateOrFallbackHeadline(obj.headline, raw, context ? [context] : []),
          });
        }
      } catch {}
      return jsonRes(200, {
        ok: true,
        headline: NewsFetcher.buildLogicalLeadHeadline(raw, context ? [context] : []),
      });
    }

    if (urlPath === '/api/generate-caption' && method === 'POST') {
      const body = parseBody();
      const resCap = await Runtime.generateCaptionCloud(body.headline, body.context || '', cfg);
      return jsonRes(200, { ok: true, ...resCap });
    }

    if (urlPath === '/api/ai-config' && method === 'GET') {
      return jsonRes(200, {
        provider: cfg.AI_PROVIDER,
        geminiModel: cfg.GEMINI_MODEL,
        hasGeminiKey: Boolean(cfg.GEMINI_API_KEY),
        openaiBaseUrl: cfg.OPENAI_BASE_URL,
        openaiModel: cfg.OPENAI_MODEL,
        hasOpenaiKey: Boolean(cfg.OPENAI_API_KEY),
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        ollamaModel: 'llama3.2',
      });
    }

    if ((urlPath === '/api/admin/settings' || urlPath === '/api/ai-config') && method === 'POST') {
      return jsonRes(200, {
        ok: true,
        cloudReadOnlyEnv: true,
        message:
          'Di hosting Netlify, kunci permanen (ADMIN_PIN, GEMINI_API_KEY, FB_PAGE_ID, FB_PAGE_ACCESS_TOKEN) diatur melalui menu Netlify Site Configuration -> Environment Variables.',
      });
    }

    return jsonRes(404, { ok: false, error: `Endpoint tidak ditemukan: ${urlPath}` });
  } catch (err) {
    return jsonRes(500, { ok: false, error: err.message || 'Server error' });
  }
};
