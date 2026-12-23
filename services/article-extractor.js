/**
 * Ekstraktor Isi Berita (Kronologi/Rincian) & Foto Asli Media Massa
 * Mengunjungi URL artikel portal berita Indonesia (Antara, CNN Indonesia, Detik, Tempo,
 * CNBC, Republika, Sindonews, Suara, Tribun, BogorDaily, Bogor24Update, dll.)
 * untuk mengambil:
 * 1. Foto jurnalistik asli resolusi tinggi (og:image / twitter:image / JSON-LD image)
 * 2. Paragraf isi berita asli (kronologi, waktu, tempat, tokoh, dan rincian peristiwa)
 */

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function decodeHtml(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtml(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

// Perbesar resolusi URL foto CDN media Indonesia (Detik/CNN/CNBC/Kompas/Antara/Tribun)
function upgradeMediaImageResolution(rawUrl) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return '';
  let url = rawUrl.trim().replace(/&amp;/g, '&');

  // CDN Detik / CNN Indonesia / CNBC Indonesia (akcdn.detik.net.id)
  if (/akcdn\.detik\.net\.id/i.test(url)) {
    if (/[?&]w=\d+/i.test(url)) {
      url = url.replace(/([?&]w=)\d+/i, '$11080');
    } else {
      url += (url.includes('?') ? '&' : '?') + 'w=1080&q=90';
    }
  }
  // Kompas crop URL
  if (/asset\.kompas\.com\/crops\//i.test(url)) {
    url = url.replace(/\/data\/photo\//, '/data/photo/');
    url = url.replace(/\/\d+x\d+\/data\//, '/1080x720/data/');
  }
  return url;
}

function extractMetaContent(html, propNames) {
  for (const name of propNames) {
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name)=["']${name}["'][^>]+content=["']([^"']+)["']`,
      'i'
    );
    const m1 = re1.exec(html);
    if (m1 && m1[1]) return decodeHtml(m1[1]);

    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${name}["']`,
      'i'
    );
    const m2 = re2.exec(html);
    if (m2 && m2[1]) return decodeHtml(m2[1]);
  }
  return '';
}

function extractJsonLdArticle(html) {
  const result = { articleBody: '', image: '', description: '' };
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];

      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (!result.articleBody && typeof node.articleBody === 'string' && node.articleBody.length > 80) {
          result.articleBody = decodeHtml(node.articleBody);
        }
        if (!result.description && typeof node.description === 'string' && node.description.length > 40) {
          result.description = decodeHtml(node.description);
        }
        if (!result.image && node.image) {
          if (typeof node.image === 'string') result.image = node.image;
          else if (Array.isArray(node.image) && typeof node.image[0] === 'string') result.image = node.image[0];
          else if (Array.isArray(node.image) && node.image[0]?.url) result.image = node.image[0].url;
          else if (node.image.url) result.image = node.image.url;
        }
      }
    } catch {}
  }
  return result;
}

// Bersihkan awalan lokasi kaku ("JAKARTA, KOMPAS.com - ", "ANTARA - ", "Baca juga: ...") dari paragraf berita
function cleanParagraphText(p) {
  let t = stripTags(p);
  // Buang baris "Baca juga:" / promosi link sisipan portal
  if (/^(baca juga|simak juga|lihat juga|pilihan editor|ikuti berita|saksikan video|tonton video|reporter:|editor:|penulis:)/i.test(t)) {
    return '';
  }
  if (/copyright|all rights reserved|dilarang keras mengambil konten/i.test(t)) {
    return '';
  }
  // Hilangkan dateline nama media di awal paragraf pertama ("JAKARTA, CNN Indonesia -- ", "BOGOR, KOMPAS.com - ")
  t = t.replace(/^[A-Z\s.,]{2,32}(?:[-–—]{1,2}|\s+-\s+)\s*/, '');
  t = t.replace(/^(?:KOMPAS\.com|detikcom|CNN Indonesia|CNBC Indonesia|ANTARA|TEMPO\.CO|Suara\.com|Tribun\w+|Radar Bogor)\s*[-–—,]\s*/i, '');
  return t.trim();
}

function extractBodyParagraphs(html) {
  // Utamakan area <article> bila ada, lalu seluruh <p>
  const articleMatch = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  const scopeHtml = articleMatch ? articleMatch[1] : html;

  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  const paragraphs = [];
  let m;
  while ((m = pRe.exec(scopeHtml)) !== null) {
    const cleaned = cleanParagraphText(m[1]);
    if (cleaned.length >= 55 && !paragraphs.includes(cleaned)) {
      paragraphs.push(cleaned);
    }
    if (paragraphs.length >= 7) break;
  }

  // Jika di dalam <article> kurang dari 2 paragraf, cek seluruh dokumen
  if (paragraphs.length < 2 && articleMatch) {
    while ((m = pRe.exec(html)) !== null) {
      const cleaned = cleanParagraphText(m[1]);
      if (cleaned.length >= 55 && !paragraphs.includes(cleaned)) {
        paragraphs.push(cleaned);
      }
      if (paragraphs.length >= 7) break;
    }
  }

  return paragraphs;
}

async function extractArticleFromUrl(articleUrl) {
  if (!articleUrl || !/^https?:\/\//i.test(articleUrl) || /news\.google\.com/i.test(articleUrl)) {
    return { ogImage: '', paragraphs: [], metaDescription: '' };
  }

  try {
    const resp = await fetch(articleUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(7500),
    });

    if (!resp.ok) return { ogImage: '', paragraphs: [], metaDescription: '' };
    const html = await resp.text();

    const jsonLd = extractJsonLdArticle(html);
    const rawOgImage =
      extractMetaContent(html, ['og:image:secure_url', 'og:image', 'twitter:image:src', 'twitter:image']) ||
      jsonLd.image ||
      '';

    const metaDescription =
      extractMetaContent(html, ['og:description', 'description', 'twitter:description']) ||
      jsonLd.description ||
      '';

    let paragraphs = extractBodyParagraphs(html);

    if (paragraphs.length < 2 && jsonLd.articleBody) {
      const sentences = jsonLd.articleBody
        .split(/(?<=[.!?])\s+/)
        .map((s) => cleanParagraphText(s))
        .filter((s) => s.length > 35);
      const chunked = [];
      for (let i = 0; i < sentences.length; i += 2) {
        chunked.push(sentences.slice(i, i + 2).join(' '));
      }
      paragraphs = chunked.slice(0, 6);
    }

    if (!paragraphs.length && metaDescription.length > 40) {
      paragraphs = [cleanParagraphText(metaDescription)];
    }

    return {
      ogImage: upgradeMediaImageResolution(rawOgImage),
      paragraphs,
      metaDescription: cleanParagraphText(metaDescription),
    };
  } catch {
    return { ogImage: '', paragraphs: [], metaDescription: '' };
  }
}

module.exports = {
  decodeHtml,
  stripTags,
  upgradeMediaImageResolution,
  cleanParagraphText,
  extractArticleFromUrl,
};
