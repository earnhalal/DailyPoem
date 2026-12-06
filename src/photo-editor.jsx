/* Photo Shayari Editor (PhotoCardMaker) — alag module, sirf Create tab
   khulne par load hota hai (App.jsx mein React.lazy). */
import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { SCENES, poetOf } from './data/poems.js';
import { ScenePicker, shareCanvasFile, fitPoemText, measureCtx, wrapTextLines } from './poem-shared.jsx';
import { noteAdMilestone } from './ads.js';

/* ---------------- Photo Shayari Editor ---------------- */
const PHOTO_COLORS = [
  { id: 'maroon', name: 'Maroon', from: '#3d0f16', to: '#170608', css: 'linear-gradient(160deg,#3d0f16,#170608)' },
  { id: 'emerald', name: 'Emerald', from: '#0d2b21', to: '#04120d', css: 'linear-gradient(160deg,#0d2b21,#04120d)' },
  { id: 'royal', name: 'Royal', from: '#12294d', to: '#050d1d', css: 'linear-gradient(160deg,#12294d,#050d1d)' },
  { id: 'charcoal', name: 'Charcoal', from: '#262626', to: '#090909', css: 'linear-gradient(160deg,#262626,#090909)' },
  { id: 'sunset', name: 'Sunset', from: '#5c2a10', to: '#1d0d04', css: 'linear-gradient(160deg,#5c2a10,#1d0d04)' },
  { id: 'plum', name: 'Plum', from: '#351840', to: '#12061a', css: 'linear-gradient(160deg,#351840,#12061a)' },
  { id: 'paper', name: 'Paper', from: '#f7f0de', to: '#e7d9b8', css: 'linear-gradient(160deg,#f7f0de,#e7d9b8)', light: true },
];
const TEXT_COLORS = [
  { id: 'cream', hex: '#f3ead8', name: 'Cream' },
  { id: 'gold', hex: '#f0c95c', name: 'Gold' },
  { id: 'white', hex: '#ffffff', name: 'White' },
  { id: 'ink', hex: '#2a1f10', name: 'Ink' },
];

/* ================= Photo Studio Editor (v0.9) =================
   Ek hi design state -> preview aur export dono. Layout ka hisaab shared
   functions (edPoemLayout / edTextLayout) se hota hai taake jo screen par
   dikhe, bilkul wahi export ho. */

const ED_FONTS = [
  { id: 'nastaliq', name: 'Urdu Nastaliq', stack: '"Noto Nastaliq Urdu", serif', urdu: true, step: 2.15, defSize: 64 },
  { id: 'amiri', name: 'Urdu Naskh', stack: '"Amiri", serif', urdu: true, step: 1.95, defSize: 62 },
  { id: 'playfair', name: 'Playfair', stack: '"Playfair Display", serif', step: 1.45, defSize: 56, weight: '600 ' },
  { id: 'cormorant', name: 'Cormorant', stack: '"Cormorant Garamond", serif', step: 1.42, defSize: 60, weight: '600 ' },
  { id: 'inter', name: 'Modern', stack: 'Inter, sans-serif', step: 1.45, defSize: 48, weight: '600 ' },
  { id: 'hand', name: 'Handwritten', stack: '"Segoe Script", "Bradley Hand", cursive', step: 1.6, defSize: 54 },
];
const edFont = (id) => ED_FONTS.find(f => f.id === id) || ED_FONTS[0];

const ED_GRADIENTS = [
  { id: 'rain', name: 'Rain', from: '#182a44', to: '#060b16', css: 'linear-gradient(165deg,#182a44,#060b16)' },
  { id: 'moon', name: 'Moon', from: '#232a4d', to: '#070814', css: 'linear-gradient(165deg,#232a4d,#070814)' },
  { id: 'sunset', name: 'Sunset', from: '#71360f', to: '#1e0b02', css: 'linear-gradient(165deg,#71360f,#1e0b02)' },
  { id: 'ocean', name: 'Ocean', from: '#0c3a4a', to: '#031319', css: 'linear-gradient(165deg,#0c3a4a,#031319)' },
  { id: 'night', name: 'Night', from: '#1b1b28', to: '#050508', css: 'linear-gradient(165deg,#1b1b28,#050508)' },
  { id: 'love', name: 'Love', from: '#5c1a2e', to: '#1a050c', css: 'linear-gradient(165deg,#5c1a2e,#1a050c)' },
  { id: 'sadness', name: 'Sadness', from: '#2e3644', to: '#0a0d12', css: 'linear-gradient(165deg,#2e3644,#0a0d12)' },
  { id: 'minimal', name: 'Minimal', from: '#f2ead6', to: '#ddcdaa', css: 'linear-gradient(165deg,#f2ead6,#ddcdaa)', light: true },
  { id: 'islamic', name: 'Islamic', from: '#0e4030', to: '#03130c', css: 'linear-gradient(165deg,#0e4030,#03130c)' },
  { id: 'mehfil', name: 'Mehfil Gold', from: '#3d2c10', to: '#110a02', css: 'linear-gradient(165deg,#3d2c10,#110a02)' },
];
const ED_COLORS = [
  ...PHOTO_COLORS,
  { id: 'ivory', name: 'Ivory', from: '#fbf7ec', to: '#eee2c4', css: 'linear-gradient(160deg,#fbf7ec,#eee2c4)', light: true },
  { id: 'forest', name: 'Forest', from: '#14301c', to: '#050f08', css: 'linear-gradient(160deg,#14301c,#050f08)' },
];
const edColorOf = (d) => (d.bg.type === 'gradient'
  ? (ED_GRADIENTS.find(g => g.id === d.bg.gradientId) || ED_GRADIENTS[9])
  : (ED_COLORS.find(c => c.id === d.bg.colorId) || ED_COLORS[0]));

const ED_RATIOS = [
  { id: '1:1', label: 'Square · 1:1', w: 1080, h: 1080 },
  { id: '4:5', label: 'Portrait · 4:5', w: 1080, h: 1350 },
  { id: '9:16', label: 'Story · 9:16', w: 1080, h: 1920 },
  { id: 'custom', label: 'Custom', w: 0, h: 0 },
];
const edClamp = (v, a, b) => Math.max(a, Math.min(b, v));
function edDims(d) {
  if (d.ratio === 'custom') return { w: edClamp(Math.round(d.customW || 1080), 600, 2160), h: edClamp(Math.round(d.customH || 1350), 600, 2160) };
  return ED_RATIOS.find(r => r.id === d.ratio) || ED_RATIOS[1];
}

const ED_HAS_URDU = /[\u0600-\u06FF]/;
let _edLid = 0;
const edNewId = () => 'L' + (++_edLid) + Date.now().toString(36);

function edPoemLayer() {
  return { id: edNewId(), kind: 'poem', name: 'Poem', text: '', x: 0.5, y: 0.46, w: 0.88, size: 1, color: '#f3ead8', font: 'auto', align: 'center', opacity: 1, lineHeight: 1, letterSpacing: 0, bold: false, italic: false, shadow: true, shadowStr: 0.55, outline: false, outlineW: 2, chip: 'none', hidden: false, locked: false };
}
function edTextLayer(kind, text) {
  return { id: edNewId(), kind, name: kind === 'name' ? 'Your name' : 'Text', text, x: 0.5, y: kind === 'name' ? 0.88 : 0.7, w: 0.8, size: kind === 'name' ? 34 : 44, color: '#f0c95c', font: 'playfair', align: 'center', opacity: 1, lineHeight: 1, letterSpacing: 0, bold: false, italic: false, shadow: true, shadowStr: 0.5, outline: false, outlineW: 2, chip: 'none', hidden: false, locked: false };
}
function edDefaultDesign() {
  return {
    ratio: '4:5', customW: 1080, customH: 1350,
    bg: { type: 'color', colorId: 'maroon', sceneId: 'baarish', gradientId: 'mehfil', photoData: null, offX: 0.5, offY: 0.5, blur: 0, bright: 100, contrast: 100, sat: 100, opacity: 1, darkness: 55 },
    poemId: '', useCustom: false, customText: '',
    layers: [edPoemLayer()],
    frame: 'thin', ornament: true, watermark: true,
  };
}

