/* Shared poem helpers — App, Reel Maker aur Photo Editor teeno ke kaam ke
   text/canvas/share utilities. Pehle ye sab App.jsx ke andar tha; editors ke
   lazy-load hone par inhein alag module mein rakha gaya hai taake circular
   imports na banein. */
import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { SCENES, poetOf } from './data/poems.js';

export function linesOf(poem) {
  if (poem.lang === 'ur') return poem.urdu;
  return poem.lines;
}

/* ---------------- Poetry display language ----------------
   Sirf TEEN options: 'ur' Urdu script, 'hi' Hindi (Devanagari), 'en' English.
   Roman Urdu sirf data ke andar transliteration source hai — UI mein KABHI
   render nahi hota (owner ka hukum). Secondary line ka usool:
   ur -> koi secondary nahi (sirf Urdu, bara) · hi -> poem.hi (na ho to english)
   en -> poem.english (na ho to hi). English poems par secondary hamesha hidden. */
export const LANG_KEY = 'dailypoem_lang';
export const LANG_OPTIONS = [
  { id: 'ur', name: 'اردو', label: 'Urdu', sample: 'ہزاروں خواہشیں ایسی کہ ہر خواہش پہ دم نکلے' },
  { id: 'hi', name: 'हिन्दी', label: 'Hindi', sample: 'हज़ारों ख़्वाहिशें ऐसी कि हर ख़्वाहिश पे दम निकले' },
  { id: 'en', name: 'English', label: 'English', sample: 'A thousand desires, each one worth dying for' },
];
export function loadLang() {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return LANG_OPTIONS.some(o => o.id === v) ? v : null;
  } catch { return null; }
}
/* Canvas wale hisay (share card) React state se bahir hain — unke liye module mirror */
let DISPLAY_LANG = loadLang() || 'ur';
export function setDisplayLang(v) { DISPLAY_LANG = v; }

export function secondaryOf(poem, lang) {
  if (!poem || poem.lang !== 'ur' || !lang || lang === 'ur') return null;
  const pick = a => (Array.isArray(a) && a.length ? a : null);
  let src = null, kind = null;
  if (lang === 'hi') { src = pick(poem.hi); kind = 'hindi'; if (!src) { src = pick(poem.english); kind = 'english'; } }
  else if (lang === 'en') { src = pick(poem.english); kind = 'english'; if (!src) { src = pick(poem.hi); kind = 'hindi'; } }
  return src ? { lines: src, kind } : null;
}
/* Secondary line ka JSX — roman class hi istemal hoti hai, hindi par font badal jata hai */
export function SecLines({ sec, single = false }) {
  if (!sec) return null;
  const lines = single ? sec.lines.slice(0, 1) : sec.lines;
  return <div className={'roman' + (sec.kind === 'hindi' ? ' hindi' : '')}>{lines.map((l, i) => <div key={i}>{l}</div>)}</div>;
}

export function speak(text, lang) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return false;
    const voices = synth.getVoices();
    const want = lang === 'ur' ? 'ur' : 'en';
    const v = voices.find(x => x.lang && x.lang.toLowerCase().startsWith(want));
    if (!v && voices.length) return false; // list loaded hai magar matching voice nahi
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (v) { u.voice = v; u.lang = v.lang; } // list abhi load nahi hui to default voice par koshish karo
    u.rate = 0.92;
    synth.speak(u);
    return true;
  } catch { return false; }
}

export function stopSpeak() { try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch { /* noop */ } }

export function synthHasVoice(lang) {
  try {
    const voices = (window.speechSynthesis && window.speechSynthesis.getVoices()) || [];
    if (!voices.length) return lang !== 'ur'; // list abhi load nahi hui — English default voice farz karo, Urdu ka guess nahi
    return voices.some(x => x.lang && x.lang.toLowerCase().startsWith(lang === 'ur' ? 'ur' : 'en'));
  } catch { return false; }
}

/* ------------- Card text layout: word-wrap + shrink-to-fit ------------- */
let _measureCtx = null;
export function measureCtx() {
  if (!_measureCtx) _measureCtx = document.createElement('canvas').getContext('2d');
  return _measureCtx;
}

export function wrapTextLines(ctx, lines, maxW) {
  const out = [];
  let widest = 0;
  for (const raw of lines) {
    const words = String(raw).split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (!cur || ctx.measureText(test).width <= maxW) { cur = test; continue; }
      out.push(cur); widest = Math.max(widest, ctx.measureText(cur).width);
      cur = w;
    }
    if (cur) { out.push(cur); widest = Math.max(widest, ctx.measureText(cur).width); }
  }
  return { lines: out, widest };
}

/* Poora sher/nazm card par fit karo: font size step by step kam karo jab tak saari
   lines (wrap ke baad) width mein bhi aur total height mein bhi jagah par na aa jayen.
   Canvas render aur editor preview dono yahi layout istemal karte hain. */
