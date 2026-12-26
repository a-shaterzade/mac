import { EngineeringCalculationResult } from './types';

/**
 * Lightweight zero-dependency binary PDF 1.4 generator using high-DPI HTML5 canvas rendering.
 * Preserves ALL Unicode math glyphs (√, π, ∛, ², ³, ·, Ω, °C, μ, θ, ω, Δ) faithfully
 * without window.open() or external PDF library bloat.
 */

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0x7f;
  }
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines.length > 0 ? lines : [''];
}

function buildPdfFromJpegPages(pages: Array<{ bytes: Uint8Array; width: number; height: number }>): Blob {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let byteLen = 0;

  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteLen += bytes.length;
  };
  const pushStr = (s: string) => push(encodeAscii(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const n = pages.length;
  // Obj 1: Catalog
  // Obj 2: Pages
  // For each page i (0..n-1):
  //   Page obj:    3 + i*3
  //   Image obj:   4 + i*3
  //   Content obj: 5 + i*3
  const pageIds = pages.map((_, i) => 3 + i * 3);

  const startObj = (id: number) => {
    offsets[id] = byteLen;
    pushStr(`${id} 0 obj\n`);
  };

  startObj(1);
  pushStr(`<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${n} >>\nendobj\n`);

  const PAGE_W = 595.28; // A4 width in pt
  const PAGE_H = 841.89; // A4 height in pt

  pages.forEach((pg, i) => {
    const pageId = 3 + i * 3;
    const imgId = 4 + i * 3;
    const contentId = 5 + i * 3;

    startObj(pageId);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    startObj(imgId);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${pg.width} /Height ${pg.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.bytes.length} >>\nstream\n`
    );
    push(pg.bytes);
    pushStr(`\nendstream\nendobj\n`);

    const contentStream = `q\n${PAGE_W} 0 0 ${PAGE_H} 0 0 cm\n/Im0 Do\nQ\n`;
    startObj(contentId);
    pushStr(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);
  });

  const xrefPos = byteLen;
  const totalObjs = 2 + n * 3;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr(`0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id] || 0).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const merged = concatBytes(chunks);
  return new Blob([merged.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export function generateEngineeringPdfBlob(result: EngineeringCalculationResult): Blob {
  // High-DPI A4 canvas (2x crisp typography)
  const W = 1190;
  const H = 1684;
  const PAD = 72;
  const MAX_W = W - PAD * 2;
  const pageBottom = H - 80;

  const canvases: HTMLCanvasElement[] = [];
  let ctx!: CanvasRenderingContext2D;
  let y = 0;

  const newPage = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, W, H);
    // Crisp top accent bar
    c.fillStyle = '#1685F8';
    c.fillRect(0, 0, W, 10);
    canvases.push(canvas);
    ctx = c;
    y = 74;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > pageBottom) {
      newPage();
    }
  };

  newPage();

  // Header
  ctx.fillStyle = '#1685F8';
  ctx.font = '700 20px "IBM Plex Sans", sans-serif';
  ctx.fillText('MAC TENSOR — ENGINEERING STUDIO REPORT', PAD, y);
  y += 38;

  ctx.fillStyle = '#17181B';
  ctx.font = '700 34px "IBM Plex Sans", sans-serif';
  for (const line of wrapText(ctx, result.formulaTitle, MAX_W)) {
    ctx.fillText(line, PAD, y);
    y += 40;
  }

  ctx.fillStyle = '#555A64';
  ctx.font = '400 18px "IBM Plex Sans", sans-serif';
  ctx.fillText(`${result.modeLabel}  ·  ${result.timestamp}`, PAD, y);
  y += 28;

  ctx.fillStyle = '#25272C';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.fillText(`Formula: ${result.formulaPlain}`, PAD, y);
  y += 26;

  ctx.strokeStyle = '#DCE0E8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD, y);
  ctx.lineTo(W - PAD, y);
  ctx.stroke();
  y += 34;

  // Primary Result Box
  const pm = result.primaryMetric;
  const hasExactPrimary = Boolean(pm.isExact && pm.symbolicFormatted);
  const boxH = hasExactPrimary ? 142 : 112;
  ensureSpace(boxH + 20);
  ctx.fillStyle = '#F2F7FD';
  ctx.strokeStyle = '#1685F8';
  ctx.lineWidth = 2;
  ctx.fillRect(PAD, y, MAX_W, boxH);
  ctx.strokeRect(PAD, y, MAX_W, boxH);

  ctx.fillStyle = '#4B5563';
  ctx.font = '600 16px "IBM Plex Sans", sans-serif';
  ctx.fillText(
    `${pm.label.toUpperCase()}  [${hasExactPrimary ? 'EXACT SYMBOLIC' : pm.exactnessKind === 'decimal' ? 'DECIMAL' : 'APPROXIMATE'}]`,
    PAD + 24,
    y + 34
  );

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 34px "JetBrains Mono", monospace';
  const mainText = hasExactPrimary ? pm.symbolicFormatted! : pm.numericFormatted || pm.formatted;
  ctx.fillText(mainText, PAD + 24, y + 84);

  if (hasExactPrimary && pm.numericFormatted && pm.numericFormatted !== pm.symbolicFormatted) {
    ctx.fillStyle = '#4B5563';
    ctx.font = '500 20px "JetBrains Mono", monospace';
    ctx.fillText(`Approximation: ${pm.numericFormatted}`, PAD + 24, y + 120);
  }
  y += boxH + 34;

  // Input Quantities
  if (result.inputQuantities && Object.keys(result.inputQuantities).length > 0) {
    ensureSpace(80);
    ctx.fillStyle = '#17181B';
    ctx.font = '700 20px "IBM Plex Sans", sans-serif';
    ctx.fillText('INPUT QUANTITIES', PAD, y);
    y += 28;
    ctx.font = '400 18px "JetBrains Mono", monospace';
    for (const [k, q] of Object.entries(result.inputQuantities)) {
      ensureSpace(30);
      const u = q.unitLabel ? ` ${q.unitLabel}` : '';
      const line = `${k}: ${q.display}${u}  (numeric: ${q.numeric}${u})${q.exact ? '  [Exact]' : ''}`;
      ctx.fillStyle = '#374151';
      ctx.fillText(line, PAD + 14, y);
      y += 27;
    }
    y += 18;
  }

  // Secondary Metrics
  if (result.secondaryMetrics.length > 0) {
    ensureSpace(80);
    ctx.fillStyle = '#17181B';
    ctx.font = '700 20px "IBM Plex Sans", sans-serif';
    ctx.fillText('SECONDARY METRICS', PAD, y);
    y += 28;
    for (const m of result.secondaryMetrics) {
      ensureSpace(32);
      const valText =
        m.isExact && m.symbolicFormatted
          ? `${m.symbolicFormatted}${m.numericFormatted && m.numericFormatted !== m.symbolicFormatted ? `  (≈ ${m.numericFormatted})` : ''}  [Exact]`
          : m.numericFormatted || m.formatted;
      ctx.fillStyle = '#111827';
      ctx.font = '600 17px "IBM Plex Sans", sans-serif';
      ctx.fillText(`${m.label}:`, PAD + 14, y);
      ctx.fillStyle = '#1D4ED8';
      ctx.font = '500 17px "JetBrains Mono", monospace';
      ctx.fillText(valText, PAD + 340, y);
      y += 28;
    }
    y += 18;
  }

  // Step-by-Step Derivation
  if (result.steps.length > 0) {
    ensureSpace(80);
    ctx.fillStyle = '#17181B';
    ctx.font = '700 20px "IBM Plex Sans", sans-serif';
    ctx.fillText('STEP-BY-STEP DERIVATION', PAD, y);
    y += 28;
    for (const s of result.steps) {
      ctx.font = '600 17px "IBM Plex Sans", sans-serif';
      const titleLines = wrapText(ctx, `${s.step}. ${s.title}`, MAX_W - 20);
      ctx.font = '400 16px "JetBrains Mono", monospace';
      const exprLines = wrapText(ctx, s.expression, MAX_W - 40);
      ensureSpace((titleLines.length + exprLines.length) * 24 + 20);
      ctx.fillStyle = '#111827';
      ctx.font = '600 17px "IBM Plex Sans", sans-serif';
      for (const tl of titleLines) {
        ctx.fillText(tl, PAD + 12, y);
        y += 24;
      }
      ctx.fillStyle = '#374151';
      ctx.font = '400 16px "JetBrains Mono", monospace';
      for (const el of exprLines) {
        ctx.fillText(el, PAD + 28, y);
        y += 22;
      }
      y += 12;
    }
  }

  // Footer page numbers
  canvases.forEach((canvas, idx) => {
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#9CA3AF';
    c.font = '400 14px "IBM Plex Sans", sans-serif';
    c.fillText(`Mac Tensor · Engineering Studio Report · Page ${idx + 1} of ${canvases.length}`, PAD, H - 36);
  });

  const pages = canvases.map((canvas) => ({
    bytes: dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.92)),
    width: canvas.width,
    height: canvas.height,
  }));

  return buildPdfFromJpegPages(pages);
}