/* Template = design par patch; sab kuch badalne ke baad bhi editable rehta hai */
function edTplPatch(bgPatch, poemPatch, extra) {
  return (d) => {
    Object.assign(d.bg, bgPatch);
    const pl = d.layers.find(l => l.kind === 'poem');
    if (pl) Object.assign(pl, poemPatch);
    if (extra) Object.assign(d, extra);
  };
}
const ED_TEMPLATES = [
  { id: 'romantic', name: 'Romantic', css: 'linear-gradient(160deg,#5c1a2e,#2a0d18)', apply: edTplPatch({ type: 'scene', sceneId: 'gulab', darkness: 58 }, { color: '#f3ead8', font: 'auto', y: 0.46, size: 1, chip: 'none' }, { frame: 'thin', ornament: true }) },
  { id: 'sad', name: 'Sad', css: 'linear-gradient(160deg,#2e3644,#0a0d12)', apply: edTplPatch({ type: 'gradient', gradientId: 'sadness', darkness: 40 }, { color: '#e8ecf4', font: 'auto', y: 0.44, chip: 'none' }, { frame: 'none', ornament: false }) },
  { id: 'love', name: 'Love', css: 'linear-gradient(160deg,#5c1a2e,#1a050c)', apply: edTplPatch({ type: 'gradient', gradientId: 'love', darkness: 42 }, { color: '#ffd9a0', font: 'auto', y: 0.46 }, { frame: 'double', ornament: true }) },
  { id: 'broken', name: 'Broken Heart', css: 'linear-gradient(160deg,#182a44,#060b16)', apply: edTplPatch({ type: 'scene', sceneId: 'baarish', darkness: 72 }, { color: '#ffffff', font: 'auto', y: 0.42 }, { frame: 'none', ornament: false }) },
  { id: 'attitude', name: 'Attitude', css: 'linear-gradient(160deg,#262626,#090909)', apply: edTplPatch({ type: 'color', colorId: 'charcoal', darkness: 30 }, { color: '#f0c95c', font: 'auto', y: 0.48, size: 1.08, chip: 'dark' }, { frame: 'thin', ornament: false }) },
  { id: 'life', name: 'Life', css: 'linear-gradient(160deg,#232a4d,#070814)', apply: edTplPatch({ type: 'gradient', gradientId: 'moon', darkness: 44 }, { color: '#f3ead8', font: 'auto', y: 0.46 }, { frame: 'thin', ornament: true }) },
  { id: 'motivation', name: 'Motivation', css: 'linear-gradient(160deg,#71360f,#1e0b02)', apply: edTplPatch({ type: 'gradient', gradientId: 'sunset', darkness: 46 }, { color: '#ffffff', font: 'auto', y: 0.46, size: 1.14 }, { frame: 'none', ornament: true }) },
  { id: 'sufi', name: 'Sufi', css: 'linear-gradient(160deg,#3d2c10,#110a02)', apply: edTplPatch({ type: 'scene', sceneId: 'mehfil', darkness: 55 }, { color: '#f0c95c', font: 'nastaliq', y: 0.46 }, { frame: 'double', ornament: true }) },
  { id: 'islamic', name: 'Islamic', css: 'linear-gradient(160deg,#0e4030,#03130c)', apply: edTplPatch({ type: 'gradient', gradientId: 'islamic', darkness: 40 }, { color: '#f3ead8', font: 'auto', y: 0.46 }, { frame: 'double', ornament: true }) },
  { id: 'english', name: 'English Poetry', css: 'linear-gradient(160deg,#f2ead6,#ddcdaa)', apply: edTplPatch({ type: 'gradient', gradientId: 'minimal', darkness: 6 }, { color: '#2a1f10', font: 'playfair', y: 0.46, shadow: false }, { frame: 'thin', ornament: true }) },
];

function edPoemOf(design, poems) {
  if (design.useCustom) {
    const txt = design.customText || '';
    const lines = txt.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length) return null;
    const isUr = ED_HAS_URDU.test(txt);
    return { id: 'custom', lang: isUr ? 'ur' : 'en', urdu: isUr ? lines : undefined, lines: isUr ? undefined : lines, roman: [], poet: null, customPoet: '', title: '', _custom: true };
  }
  return poems.find(p => p.id === design.poemId) || poems[0] || null;
}
function edLayerFont(layer, poem) {
  if (layer.font && layer.font !== 'auto') return edFont(layer.font);
  return poem && poem.lang === 'ur' ? edFont('nastaliq') : edFont('playfair');
}
function edContrast(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#1c1503';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.55 ? '#1c1503' : '#f3ead8';
}

/* ---------- shared layout (preview + export) ---------- */
function edPoemLayout(design, poem, layer, W, H) {
  const f = edLayerFont(layer, poem);
  const maxW = Math.max(200, Math.round(layer.w * W) - 40);
  const L = fitPoemText({
    poem, maxW, availH: Math.round(H * 0.94), scale: layer.size,
    fontStack: f.stack, baseFs: f.defSize, stepF: f.step * (layer.lineHeight || 1),
    weight: layer.bold ? '700 ' : (f.weight || ''), italic: layer.italic && !f.urdu,
    letterSpacing: f.urdu ? 0 : (layer.letterSpacing || 0),
  });
  const pad = layer.chip !== 'none' ? 16 : 0;
  const ornH = design.ornament ? 46 : 0;
  const poetH = poem._custom ? 0 : Math.round(L.fs * 1.0) + 16;
  const totalH = pad * 2 + ornH + L.blockH + poetH;
  const boxW = Math.round(layer.w * W);
  let top = Math.round(layer.y * H - totalH / 2);
  top = edClamp(top, 8, Math.max(8, H - 8 - totalH));
  const left = edClamp(Math.round(layer.x * W - boxW / 2), 0, Math.max(0, W - boxW));
  return { L, f, pad, ornH, poetH, totalH, boxW, top, left, textTop: top + pad + ornH, textLeft: left + pad, textW: boxW - pad * 2 };
}
function edTextLayout(layer, W, H) {
  const f = edFont(layer.font === 'auto' ? 'playfair' : layer.font);
  const isUrduText = ED_HAS_URDU.test(layer.text || '');
  const fs = layer.size;
  const ctx = measureCtx();
  ctx.font = (layer.bold ? '700 ' : (f.weight || '')) + (layer.italic && !f.urdu ? 'italic ' : '') + fs + 'px ' + f.stack;
  const fontStr = ctx.font;
  const useLS = !f.urdu && !isUrduText && layer.letterSpacing;
  if (useLS) { try { ctx.letterSpacing = layer.letterSpacing + 'px'; } catch { /* noop */ } }
  const boxW = Math.round(layer.w * W);
  const wrapped = wrapTextLines(ctx, (layer.text || '').split('\n'), Math.max(80, boxW - 32));
  if (useLS) { try { ctx.letterSpacing = '0px'; } catch { /* noop */ } }
  const step = fs * f.step * (layer.lineHeight || 1);
  const blockH = Math.max(step, wrapped.lines.length * step);
  const pad = layer.chip !== 'none' ? 14 : 0;
  const totalH = blockH + pad * 2;
  let top = Math.round(layer.y * H - totalH / 2);
  top = edClamp(top, 6, Math.max(6, H - 6 - totalH));
  const left = edClamp(Math.round(layer.x * W - boxW / 2), 0, Math.max(0, W - boxW));
  return { lines: wrapped.lines, fs, step, blockH, totalH, pad, top, left, boxW, textTop: top + pad, textLeft: left + pad, font: fontStr, f, isUrduText };
}

