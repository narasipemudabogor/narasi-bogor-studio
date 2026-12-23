const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const Persona = require('./templates/ai-persona.js');
const NewsFetcher = require('./services/logical-news-engine.js');
const PhotoFinder = require('./services/photo-finder.js');
const QueueStore = require('./services/queue-store.js');
const CloudStore = require('./services/cloud-store.js');
const FbPublisher = require('./services/fb-publisher.js');

const ROOT = __dirname;
const ENV_PATH = path.join(ROOT, '.env');
const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const AUTO_OPEN = process.argv.includes('--open');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function loadEnvFile() {
  const cfg = {
    ADMIN_PIN: process.env.ADMIN_PIN || '1234',
    AUTO_FETCH_TIME: process.env.AUTO_FETCH_TIME || '07:00',
    DAILY_TARGET: process.env.DAILY_TARGET || '20',
    FB_PAGE_ID: process.env.FB_PAGE_ID || '',
    FB_PAGE_ACCESS_TOKEN: process.env.FB_PAGE_ACCESS_TOKEN || '',
    AI_PROVIDER: process.env.AI_PROVIDER || 'auto',
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
    GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
    OPENAI_BASE_URL: process.env.OPENAI_BASE_URL || 'https://api.groq.com/openai/v1',
    OPENAI_MODEL: process.env.OPENAI_MODEL || 'llama-3.3-70b-versatile',
    OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    OLLAMA_MODEL: process.env.OLLAMA_MODEL || 'llama3.2',
  };

  if (fs.existsSync(ENV_PATH)) {
    const content = fs.readFileSync(ENV_PATH, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx === -1) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (k in cfg && v !== '') cfg[k] = v;
      else if (k in cfg && ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'FB_PAGE_ID', 'FB_PAGE_ACCESS_TOKEN'].includes(k)) {
        cfg[k] = v;
      }
    }
  }
  return cfg;
}

function saveEnvFile(updates) {
  const current = loadEnvFile();
  const next = { ...current, ...updates };
  const lines = [
    '# Konfigurasi Sistem Berita Otomatis & AI - Narasi Pemuda Bogor',
    `ADMIN_PIN=${next.ADMIN_PIN || '1234'}`,
    `AUTO_FETCH_TIME=${next.AUTO_FETCH_TIME || '07:00'}`,
    `DAILY_TARGET=${next.DAILY_TARGET || '20'}`,
    `FB_PAGE_ID=${next.FB_PAGE_ID || ''}`,
    `FB_PAGE_ACCESS_TOKEN=${next.FB_PAGE_ACCESS_TOKEN || ''}`,
    `AI_PROVIDER=${next.AI_PROVIDER || 'auto'}`,
    `GEMINI_API_KEY=${next.GEMINI_API_KEY || ''}`,
    `GEMINI_MODEL=${next.GEMINI_MODEL || 'gemini-2.5-flash'}`,
    `OPENAI_API_KEY=${next.OPENAI_API_KEY || ''}`,
    `OPENAI_BASE_URL=${next.OPENAI_BASE_URL || 'https://api.groq.com/openai/v1'}`,
    `OPENAI_MODEL=${next.OPENAI_MODEL || 'llama-3.3-70b-versatile'}`,
    `OLLAMA_BASE_URL=${next.OLLAMA_BASE_URL || 'http://127.0.0.1:11434'}`,
    `OLLAMA_MODEL=${next.OLLAMA_MODEL || 'llama3.2'}`,
    '',
  ];
  fs.writeFileSync(ENV_PATH, lines.join('\n'), 'utf8');
  return next;
}

function extractJsonObject(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new Error('Output JSON AI tidak valid');
  }
}

function parseAIResponse(rawText) {
  try {
    const obj = extractJsonObject(rawText);
    if (obj && typeof obj.caption === 'string' && obj.caption.trim()) {
      return {
        topic: String(obj.topic || 'Kabar Nasional').trim(),
        caption: Persona.humanizeText(obj.caption),
      };
    }
  } catch {}
  const cleaned = String(rawText || '').replace(/^```(?:json)?|```$/gi, '').trim();
  if (cleaned.length > 20) {
    return {
      topic: 'Kabar Nasional',
      caption: Persona.humanizeText(cleaned),
    };
  }
  throw new Error('Respons model AI kosong atau tidak valid');
}