export function fitPoemText({ poem, maxW, availH, scale = 1, fontStack = null, baseFs = null, stepF = null, weight = '', italic = false, letterSpacing = 0, secLines = null, secKind = null }) {
  const isUr = poem.lang === 'ur';
  const ctx = measureCtx();
  const src = linesOf(poem);
  /* secLines diya jaye to secondary wahi hoga (language system); warna purana roman.
     Share card hamesha secLines bhejta hai taake card par roman kabhi na aaye. */
  const romanSrc = secLines != null ? secLines : (isUr && Array.isArray(poem.roman) ? poem.roman : []);
  const hasTitle = !isUr && !!poem.title;
  const base = Math.round((baseFs || (isUr ? 64 : 58)) * scale);
  const floor = isUr ? 20 : 16;
  const useLS = !!letterSpacing;
  let best = null;
  for (let fs = base; fs >= floor; fs -= 2) {
    ctx.font = fontStack
      ? weight + (italic ? 'italic ' : '') + fs + 'px ' + fontStack
      : (isUr ? fs + 'px "Noto Nastaliq Urdu", serif' : '600 ' + fs + 'px "Playfair Display", serif');
    if (useLS) { try { ctx.letterSpacing = letterSpacing + 'px'; } catch { /* purani WebView */ } }
    const fontMain = ctx.font;
    const main = wrapTextLines(ctx, src, maxW);
    const step = fs * (stepF || (isUr ? 2.15 : 1.42));
    const rFs = Math.max(17, Math.round(fs * 0.54));
    ctx.font = secKind === 'hindi' ? rFs + 'px "Noto Sans Devanagari", Inter, sans-serif' : 'italic ' + rFs + 'px "Cormorant Garamond", serif';
    if (useLS) { try { ctx.letterSpacing = '0px'; } catch { /* noop */ } }
    const fontRoman = ctx.font;
    const rom = romanSrc.length ? wrapTextLines(ctx, romanSrc, maxW) : { lines: [], widest: 0 };
    const rStep = rFs * 1.45;
    const titleH = hasTitle ? fs * 1.5 : 0;
    const blockH = titleH + main.lines.length * step + (rom.lines.length ? 14 + rom.lines.length * rStep : 0);
    best = { isUr, hasTitle, titleH, fs, step, lines: main.lines, roman: rom.lines, rFs, rStep, blockH, fontMain, fontRoman, secKind };
    if (blockH <= availH && main.widest <= maxW + 6 && rom.widest <= maxW + 6) break;
  }
  return best;
}

const CARD_RATIOS = [
  { id: 'square', label: 'Square · 1:1', w: 1080, h: 1080 },
  { id: 'portrait', label: 'Portrait · 4:5', w: 1080, h: 1350 },
  { id: 'story', label: 'Story · 9:16', w: 1080, h: 1920 },
];

/* ---------------- Share card (canvas) ---------------- */
async function makeShareCard(poem, scene) {
  const W = 1080, H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#241b12'); grad.addColorStop(1, '#0c0a09');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  if (scene) {
    try {
      const img = new Image();
      img.src = scene.img;
      await img.decode();
      ctx.globalAlpha = 0.4;
      ctx.drawImage(img, 0, 0, W, H);
      ctx.globalAlpha = 1;
      const shade = ctx.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, 'rgba(12,10,9,.35)'); shade.addColorStop(1, 'rgba(12,10,9,.92)');
      ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
    } catch { /* scene optional */ }
  }
  ctx.strokeStyle = 'rgba(212,175,55,.55)'; ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#d4af37';
  ctx.font = '600 34px Inter, sans-serif';
  ctx.fillText('\u2014 POEM OF THE DAY \u2014', W / 2, 130);
  try {
    await document.fonts.load('44px "Noto Nastaliq Urdu"');
    await document.fonts.load('600 44px "Playfair Display"');
    await document.fonts.load('italic 30px "Cormorant Garamond"');
  } catch { /* fonts optional */ }
  const poet = poetOf(poem.poet);
  /* Share card ki secondary line bhi display language ke hisaab se — roman kabhi nahi.
     Urdu mode mein card sirf Urdu ka hoga (secLines = []). */
  const sec = secondaryOf(poem, DISPLAY_LANG);
  const L = fitPoemText({
    poem, maxW: W - 170, availH: H - 560, scale: 1,
    secLines: poem.lang === 'ur' ? (sec ? sec.lines : []) : undefined,
    secKind: sec ? sec.kind : null,
  });
  let y = 250 + Math.max(0, (H - 560 - L.blockH) / 2);
  if (L.hasTitle) {
    ctx.fillStyle = '#d4af37';
    ctx.font = 'italic 600 ' + Math.round(L.fs * 0.78) + 'px "Playfair Display", serif';
    ctx.fillText(poem.title, W / 2, y + L.fs * 1.02);
    y += L.titleH;
  }
  ctx.fillStyle = '#f3ead8';
  ctx.font = L.isUr ? L.fs + 'px "Noto Nastaliq Urdu", serif' : '600 ' + L.fs + 'px "Playfair Display", serif';
  L.lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + L.step * 0.72 + i * L.step));
  y += L.lines.length * L.step;
  if (L.roman.length) {
    ctx.fillStyle = '#d9cdb6';
    ctx.font = L.secKind === 'hindi' ? L.rFs + 'px "Noto Sans Devanagari", Inter, sans-serif' : 'italic ' + L.rFs + 'px "Cormorant Garamond", serif';
    L.roman.forEach((ln, i) => ctx.fillText(ln, W / 2, y + 14 + L.rStep * 0.72 + i * L.rStep));
  }
  ctx.fillStyle = '#d4af37';
  ctx.font = '600 36px Inter, sans-serif';
  ctx.fillText('\u2014 ' + (poem.customPoet || poet.name) + ' \u2014', W / 2, H - 190);
  ctx.fillStyle = '#a89c8a';
  ctx.font = '28px Inter, sans-serif';
  ctx.fillText('DailyPoem \u2014 Shayari & Poetry Reels', W / 2, H - 110);
  return canvas;
}