/* ---------- canvas rendering ---------- */
function edLoadImg(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}
function edCoverRect(img, W, H, offX, offY, bleed) {
  const W2 = W + bleed * 2, H2 = H + bleed * 2;
  const s = Math.max(W2 / img.naturalWidth, H2 / img.naturalHeight);
  const w = img.naturalWidth * s, h = img.naturalHeight * s;
  return { x: -bleed + (W2 - w) * offX, y: -bleed + (H2 - h) * offY, w, h };
}
function edRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function edChipDraw(ctx, left, top, boxW, totalH, chip) {
  if (chip === 'dark') { ctx.fillStyle = 'rgba(8,6,5,.48)'; edRoundRect(ctx, left, top, boxW, totalH, 18); ctx.fill(); }
  else if (chip === 'gold') { const g = ctx.createLinearGradient(left, top, left + boxW, top + totalH); g.addColorStop(0, 'rgba(212,175,55,.92)'); g.addColorStop(1, 'rgba(160,120,30,.92)'); ctx.fillStyle = g; edRoundRect(ctx, left, top, boxW, totalH, 18); ctx.fill(); }
}
function edTextStyle(ctx, layer, fs) {
  if (layer.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,' + (layer.shadowStr || 0.5).toFixed(2) + ')';
    ctx.shadowBlur = Math.max(4, fs * 0.32);
    ctx.shadowOffsetY = Math.max(1, fs * 0.05);
  }
}
function edClearShadow(ctx) { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
function edFillLine(ctx, ln, x, y, layer) {
  if (layer.outline) {
    ctx.save();
    ctx.lineWidth = Math.max(1, (layer.outlineW || 2)) * 1.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = edContrast(layer.color);
    ctx.strokeText(ln, x, y);
    ctx.restore();
  }
  ctx.fillText(ln, x, y);
}
function edAlignX(align, left, w) { return align === 'left' ? left : align === 'right' ? left + w : left + w / 2; }

async function edDrawBg(ctx, design, W, H) {
  const bg = design.bg;
  let img = null;
  if (bg.type === 'photo' && bg.photoData) img = await edLoadImg(bg.photoData);
  else if (bg.type === 'scene') { const sc = SCENES.find(x => x.id === bg.sceneId) || SCENES[0]; img = await edLoadImg(sc.img); }
  if (img && img.naturalWidth) {
    const bleed = bg.blur ? Math.ceil(bg.blur * 2.2) : 0;
    const r = edCoverRect(img, W, H, bg.offX, bg.offY, bleed);
    ctx.save();
    const filt = 'blur(' + (bg.blur || 0) + 'px) brightness(' + (bg.bright || 100) + '%) contrast(' + (bg.contrast || 100) + '%) saturate(' + (bg.sat || 100) + '%)';
    try { ctx.filter = filt; } catch { /* purani WebView */ }
    ctx.globalAlpha = bg.opacity == null ? 1 : bg.opacity;
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
    ctx.restore();
    if ((bg.opacity == null ? 1 : bg.opacity) < 1) {
      const e = edColorOf({ bg: { type: 'color', colorId: 'charcoal' } });
      ctx.fillStyle = e.to; ctx.globalAlpha = 1 - (bg.opacity == null ? 1 : bg.opacity); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    }
  } else {
    const e = edColorOf(design);
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, e.from); g.addColorStop(1, e.to);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  const dark = (bg.darkness || 0) / 100;
  if (dark > 0) { ctx.fillStyle = 'rgba(0,0,0,' + (dark * 0.75).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
  const vg = ctx.createLinearGradient(0, H * 0.45, 0, H);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.30)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}
function edDrawFrame(ctx, design, W, H, lightBg) {
  if (design.frame === 'none') return;
  const col = lightBg ? 'rgba(138,106,24,.55)' : 'rgba(212,175,55,.5)';
  ctx.strokeStyle = col; ctx.lineWidth = 3;
  ctx.strokeRect(30, 30, W - 60, H - 60);
  if (design.frame === 'double') { ctx.lineWidth = 1.6; ctx.strokeRect(44, 44, W - 88, H - 88); }
}
function edDrawPoemLayer(ctx, design, poem, layer, W, H, goldInk) {
  const lay = edPoemLayout(design, poem, layer, W, H);
  const { L } = lay;
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  edChipDraw(ctx, lay.left, lay.top, lay.boxW, lay.totalH, layer.chip);
  let y = lay.top + lay.pad;
  if (design.ornament) {
    const cy = y + 20;
    ctx.strokeStyle = goldInk; ctx.globalAlpha = layer.opacity * 0.85; ctx.lineWidth = 1.6;
    const cxm = lay.left + lay.boxW / 2;
    ctx.beginPath(); ctx.moveTo(cxm - 92, cy); ctx.lineTo(cxm - 20, cy); ctx.moveTo(cxm + 20, cy); ctx.lineTo(cxm + 92, cy); ctx.stroke();
    ctx.fillStyle = goldInk; ctx.font = '26px Inter, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('✦', cxm, cy + 9);
    ctx.globalAlpha = layer.opacity;
    y += lay.ornH;
  }
  const cx = edAlignX(layer.align, lay.textLeft, lay.textW);
  ctx.textAlign = layer.align;
  if (L.hasTitle) {
    ctx.fillStyle = goldInk;
    ctx.font = 'italic 600 ' + Math.round(L.fs * 0.74) + 'px "Playfair Display", serif';
    ctx.fillText(poem.title, cx, y + L.fs * 0.98);
    y += L.titleH;
  }
  edTextStyle(ctx, layer, L.fs);
  ctx.fillStyle = layer.color;
  ctx.font = L.fontMain;
  L.lines.forEach((ln, i) => edFillLine(ctx, ln, cx, y + L.step * 0.72 + i * L.step, layer));
  y += L.lines.length * L.step;
  if (L.roman.length) {
    ctx.font = L.fontRoman;
    ctx.globalAlpha = layer.opacity * 0.88;
    L.roman.forEach((ln, i) => ctx.fillText(ln, cx, y + 14 + L.rStep * 0.72 + i * L.rStep));
    ctx.globalAlpha = layer.opacity;
  }
  edClearShadow(ctx);
  if (!poem._custom) {
    ctx.fillStyle = goldInk;
    ctx.font = '600 ' + Math.round(L.fs * 0.58) + 'px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('— ' + (poem.customPoet || poetOf(poem.poet).name) + ' —', lay.left + lay.boxW / 2, lay.textTop + L.blockH + Math.round(L.fs * 0.72));
  }
  ctx.restore();
}
function edDrawTextLayer(ctx, layer, W, H) {
  const lay = edTextLayout(layer, W, H);
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  edChipDraw(ctx, lay.left, lay.top, lay.boxW, lay.totalH, layer.chip);
  const cx = edAlignX(layer.align, lay.textLeft, lay.boxW - lay.pad * 2);
  ctx.textAlign = layer.align;
  edTextStyle(ctx, layer, lay.fs);
  ctx.fillStyle = layer.color;
  ctx.font = lay.font;
  lay.lines.forEach((ln, i) => edFillLine(ctx, ln, cx, lay.textTop + lay.step * 0.72 + i * lay.step, layer));
  edClearShadow(ctx);
  ctx.restore();
}
async function edRenderCanvas(design, poems) {
  const { w: W, h: H } = edDims(design);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  await edDrawBg(ctx, design, W, H);
  try {
    await Promise.all([
      document.fonts.load('64px "Noto Nastaliq Urdu"'),
      document.fonts.load('62px "Amiri"'),
      document.fonts.load('600 56px "Playfair Display"'),
      document.fonts.load('italic 30px "Cormorant Garamond"'),
      document.fonts.load('600 40px Inter'),
    ]);
  } catch { /* fonts optional */ }
  const entry = edColorOf(design);
  const lightBg = !!entry.light && design.bg.type !== 'photo' && design.bg.type !== 'scene';
  const goldInk = lightBg ? '#8a6a18' : '#d4af37';
  edDrawFrame(ctx, design, W, H, lightBg);
  const poem = edPoemOf(design, poems);
  for (const layer of design.layers) {
    if (layer.hidden) continue;
    if (layer.kind === 'poem') { if (poem) edDrawPoemLayer(ctx, design, poem, layer, W, H, goldInk); }
    else edDrawTextLayer(ctx, layer, W, H);
  }
  if (design.watermark) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = lightBg ? '#5c4a1c' : '#f3ead8';
    ctx.font = '600 25px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('✦ DailyPoem', W - 42, H - 34);
    ctx.restore();
  }
  return canvas;
}
function edSaveCanvas(canvas, mime, filename, toast) {
  if (Capacitor.isNativePlatform()) {
    const data = canvas.toDataURL(mime, 0.92).split(',')[1];
    return Filesystem.writeFile({ path: filename, data, directory: Directory.Cache })
      .then(({ uri }) => Share.share({ title: 'DailyPoem', files: [uri] }))
      .then(() => toast('Ready — saved, pick where to send it'))
      .catch((e) => { if (e && /cancel/i.test(e.message || '')) return; toast('Could not save the image'); });
  }
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) { toast('Could not create the image'); resolve(); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Image saved');
      resolve();
    }, mime, 0.92);
  });
}