// Pemanggil JSON generik ke model AI aktif (dipakai untuk Batch Rewrite Headline Gen-Z)
async function callGenericAIJson(userPrompt) {
  const cfg = loadEnvFile();
  const mode = (cfg.AI_PROVIDER || 'auto').toLowerCase();

  if ((mode === 'gemini' || (mode === 'auto' && cfg.GEMINI_API_KEY)) && cfg.GEMINI_API_KEY) {
    const model = cfg.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.GEMINI_API_KEY)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(22000),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.75, maxOutputTokens: 2400, responseMimeType: 'application/json' },
      }),
    });
    if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
    const data = await resp.json();
    return extractJsonObject(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
  }

  if ((mode === 'openai' || mode === 'groq' || (mode === 'auto' && cfg.OPENAI_API_KEY)) && cfg.OPENAI_API_KEY) {
    const base = (cfg.OPENAI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
    const model = cfg.OPENAI_MODEL || 'llama-3.3-70b-versatile';
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(22000),
      body: JSON.stringify({
        model,
        temperature: 0.75,
        max_tokens: 2400,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI/Groq HTTP ${resp.status}`);
    const data = await resp.json();
    return extractJsonObject(data?.choices?.[0]?.message?.content || '');
  }

  if (mode === 'ollama') {
    const base = (cfg.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const model = cfg.OLLAMA_MODEL || 'llama3.2';
    const resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(28000),
      body: JSON.stringify({
        model,
        stream: false,
        format: 'json',
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
    const data = await resp.json();
    return extractJsonObject(data?.message?.content || '');
  }

  // Default Cloud AI gratis tanpa key (coba root endpoint & GET fallback bila /openai dibatasi)
  const endpoints = [
    () =>
      fetch('https://text.pollinations.ai/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18000),
        body: JSON.stringify({
          model: 'openai',
          jsonMode: true,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      }),
    () =>
      fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18000),
        body: JSON.stringify({
          model: 'openai',
          temperature: 0.7,
          messages: [{ role: 'user', content: userPrompt }],
        }),
      }),
    () => {
      // Compact GET fallback untuk Pollinations legacy text API (sangat ringan & tahan limit)
      const shortPrompt = userPrompt.length > 1100 ? userPrompt.slice(0, 1100) : userPrompt;
      return fetch(
        `https://text.pollinations.ai/${encodeURIComponent(shortPrompt)}?model=openai&json=true&seed=${Date.now() % 9999}`,
        { signal: AbortSignal.timeout(16000) }
      );
    },
  ];

  let lastErr = null;
  for (const fn of endpoints) {
    try {
      const resp = await fn();
      if (!resp.ok) continue;
      const rawTxt = await resp.text();
      // Bisa berupa JSON OpenAI choices[0] atau langsung JSON hasil generasi
      try {
        const maybeOpenAi = JSON.parse(rawTxt);
        if (maybeOpenAi?.choices?.[0]?.message?.content) {
          return extractJsonObject(maybeOpenAi.choices[0].message.content);
        }
        return maybeOpenAi;
      } catch {
        return extractJsonObject(rawTxt);
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Free AI endpoint tidak merespons; disarankan mengisi Gemini API Key gratis.');
}

async function callGemini(headline, cfg, articleContext = '') {
  if (!cfg.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY belum diisi');
  const model = cfg.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.GEMINI_API_KEY)}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(22000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: Persona.SYSTEM_PROMPT }] },
      contents: Persona.buildGeminiContents(headline, articleContext),
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 1400,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Gemini HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const parsed = parseAIResponse(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
  return { ...parsed, provider: `Gemini (${model})` };
}

async function callOpenAICompat(headline, cfg, articleContext = '') {
  if (!cfg.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY belum diisi');
  const base = (cfg.OPENAI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const model = cfg.OPENAI_MODEL || 'llama-3.3-70b-versatile';

  const resp = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.OPENAI_API_KEY}`,
    },
    signal: AbortSignal.timeout(22000),
    body: JSON.stringify({
      model,
      temperature: 0.65,
      max_tokens: 1400,
      response_format: { type: 'json_object' },
      messages: Persona.buildOpenAIMessages(headline, articleContext),
    }),
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`OpenAI/Groq HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const parsed = parseAIResponse(data?.choices?.[0]?.message?.content || '');
  return { ...parsed, provider: model };
}

async function callOllama(headline, cfg, articleContext = '') {
  const base = (cfg.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = cfg.OLLAMA_MODEL || 'llama3.2';

  const resp = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      model,
      stream: false,
      format: 'json',
      options: { temperature: 0.65 },
      messages: Persona.buildOpenAIMessages(headline, articleContext),
    }),
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Ollama HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const parsed = parseAIResponse(data?.message?.content || '');
  return { ...parsed, provider: `Ollama (${model})` };
}

async function callFreeKeylessAI(headline, articleContext = '') {
  const msgs = Persona.buildOpenAIMessages(headline, articleContext);
  const endpoints = [
    () =>
      fetch('https://text.pollinations.ai/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18000),
        body: JSON.stringify({ model: 'openai', jsonMode: true, messages: msgs }),
      }),
    () =>
      fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18000),
        body: JSON.stringify({ model: 'openai', temperature: 0.65, messages: msgs }),
      }),
    () => {
      const lastUser = msgs[msgs.length - 1]?.content || headline;
      const shortPrompt = `${lastUser}\nBalas HANYA JSON: {"topic":"...","caption":"..."}`.slice(0, 1100);
      return fetch(
        `https://text.pollinations.ai/${encodeURIComponent(shortPrompt)}?model=openai&json=true&seed=${Date.now() % 9999}`,
        { signal: AbortSignal.timeout(16000) }
      );
    },
  ];

  for (const fn of endpoints) {
    try {
      const resp = await fn();
      if (!resp.ok) continue;
      const rawTxt = await resp.text();
      try {
        const d = JSON.parse(rawTxt);
        if (d?.choices?.[0]?.message?.content) {
          return { ...parseAIResponse(d.choices[0].message.content), provider: 'AI Cloud' };
        }
      } catch {}
      return { ...parseAIResponse(rawTxt), provider: 'AI Cloud' };
    } catch {}
  }
  throw new Error('Free AI sedang sibuk; isi Gemini API Key gratis di menu ✦ AI untuk hasil maksimal.');
}

