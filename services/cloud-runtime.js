/**
 * Core AI & Newsroom Helper untuk Serverless Netlify Functions maupun Localhost
 */
const Persona = require('../templates/ai-persona.js');
const NewsFetcher = require('./logical-news-engine.js');
const CloudStore = require('./cloud-store.js');
const Notifier = require('./notifier.js');

function getRuntimeConfig(extraEnv = {}) {
  const e = { ...process.env, ...extraEnv };
  return {
    ADMIN_PIN: e.ADMIN_PIN || '1234',
    CRON_SECRET: e.CRON_SECRET || '',
    AUTO_FETCH_TIME: e.AUTO_FETCH_TIME || '07:00',
    DAILY_TARGET: e.DAILY_TARGET || '20',
    FB_PAGE_ID: e.FB_PAGE_ID || '',
    FB_PAGE_ACCESS_TOKEN: e.FB_PAGE_ACCESS_TOKEN || '',
    SUPABASE_URL: e.SUPABASE_URL || '',
    SUPABASE_SERVICE_ROLE_KEY: e.SUPABASE_SERVICE_ROLE_KEY || '',
    TELEGRAM_BOT_TOKEN: e.TELEGRAM_BOT_TOKEN || '',
    TELEGRAM_CHAT_ID: e.TELEGRAM_CHAT_ID || '',
    SITE_URL: e.URL || e.SITE_URL || '',
    AI_PROVIDER: e.AI_PROVIDER || 'auto',
    GEMINI_API_KEY: e.GEMINI_API_KEY || e.GOOGLE_API_KEY || '',
    GEMINI_MODEL: e.GEMINI_MODEL || 'gemini-2.5-flash',
    OPENAI_API_KEY: e.OPENAI_API_KEY || '',
    OPENAI_BASE_URL: e.OPENAI_BASE_URL || 'https://api.groq.com/openai/v1',
    OPENAI_MODEL: e.OPENAI_MODEL || 'llama-3.3-70b-versatile',
  };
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

async function callCloudAIJson(userPrompt, cfg) {
  const mode = (cfg.AI_PROVIDER || 'auto').toLowerCase();
  const isServerless = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
  );
  const aiTimeoutMs = isServerless ? 7500 : 18000;

  if ((mode === 'gemini' || (mode === 'auto' && cfg.GEMINI_API_KEY)) && cfg.GEMINI_API_KEY) {
    const model = cfg.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.GEMINI_API_KEY)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(aiTimeoutMs),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 2000, responseMimeType: 'application/json' },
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
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model,
        temperature: 0.7,
        max_tokens: 2000,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: userPrompt }],
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI/Groq HTTP ${resp.status}`);
    const data = await resp.json();
    return extractJsonObject(data?.choices?.[0]?.message?.content || '');
  }

  const shortPrompt = userPrompt.length > 1100 ? userPrompt.slice(0, 1100) : userPrompt;
  const resp = await fetch(
    `https://text.pollinations.ai/${encodeURIComponent(shortPrompt)}?model=openai&json=true&seed=${Date.now() % 9999}`,
    { signal: AbortSignal.timeout(15000) }
  );
  if (!resp.ok) throw new Error(`Free AI HTTP ${resp.status}`);
  return extractJsonObject(await resp.text());
}

