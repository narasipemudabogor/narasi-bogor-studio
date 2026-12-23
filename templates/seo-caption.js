/**
 * AI Model SEO Caption Client + Smart Critical/Warm Offline Fallback - Narasi Pemuda Bogor
 * Memakai pelatihan persona & few-shot examples dari window.NPB_AI_PERSONA (templates/ai-persona.js).
 */
(function () {
  const LS_KEY = 'npb_ai_settings_v1';
  const cache = new Map();

  function cleanHeadline(raw) {
    return (raw || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  }

  function getLocalSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LS_KEY) || '{}');
      return {
        provider: parsed.provider || 'auto',
        geminiKey: parsed.geminiKey || '',
        geminiModel: parsed.geminiModel || 'gemini-2.5-flash',
        openaiKey: parsed.openaiKey || '',
        openaiBaseUrl: parsed.openaiBaseUrl || 'https://api.groq.com/openai/v1',
        openaiModel: parsed.openaiModel || 'llama-3.3-70b-versatile',
        ollamaBaseUrl: parsed.ollamaBaseUrl || 'http://127.0.0.1:11434',
        ollamaModel: parsed.ollamaModel || 'llama3.2',
      };
    } catch {
      return {
        provider: 'auto',
        geminiKey: '',
        geminiModel: 'gemini-2.5-flash',
        openaiKey: '',
        openaiBaseUrl: 'https://api.groq.com/openai/v1',
        openaiModel: 'llama-3.3-70b-versatile',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        ollamaModel: 'llama3.2',
      };
    }
  }

  function saveLocalSettings(next) {
    const merged = { ...getLocalSettings(), ...next };
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(merged));
    } catch {}
    cache.clear();
    return merged;
  }

  function parseAIJson(rawText) {
    const cleaned = String(rawText || '')
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      const obj = JSON.parse(cleaned);
      if (obj && typeof obj.caption === 'string' && obj.caption.trim()) {
        const cleanCap = window.NPB_AI_PERSONA
          ? window.NPB_AI_PERSONA.humanizeText(obj.caption)
          : obj.caption.replace(/\*/g, '').trim();
        return {
          topic: String(obj.topic || 'Kabar Warga').trim(),
          caption: cleanCap,
        };
      }
    } catch {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const obj = JSON.parse(m[0]);
          if (obj && typeof obj.caption === 'string' && obj.caption.trim()) {
            return {
              topic: String(obj.topic || 'Opini & Isu').trim(),
              caption: obj.caption.replace(/\*/g, '').trim(),
            };
          }
        } catch {}
      }
    }
    if (cleaned.length > 20) {
      return { topic: 'Opini & Isu', caption: cleaned.replace(/\*/g, '') };
    }
    throw new Error('Respons AI tidak valid');
  }

  // Direct browser AI call (digunakan jika dibuka langsung via file:// tanpa server.js)
  async function generateDirectFromBrowser(clean, signal) {
    const Persona = window.NPB_AI_PERSONA;
    const cfg = getLocalSettings();
    const mode = (cfg.provider || 'auto').toLowerCase();

    if ((mode === 'gemini' || (mode === 'auto' && cfg.geminiKey)) && cfg.geminiKey) {
      const model = cfg.geminiModel || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: Persona.SYSTEM_PROMPT }] },
          contents: Persona.buildGeminiContents(clean),
          generationConfig: {
            temperature: 0.72,
            maxOutputTokens: 1400,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
      const data = await resp.json();
      const parsed = parseAIJson(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
      return { ...parsed, provider: `Gemini (${model})`, isAI: true };
    }

    if ((mode === 'openai' || mode === 'groq' || (mode === 'auto' && cfg.openaiKey)) && cfg.openaiKey) {
      const base = (cfg.openaiBaseUrl || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
      const model = cfg.openaiModel || 'llama-3.3-70b-versatile';
      const resp = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.openaiKey}`,
        },
        signal,
        body: JSON.stringify({
          model,
          temperature: 0.72,
          max_tokens: 1400,
          response_format: { type: 'json_object' },
          messages: Persona.buildOpenAIMessages(clean),
        }),
      });
      if (!resp.ok) throw new Error(`OpenAI/Groq HTTP ${resp.status}`);
      const data = await resp.json();
      const parsed = parseAIJson(data?.choices?.[0]?.message?.content || '');
      return { ...parsed, provider: model, isAI: true };
    }

    if (mode === 'ollama') {
      const base = (cfg.ollamaBaseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
      const model = cfg.ollamaModel || 'llama3.2';
      const resp = await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model,
          stream: false,
          format: 'json',
          options: { temperature: 0.72 },
          messages: Persona.buildOpenAIMessages(clean),
        }),
      });
      if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
      const data = await resp.json();
      const parsed = parseAIJson(data?.message?.content || '');
      return { ...parsed, provider: `Ollama (${model})`, isAI: true };
    }

    const resp = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        model: 'openai',
        temperature: 0.72,
        response_format: { type: 'json_object' },
        messages: Persona.buildOpenAIMessages(clean),
      }),
    });
    if (!resp.ok) throw new Error(`Cloud AI HTTP ${resp.status}`);
    const data = await resp.json();
    const parsed = parseAIJson(data?.choices?.[0]?.message?.content || '');
    return { ...parsed, provider: 'AI Cloud', isAI: true };
  }

  // Fallback lokal bernada kritis, terjabar & hangat apabila perangkat sedang offline
  const STOPWORDS = new Set([
    'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'pada', 'dengan', 'dalam', 'atas',
    'oleh', 'akan', 'telah', 'sudah', 'masih', 'bisa', 'dapat', 'agar', 'karena',
    'sebagai', 'terhadap', 'hingga', 'sampai', 'saat', 'ketika', 'para', 'ini',
    'itu', 'tersebut', 'juga', 'atau', 'namun', 'serta', 'sekitar', 'seputar',
  ]);

  function generateOfflineFallback(rawHeadline) {
    const clean = cleanHeadline(rawHeadline);
    const isBogor = /\b(bogor|cibinong|puncak|ciawi|dramaga|katulampa|kebun raya|suryakencana|sentul|cileungsi|parung|bojonggede)\b/i.test(clean);
    const hook = /[.!?]$/.test(clean) ? clean : `${clean}.`;

    const words = clean
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3 && !STOPWORDS.has(w.toLowerCase()));

    const keyFocus = words.slice(0, 3).join(' ') || 'isu publik ini';

    const tags = new Set(['#NarasiPemudaBogor']);
    if (isBogor) {
      tags.add('#SuaraWargaBogor');
      tags.add('#BeritaBogor');
      tags.add('#InfoBogor');
      tags.add('#KotaBogor');
    } else {
      tags.add('#CatatanKritis');
      tags.add('#SuaraPemuda');
    }
    for (const w of words) {
      if (w.toLowerCase() === 'bogor') continue;
      tags.add('#' + w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
      if (tags.size >= 8) break;
    }

    const p1 = `${hook} Informasi terkait ${keyFocus} ini menyentuh langsung aktivitas keseharian warga yang berhadapan dengan kondisi di lapangan.`;
    const p2 = isBogor
      ? `Bagi banyak warga Bogor, kabar seputar ${keyFocus} selalu berkaitan dengan urusan sehari-hari yang konkret, mulai dari kelancaran aktivitas harian, kenyamanan fasilitas bersama, sampai kepastian layanan publik. Hal-hal yang tampak sederhana dalam pemberitaan sering kali punya arti besar bagi warga kecil yang merasakannya setiap hari.`
      : `Di lapangan, persoalan seputar ${keyFocus} selalu berkaitan erat dengan keseharian masyarakat luas. Setiap perkembangan baru tentu ditunggu sejauh mana memberi kepastian dan dampak baik bagi warga yang terdampak langsung.`;
    const p3 = `Yang paling ditunggu warga setelah kabar ini mencuat tentu tindak lanjut yang konsisten di lapangan. Penanganan yang tuntas dari akarnya jauh lebih dibutuhkan ketimbang respons sesaat yang cepat dilupakan.`;
    const p4 = isBogor
      ? `Bagaimana kondisi yang kalian temui langsung di sekitar tempat tinggal atau jalur aktivitas kalian di Bogor terkait kabar ini? Ceritakan pengalaman atau pandangan kalian di kolom komentar.`
      : `Bagaimana kondisi yang kalian lihat atau rasakan terkait kabar ini? Bagikan pandangan maupun pengalaman kalian di kolom komentar.`;

    return {
      topic: 'Mode Offline',
      provider: 'Offline Fallback',
      isAI: false,
      caption: [p1, p2, p3, p4, Array.from(tags).slice(0, 6).join(' ')].join('\n\n'),
    };
  }

  async function generateWithAI(rawHeadline, { signal, bypassCache = false, context = '' } = {}) {
    const clean = cleanHeadline(rawHeadline);
    if (!clean) {
      return { topic: null, caption: '', isAI: false };
    }

    const cacheKey = `${clean}::${context.slice(0, 80)}`;
    if (!bypassCache && cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    const isHttpServer = location.protocol === 'http:' || location.protocol === 'https:';

    try {
      let result;
      if (isHttpServer) {
        const resp = await fetch('/api/generate-caption', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({ headline: clean, context }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${resp.status}`);
        }
        result = {
          topic: data.topic || 'Opini & Isu',
          caption: data.caption,
          provider: data.provider || 'AI',
          isAI: true,
        };
      } else {
        result = await generateDirectFromBrowser(clean, signal);
      }

      cache.set(cacheKey, result);
      return result;
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      const fallback = generateOfflineFallback(rawHeadline);
      fallback.error = err ? err.message : 'Koneksi AI gagal';
      return fallback;
    }
  }

  window.BeritaKilatSEO = {
    generateWithAI,
    generateOfflineFallback,
    cleanHeadline,
    getLocalSettings,
    saveLocalSettings,
    clearCache: () => cache.clear(),
  };
})();