async function generateCaptionWithAI(rawHeadline, articleContext = '') {
  const cleanHeadline = String(rawHeadline || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  if (!cleanHeadline) throw new Error('Headline kosong');

  const cfg = loadEnvFile();
  const mode = (cfg.AI_PROVIDER || 'auto').toLowerCase();

  if (mode === 'gemini') return callGemini(cleanHeadline, cfg, articleContext);
  if (mode === 'openai' || mode === 'groq') return callOpenAICompat(cleanHeadline, cfg, articleContext);
  if (mode === 'ollama') return callOllama(cleanHeadline, cfg, articleContext);
  if (mode === 'free') return callFreeKeylessAI(cleanHeadline, articleContext);

  if (cfg.GEMINI_API_KEY) return callGemini(cleanHeadline, cfg, articleContext);
  if (cfg.OPENAI_API_KEY) return callOpenAICompat(cleanHeadline, cfg, articleContext);
  return callFreeKeylessAI(cleanHeadline, articleContext);
}

// Penarikan berita aktual Nasional (+ pencarian foto otomatis + rewrite headline Gen-Z)
let fetchInProgress = false;
async function runDailyNationalNewsFetch({ count, scope = 'all', markAutoDate = null } = {}) {
  if (fetchInProgress) throw new Error('Penarikan berita sedang berlangsung, mohon tunggu.');
  fetchInProgress = true;
  try {
    const cfg = loadEnvFile();
    const limit = Math.max(1, Math.min(25, Number(count) || Number(cfg.DAILY_TARGET) || 20));
    const currentState = QueueStore.loadState();

    const fetched = await NewsFetcher.fetchLatestNationalNews({
      limit,
      scope,
      existingItems: currentState.items,
      callAiJsonFn: callGenericAIJson,
      pickLocalStockFn: QueueStore.pickStockPhotoForCategory,
    });

    const slots = NewsFetcher.generateDailyScheduleSlots(fetched.length, new Date());
    QueueStore.addFetchedItemsToQueue(fetched, slots);

    if (markAutoDate) {
      const s = QueueStore.loadState();
      s.lastAutoFetchDate = markAutoDate;
      QueueStore.saveState(s);
    }

    return {
      fetchedCount: fetched.length,
      state: QueueStore.loadState(),
    };
  } finally {
    fetchInProgress = false;
  }
}

// Penjadwal Otomatis Pukul 07:00 WIB (Zona Waktu Asia/Jakarta)
function getWibNowParts() {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = {};
  for (const p of fmt.formatToParts(new Date())) {
    parts[p.type] = p.value;
  }
  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`,
  };
}

function startMorningScheduler() {
  setInterval(async () => {
    try {
      const cfg = loadEnvFile();
      const targetTime = cfg.AUTO_FETCH_TIME || '07:00';
      const { dateStr, timeStr } = getWibNowParts();
      const state = QueueStore.loadState();

      if (timeStr === targetTime && state.lastAutoFetchDate !== dateStr) {
        console.log(`[Scheduler 07:00 WIB] Menarik berita nasional terbaru (${dateStr} ${timeStr})...`);
        const res = await runDailyNationalNewsFetch({
          count: Number(cfg.DAILY_TARGET) || 20,
          markAutoDate: dateStr,
        });
        console.log(`[Scheduler 07:00 WIB] Selesai: ${res.fetchedCount} berita masuk Antrean Verifikasi.`);
      }
    } catch (err) {
      console.error('[Scheduler Error]', err.message);
    }
  }, 30 * 1000);
}

function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error('Ukuran data melebihi batas (maks 15MB)'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': MIME['.json'],
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function requireAdmin(req, res) {
  const cfg = loadEnvFile();
  const token = req.headers['x-admin-token'] || '';
  if (!QueueStore.verifyAdminToken(token, cfg.ADMIN_PIN)) {
    sendJson(res, 401, {
      ok: false,
      needAuth: true,
      error: 'Verifikasi PIN Admin diperlukan untuk tindakan ini.',
    });
    return false;
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const urlPath = decodeURIComponent(parsedUrl.pathname);

  if (urlPath === '/api/shutdown' && req.method === 'POST') {
    sendJson(res, 200, { ok: true, shuttingDown: true });
    setTimeout(() => process.exit(0), 150);
    return;
  }

  if (urlPath === '/api/health' && req.method === 'GET') {
    const cfg = loadEnvFile();
    const wib = getWibNowParts();
    return sendJson(res, 200, {
      ok: true,
      app: 'Narasi Pemuda Bogor',
      wibTime: `${wib.dateStr} ${wib.timeStr} WIB`,
      autoFetchTime: cfg.AUTO_FETCH_TIME,
      dailyTarget: Number(cfg.DAILY_TARGET) || 20,
      fbConnected: Boolean(cfg.FB_PAGE_ID && cfg.FB_PAGE_ACCESS_TOKEN),
    });
  }

  // Image Proxy Anti-CORS agar foto otomatis dari internet aman dirender ke Canvas PNG
  if (urlPath === '/api/photo-proxy' && req.method === 'GET') {
    const target = parsedUrl.searchParams.get('url') || '';
    if (!/^https?:\/\//i.test(target)) {
      res.writeHead(400);
      return res.end('URL foto tidak valid');
    }
    try {
      const originReferer = new URL(target).origin + '/';
      const upstream = await fetch(target, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Referer: originReferer,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      const ctype = upstream.headers.get('content-type') || '';
      if (!upstream.ok || !ctype.startsWith('image/')) {
        res.writeHead(502);
        return res.end('Gagal memuat gambar sumber');
      }
      const arrBuf = await upstream.arrayBuffer();
      res.writeHead(200, {
        'Content-Type': ctype,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
      });
      return res.end(Buffer.from(arrBuf));
    } catch {
      res.writeHead(502);
      return res.end('Timeout memuat gambar');
    }
  }

  // Pencarian Foto Otomatis Sesuai Headline (bisa dipakai di Studio Manual maupun Antrean Otomasi)
  if (urlPath === '/api/photo-search' && req.method === 'GET') {
    const q = parsedUrl.searchParams.get('q') || '';
    const raw = parsedUrl.searchParams.get('raw') || '';
    try {
      const found = await PhotoFinder.findPhotosForNews({
        headline: q,
        rawTitle: raw || q,
        fallbackLocalUrl: QueueStore.pickStockPhotoForCategory('kota'),
      });
      return sendJson(res, 200, { ok: true, ...found });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  // Rewrite 1 judul memakai logika penuh sesuai isi berita (tanpa template asal-asalan)
  if (urlPath === '/api/rewrite-headline' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const raw = String(body.headline || '').trim();
      const context = String(body.context || '').trim();
      if (!raw) throw new Error('Headline masih kosong');
      try {
        const prompt = `${Persona.HEADLINE_AND_CAPTION_ITEM_PROMPT}\n\nUbah judul ini menjadi headline baru yang logis, selaras dengan konteks peristiwanya, bikin orang berhenti scroll & relate, TIDAK CAPSLOCK SEMUA, dan beri 1 tanda *...* pada frasa inti.\nBalas HANYA JSON: {"headline": "..."}\n\nJudul Asli: "${raw}"${context ? `\nKonteks Berita: "${context}"` : ''}`;
        const obj = await callGenericAIJson(prompt);
        if (obj && obj.headline) {
          return sendJson(res, 200, {
            ok: true,
            headline: NewsFetcher.validateOrFallbackHeadline(obj.headline, raw, context ? [context] : []),
          });
        }
      } catch {}
      return sendJson(res, 200, {
        ok: true,
        headline: NewsFetcher.buildLogicalLeadHeadline(raw, context ? [context] : []),
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  // Autentikasi & Verifikasi User (PIN Admin)
  if (urlPath === '/api/auth/status' && req.method === 'GET') {
    const cfg = loadEnvFile();
    const token = req.headers['x-admin-token'] || '';
    const verified = QueueStore.verifyAdminToken(token, cfg.ADMIN_PIN);
    return sendJson(res, 200, {
      ok: true,
      verified,
      hasAiKey: Boolean(cfg.GEMINI_API_KEY || cfg.OPENAI_API_KEY || cfg.AI_PROVIDER === 'ollama'),
      fbConnected: Boolean(cfg.FB_PAGE_ID && cfg.FB_PAGE_ACCESS_TOKEN),
      fbPageId: cfg.FB_PAGE_ID || '',
      autoFetchTime: cfg.AUTO_FETCH_TIME || '07:00',
      dailyTarget: Number(cfg.DAILY_TARGET) || 20,
      isDefaultPin: cfg.ADMIN_PIN === '1234',
    });
  }

  if (urlPath === '/api/auth/verify' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const cfg = loadEnvFile();
      if (String(body.pin || '').trim() !== String(cfg.ADMIN_PIN).trim()) {
        return sendJson(res, 403, { ok: false, error: 'PIN Admin tidak sesuai.' });
      }
      const token = QueueStore.createAdminToken(cfg.ADMIN_PIN);
      return sendJson(res, 200, { ok: true, token });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  // Uji Koneksi Halaman Facebook & Tukar Token Permanen (Tahap 2)
  if (urlPath === '/api/fb/verify-connection' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const cfg = loadEnvFile();
      const pageId = (body.fbPageId || '').trim() || cfg.FB_PAGE_ID;
      const token =
        body.fbPageAccessToken && body.fbPageAccessToken !== '***'
          ? body.fbPageAccessToken.trim()
          : cfg.FB_PAGE_ACCESS_TOKEN;
      const info = await FbPublisher.verifyFacebookPageConnection({
        fbPageId: pageId,
        fbPageAccessToken: token,
      });
      return sendJson(res, 200, info);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/fb/exchange-token' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const exchanged = await FbPublisher.exchangeForPermanentPageToken({
        appId: body.appId,
        appSecret: body.appSecret,
        shortUserToken: body.shortUserToken,
        targetPageId: body.targetPageId,
      });
      return sendJson(res, 200, { ok: true, ...exchanged });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/admin/settings' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const updates = {};
      if (typeof body.autoFetchTime === 'string' && /^\d{2}:\d{2}$/.test(body.autoFetchTime.trim())) {
        updates.AUTO_FETCH_TIME = body.autoFetchTime.trim();
      }
      if (body.dailyTarget !== undefined) {
        updates.DAILY_TARGET = String(Math.max(1, Math.min(25, Number(body.dailyTarget) || 20)));
      }
      if (typeof body.fbPageId === 'string') {
        updates.FB_PAGE_ID = body.fbPageId.trim();
      }
      if (typeof body.fbPageAccessToken === 'string' && body.fbPageAccessToken.trim() !== '***') {
        updates.FB_PAGE_ACCESS_TOKEN = body.fbPageAccessToken.trim();
      }
      if (typeof body.newAdminPin === 'string' && body.newAdminPin.trim().length >= 4) {
        updates.ADMIN_PIN = body.newAdminPin.trim();
      }

      const saved = saveEnvFile(updates);
      const newToken = QueueStore.createAdminToken(saved.ADMIN_PIN);
      return sendJson(res, 200, {
        ok: true,
        token: newToken,
        fbConnected: Boolean(saved.FB_PAGE_ID && saved.FB_PAGE_ACCESS_TOKEN),
        autoFetchTime: saved.AUTO_FETCH_TIME,
        dailyTarget: Number(saved.DAILY_TARGET) || 20,
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  // Antrean Berita Nasional (pastikan seluruh headline bebas capslock penuh!)
  if (urlPath === '/api/news/queue' && req.method === 'GET') {
    const cfg = loadEnvFile();
    const state = QueueStore.loadState();
    state.items = (state.items || []).map((it) => ({
      ...it,
      headline: NewsFetcher.normalizeNotAllCaps(it.headline || ''),
    }));
    return sendJson(res, 200, {
      ok: true,
      autoFetchTime: cfg.AUTO_FETCH_TIME || '07:00',
      dailyTarget: Number(cfg.DAILY_TARGET) || 20,
      fbConnected: Boolean(cfg.FB_PAGE_ID && cfg.FB_PAGE_ACCESS_TOKEN),
      stockPhotos: QueueStore.listStockPhotos(),
      ...state,
    });
  }

  if (urlPath === '/api/news/fetch-now' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const resFetch = await runDailyNationalNewsFetch({
        count: body.count,
        scope: body.scope || 'all',
      });
      return sendJson(res, 200, {
        ok: true,
        fetchedCount: resFetch.fetchedCount,
        stockPhotos: QueueStore.listStockPhotos(),
        ...resFetch.state,
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/news/item' && req.method === 'PATCH') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      if (!body.id) throw new Error('ID berita diperlukan');
      const allowed = {};
      for (const k of ['headline', 'caption', 'photoUrl', 'photoCandidates', 'scheduledFor', 'status', 'topic']) {
        if (body[k] !== undefined) allowed[k] = body[k];
      }
      const updated = QueueStore.updateQueueItem(body.id, allowed);
      return sendJson(res, 200, { ok: true, item: updated });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/news/item' && req.method === 'DELETE') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const state = QueueStore.deleteQueueItem(body.id);
      return sendJson(res, 200, { ok: true, items: state.items });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  // GERBANG VERIFIKASI UTAMA: Setujui & Jadwalkan / Upload ke Facebook
  if (urlPath === '/api/news/approve' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      if (!body.id || !body.renderedPngDataUrl) {
        throw new Error('ID berita dan gambar hasil render frame diperlukan.');
      }

      const cfg = loadEnvFile();
      const savedPng = QueueStore.saveRenderedPostPng(body.id, body.renderedPngDataUrl);

      const pubResult = await FbPublisher.publishOrScheduleToFacebook({
        pngBuffer: savedPng.buffer,
        caption: body.caption || '',
        scheduledForIso: body.scheduledFor,
        publishNow: Boolean(body.publishNow),
        fbPageId: cfg.FB_PAGE_ID,
        fbPageAccessToken: cfg.FB_PAGE_ACCESS_TOKEN,
      });

      const updated = QueueStore.updateQueueItem(body.id, {
        headline: body.headline,
        caption: body.caption,
        scheduledFor: pubResult.effectiveScheduleIso,
        status: body.publishNow ? 'published' : 'scheduled',
        verifiedAt: new Date().toISOString(),
        renderedPngUrl: savedPng.publicUrl,
        fbPostId: pubResult.fbPostId,
        publishMode: pubResult.mode,
        publishMessage: pubResult.message,
      });

      return sendJson(res, 200, {
        ok: true,
        item: updated,
        simulated: pubResult.simulated,
        message: pubResult.message,
      });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/stock/upload' && req.method === 'POST') {
    if (!requireAdmin(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const saved = QueueStore.saveUploadedStockPhoto({
        filename: body.filename,
        dataUrl: body.dataUrl,
        category: body.category || 'kota',
      });
      return sendJson(res, 200, {
        ok: true,
        photo: saved,
        stockPhotos: QueueStore.listStockPhotos(),
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/ai-config' && req.method === 'GET') {
    const cfg = loadEnvFile();
    return sendJson(res, 200, {
      provider: cfg.AI_PROVIDER,
      geminiModel: cfg.GEMINI_MODEL,
      hasGeminiKey: Boolean(cfg.GEMINI_API_KEY),
      openaiBaseUrl: cfg.OPENAI_BASE_URL,
      openaiModel: cfg.OPENAI_MODEL,
      hasOpenaiKey: Boolean(cfg.OPENAI_API_KEY),
      ollamaBaseUrl: cfg.OLLAMA_BASE_URL,
      ollamaModel: cfg.OLLAMA_MODEL,
    });
  }

  if (urlPath === '/api/ai-config' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const updates = {};
      if (typeof body.provider === 'string') updates.AI_PROVIDER = body.provider.trim();
      if (typeof body.geminiModel === 'string' && body.geminiModel.trim()) updates.GEMINI_MODEL = body.geminiModel.trim();
      if (typeof body.geminiKey === 'string' && body.geminiKey.trim() !== '***') {
        updates.GEMINI_API_KEY = body.geminiKey.trim();
      }
      if (typeof body.openaiBaseUrl === 'string' && body.openaiBaseUrl.trim()) updates.OPENAI_BASE_URL = body.openaiBaseUrl.trim();
      if (typeof body.openaiModel === 'string' && body.openaiModel.trim()) updates.OPENAI_MODEL = body.openaiModel.trim();
      if (typeof body.openaiKey === 'string' && body.openaiKey.trim() !== '***') {
        updates.OPENAI_API_KEY = body.openaiKey.trim();
      }
      if (typeof body.ollamaBaseUrl === 'string' && body.ollamaBaseUrl.trim()) updates.OLLAMA_BASE_URL = body.ollamaBaseUrl.trim();
      if (typeof body.ollamaModel === 'string' && body.ollamaModel.trim()) updates.OLLAMA_MODEL = body.ollamaModel.trim();

      const saved = saveEnvFile(updates);
      return sendJson(res, 200, {
        ok: true,
        provider: saved.AI_PROVIDER,
        hasGeminiKey: Boolean(saved.GEMINI_API_KEY),
        hasOpenaiKey: Boolean(saved.OPENAI_API_KEY),
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (urlPath === '/api/generate-caption' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const result = await generateCaptionWithAI(body.headline, body.context || '');
      return sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      return sendJson(res, 502, { ok: false, error: err.message });
    }
  }

  // Arahkan root '/' dan '/index.html' ke app/studio.html yang bersih & terisolasi dari konflik tab editor
  const relPath =
    urlPath === '/' || urlPath === '/index.html'
      ? 'app/studio.html'
      : urlPath.replace(/^\/+/, '');
  const safePath = path.normalize(path.join(ROOT, relPath));

  if (
    !safePath.startsWith(ROOT) ||
    path.basename(safePath).startsWith('.env') ||
    safePath.endsWith('news-queue.json') ||
    safePath.endsWith('queue-store-v2.json') ||
    safePath.endsWith('queue-v3.json')
  ) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(safePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('File tidak ditemukan');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });
    res.end(data);
  });
});

function start(port) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port < DEFAULT_PORT + 20) {
      start(port + 1);
    } else {
      console.error('Gagal menjalankan server:', err.message);
      process.exit(1);
    }
  });

  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}`;
    const cfg = loadEnvFile();
    console.log('===========================================================');
    console.log('  NARASI PEMUDA BOGOR - NATIONAL GEN-Z NEWSROOM STUDIO');
    console.log(`  Localhost aktif di   : ${url}`);
    console.log(`  Buku Modul Panduan   : ${url}/modul-panduan.html`);
    console.log(`  Jadwal Tarik Berita  : Setiap pukul ${cfg.AUTO_FETCH_TIME} WIB (${cfg.DAILY_TARGET} berita nasional)`);
    console.log('===========================================================');
    startMorningScheduler();
    if (AUTO_OPEN) {
      const cmd = process.platform === 'win32' ? `start "" "${url}"` : `open "${url}"`;
      exec(cmd);
    }
  });
}

start(DEFAULT_PORT);