async function generateCaptionCloud(rawHeadline, articleContext, cfg) {
  const clean = String(rawHeadline || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('Headline kosong');

  const mode = (cfg.AI_PROVIDER || 'auto').toLowerCase();
  if ((mode === 'gemini' || (mode === 'auto' && cfg.GEMINI_API_KEY)) && cfg.GEMINI_API_KEY) {
    const model = cfg.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.GEMINI_API_KEY)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: Persona.SYSTEM_PROMPT }] },
        contents: Persona.buildGeminiContents(clean, articleContext),
        generationConfig: { temperature: 0.65, maxOutputTokens: 1400, responseMimeType: 'application/json' },
      }),
    });
    if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
    const data = await resp.json();
    const obj = extractJsonObject(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
    return {
      topic: String(obj.topic || 'Isu Terkini').trim(),
      caption: Persona.humanizeText(obj.caption || ''),
      provider: `Gemini (${model})`,
    };
  }

  const msgs = Persona.buildOpenAIMessages(clean, articleContext);
  if ((mode === 'openai' || mode === 'groq' || (mode === 'auto' && cfg.OPENAI_API_KEY)) && cfg.OPENAI_API_KEY) {
    const base = (cfg.OPENAI_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
    const model = cfg.OPENAI_MODEL || 'llama-3.3-70b-versatile';
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.OPENAI_API_KEY}` },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        model,
        temperature: 0.65,
        max_tokens: 1400,
        response_format: { type: 'json_object' },
        messages: msgs,
      }),
    });
    if (!resp.ok) throw new Error(`OpenAI/Groq HTTP ${resp.status}`);
    const data = await resp.json();
    const obj = extractJsonObject(data?.choices?.[0]?.message?.content || '');
    return {
      topic: String(obj.topic || 'Isu Terkini').trim(),
      caption: Persona.humanizeText(obj.caption || ''),
      provider: model,
    };
  }

  const lastUser = msgs[msgs.length - 1]?.content || clean;
  const obj = await callCloudAIJson(`${lastUser}\nBalas HANYA JSON: {"topic":"...","caption":"..."}`, cfg);
  return {
    topic: String(obj.topic || 'Isu Terkini').trim(),
    caption: Persona.humanizeText(obj.caption || ''),
    provider: 'AI Cloud',
  };
}

async function executeNewsFetchAndStore({ count, scope = 'all', append = false, markAutoDate = null, cfg }) {
  const isAppend = Boolean(append) || /\+append$/i.test(String(scope || ''));
  const cleanScope = String(scope || 'all').replace(/\+append$/i, '') || 'all';
  const isServerless = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
  );
  // Batasi jumlah item per 1 panggilan serverless agar selalu selesai di bawah batas timeout 10-26 dtk Netlify Free
  const maxPerCall = isServerless ? 8 : 20;
  const limit = Math.max(1, Math.min(maxPerCall, Number(count) || Number(cfg.DAILY_TARGET) || 20));
  const currentState = await CloudStore.loadQueueState(cfg);

  const dedupSeed = isAppend
    ? (currentState.items || []).map((it) => ({ ...it, status: 'scheduled' }))
    : currentState.items || [];

  const fetched = await NewsFetcher.fetchLatestNationalNews({
    limit,
    scope: cleanScope,
    existingItems: dedupSeed,
    callAiJsonFn: (prompt) => callCloudAIJson(prompt, cfg),
    pickLocalStockFn: CloudStore.pickLocalStockForCategory,
  });

  const existingPendingCount = isAppend
    ? (currentState.items || []).filter((it) => it.status === 'pending_review').length
    : 0;
  const totalSlots = NewsFetcher.generateDailyScheduleSlots(
    Math.max(Number(cfg.DAILY_TARGET) || 20, existingPendingCount + fetched.length),
    new Date()
  );
  const slots = totalSlots.slice(existingPendingCount, existingPendingCount + fetched.length);

  const stored = await CloudStore.replacePendingWithFreshItems(fetched, slots, {
    markAutoDate,
    append: isAppend,
    env: cfg,
  });

  if (markAutoDate && fetched.length > 0) {
    await Notifier.sendMorningTelegramAlert({
      fetchedCount: fetched.length,
      dashboardUrl: cfg.SITE_URL ? `${cfg.SITE_URL}/?tab=auto` : '',
      env: cfg,
    });
  }

  return {
    fetchedCount: fetched.length,
    state: stored.state,
  };
}

module.exports = {
  getRuntimeConfig,
  callCloudAIJson,
  generateCaptionCloud,
  executeNewsFetchAndStore,
};