const ED_PROJ_KEY = 'dailypoem_projects_v1';
function edLoadProjects() {
  try { const v = JSON.parse(localStorage.getItem(ED_PROJ_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function EdSlider({ label, min, max, step, value, unit, onChange }) {
  return (
    <label className="ph-label" style={{ marginTop: 10 }}>{label}: {value}{unit || ''}
      <input type="range" className="slider" min={min} max={max} step={step || 1} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </label>
  );
}

export function PhotoCardMaker({ poems, toast }) {
  const [design, setDesign] = useState(edDefaultDesign);
  const [selId, setSelId] = useState(null);
  const [panel, setPanel] = useState('design');
  const [busy, setBusy] = useState('');
  const [zoom, setZoom] = useState(1);
  const [guides, setGuides] = useState(false);
  const [bgMove, setBgMove] = useState(false);
  const [snapGuide, setSnapGuide] = useState({ v: false, h: false });
  const [projects, setProjects] = useState(edLoadProjects);
  const [projName, setProjName] = useState('');
  const stageRef = useRef(null);
  const fileRef = useRef(null);
  const dragRef = useRef(null);
  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const lastKeyRef = useRef({ key: null, t: 0 });
  const [pvW, setPvW] = useState(360);
  const [, setTick] = useState(0);
  const [, setFontsReady] = useState(false);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const update = () => setPvW(el.clientWidth || 360);
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let on = true;
    try {
      Promise.all([
        document.fonts.load('40px "Noto Nastaliq Urdu"'),
        document.fonts.load('40px "Amiri"'),
        document.fonts.load('600 40px "Playfair Display"'),
        document.fonts.load('italic 28px "Cormorant Garamond"'),
      ]).then(() => { if (on) setFontsReady(true); }).catch(() => { if (on) setFontsReady(true); });
    } catch { setFontsReady(true); }
    return () => { on = false; };
  }, []);

  const { w: W, h: H } = edDims(design);
  const pv = pvW / W;
  const poem = edPoemOf(design, poems);
  const sel = design.layers.find(l => l.id === selId) || design.layers.find(l => l.kind === 'poem') || design.layers[0];
  const entry = edColorOf(design);
  const lightBg = !!entry.light && design.bg.type !== 'photo' && design.bg.type !== 'scene';
  const goldInk = lightBg ? '#8a6a18' : '#d4af37';

  /* ---------- history ---------- */
  const edClone = (o) => JSON.parse(JSON.stringify(o));
  const applyDesign = (next, key) => {
    const now = Date.now();
    const coalesce = key && lastKeyRef.current.key === key && now - lastKeyRef.current.t < 900;
    if (!coalesce) {
      pastRef.current.push(edClone(design));
      if (pastRef.current.length > 60) pastRef.current.shift();
      futureRef.current = [];
    }
    lastKeyRef.current = { key: key || null, t: now };
    setDesign(next);
    setTick(t => t + 1);
  };
  const updateDesign = (fn, key) => { const next = edClone(design); fn(next); applyDesign(next, key); };
  const updLayer = (id, patch, key) => updateDesign((d) => {
    const l = d.layers.find(x => x.id === id);
    if (l) Object.assign(l, patch);
  }, key || ('layer:' + id + ':' + Object.keys(patch).join(',')));
  const beginHistory = () => {
    pastRef.current.push(edClone(design));
    if (pastRef.current.length > 60) pastRef.current.shift();
    futureRef.current = [];
    lastKeyRef.current = { key: null, t: 0 };
    setTick(t => t + 1);
  };
  const undo = () => {
    if (!pastRef.current.length) return;
    futureRef.current.push(edClone(design));
    setDesign(pastRef.current.pop());
    lastKeyRef.current = { key: null, t: 0 };
    setTick(t => t + 1);
  };
  const redo = () => {
    if (!futureRef.current.length) return;
    pastRef.current.push(edClone(design));
    setDesign(futureRef.current.pop());
    lastKeyRef.current = { key: null, t: 0 };
    setTick(t => t + 1);
  };
  const canUndo = pastRef.current.length > 0;
  const canRedo = futureRef.current.length > 0;

  /* ---------- photo ---------- */
  const onPickPhoto = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      try {
        const MAX = 1440;
        const sc = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * sc);
        c.height = Math.round(im.naturalHeight * sc);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL('image/jpeg', 0.86);
        updateDesign((d) => { d.bg.type = 'photo'; d.bg.photoData = dataUrl; d.bg.offX = 0.5; d.bg.offY = 0.5; });
        toast('Photo added');
      } catch { toast('That photo could not be loaded'); }
      URL.revokeObjectURL(url);
    };
    im.onerror = () => { URL.revokeObjectURL(url); toast('That photo could not be loaded'); };
    im.src = url;
    e.target.value = '';
  };

  /* ---------- drag (layers + background) ---------- */
  const startLayerDrag = (e, layer) => {
    e.preventDefault();
    setSelId(layer.id);
    if (layer.locked) return;
    const stage = stageRef.current;
    if (!stage) return;
    try { stage.setPointerCapture(e.pointerId); } catch { /* noop */ }
    beginHistory();
    dragRef.current = { kind: 'layer', id: layer.id, sx: e.clientX, sy: e.clientY, x: layer.x, y: layer.y };
  };
  const onStagePointerDown = (e) => {
    if (bgMove && (design.bg.type === 'photo' || design.bg.type === 'scene')) {
      const stage = stageRef.current;
      if (!stage) return;
      try { stage.setPointerCapture(e.pointerId); } catch { /* noop */ }
      beginHistory();
      dragRef.current = { kind: 'bg', sx: e.clientX, sy: e.clientY, x: design.bg.offX, y: design.bg.offY };
      return;
    }
    if (e.target === e.currentTarget || (e.target.classList && (e.target.classList.contains('ed-bgimg') || e.target.classList.contains('ed-shade')))) setSelId(null);
  };
  const onStagePointerMove = (e) => {
    const dr = dragRef.current;
    if (!dr) return;
    const stage = stageRef.current;
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    const dx = (e.clientX - dr.sx) / r.width;
    const dy = (e.clientY - dr.sy) / r.height;
    if (dr.kind === 'bg') {
      setDesign((prev) => {
        const next = edClone(prev);
        next.bg.offX = edClamp(dr.x - dx, 0, 1);
        next.bg.offY = edClamp(dr.y - dy, 0, 1);
        return next;
      });
      return;
    }
    let nx = edClamp(dr.x + dx, 0.04, 0.96);
    let ny = edClamp(dr.y + dy, 0.03, 0.97);
    const sv = Math.abs(nx - 0.5) < 0.02;
    const sh = Math.abs(ny - 0.5) < 0.02;
    if (sv) nx = 0.5;
    if (sh) ny = 0.5;
    setSnapGuide({ v: sv, h: sh });
    setDesign((prev) => {
      const next = edClone(prev);
      const l = next.layers.find(x => x.id === dr.id);
      if (l) { l.x = nx; l.y = ny; }
      return next;
    });
  };
  const endDrag = () => { dragRef.current = null; setSnapGuide({ v: false, h: false }); };

  /* ---------- projects ---------- */
  const saveProject = () => {
    const name = projName.trim() || ('Design — ' + new Date().toLocaleDateString() + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    const list = [{ id: edNewId(), name, at: Date.now(), design: edClone(design) }, ...projects].slice(0, 24);
    try {
      localStorage.setItem(ED_PROJ_KEY, JSON.stringify(list));
      setProjects(list);
      setProjName('');
      toast('Project saved on this device');
    } catch { toast('Storage is full — delete a saved project first'); }
  };
  const openProject = (p) => {
    applyDesign(edClone(p.design));
    setSelId(null);
    toast('Project opened');
  };
  const deleteProject = (id) => {
    const list = projects.filter(p => p.id !== id);
    setProjects(list);
    try { localStorage.setItem(ED_PROJ_KEY, JSON.stringify(list)); } catch { /* noop */ }
  };

  /* ---------- layers ---------- */
  const addLayer = (kind) => {
    const l = edTextLayer(kind, kind === 'name' ? 'Your Name' : 'New text');
    updateDesign((d) => { d.layers.push(l); });
    setSelId(l.id);
    setPanel('text');
  };
  const moveLayer = (id, dir) => updateDesign((d) => {
    const i = d.layers.findIndex(l => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= d.layers.length) return;
    const tmp = d.layers[i]; d.layers[i] = d.layers[j]; d.layers[j] = tmp;
  });
  const dupLayer = (id) => {
    const src = design.layers.find(l => l.id === id);
    if (!src || src.kind === 'poem') return;
    const c = edClone(src);
    c.id = edNewId();
    c.name = src.name + ' copy';
    c.y = edClamp(src.y + 0.04, 0.05, 0.95);
    updateDesign((d) => { d.layers.push(c); });
    setSelId(c.id);
  };
  const delLayer = (id) => {
    const l = design.layers.find(x => x.id === id);
    if (!l || l.kind === 'poem') return;
    updateDesign((d) => { d.layers = d.layers.filter(x => x.id !== id); });
    if (selId === id) setSelId(null);
  };

  /* ---------- export ---------- */
  const doExport = async (kind) => {
    if (busy) return;
    setBusy(kind);
    try {
      const canvas = await edRenderCanvas(design, poems);
      if (kind === 'share') await shareCanvasFile(canvas, toast, 'dailypoem-design.png');
      else if (kind === 'jpg') await edSaveCanvas(canvas, 'image/jpeg', 'dailypoem-design.jpg', toast);
      else { await edSaveCanvas(canvas, 'image/png', 'dailypoem-design.png', toast); noteAdMilestone(); }
    } catch { toast('Export failed on this device'); }
    setBusy('');
  };

  /* ---------- preview pieces ---------- */
  const bgFilterCss = 'blur(' + design.bg.blur + 'px) brightness(' + design.bg.bright + '%) contrast(' + design.bg.contrast + '%) saturate(' + design.bg.sat + '%)';
  const renderBg = () => {
    const bg = design.bg;
    if (bg.type === 'photo' && bg.photoData) {
      return <img className="ed-bgimg" src={bg.photoData} alt="" style={{ filter: bgFilterCss, opacity: bg.opacity, objectPosition: (bg.offX * 100) + '% ' + (bg.offY * 100) + '%' }} />;
    }
    if (bg.type === 'scene') {
      const sc = SCENES.find(x => x.id === bg.sceneId) || SCENES[0];
      return <img className="ed-bgimg" src={sc.img} alt="" style={{ filter: bgFilterCss, opacity: bg.opacity, objectPosition: (bg.offX * 100) + '% ' + (bg.offY * 100) + '%' }} />;
    }
    return <div className="ed-bgimg" style={{ background: entry.css }} />;
  };
  const chipStyle = (layer) => layer.chip === 'dark'
    ? { background: 'rgba(8,6,5,.48)', borderRadius: 14 }
    : layer.chip === 'gold'
      ? { background: 'linear-gradient(145deg, rgba(212,175,55,.92), rgba(160,120,30,.92))', borderRadius: 14 }
      : {};
  const layerTextFx = (layer, fsPx) => ({
    textShadow: layer.shadow ? '0 ' + Math.max(1, fsPx * 0.05) + 'px ' + Math.max(3, fsPx * 0.32) + 'px rgba(0,0,0,' + layer.shadowStr + ')' : 'none',
    WebkitTextStroke: layer.outline ? (Math.max(0.6, layer.outlineW * 1.6 * pv) + 'px ' + edContrast(layer.color)) : undefined,
  });
  const renderPoemPreview = (layer) => {
    if (!poem) return <div style={{ padding: 16, textAlign: 'center', color: '#f3ead8', fontSize: 13 }}>Pick a poem or write your own in the Text tab</div>;
    const lay = edPoemLayout(design, poem, layer, W, H);
    const { L } = lay;
    return (
      <div style={{ padding: lay.pad * pv, ...chipStyle(layer) }}>
        {design.ornament && <div style={{ height: lay.ornH * pv, display: 'flex', alignItems: 'center', justifyContent: 'center', color: goldInk, fontSize: Math.max(9, 24 * pv), letterSpacing: 4 }}>— ✦ —</div>}
        {L.hasTitle && <div style={{ fontFamily: "'Playfair Display', serif", fontStyle: 'italic', fontWeight: 600, fontSize: Math.max(10, L.fs * 0.74 * pv), color: goldInk, textAlign: layer.align, height: L.titleH * pv, display: 'flex', alignItems: 'center', justifyContent: layer.align === 'center' ? 'center' : layer.align === 'left' ? 'flex-start' : 'flex-end' }}>{poem.title}</div>}
        <div dir={L.isUr ? 'rtl' : 'ltr'} style={{ fontFamily: lay.f.stack, fontWeight: layer.bold ? 700 : (lay.f.weight ? 600 : 400), fontStyle: layer.italic && !lay.f.urdu ? 'italic' : 'normal', fontSize: L.fs * pv, lineHeight: L.step / L.fs, color: layer.color, textAlign: layer.align, letterSpacing: lay.f.urdu ? 0 : (layer.letterSpacing * pv) + 'px', ...layerTextFx(layer, L.fs * pv) }}>
          {L.lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
        {L.roman.length > 0 && (
          <div style={{ fontFamily: "'Cormorant Garamond', serif", fontStyle: 'italic', fontSize: L.rFs * pv, lineHeight: L.rStep / L.rFs, color: layer.color, opacity: 0.88, textAlign: 'center', marginTop: 14 * pv }}>
            {L.roman.map((l, i) => <div key={i}>{l}</div>)}
          </div>
        )}
        {!poem._custom && <div style={{ textAlign: 'center', color: goldInk, fontWeight: 600, fontSize: Math.max(9, L.fs * 0.58 * pv), marginTop: 10 * pv }}>— {poem.customPoet || poetOf(poem.poet).name} —</div>}
      </div>
    );
  };
  const renderTextPreview = (layer) => {
    const lay = edTextLayout(layer, W, H);
    return (
      <div style={{ padding: lay.pad * pv, ...chipStyle(layer) }}>
        <div dir={lay.isUrduText ? 'rtl' : 'ltr'} style={{ fontFamily: lay.f.stack, fontWeight: layer.bold ? 700 : (lay.f.weight ? 600 : 400), fontStyle: layer.italic && !lay.f.urdu ? 'italic' : 'normal', fontSize: lay.fs * pv, lineHeight: lay.step / lay.fs, color: layer.color, textAlign: layer.align, letterSpacing: lay.f.urdu || lay.isUrduText ? 0 : (layer.letterSpacing * pv) + 'px', whiteSpace: 'pre-wrap', ...layerTextFx(layer, lay.fs * pv) }}>
          {lay.lines.map((l, i) => <div key={i}>{l || ' '}</div>)}
        </div>
      </div>
    );
  };
  const layerBox = (layer) => {
    if (layer.kind === 'poem') {
      if (!poem) return { left: '6%', top: '30%', width: '88%' };
      const lay = edPoemLayout(design, poem, layer, W, H);
      return { left: lay.left * pv, top: lay.top * pv, width: lay.boxW * pv };
    }
    const lay = edTextLayout(layer, W, H);
    return { left: lay.left * pv, top: lay.top * pv, width: lay.boxW * pv };
  };

  const selF = sel ? edLayerFont(sel, poem) : edFont('playfair');
  const selIsUrduFont = !!selF.urdu;

  return (
    <div style={{ marginTop: 26 }}>
      <div className="section-title"><h2>🖼️ Poetry Photo Studio</h2><small>Design studio</small></div>
      <p className="muted" style={{ fontSize: 13, margin: '0 0 10px' }}>A full design studio for poetry cards — your photo, layered text, templates and pro export.</p>

      {/* ---------- top bar ---------- */}
      <div className="ed-topbar">
        <button className="btn ed-mini" onClick={undo} disabled={!canUndo} title="Undo">↩ Undo</button>
        <button className="btn ed-mini" onClick={redo} disabled={!canRedo} title="Redo">↪ Redo</button>
        <button className="btn ed-mini" onClick={() => { applyDesign(edDefaultDesign()); setSelId(null); }} title="Reset design">⟲ Reset</button>
        <button className="btn ed-mini" onClick={saveProject} title="Save project on this device">💾 Save</button>
        <span style={{ flex: 1 }} />
        <button className="btn ed-mini" onClick={() => doExport('png')} disabled={!!busy}>{busy === 'png' ? 'Rendering…' : 'PNG'}</button>
        <button className="btn ed-mini" onClick={() => doExport('jpg')} disabled={!!busy}>{busy === 'jpg' ? 'Rendering…' : 'JPG'}</button>
        <button className="btn btn-gold ed-mini" style={{ flex: '0 0 auto' }} onClick={() => doExport('share')} disabled={!!busy}>{busy === 'share' ? 'Rendering…' : '📤 Share'}</button>
      </div>

      {/* ---------- stage ---------- */}
      <div style={{ overflowX: 'auto', marginTop: 10 }}>
        <div style={{ width: (zoom * 100) + '%', margin: '0 auto', minWidth: '60%' }}>
          <div className="ed-stage" ref={stageRef} style={{ aspectRatio: W + ' / ' + H, cursor: bgMove ? 'move' : 'default' }}
            onPointerDown={onStagePointerDown} onPointerMove={onStagePointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
            {renderBg()}
            <div className="ed-shade" style={{ opacity: (design.bg.darkness / 100) * 0.75 }} />
            {design.frame !== 'none' && <div className={'ed-frame' + (design.frame === 'double' ? ' dbl' : '')} style={{ borderColor: goldInk }} />}
            {design.layers.map((layer) => layer.hidden ? null : (
              <div key={layer.id} className={'ed-layer' + (sel && sel.id === layer.id ? ' sel' : '')}
                style={{ ...layerBox(layer), opacity: layer.opacity }}
                onPointerDown={(e) => startLayerDrag(e, layer)}>
                {layer.kind === 'poem' ? renderPoemPreview(layer) : renderTextPreview(layer)}
              </div>
            ))}
            {guides && <><div className="ed-safe" /><div className="ed-gh" style={{ opacity: 0.3 }} /><div className="ed-gv" style={{ opacity: 0.3 }} /></>}
            {snapGuide.v && <div className="ed-gv" />}
            {snapGuide.h && <div className="ed-gh" />}
            {design.watermark && <div className="ed-wm" style={{ color: lightBg ? '#5c4a1c' : '#f3ead8' }}>✦ DailyPoem</div>}
          </div>
        </div>
      </div>
      <div className="ed-row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
        <span className="muted" style={{ fontSize: 12 }}>{W} × {H}px{sel ? ' · ' + sel.name : ''}</span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="btn ed-mini" onClick={() => setZoom(z => edClamp(Math.round((z - 0.15) * 100) / 100, 0.6, 1.8))}>−</button>
          <span className="muted" style={{ fontSize: 12, minWidth: 38, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
          <button className="btn ed-mini" onClick={() => setZoom(z => edClamp(Math.round((z + 0.15) * 100) / 100, 0.6, 1.8))}>+</button>
          <button className={'btn ed-mini' + (guides ? ' btn-gold' : '')} style={{ flex: '0 0 auto' }} onClick={() => setGuides(g => !g)}>Guides</button>
        </span>
      </div>
      <p className="muted" style={{ fontSize: 12, textAlign: 'center', margin: '6px 0 0' }}>Drag any text on the canvas to move it — it snaps to the centre.</p>

      {/* ---------- panel tabs ---------- */}
      <div className="ed-tabs">
        {[['design', '🎨 Design'], ['bg', '🌆 Background'], ['text', '✍️ Text'], ['fx', '✨ Effects'], ['layers', '🗂 Layers']].map(([id, label]) => (
          <button key={id} className={'ed-tab' + (panel === id ? ' on' : '')} onClick={() => setPanel(id)}>{label}</button>
        ))}
      </div>

      <div className="ed-panel">
        {panel === 'design' && (
          <div>
            <div className="ed-sec">Canvas size</div>
            <div className="ed-row">
              {ED_RATIOS.map(r => (
                <button key={r.id} className={'chip' + (design.ratio === r.id ? ' on' : '')} onClick={() => updateDesign((d) => { d.ratio = r.id; })}>{r.label}</button>
              ))}
              <span className="muted" style={{ fontSize: 12 }}>{W} × {H}px</span>
            </div>
            {design.ratio === 'custom' && (
              <div className="ed-row" style={{ marginTop: 10 }}>
                <label className="muted" style={{ fontSize: 12.5 }}>Width <input className="field ed-num" type="number" min={600} max={2160} value={design.customW} onChange={(e) => updateDesign((d) => { d.customW = parseInt(e.target.value || '1080', 10); }, 'customW')} /></label>
                <label className="muted" style={{ fontSize: 12.5 }}>Height <input className="field ed-num" type="number" min={600} max={2160} value={design.customH} onChange={(e) => updateDesign((d) => { d.customH = parseInt(e.target.value || '1350', 10); }, 'customH')} /></label>
                <span className="muted" style={{ fontSize: 11.5 }}>600–2160 px each side</span>
              </div>
            )}
            <div className="ed-sec">Templates — one tap, fully editable</div>
            <div className="ed-tplgrid">
              {ED_TEMPLATES.map(t => (
                <button key={t.id} className="ed-tpl" style={{ background: t.css }} onClick={() => updateDesign((d) => { t.apply(d); })}>{t.name}</button>
              ))}
            </div>
            <div className="ed-sec">Saved projects (on this device)</div>
            <div className="ed-row">
              <input className="field" style={{ flex: 1, minWidth: 150 }} placeholder="Project name (optional)" value={projName} maxLength={40} onChange={(e) => setProjName(e.target.value)} />
              <button className="btn btn-gold" style={{ flex: '0 0 auto' }} onClick={saveProject}>💾 Save project</button>
            </div>
            {projects.length === 0 && <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>No saved projects yet — your full design (layers, photo, styles) is kept, not just a picture.</p>}
            {projects.map(p => (
              <div key={p.id} className="ed-projrow">
                <span style={{ flex: 1, fontSize: 13.5 }}><b>{p.name}</b> <span className="muted" style={{ fontSize: 11.5 }}>{new Date(p.at).toLocaleDateString()}</span></span>
                <button className="btn ed-mini" onClick={() => openProject(p)}>Open</button>
                <button className="btn ed-mini" onClick={() => deleteProject(p.id)}>🗑</button>
              </div>
            ))}
          </div>
        )}

        {panel === 'bg' && (
          <div>
            <div className="ed-sec">Background type</div>
            <div className="ed-row">
              <button className={'chip' + (design.bg.type === 'photo' ? ' on' : '')} onClick={() => { if (design.bg.photoData) updateDesign((d) => { d.bg.type = 'photo'; }); else fileRef.current && fileRef.current.click(); }}>📷 My Photo</button>
              <button className={'chip' + (design.bg.type === 'scene' ? ' on' : '')} onClick={() => updateDesign((d) => { d.bg.type = 'scene'; })}>🌆 Scenes</button>
              <button className={'chip' + (design.bg.type === 'color' ? ' on' : '')} onClick={() => updateDesign((d) => { d.bg.type = 'color'; })}>🎨 Colours</button>
              <button className={'chip' + (design.bg.type === 'gradient' ? ' on' : '')} onClick={() => updateDesign((d) => { d.bg.type = 'gradient'; })}>🌈 Gradients</button>
              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onPickPhoto} />
            </div>
            {design.bg.type === 'photo' && (
              <div style={{ marginTop: 10 }}>
                <button className="btn" onClick={() => fileRef.current && fileRef.current.click()}>📷 Choose a photo</button>
                <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Large photos are shrunk automatically so the editor stays fast.</p>
              </div>
            )}
            {design.bg.type === 'scene' && (
              <div style={{ marginTop: 10 }}>
                <ScenePicker
                  selectedId={design.bg.sceneId}
                  onPick={(sc) => updateDesign((d) => { d.bg.sceneId = sc.id; })}
                  listClassName="ed-row"
                  renderItem={(sc, isOn, pick) => (
                    <button key={sc.id} className={'ed-swatch' + (isOn ? ' on' : '')} style={{ backgroundImage: 'url(' + sc.img + ')', backgroundSize: 'cover' }} title={sc.label} onClick={() => pick(sc)}><span>{sc.label}</span></button>
                  )}
                />
              </div>
            )}
            {design.bg.type === 'color' && (
              <div className="ed-row" style={{ marginTop: 10 }}>
                {ED_COLORS.map(c => (
                  <button key={c.id} className={'swatch' + (design.bg.colorId === c.id ? ' on' : '')} style={{ background: c.css }} title={c.name} onClick={() => updateDesign((d) => { d.bg.colorId = c.id; })} />
                ))}
                <span className="muted" style={{ fontSize: 12.5 }}>{(ED_COLORS.find(c => c.id === design.bg.colorId) || ED_COLORS[0]).name}</span>
              </div>
            )}
            {design.bg.type === 'gradient' && (
              <div className="ed-row" style={{ marginTop: 10 }}>
                {ED_GRADIENTS.map(g => (
                  <button key={g.id} className={'ed-swatch' + (design.bg.gradientId === g.id ? ' on' : '')} style={{ background: g.css }} title={g.name} onClick={() => updateDesign((d) => { d.bg.gradientId = g.id; })}><span>{g.name}</span></button>
                ))}
              </div>
            )}
            {(design.bg.type === 'photo' || design.bg.type === 'scene') && (
              <>
                <div className="ed-sec">Photo adjustments</div>
                <EdSlider label="Blur" min={0} max={12} value={design.bg.blur} onChange={(v) => updateDesign((d) => { d.bg.blur = v; }, 'bg:blur')} />
                <EdSlider label="Brightness" min={40} max={140} value={design.bg.bright} unit="%" onChange={(v) => updateDesign((d) => { d.bg.bright = v; }, 'bg:bright')} />
                <EdSlider label="Contrast" min={40} max={140} value={design.bg.contrast} unit="%" onChange={(v) => updateDesign((d) => { d.bg.contrast = v; }, 'bg:contrast')} />
                <EdSlider label="Saturation" min={0} max={200} value={design.bg.sat} unit="%" onChange={(v) => updateDesign((d) => { d.bg.sat = v; }, 'bg:sat')} />
                <EdSlider label="Image opacity" min={20} max={100} value={Math.round(design.bg.opacity * 100)} unit="%" onChange={(v) => updateDesign((d) => { d.bg.opacity = v / 100; }, 'bg:opacity')} />
                <div className="ed-row" style={{ marginTop: 12 }}>
                  <button className={'chip' + (bgMove ? ' on' : '')} onClick={() => setBgMove(m => !m)}>✥ Move background: {bgMove ? 'On' : 'Off'}</button>
                  <span className="muted" style={{ fontSize: 12 }}>Drag the canvas to reposition the photo</span>
                </div>
              </>
            )}
            <EdSlider label="Dark overlay (text readability)" min={0} max={95} value={design.bg.darkness} unit="%" onChange={(v) => updateDesign((d) => { d.bg.darkness = v; }, 'bg:darkness')} />
          </div>
        )}

        {panel === 'text' && sel && (
          <div>
            <div className="ed-sec">Poem source</div>
            <div className="ed-row">
              <button className={'chip' + (!design.useCustom ? ' on' : '')} onClick={() => updateDesign((d) => { d.useCustom = false; })}>From library</button>
              <button className={'chip' + (design.useCustom ? ' on' : '')} onClick={() => updateDesign((d) => { d.useCustom = true; })}>Write my own</button>
            </div>
            {!design.useCustom && (
              <select className="field" style={{ marginTop: 10 }} value={poem && !poem._custom ? poem.id : ''} onChange={(e) => updateDesign((d) => { d.poemId = e.target.value; })}>
                {poems.map(p => <option key={p.id} value={p.id}>{p.lang === 'en' ? p.title : (p.roman ? p.roman[0] : p.id)} — {poetOf(p.poet).name}</option>)}
              </select>
            )}
            {design.useCustom && (
              <div style={{ marginTop: 10 }}>
                <textarea className="field" rows={5} placeholder={'Write or paste your poetry — one line per line…'} value={design.customText} onChange={(e) => updateDesign((d) => { d.customText = e.target.value; }, 'customText')} />
                <button className="btn ed-mini" style={{ marginTop: 8 }} onClick={async () => {
                  try { const t = await navigator.clipboard.readText(); if (t) updateDesign((d) => { d.customText = t; }); else toast('Clipboard is empty'); }
                  catch { toast('Paste is not allowed here — long-press the box and tap Paste'); }
                }}>📋 Paste from clipboard</button>
              </div>
            )}
            <div className="ed-sec">Layer: {sel.name}</div>
            {sel.kind !== 'poem' && (
              <textarea className="field" rows={3} value={sel.text} onChange={(e) => updLayer(sel.id, { text: e.target.value }, 'text:' + sel.id)} />
            )}
            <div className="ed-sec">Font</div>
            <div className="ed-row">
              {sel.kind === 'poem' && <button className={'chip' + (sel.font === 'auto' ? ' on' : '')} onClick={() => updLayer(sel.id, { font: 'auto' })}>Auto</button>}
              {ED_FONTS.map(f => (
                <button key={f.id} className={'chip' + (sel.font === f.id ? ' on' : '')} style={{ fontFamily: f.stack }} onClick={() => updLayer(sel.id, { font: f.id })}>{f.name}</button>
              ))}
            </div>
            <EdSlider label={sel.kind === 'poem' ? 'Text size' : 'Font size (px)'} min={sel.kind === 'poem' ? 60 : 22} max={sel.kind === 'poem' ? 155 : 120} step={sel.kind === 'poem' ? 1 : 1} value={sel.kind === 'poem' ? Math.round(sel.size * 100) : sel.size} unit={sel.kind === 'poem' ? '%' : 'px'} onChange={(v) => updLayer(sel.id, { size: sel.kind === 'poem' ? v / 100 : v }, 'size:' + sel.id)} />
            <EdSlider label="Block width" min={50} max={100} value={Math.round(sel.w * 100)} unit="%" onChange={(v) => updLayer(sel.id, { w: v / 100 }, 'w:' + sel.id)} />
            <EdSlider label="Opacity" min={15} max={100} value={Math.round(sel.opacity * 100)} unit="%" onChange={(v) => updLayer(sel.id, { opacity: v / 100 }, 'op:' + sel.id)} />
            <EdSlider label="Line spacing" min={80} max={160} value={Math.round(sel.lineHeight * 100)} unit="%" onChange={(v) => updLayer(sel.id, { lineHeight: v / 100 }, 'lh:' + sel.id)} />
            {!selIsUrduFont && <EdSlider label="Letter spacing" min={0} max={12} value={sel.letterSpacing} unit="px" onChange={(v) => updLayer(sel.id, { letterSpacing: v }, 'ls:' + sel.id)} />}
            {selIsUrduFont && <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>Letter spacing is off for Urdu fonts — it would break the joined letters.</p>}
            <div className="ed-sec">Colour & alignment</div>
            <div className="ed-row">
              {TEXT_COLORS.map(t => (
                <button key={t.id} className={'btn ed-mini' + (sel.color === t.hex ? ' btn-gold' : '')} style={{ flex: '0 0 auto' }} onClick={() => updLayer(sel.id, { color: t.hex })}><span style={{ display: 'inline-block', width: 11, height: 11, borderRadius: '50%', background: t.hex, border: '1px solid rgba(128,128,128,.5)' }} />{t.name}</button>
              ))}
              <input type="color" className="ed-colorpick" value={sel.color} onChange={(e) => updLayer(sel.id, { color: e.target.value }, 'color:' + sel.id)} />
              <span style={{ flex: 1 }} />
              {[['left', '⬅ Left'], ['center', '↔ Centre'], ['right', 'Right ➡']].map(([a, label]) => (
                <button key={a} className={'btn ed-mini' + (sel.align === a ? ' btn-gold' : '')} style={{ flex: '0 0 auto' }} onClick={() => updLayer(sel.id, { align: a })}>{label}</button>
              ))}
            </div>
            <div className="ed-row" style={{ marginTop: 10 }}>
              <button className={'chip' + (sel.bold ? ' on' : '')} onClick={() => updLayer(sel.id, { bold: !sel.bold })}><b>Bold</b></button>
              <button className={'chip' + (sel.italic ? ' on' : '')} disabled={selIsUrduFont} onClick={() => updLayer(sel.id, { italic: !sel.italic })}><i>Italic</i></button>
              {selIsUrduFont && <span className="muted" style={{ fontSize: 12 }}>Italic is not available for Urdu fonts</span>}
            </div>
            <div className="ed-sec">Shadow, outline & backing</div>
            <div className="ed-row">
              <button className={'chip' + (sel.shadow ? ' on' : '')} onClick={() => updLayer(sel.id, { shadow: !sel.shadow })}>Shadow</button>
              <button className={'chip' + (sel.outline ? ' on' : '')} onClick={() => updLayer(sel.id, { outline: !sel.outline })}>Outline</button>
              {[['none', 'No backing'], ['dark', 'Dark pill'], ['gold', 'Gold pill']].map(([c, label]) => (
                <button key={c} className={'chip' + (sel.chip === c ? ' on' : '')} onClick={() => updLayer(sel.id, { chip: c })}>{label}</button>
              ))}
            </div>
            {sel.shadow && <EdSlider label="Shadow strength" min={0} max={100} value={Math.round(sel.shadowStr * 100)} unit="%" onChange={(v) => updLayer(sel.id, { shadowStr: v / 100 }, 'sh:' + sel.id)} />}
            {sel.outline && <EdSlider label="Outline width" min={1} max={6} value={sel.outlineW} unit="px" onChange={(v) => updLayer(sel.id, { outlineW: v }, 'ow:' + sel.id)} />}
            <div className="ed-sec">Position</div>
            <EdSlider label="Vertical position" min={4} max={96} value={Math.round(sel.y * 100)} unit="%" onChange={(v) => updLayer(sel.id, { y: v / 100 }, 'y:' + sel.id)} />
            <EdSlider label="Horizontal position" min={4} max={96} value={Math.round(sel.x * 100)} unit="%" onChange={(v) => updLayer(sel.id, { x: v / 100 }, 'x:' + sel.id)} />
          </div>
        )}

        {panel === 'fx' && (
          <div>
            <div className="ed-sec">Frame</div>
            <div className="ed-row">
              {[['none', 'No frame'], ['thin', 'Thin gold'], ['double', 'Double']].map(([f, label]) => (
                <button key={f} className={'chip' + (design.frame === f ? ' on' : '')} onClick={() => updateDesign((d) => { d.frame = f; })}>{label}</button>
              ))}
            </div>
            <div className="ed-sec">Decorations</div>
            <div className="ed-row">
              <button className={'chip' + (design.ornament ? ' on' : '')} onClick={() => updateDesign((d) => { d.ornament = !d.ornament; })}>— ✦ — ornament above poem</button>
              <button className={'chip' + (design.watermark ? ' on' : '')} onClick={() => updateDesign((d) => { d.watermark = !d.watermark; })}>DailyPoem watermark</button>
            </div>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 10, lineHeight: 1.6 }}>The watermark is a small “✦ DailyPoem” in the bottom corner of the exported image. Turn it off any time. Text glow, shadow and outline live in the Text tab, per layer.</p>
          </div>
        )}

        {panel === 'layers' && (
          <div>
            <div className="ed-row">
              <button className="btn" onClick={() => addLayer('text')}>＋ Add text</button>
              <button className="btn" onClick={() => addLayer('name')}>✍ Add your name</button>
            </div>
            <div style={{ marginTop: 12 }}>
              {[...design.layers].reverse().map((layer) => (
                <div key={layer.id} className={'ed-layerrow' + (sel && sel.id === layer.id ? ' sel' : '')} onClick={() => setSelId(layer.id)}>
                  <span style={{ fontSize: 15 }}>{layer.kind === 'poem' ? '📜' : layer.kind === 'name' ? '✍' : '🔤'}</span>
                  <input className="field ed-layername" value={layer.name} maxLength={24} onClick={(e) => e.stopPropagation()} onChange={(e) => updLayer(layer.id, { name: e.target.value }, 'name:' + layer.id)} />
                  <button className="btn ed-mini" title="Move up (on top)" onClick={(e) => { e.stopPropagation(); moveLayer(layer.id, 1); }}>⬆</button>
                  <button className="btn ed-mini" title="Move down" onClick={(e) => { e.stopPropagation(); moveLayer(layer.id, -1); }}>⬇</button>
                  <button className="btn ed-mini" title={layer.hidden ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); updLayer(layer.id, { hidden: !layer.hidden }); }}>{layer.hidden ? '🙈' : '👁'}</button>
                  <button className="btn ed-mini" title={layer.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); updLayer(layer.id, { locked: !layer.locked }); }}>{layer.locked ? '🔒' : '🔓'}</button>
                  {layer.kind !== 'poem' && <button className="btn ed-mini" title="Duplicate" onClick={(e) => { e.stopPropagation(); dupLayer(layer.id); }}>⧉</button>}
                  {layer.kind !== 'poem' && <button className="btn ed-mini" title="Delete" onClick={(e) => { e.stopPropagation(); delLayer(layer.id); }}>🗑</button>}
                </div>
              ))}
            </div>
            <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Top row = front-most layer. The Poem layer can be hidden but not deleted. Locked layers cannot be dragged.</p>
          </div>
        )}
      </div>
    </div>
  );
}