export async function sharePoem(poem, scene, toast) {
  try {
    const canvas = await makeShareCard(poem, scene);
    if (Capacitor.isNativePlatform()) {
      const data = canvas.toDataURL('image/png').split(',')[1];
      const { uri } = await Filesystem.writeFile({ path: 'dailypoem-card.png', data, directory: Directory.Cache });
      await Share.share({ title: 'DailyPoem', files: [uri] });
      return;
    }
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    const file = new File([blob], 'dailypoem.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'DailyPoem' });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'dailypoem.png'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Card saved as an image');
  } catch (e) {
    if (e && /cancel/i.test(e.message || '')) return; // user ne share sheet band ki — error nahi
    toast('Sharing is not available on this device');
  }
}

export async function shareCanvasFile(canvas, toast, filename) {
  try {
    if (Capacitor.isNativePlatform()) {
      const data = canvas.toDataURL('image/png').split(',')[1];
      const { uri } = await Filesystem.writeFile({ path: filename, data, directory: Directory.Cache });
      await Share.share({ title: 'DailyPoem', files: [uri] });
      return;
    }
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'DailyPoem' }); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Image saved');
  } catch (e) { if (e && /cancel/i.test(e.message || '')) return; toast('Sharing is not available on this device'); }
}

export async function shareBlobFile(blob, toast, filename) {
  try {
    if (Capacitor.isNativePlatform()) {
      const buf = await blob.arrayBuffer();
      let bin = ''; const bytes = new Uint8Array(buf); const CH = 0x8000;
      for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
      const { uri } = await Filesystem.writeFile({ path: filename, data: btoa(bin), directory: Directory.Cache });
      await Share.share({ title: 'DailyPoem Reel', files: [uri] });
      toast('Video ready — choose where to share');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('Video downloaded');
  } catch (e) { if (e && /cancel/i.test(e.message || '')) return; toast('Sharing is not available on this device'); }
}

export async function copyPoem(poem, toast) {
  const poet = poetOf(poem.poet);
  const lines = linesOf(poem).join('\n');
  const head = poem.lang === 'en' && poem.title ? poem.title + '\n\n' : '';
  const text = `${head}${lines}\n— ${poem.customPoet || poet.name}`;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* noop */ }
    ta.remove();
  }
  toast('📋 Copied — paste it anywhere');
}

/* ---------------- Reel Player ---------------- */
export const REEL_ANIMS = [
  { id: 'fade', label: 'Fade' },
  { id: 'rise', label: 'Rise' },
  { id: 'slide', label: 'Slide' },
];

/* Scene picker ke category filters — teeno scene grids (ReelPlayer, Editor, Create) yahi istemal karte hain */
const SCENE_CATS = [
  { id: 'all', label: 'All' },
  { id: 'classic', label: 'Classic' },
  { id: 'girl', label: 'Girl' },
  { id: 'boy', label: 'Boy' },
  { id: 'couple', label: 'Couple' },
  { id: 'neutral', label: 'Neutral' },
];

/* Shared scene picker: upar category chips, neeche filtered thumbnails.
   Har grid apna button markup renderItem se deta hai taake class/onClick bilkul waisa hi rahe jaisa pehle tha. */
export function ScenePicker({ selectedId, onPick, listClassName, listStyle, leading = null, trailing = null, renderItem }) {
  const [cat, setCat] = useState('all');
  const list = cat === 'all' ? SCENES : SCENES.filter(s => s.cat === cat);
  return (
    <>
      <div className="chips" style={{ marginBottom: 8 }}>
        {SCENE_CATS.map(c => (
          <button key={c.id} type="button" className={'chip' + (cat === c.id ? ' on' : '')} onClick={() => setCat(c.id)}>{c.label}</button>
        ))}
      </div>
      <div className={listClassName} style={listStyle}>
        {leading}
        {list.map(s => renderItem(s, s.id === selectedId, onPick))}
        {trailing}
      </div>
    </>
  );
}

/* Apni photo par reel banane ke templates — preview aur MP4 export dono yahi layout rakhte hain */
export const PHOTO_TPLS = [
  { id: 'full', label: 'Full Photo' },
  { id: 'framed', label: 'Framed' },
  { id: 'split', label: 'Split' },
];
