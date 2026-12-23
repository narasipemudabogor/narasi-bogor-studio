/**
 * Narasi Pemuda Bogor - Canvas Frame Engine
 * Tampilan bersih minimalis: Logo resmi kiri atas, tipografi "narasi / pemuda / bogor" kanan atas,
 * dan headline tegas di bagian bawah di atas gradasi biru gelap.
 */
(function () {
  const FONT_HEAD = '"Plus Jakarta Sans", "Montserrat", "Segoe UI", Arial, sans-serif';
  const FONT_WORDMARK = '"Poppins", "Century Gothic", "Plus Jakarta Sans", sans-serif';

  const PALETTE = {
    navy: '#001F3E',
    navyDeep: '#00152B',
    royal: '#0A66C2',
    sky: '#38BDF8',
    white: '#FFFFFF',
  };

  function roundRect(ctx, x, y, w, h, r) {
    const [tl, tr, br, bl] = Array.isArray(r) ? r : [r, r, r, r];
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + w - tr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
    ctx.lineTo(x + w, y + h - br);
    ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    ctx.lineTo(x + bl, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
    ctx.lineTo(x, y + tl);
    ctx.quadraticCurveTo(x, y, x + tl, y);
    ctx.closePath();
  }

  function tokenizeHeadline(text) {
    const words = [];
    let highlight = false;
    let currentWord = [];
    let buf = '';

    const flushSeg = () => {
      if (buf) {
        currentWord.push({ text: buf, hl: highlight });
        buf = '';
      }
    };
    const flushWord = () => {
      flushSeg();
      if (currentWord.length) {
        words.push(currentWord);
        currentWord = [];
      }
    };

    for (const ch of text) {
      if (ch === '*') {
        flushSeg();
        highlight = !highlight;
      } else if (ch === '\n') {
        flushWord();
        words.push('\n');
      } else if (/\s/.test(ch)) {
        flushWord();
      } else {
        buf += ch;
      }
    }
    flushWord();
    return words;
  }

  function wrapTokens(ctx, words, maxWidth) {
    const spaceW = ctx.measureText(' ').width;
    const lines = [];
    let line = [];
    let lineW = 0;

    for (const w of words) {
      if (w === '\n') {
        if (line.length) lines.push(line);
        line = [];
        lineW = 0;
        continue;
      }
      const wordW = w.reduce((sum, seg) => sum + ctx.measureText(seg.text).width, 0);
      if (line.length && lineW + spaceW + wordW > maxWidth) {
        lines.push(line);
        line = [w];
        lineW = wordW;
      } else {
        lineW += (line.length ? spaceW : 0) + wordW;
        line.push(w);
      }
    }
    if (line.length) lines.push(line);
    return lines;
  }

  const templates = {};

  function registerTemplate(id, definition) {
    templates[id] = definition;
  }

  // Template Utama: Feed 4:5 (1080x1350)
  registerTemplate('bogor-kilat', {
    width: 1080,
    height: 1350,
    render(ctx, state, assets) {
      const W = 1080;
      const H = 1350;
      const padX = 64;

      ctx.clearRect(0, 0, W, H);
      ctx.textBaseline = 'alphabetic';

      // 1. AREA FOTO UTAMA (Full-bleed 4:5)
      if (state.photo) {
        const img = state.photo;
        const baseScale = Math.max(W / img.width, H / img.height);
        const scale = baseScale * (state.zoom || 1);
        const dw = img.width * scale;
        const dh = img.height * scale;

        const maxShiftX = Math.max(0, (dw - W) / 2);
        const maxShiftY = Math.max(0, (dh - H) / 2);
        const shiftX = Math.max(-1, Math.min(1, state.panX || 0)) * maxShiftX;
        const shiftY = Math.max(-1, Math.min(1, state.panY || 0)) * maxShiftY;

        const dx = (W - dw) / 2 + shiftX;
        const dy = (H - dh) / 2 + shiftY;
        ctx.drawImage(img, dx, dy, dw, dh);
      } else {
        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, '#0B3564');
        bg.addColorStop(0.55, '#042243');
        bg.addColorStop(1, PALETTE.navyDeep);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        ctx.save();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.05)';
        ctx.lineWidth = 2;
        for (let i = -H; i < W + H; i += 44) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i - H * 0.35, H);
          ctx.stroke();
        }

        ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
        ctx.textAlign = 'center';
        ctx.font = `700 30px ${FONT_HEAD}`;
        ctx.fillText('UNGGAH FOTO BERITA', W / 2, H * 0.39);
        ctx.font = `500 20px ${FONT_HEAD}`;
        ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.fillText('Klik panel kiri, seret foto, atau tekan Ctrl+V', W / 2, H * 0.39 + 38);
        ctx.restore();
      }

      // 2. VIGNETTE ATAS (agar wordmark kanan atas selalu tajam di atas foto terang)
      const topVig = ctx.createLinearGradient(0, 0, 0, 240);
      topVig.addColorStop(0, 'rgba(0, 18, 38, 0.50)');
      topVig.addColorStop(1, 'rgba(0, 18, 38, 0)');
      ctx.fillStyle = topVig;
      ctx.fillRect(0, 0, W, 240);

      // Hitung blok headline agak ke atas agar ruang bawah lebih lega & proporsional
      const padBottom = 142;
      const maxTextW = W - padX * 2;
      const hasHeadline = Boolean((state.headline || '').trim());
      const rawText = hasHeadline ? state.headline.trim() : 'Tulis Headline Berita di Panel Kiri';
      const tokens = tokenizeHeadline(rawText);

      let fontSize = 66;
      let lines = [];
      for (let fs = 66; fs >= 40; fs -= 2) {
        fontSize = fs;
        ctx.font = `800 ${fontSize}px ${FONT_HEAD}`;
        lines = wrapTokens(ctx, tokens, maxTextW);
        if (lines.length <= 4) break;
      }
      lines = lines.slice(0, 5);

      const lineH = fontSize * 1.19;
      const textBlockH = lines.length * lineH;
      const textBottom = H - padBottom;
      const textTop = textBottom - textBlockH;
      const accentY = textTop - 24;

      // Gradasi biru editorial bawah mengikuti posisi headline yang lebih naik
      const gradStart = Math.max(340, accentY - 250);
      const botGrad = ctx.createLinearGradient(0, gradStart, 0, H);
      botGrad.addColorStop(0, 'rgba(0, 21, 43, 0)');
      botGrad.addColorStop(0.30, 'rgba(0, 23, 47, 0.58)');
      botGrad.addColorStop(0.60, 'rgba(0, 27, 56, 0.92)');
      botGrad.addColorStop(1, '#00162D');
      ctx.fillStyle = botGrad;
      ctx.fillRect(0, gradStart, W, H - gradStart);

      // 3. KIRI ATAS: BADGE LOGO RESMI NARASI PEMUDA BOGOR
      const badgeX = padX;
      const badgeY = 0;
      const badgeW = 148;
      const badgeH = 172;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 10, 24, 0.46)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundRect(ctx, badgeX, badgeY, badgeW, badgeH, [0, 0, 16, 16]);
      ctx.fillStyle = PALETTE.navy;
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = PALETTE.sky;
      ctx.fillRect(badgeX, 0, badgeW, 6);

      ctx.save();
      roundRect(ctx, badgeX, badgeY, badgeW, badgeH, [0, 0, 16, 16]);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      if (assets.fullWhite) {
        const padLogo = 22;
        const availW = badgeW - padLogo * 2;
        const availH = badgeH - 34;
        const sc = Math.min(availW / assets.fullWhite.width, availH / assets.fullWhite.height);
        const lw = assets.fullWhite.width * sc;
        const lh = assets.fullWhite.height * sc;
        const lx = badgeX + (badgeW - lw) / 2;
        const ly = badgeY + 6 + (badgeH - 6 - lh) / 2;
        ctx.drawImage(assets.fullWhite, lx, ly, lw, lh);
      }

      // 4. KANAN ATAS: TIPOGRAFI BERTUMPUK "narasi / pemuda / bogor" (sesuai foto referensi)
      ctx.save();
      const wmSize = 33;
      const wmLineH = 33;
      const wmX = W - padX;
      const wmStartY = 70;
      ctx.font = `700 ${wmSize}px ${FONT_WORDMARK}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.white;
      ctx.shadowColor = 'rgba(0, 10, 24, 0.55)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 2;
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0.4px';

      ctx.fillText('narasi', wmX, wmStartY);
      ctx.fillText('pemuda', wmX, wmStartY + wmLineH);
      ctx.fillText('bogor', wmX, wmStartY + wmLineH * 2);

      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.restore();

      // 5. AKSEN GARIS BIRU MINIMALIS & HEADLINE UTAMA (Tanpa tagline, tanpa footer)
      roundRect(ctx, padX, accentY - 8, 56, 8, 4);
      ctx.fillStyle = PALETTE.sky;
      ctx.fill();

      roundRect(ctx, padX + 64, accentY - 8, 18, 8, 4);
      ctx.fillStyle = PALETTE.royal;
      ctx.fill();

      ctx.save();
      ctx.font = `800 ${fontSize}px ${FONT_HEAD}`;
      ctx.textAlign = 'left';
      ctx.shadowColor = 'rgba(0, 8, 20, 0.55)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 3;

      const spaceW = ctx.measureText(' ').width;
      const baseWhite = hasHeadline ? PALETTE.white : 'rgba(255, 255, 255, 0.42)';
      lines.forEach((line, idx) => {
        let x = padX;
        const y = textTop + (idx + 1) * lineH - lineH * 0.18;
        line.forEach((word) => {
          word.forEach((seg) => {
            ctx.fillStyle = seg.hl ? PALETTE.sky : baseWhite;
            ctx.fillText(seg.text, x, y);
            x += ctx.measureText(seg.text).width;
          });
          x += spaceW;
        });
      });
      ctx.restore();
    },
  });

  window.BeritaKilat = {
    PALETTE,
    registerTemplate,
    getTemplate(id) {
      return templates[id];
    },
    render(canvas, state, assets, templateId = 'bogor-kilat') {
      const tpl = templates[templateId];
      if (!tpl) return;
      if (canvas.width !== tpl.width) canvas.width = tpl.width;
      if (canvas.height !== tpl.height) canvas.height = tpl.height;
      const ctx = canvas.getContext('2d');
      tpl.render(ctx, state, assets);
    },
  };
})();
