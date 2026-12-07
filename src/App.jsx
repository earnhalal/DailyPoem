import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { POEMS, POETS, CATEGORIES, SCENES, poetOf, poemOfTheDay, POEMS_REMOTE_URL } from './data/poems.js';
import { DUAS, HADEES, noorOfTheDay } from './data/noor.js';
import { NOVEL_FALLBACK as LEGACY_NOVEL_FALLBACK, NOVEL_REMOTE_URL as LEGACY_NOVEL_REMOTE_URL } from './data/novel.js';
import { NOVELS_FALLBACK, NOVELS_REMOTE_URL } from './data/novels-data.js';
import { BIO_LINES, BIO_CATEGORIES } from './data/bio-lines.js';
import { fancyStyles, BIO_FRAMES, framed } from './data/fancy-text.js';
import { initAds, showRewardedAd, showBannerAd, hideBannerAd, noteAdMilestone } from './ads.js';
import { linesOf, LANG_KEY, LANG_OPTIONS, loadLang, setDisplayLang, secondaryOf, SecLines, stopSpeak, fitPoemText, sharePoem, copyPoem, REEL_ANIMS, ScenePicker } from './poem-shared.jsx';

/* Bhari editors sirf zaroorat par load hote hain — Home/initial bundle halka rehta hai */
const ReelPlayer = lazy(() => import('./reel.jsx').then(m => ({ default: m.ReelPlayer })));
const PhotoCardMaker = lazy(() => import('./photo-editor.jsx').then(m => ({ default: m.PhotoCardMaker })));

const FAV_KEY = 'dailypoem_favs_v1';

function loadFavs() {
  try { const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []); } catch { return new Set(); }
}

/* Online/cache content kabhi kharab ho sakta hai — render se pehle shape lazmi check karo,
   warna ek invalid entry puri app ko white-screen kar deti hai. */
function sanitizePoems(list) {
  if (!Array.isArray(list)) return null;
  const seen = new Set();
  const out = [];
  for (const p of list) {
    if (!p || typeof p.id !== 'string' || seen.has(p.id)) continue;
    if (p.lang === 'ur') {
      if (!Array.isArray(p.urdu) || !p.urdu.length) continue;
      out.push({ ...p, roman: Array.isArray(p.roman) ? p.roman : [], hi: Array.isArray(p.hi) ? p.hi : [], english: Array.isArray(p.english) ? p.english : [] });
    } else if (p.lang === 'en') {
      if (!Array.isArray(p.lines) || !p.lines.length) continue;
      out.push(p);
    } else continue;
    seen.add(p.id);
  }
  return out.length ? out : null;
}

/* ---------------- Novels (multi-novel library) ----------------
   Data shape: { novels: [ { id, title, urduTitle, author, synopsis, plannedEpisodes, genre, episodes } ] }.
   Legacy single-novel shape { novel, episodes } bhi accept hota hai (purani novel.json aur
   purana cache, transition ke doran) — wo hamesha 'aakhri-sajda' ban kar wrap ho jata hai. */
const LEGACY_NOVEL_ID = 'aakhri-sajda';
const NOVELS_CACHE_KEY = 'dailypoem_novels_cache';
const LEGACY_NOVEL_CACHE_KEY = 'dailypoem_novel_cache';

function sanitizeNovelEntry(d) {
  if (!d || typeof d.title !== 'string' || !Array.isArray(d.episodes)) return null;
  const eps = d.episodes.filter(e => e && typeof e.n === 'number' && Array.isArray(e.body) && e.body.length);
  if (!eps.length) return null;
  const id = typeof d.id === 'string' && d.id ? d.id : LEGACY_NOVEL_ID;
  const base = id === LEGACY_NOVEL_ID ? LEGACY_NOVEL_FALLBACK.novel : {};
  return { ...base, ...d, id, episodes: eps };
}

function sanitizeNovels(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (Array.isArray(raw.novels)) {
    const out = [];
    const seen = new Set();
    for (const n of raw.novels) {
      const clean = sanitizeNovelEntry(n);
      if (clean && !seen.has(clean.id)) { out.push(clean); seen.add(clean.id); }
    }
    return out.length ? { novels: out } : null;
  }
  if (raw.novel && Array.isArray(raw.episodes)) {
    const clean = sanitizeNovelEntry({ ...raw.novel, id: LEGACY_NOVEL_ID, episodes: raw.episodes });
    return clean ? { novels: [clean] } : null;
  }
  return null;
}

/* Pehle launch par novels data: naya cache -> purana (legacy shape) cache -> bundled fallback */
function loadNovelsInitial() {
  const clean = sanitizeNovels(lsJson(NOVELS_CACHE_KEY, null))
    || sanitizeNovels(lsJson(LEGACY_NOVEL_CACHE_KEY, null));
  return clean ? clean.novels : NOVELS_FALLBACK.novels;
}

/* Per-novel progress keys: 'aakhri-sajda' ke liye PURANI keys hi rehti hain taake maujooda
   users ki reading progress / bookmarks zaya na hon; baqi novels ke liye wohi keys + ':' + id. */
function novelKeySuffix(id) { return id === LEGACY_NOVEL_ID ? '' : ':' + id; }
const novelReadKey = id => 'dailypoem_novel_read' + novelKeySuffix(id);
const novelPosKey = id => 'dailypoem_novel_pos' + novelKeySuffix(id);
const novelBmKey = id => 'dailypoem_novel_bookmarks' + novelKeySuffix(id);
const novelFavKey = id => 'dailypoem_novel_fav' + novelKeySuffix(id);

/* Ek novel ke published episodes — publishAt ka ehtiram, n ke hisaab se sorted */
function publishedOf(nv) {
  const now = Date.now();
  return [...(nv.episodes || [])].sort((a, b) => a.n - b.n).filter(e => epPublishMs(e) <= now);
}


/* ------------- Photo card (editor state -> canvas) ------------- */
async function makePhotoCard(o) {
  const W = o.W || 1080, H = o.H || 1350;
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const loadImg = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  let bgImg = null;
  if (o.bgMode === 'photo') bgImg = o.img;
  else if (o.bgMode === 'scene') bgImg = await loadImg(o.scene.img);
  if (bgImg && bgImg.naturalWidth) {
    const base = Math.max(W / bgImg.naturalWidth, H / bgImg.naturalHeight);
    const w = bgImg.naturalWidth * base, h = bgImg.naturalHeight * base;
    ctx.drawImage(bgImg, (W - w) / 2, (H - h) / 2, w, h);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, o.color.from); g.addColorStop(1, o.color.to);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.fillStyle = 'rgba(0,0,0,' + (o.shade * 0.75).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H);
  const bg2 = ctx.createLinearGradient(0, H * 0.45, 0, H);
  bg2.addColorStop(0, 'rgba(0,0,0,0)'); bg2.addColorStop(1, 'rgba(0,0,0,.35)');
  ctx.fillStyle = bg2; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = o.color.light ? 'rgba(138,106,24,.5)' : 'rgba(212,175,55,.5)';
  ctx.lineWidth = 3; ctx.strokeRect(30, 30, W - 60, H - 60);
  ctx.textAlign = 'center';
  const poet = poetOf(o.poem.poet);
  const gold = o.color.light ? '#8a6a18' : '#d4af37';
  ctx.fillStyle = gold; ctx.font = '600 30px Inter, sans-serif';
  ctx.fillText('\u2726 DAILYPOEM \u2726', W / 2, 108);
  try {
    await document.fonts.load('60px "Noto Nastaliq Urdu"');
    await document.fonts.load('600 54px "Playfair Display"');
    await document.fonts.load('italic 34px "Cormorant Garamond"');
  } catch { /* fonts optional */ }
  const L = fitPoemText({ poem: o.poem, maxW: W - 150, availH: H - 376, scale: o.scale });
  let y = (o.posY / 100) * H - L.blockH / 2;
  y = Math.max(118, Math.min(y, H - 190 - L.blockH));
  const blockTop = y;
  if (L.hasTitle) {
    ctx.fillStyle = gold; ctx.font = 'italic 600 ' + Math.round(L.fs * 0.74) + 'px "Playfair Display", serif';
    ctx.fillText(o.poem.title, W / 2, y + L.fs * 0.98);
    y += L.titleH;
  }
  ctx.fillStyle = o.tcHex;
  ctx.font = L.isUr ? L.fs + 'px "Noto Nastaliq Urdu", serif' : '600 ' + L.fs + 'px "Playfair Display", serif';
  L.lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + L.step * 0.72 + i * L.step));
  y += L.lines.length * L.step;
  if (L.roman.length) {
    ctx.globalAlpha = 0.88; ctx.fillStyle = o.tcHex;
    ctx.font = 'italic ' + L.rFs + 'px "Cormorant Garamond", serif';
    L.roman.forEach((ln, i) => ctx.fillText(ln, W / 2, y + 14 + L.rStep * 0.72 + i * L.rStep));
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = gold; ctx.font = '600 38px Inter, sans-serif';
  ctx.fillText('\u2014 ' + (o.poem.customPoet || poet.name) + ' \u2014', W / 2, blockTop + L.blockH + 62);
  if (o.name) {
    ctx.textAlign = 'left'; ctx.globalAlpha = 0.92; ctx.fillStyle = o.tcHex;
    ctx.font = '30px Inter, sans-serif';
    ctx.fillText('\u270D ' + o.name, 56, H - 58);
    ctx.globalAlpha = 1; ctx.textAlign = 'center';
  }
  ctx.fillStyle = o.color.light ? 'rgba(42,31,16,.6)' : 'rgba(243,234,216,.55)';
  ctx.font = '24px Inter, sans-serif';
  ctx.fillText('DailyPoem \u2014 Shayari & Poetry Reels', W / 2, H - 58);
  return canvas;
}

/* ---------------- Poem card ---------------- */
function PoemCard({ poem, isFav, onFav, onReel, toast, lang }) {
  const poet = poetOf(poem.poet);
  const cat = CATEGORIES.find(c => c.id === poem.category);
  const sec = secondaryOf(poem, lang);
  return (
    <div className="pcard">
      {poem.lang === 'ur' ? (
        <>
          <div className={'urdu' + (!sec ? ' only' : '')}>{poem.urdu.map((l, i) => <div key={i}>{l}</div>)}</div>
          <SecLines sec={sec} />
        </>
      ) : (
        <div className="en-lines">{poem.lines.slice(0, 4).map((l, i) => <div key={i}>{l}</div>)}{poem.lines.length > 4 && <div>…</div>}</div>
      )}
      <footer>
        <span className="who">{poet.name} <span>· {cat ? cat.label : ''}</span></span>
        <span>
          <button className="icon-btn" onClick={() => copyPoem(poem, toast)} title="Copy">📋</button>
          <button className="icon-btn" onClick={() => sharePoem(poem, SCENES[0], toast)} title="Share card">📤</button>
          <button className={`icon-btn ${isFav ? 'on' : ''}`} onClick={() => onFav(poem.id)} title="Favourite">{isFav ? '❤️' : '🤍'}</button>
          <button className="icon-btn" onClick={() => onReel(poem)} title="Play reel">🎬</button>
        </span>
      </footer>
    </div>
  );
}

/* ---------------- App ---------------- */

/* ---------------- Novel helpers ---------------- */
/* Publisher note: kisi episode par "publishAt": "2026-11-04T20:00:00+05:00" lagane se wo
   episode us waqt (Asia/Karachi) se pehle app mein NAHI dikhega. publishAt na ho to episode
   foran live samjha jata hai — episodes 1-5 isi tarah hain. Unpublish = entry hata do. */
function epPublishMs(ep) {
  if (!ep || !ep.publishAt) return 0;
  let str = String(ep.publishAt).trim();
  if (!/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) str = str.replace(' ', 'T') + '+05:00';
  const t = Date.parse(str);
  return isNaN(t) ? 0 : t;
}
function fmtPkDate(ms) {
  try {
    const d = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short' }).format(new Date(ms));
    const t = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ms));
    return d + ' at ' + t;
  } catch { return ''; }
}
function lsGet(key, fb) { try { const v = localStorage.getItem(key); return v == null ? fb : v; } catch { return fb; } }
function lsSet(key, val) { try { localStorage.setItem(key, val); } catch { /* noop */ } }
function lsJson(key, fb) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fb : v; } catch { return fb; } }

/* LocalNotifications sirf native app par kaam karta hai — dynamic import, har call guarded */
let _lnPromise = null;
function loadLN() {
  if (!_lnPromise) _lnPromise = import('@capacitor/local-notifications').then(m => m.LocalNotifications).catch(() => null);
  return _lnPromise;
}
/* Notification content ke liye taaza data ka module mirror — App component
   apne poems/novels state ko yahan sync karta hai (poem-shared ke
   DISPLAY_LANG mirror wale andaaz mein), taake module-level schedulers
   hamesha maujooda (cache/remote) data se notification bodies banayein. */
let NOTIF_POEMS = POEMS;
let NOTIF_NOVELS = NOVELS_FALLBACK.novels;
function setNotifData(poems, novels) {
  if (Array.isArray(poems) && poems.length) NOTIF_POEMS = poems;
  if (Array.isArray(novels) && novels.length) NOTIF_NOVELS = novels;
}
/* Kisi bhi date ka Poem of the Day — poemOfTheDay wala hi formula, magar date
   di ja sakti hai (aane wale dinon ki notifications pehle se banani hoti hain) */
function poemForDate(list, date) {
  if (!Array.isArray(list) || !list.length || !date) return null;
  const dayIndex = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return list[dayIndex % list.length] || null;
}
/* Daily poem notification ki body: us din ke poem ki pehli line + shayar ka naam */
function poemAlertBody(poem) {
  if (!poem) return '';
  const lines = poem.lang === 'ur' ? poem.urdu : poem.lines;
  const first = Array.isArray(lines) && lines.length ? String(lines[0]).trim() : '';
  if (!first) return '';
  const poet = poem.customPoet || (poem.poet ? poetOf(poem.poet).name : '');
  return poet ? first + ' — ' + poet : first;
}
/* Aane wale POEM_ALERT_DAYS dinon ki 9:00 AM notifications — har din ki body
   USI din ke poem se banti hai. Repeating notification ki body roz nahi badal
   sakti, is liye har din ke liye alag one-shot schedule hota hai; app start
   par rescheduleAlerts inhein taaza data se dobara bana deta hai. */
function buildPoemAlerts(nowMs, list) {
  const out = [];
  for (let i = 0; i < POEM_ALERT_DAYS; i++) {
    const at = new Date(nowMs);
    at.setHours(9, 0, 0, 0);
    at.setDate(at.getDate() + i);
    if (at.getTime() <= nowMs + 60000) continue;
    const body = poemAlertBody(poemForDate(list, at));
    if (!body) continue;
    out.push({ id: POEM_ALERT_ID + i, title: 'DailyPoem', body, at: at.getTime(), extra: { tab: 'home' } });
  }
  return out;
}
/* Episode notification ki body: episode ka title + novel ka naam */
function epAlertBody(nv, ep) {
  if (!nv || !ep) return '';
  const t = ep.title || ep.urduTitle || '';
  if (!t) return '';
  return '\u201C' + t + '\u201D — ' + (nv.title || 'DailyPoem') + (ep.n ? ' · Episode ' + ep.n : '');
}
/* Aane wale EP_ALERT_DAYS dinon mein, jin dinon ki 8:00 PM se pehle ke
   24 ghante mein koi episode publish hota hai, un dinon ki notification —
   body mein usi episode ka title. Koi release na ho to khali list. */
function buildEpAlerts(nowMs, novels) {
  const out = [];
  for (let i = 0; i < EP_ALERT_DAYS; i++) {
    const at = new Date(nowMs);
    at.setHours(20, 0, 0, 0);
    at.setDate(at.getDate() + i);
    const t = at.getTime();
    if (t <= nowMs + 60000) continue;
    let best = null;
    for (const nv of novels || []) {
      for (const ep of nv.episodes || []) {
        const ms = epPublishMs(ep);
        if (ms > t - 86400000 && ms <= t && (!best || ms > best.ms)) best = { nv, ep, ms };
      }
    }
    if (!best) continue;
    const body = epAlertBody(best.nv, best.ep);
    if (body) out.push({ id: EP_ALERT_BASE_ID + i, title: 'DailyPoem — New Episode', body, at: t, extra: { tab: 'novel' } });
  }
  return out;
}
/* Ek alert kind ke saare notification ids — off/reschedule par sab cancel hote hain */
function alertIds(kind) {
  const ids = [];
  if (kind === 'ep') {
    ids.push(EP_ALERT_ID);
    for (let i = 0; i < EP_ALERT_DAYS; i++) ids.push(EP_ALERT_BASE_ID + i);
  } else {
    for (let i = 0; i < POEM_ALERT_DAYS; i++) ids.push(POEM_ALERT_ID + i);
  }
  return ids;
}
async function cancelAlerts(LN, kind) {
  try { await LN.cancel({ notifications: alertIds(kind).map(id => ({ id })) }); } catch { /* noop */ }
}
/* Episode alert schedule — Novel tab aur Settings dono yahi istemal karte hain,
   taake ek hi pref key (dailypoem_ep_alerts) rahe. Aane wale dinon mein koi
   episode release ho raha ho to har release-din ki 8:00 PM notification us
   episode ke title ke saath one-shot schedule hoti hai; koi release nazar na
   aaye to purana roz-wala generic alert (id 8001) hi barkarar rehta hai. */
async function scheduleEpAlert(LN) {
  await cancelAlerts(LN, 'ep');
  const list = buildEpAlerts(Date.now(), NOTIF_NOVELS);
  if (!list.length) {
    await LN.schedule({
      notifications: [{
        id: EP_ALERT_ID,
        title: 'DailyPoem — New Episode',
        body: 'A new episode is live — tap to read.',
        schedule: { every: 'day', on: { hour: 20, minute: 0 } },
        extra: { tab: 'novel' },
      }],
    });
    return;
  }
  await LN.schedule({
    notifications: list.map(a => ({
      id: a.id, title: a.title, body: a.body,
      schedule: { at: new Date(a.at), allowWhileIdle: true },
      extra: a.extra,
    })),
  });
}
/* ---------- Notifications: shared pref + toggle system ----------
   Pref format: JSON { on: bool, state: 'on'|'off'|'blocked' } — purani '1'/'0'
   values bhi read ho jati hain (readAlertPref). Toggle ka usool (owner ki
   shikayat par rework): switch FORAN on ho jata hai (optimistic), permission
   aur schedule background mein; permission denied ho to switch ON rehta hai
   magar state 'blocked' save hota hai aur warning line dikhti hai. */
const EP_ALERT_ID = 8001;
const POEM_ALERT_ID = 8002;
const POEM_ALERT_DAYS = 7;
const EP_ALERT_DAYS = 14;
const EP_ALERT_BASE_ID = 8100;
const NOTIF_BLOCKED_MSG = 'Notifications are blocked for DailyPoem — allow them in your phone Settings › Apps › DailyPoem › Notifications';
const ALERT_DEFS = {
  ep: { pref: 'dailypoem_ep_alerts', id: EP_ALERT_ID },
  poem: { pref: 'dailypoem_poem_alerts', id: POEM_ALERT_ID },
};
function readAlertPref(key) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return { on: false, state: 'off' };
    if (raw === '1') return { on: true, state: 'on' };
    if (raw === '0') return { on: false, state: 'off' };
    const v = JSON.parse(raw);
    if (v && typeof v === 'object') return { on: !!v.on, state: v.state || (v.on ? 'on' : 'off') };
  } catch { /* noop */ }
  return { on: false, state: 'off' };
}
function writeAlertPref(key, on, state) {
  try { localStorage.setItem(key, JSON.stringify({ on: !!on, state })); } catch { /* noop */ }
}
/* Daily poem alert: har din 9:00 AM — body mein US din ke Poem of the Day ki
   pehli line aur shayar ka naam (generic 'waiting' wali body khatam). Har din
   ke liye alag one-shot (buildPoemAlerts), purani repeating notification
   pehle cancel hoti hai taake duplicate na aaye. */
async function schedulePoemAlert(LN) {
  await cancelAlerts(LN, 'poem');
  const list = buildPoemAlerts(Date.now(), NOTIF_POEMS);
  if (!list.length) return;
  await LN.schedule({
    notifications: list.map(a => ({
      id: a.id, title: a.title, body: a.body,
      schedule: { at: new Date(a.at), allowWhileIdle: true },
      extra: a.extra,
    })),
  });
}
async function scheduleAlert(LN, kind) {
  if (kind === 'ep') await scheduleEpAlert(LN); else await schedulePoemAlert(LN);
}
/* Ek hi jagah se on/off — panel, Settings aur Novel tab teeno yahi istemal karte hain.
   Return: { on, state } jahan state = 'on' | 'off' | 'blocked' | 'unavailable' */
async function setAlert(kind, on) {
  const def = ALERT_DEFS[kind];
  if (!on) {
    writeAlertPref(def.pref, false, 'off');
    const LN = await loadLN();
    if (LN) await cancelAlerts(LN, kind);
    return { on: false, state: 'off' };
  }
  writeAlertPref(def.pref, true, 'on'); // optimistic — switch pehle on, baqi baad mein
  const LN = await loadLN();
  if (!LN) return { on: true, state: 'unavailable' };
  try {
    const perm = await LN.requestPermissions();
    if (!perm || perm.display !== 'granted') {
      writeAlertPref(def.pref, true, 'blocked');
      return { on: true, state: 'blocked' };
    }
    await scheduleAlert(LN, kind);
    writeAlertPref(def.pref, true, 'on');
    return { on: true, state: 'on' };
  } catch { return { on: true, state: 'unavailable' }; }
}
/* App start par: jo prefs ON hain (aur blocked nahi) un ki schedule zinda rakho */
async function rescheduleAlerts() {
  const LN = await loadLN();
  if (!LN) return;
  try {
    for (const kind of Object.keys(ALERT_DEFS)) {
      const def = ALERT_DEFS[kind];
      const p = readAlertPref(def.pref);
      if (p.on && p.state !== 'blocked') {
        const perm = await LN.checkPermissions();
        /* Schedulers pehle apni purani notifications cancel karke taaza
           one-shots lagate hain — is liye har app start par bodies maujooda
           data se dobara ban jati hain (aaj ke poem ki pehli line waghera),
           aur one-shot window aage barhta rehta hai. */
        if (perm && perm.display === 'granted') await scheduleAlert(LN, kind);
      }
    }
  } catch { /* noop */ }
}
/* Teeno jagah (panel / Settings / Novel) ke liye ek hi toggle hook */
function useAlertToggle(kind, toast, labels) {
  // initializer hi pref parhta hai; teeno jagah (panel/Settings/Novel) mount par
  // render hoti hain, is liye har dafa fresh state milta hai — toggles sync rehte hain.
  const [st, setSt] = useState(() => readAlertPref(ALERT_DEFS[kind].pref));
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    const target = !st.on;
    setSt({ on: target, state: target ? 'on' : 'off' }); // visual state foran
    setBusy(true);
    try {
      const r = await setAlert(kind, target);
      setSt({ on: r.on, state: r.state });
      if (!target) toast(labels.off);
      else if (r.state === 'on') toast(labels.on);
      else if (r.state === 'blocked') toast(NOTIF_BLOCKED_MSG);
      else toast('Notifications work in the installed app');
    } catch { toast('Notifications work in the installed app'); }
    finally { setBusy(false); }
  };
  return { on: st.on, state: st.state, busy, toggle };
}
/* Toggle wali row — blocked ho to neeche warning line bhi */
function AlertToggleRow({ icon, title, sub, ctl, toast }) {
  return (
    <div className="nd-row" style={{ alignItems: 'flex-start' }}>
      <span style={{ flex: 1 }}>{icon} {title}<span className="set-sub">{sub}</span>
        {ctl.on && ctl.state === 'blocked' && (
          <button className="alert-warn" onClick={() => toast(NOTIF_BLOCKED_MSG)}>⚠ Blocked by phone settings — tap to learn how</button>
        )}
      </span>
      <button className={'chip' + (ctl.on ? ' on' : '')} disabled={ctl.busy} onClick={ctl.toggle}>{ctl.on ? 'On' : 'Off'}</button>
    </div>
  );
}

/* Shayar ki lifespan — sirf woh 8 classical shayar jinki tareekhen verified hain.
   NOTE: data file (poems.js POETS) mein Hasrat Mohani 1875–1951 hai; yahi rakha hai
   taake app ke andar har jagah ek hi tareekh dikhe. English nazm par 'Original Poetry'. */
const POET_META = {
  ghalib: '1797–1869',
  mir: '1723–1810',
  iqbal: '1877–1938',
  dagh: '1831–1905',
  momin: '1800–1851',
  zafar: '1775–1862',
  hasrat: '1875–1951',
  akbar: '1846–1921',
};
function poetYears(poem) {
  if (!poem || poem.lang === 'en') return 'Original Poetry';
  return POET_META[poem.poet] || poetOf(poem.poet).years || '';
}

/* Mood ke hisaab se scene — openReel aur Home ke reel cards dono ke liye ek jagah */
const MOOD_SCENE = { mohabbat: 'gulab', udaasi: 'baarish', umeed: 'chaand', sufi: 'mehfil' };
function sceneForPoem(poem) {
  return SCENES.find(s => s.id === (poem && MOOD_SCENE[poem.category])) || SCENES[new Date().getDate() % SCENES.length];
}

/* Novel Continue Reading ka hisaab — NovelScreen aur Home dono ke liye:
   sab se taaza adhoori position (pct 1% se zyada, 98% se kam) dailypoem_novel_pos se. */
function novelLastPos(publishedEps, posMap) {
  let lastPos = null;
  for (const ep of publishedEps) {
    const p = posMap[ep.n];
    if (p && p.pct > 0.01 && p.pct < 0.98 && (!lastPos || (p.ts || 0) > (lastPos.ts || 0))) lastPos = { ep, pct: p.pct, ts: p.ts || 0 };
  }
  return lastPos;
}

/* Library card ki progress — kisi novel ki reading halat usi ki apni keys se:
   mukammal parhe episodes + sab se zyada adhoori position ka hissa */
function novelProgressOf(nv, published) {
  const readRaw = lsJson(novelReadKey(nv.id), []);
  const readArr = Array.isArray(readRaw) ? readRaw : [];
  const posRaw = lsJson(novelPosKey(nv.id), {});
  const posMap = posRaw && typeof posRaw === 'object' && !Array.isArray(posRaw) ? posRaw : {};
  let done = 0, partial = 0;
  for (const ep of published) {
    const p = posMap[ep.n];
    const pct = p ? p.pct || 0 : 0;
    if (readArr.includes(ep.n) || pct >= 0.85) done++;
    else if (pct > partial) partial = pct;
  }
  const lastPos = novelLastPos(published, posMap);
  return {
    frac: published.length ? (done + partial) / published.length : 0,
    has: done > 0 || partial > 0.01 || !!lastPos,
    lastPos,
  };
}

/* ---------- Back button navigation ----------
   Har khuli hui screen apne priority ke saath ek handler register karti hai.
   Back dabane par sab se gehri screen (sab se zyada priority) pehle band hoti
   hai; jab kuch khula na ho tab hi app band hoti hai. Pehle ye handling bilkul
   nahi thi — is liye kisi bhi page se back dabane par app hi band ho jati thi. */
const backHandlers = new Map();
function registerBack(id, priority, fn) { backHandlers.set(id, { priority, fn }); }
function unregisterBack(id) { backHandlers.delete(id); }
function runBack() {
  /* Back press ka waqt note kar lo — ads guard (ads.js) isi key ko parh kar
     back navigation ke foran baad interstitial nahi dikhata. */
  try { localStorage.setItem('dailypoem_last_back_press', String(Date.now())); } catch { /* noop */ }
  let best = null;
  for (const h of backHandlers.values()) if (!best || h.priority > best.priority) best = h;
  if (best) { best.fn(); return true; }
  return false;
}
function useBack(id, priority, active, fn) {
  useEffect(() => {
    if (!active) return undefined;
    registerBack(id, priority, fn);
    return () => unregisterBack(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, priority, active]);
}

function NovelScreen({ toast, novels, openRequest, onConsumeOpenRequest }) {
  const notify = toast || (() => {});
  const [activeId, setActiveId] = useState(null);
  const [pendingOpen, setPendingOpen] = useState(null); // { novelId, n } — detail khulte hi episode kholna hai
  const epAlerts = useAlertToggle('ep', notify, { on: 'Episode alerts on — daily at 8:00 PM', off: 'Episode alerts turned off' });

  /* Bahar se (Home Continue Reading / search / Featured) kisi novel ya us ki episode ko
     seedha kholne ki request — active novel set karo, episode pending rakho, parent ki
     request consume kar do taake Novels tab dobara khulne par purani request na chale */
  useEffect(() => {
    if (!openRequest) return;
    const novelId = openRequest.novelId || LEGACY_NOVEL_ID;
    setActiveId(novelId);
    if (openRequest.n) setPendingOpen({ novelId, n: openRequest.n });
    if (onConsumeOpenRequest) onConsumeOpenRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  useBack('novel-detail', 30, !!activeId, () => { setPendingOpen(null); setActiveId(null); });

  const active = novels.find(nv => nv.id === activeId) || null;

  if (active) {
    return (
      <NovelDetail
        key={active.id}
        toast={toast}
        novel={active}
        onBack={() => { setPendingOpen(null); setActiveId(null); }}
        openN={pendingOpen && pendingOpen.novelId === active.id ? pendingOpen.n : null}
        onConsumeOpen={() => setPendingOpen(null)}
      />
    );
  }

  return (
    <div>
      <div className="section-title" style={{ marginTop: 18 }}><h2>Novels</h2><small>{novels.length} stories</small></div>
      {novels.map(nv => {
        const published = publishedOf(nv);
        const prog = novelProgressOf(nv, published);
        return (
          <div key={nv.id} className="ncover ncover-tap lib-card" onClick={() => setActiveId(nv.id)}>
            {nv.id === 'qaidi-e-baras' && <span className="feat-badge">✦ New</span>}
            {lsGet(novelFavKey(nv.id), '') === '1' && <span className="feat-badge" style={{ marginLeft: 8 }}>❤️ Favourite</span>}
            {(nv.banner || nv.cover) && <img className="ncover-img-lib" src={nv.banner || nv.cover} alt={nv.title + ' cover'} loading="lazy" />}
            <div className="ncover-urdu" dir="rtl">{nv.urduTitle}</div>
            <div className="ncover-title">{nv.title}</div>
            <span className="tag">{nv.genre || 'Drama'}</span>
            <p className="ncover-syn clamp2">{nv.synopsis}</p>
            <div className="ncover-meta">{published.length} episodes · {nv.status || 'Ongoing'} · Tap to read ›</div>
            {prog.has && (
              <div className="lib-prog">
                <div className="cont-bar"><span style={{ width: Math.round(prog.frac * 100) + '%' }} /></div>
                <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{Math.round(prog.frac * 100)}% read{prog.lastPos ? ' — Continue Episode ' + prog.lastPos.ep.n : ''}</div>
              </div>
            )}
          </div>
        );
      })}

      <div className="alert-row">
        <div style={{ flex: 1 }}>
          <b style={{ fontSize: 14 }}>🔔 Episode alerts</b>
          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>A gentle daily reminder at 8:00 PM, when the new episode lands.</div>
          {epAlerts.on && epAlerts.state === 'blocked' && (
            <button className="alert-warn" onClick={() => notify(NOTIF_BLOCKED_MSG)}>⚠ Blocked by phone settings — tap to learn how</button>
          )}
        </div>
        <button className={'chip' + (epAlerts.on ? ' on' : '')} disabled={epAlerts.busy} onClick={epAlerts.toggle}>{epAlerts.on ? 'On' : 'Off'}</button>
      </div>

      <p className="muted" style={{ fontSize: 12.5, textAlign: 'center', marginTop: 14 }}>Episodes appear here automatically when published — no app update needed.<br />⬇ On device means the episode is saved inside the app and also opens offline.</p>
    </div>
  );
}

/* Ek novel ki tafseel + reader. Progress / bookmarks / favourite isi novel ki apni
   storage keys par rehte hain (aakhri-sajda = purani legacy keys, baqi = ':' + id suffix),
   aur component ko novel id se key kar ke mount kiya jata hai taake har novel ki
   reading state saaf taur par alag load ho. */
function NovelDetail({ toast, novel: nv, onBack, openN, onConsumeOpen }) {
  const notify = toast || (() => {});
  const [reading, setReading] = useState(null);
  useBack('novel-reader', 40, !!reading, () => setReading(null));
  const [readSet, setReadSet] = useState(() => { const v = lsJson(novelReadKey(nv.id), []); return Array.isArray(v) ? v : []; });
  const [posMap, setPosMap] = useState(() => { const v = lsJson(novelPosKey(nv.id), {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; });
  const [bookmarks, setBookmarks] = useState(() => { const v = lsJson(novelBmKey(nv.id), []); return Array.isArray(v) ? v : []; });
  const [novelFav, setNovelFav] = useState(() => lsGet(novelFavKey(nv.id), '') === '1');
  const [fs, setFs] = useState(() => { const v = parseInt(lsGet('dailypoem_novel_fs', '19'), 10); return isNaN(v) ? 19 : v; });
  const [ls, setLs] = useState(() => { const v = parseInt(lsGet('dailypoem_novel_ls', '2'), 10); return [1, 2, 3].includes(v) ? v : 2; });
  const [rTheme, setRTheme] = useState(() => lsGet('dailypoem_reader_theme', 'dark'));
  const [prog, setProg] = useState(0);
  const readerRef = useRef(null);
  const saveTimer = useRef(null);

  const allEps = [...nv.episodes].sort((a, b) => a.n - b.n);
  const nowMs = Date.now();
  const published = allEps.filter(e => epPublishMs(e) <= nowMs);
  const nextScheduled = allEps.find(e => epPublishMs(e) > nowMs) || null;
  const genre = nv.genre || 'Roohani Drama';
  const status = nv.status || 'Ongoing';
  const planned = nv.plannedEpisodes || published.length;

  /* Sab se taaza reading position — Continue Reading isi se banta hai (shared helper) */
  const lastPos = novelLastPos(published, posMap);

  const markRead = n => {
    const isNew = !readSet.includes(n);
    setReadSet(prev => {
      if (prev.includes(n)) return prev;
      const nr = [...prev, n];
      lsSet(novelReadKey(nv.id), JSON.stringify(nr));
      return nr;
    });
    /* Pehli dafa episode mukammal hua — ads milestone (har 3rd par interstitial) */
    if (isNew) noteAdMilestone();
  };

  const openEp = ep => {
    const p = posMap[ep.n];
    setProg(p ? p.pct || 0 : 0);
    setReading(ep);
  };

  /* Library / Home se seedha kisi episode ko kholne ki pending request */
  useEffect(() => {
    if (!openN) return;
    const ep = published.find(e => e.n === openN);
    if (ep) openEp(ep);
    if (onConsumeOpen) onConsumeOpen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openN]);

  const changeFs = d => {
    const v = Math.min(24, Math.max(16, fs + d));
    setFs(v); lsSet('dailypoem_novel_fs', String(v));
  };
  const cycleLs = () => setLs(v => { const n = v === 3 ? 1 : v + 1; lsSet('dailypoem_novel_ls', String(n)); return n; });
  const cycleTheme = () => setRTheme(t => {
    const n = t === 'dark' ? 'light' : t === 'light' ? 'sepia' : 'dark';
    lsSet('dailypoem_reader_theme', n);
    return n;
  });
  const toggleBookmark = n => setBookmarks(prev => {
    const nb = prev.includes(n) ? prev.filter(x => x !== n) : [...prev, n];
    lsSet(novelBmKey(nv.id), JSON.stringify(nb));
    return nb;
  });
  const toggleNovelFav = () => setNovelFav(f => { lsSet(novelFavKey(nv.id), f ? '0' : '1'); return !f; });

  /* Reader khule to saved position par wapas — aur scroll par progress + position save (throttled) */
  useEffect(() => {
    if (!reading) return undefined;
    const el = readerRef.current;
    if (!el) return undefined;
    const saved = posMap[reading.n];
    const pct = saved ? saved.pct || 0 : 0;
    const apply = () => {
      const max = el.scrollHeight - el.clientHeight;
      el.scrollTop = max > 0 && pct > 0 ? pct * max : 0;
    };
    const t1 = setTimeout(apply, 60);
    const t2 = setTimeout(apply, 420); // fonts late load hon to dobara align
    return () => { clearTimeout(t1); clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading]);

  const onReaderScroll = () => {
    const el = readerRef.current;
    if (!el || !reading) return;
    const max = el.scrollHeight - el.clientHeight;
    const pct = max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0;
    const rp = Math.round(pct * 100) / 100;
    setProg(p => (Math.abs(p - rp) >= 0.01 ? rp : p));
    if (pct >= 0.85) markRead(reading.n);
    if (saveTimer.current) return;
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      setPosMap(prev => {
        const nm = { ...prev, [reading.n]: { pct, ts: Date.now() } };
        lsSet(novelPosKey(nv.id), JSON.stringify(nm));
        return nm;
      });
    }, 700);
  };

  const shareEpisode = async ep => {
    const text = ep.title + ' — ' + nv.title + ' (DailyPoem)\n\n' + ep.body.filter(p => p !== '✦').slice(0, 2).join('\n\n');
    try {
      if (Capacitor.isNativePlatform()) { await Share.share({ title: nv.title, text }); return; }
      if (navigator.share) { await navigator.share({ title: nv.title, text }); return; }
      throw new Error('noshare');
    } catch (e) {
      if (e && /cancel/i.test(e.message || '')) return;
      try { await navigator.clipboard.writeText(text); notify('📋 Episode text copied'); }
      catch { notify('Sharing is not available on this device'); }
    }
  };

  /* ---- Episode alerts: roz 8:00 PM local notification (device time) ----
     Toggle shared useAlertToggle se hota hai (panel/Settings/Library bhi wahi) —
     switch foran on hota hai, permission/schedule background mein, aur app
     start par App-level rescheduleAlerts() schedule zinda rakhta hai. */

  const epRow = ep => {
    const p = posMap[ep.n];
    const pct = p ? p.pct || 0 : 0;
    const isRead = readSet.includes(ep.n) || pct >= 0.85;
    const inProg = !isRead && pct > 0.01;
    return (
      <div key={ep.n} className="ep-row" onClick={() => openEp(ep)}>
        <div className="ep-num">{ep.n}</div>
        <div style={{ flex: 1 }}>
          <div className="ep-urdu" dir="rtl">{ep.urduTitle}</div>
          <div className="ep-sub">{ep.title} • {ep.mins} min read{isRead ? ' • ✓ Read' : inProg ? ' • ● ' + Math.round(pct * 100) + '% read' : ''} • ⬇ On device</div>
        </div>
        {bookmarks.includes(ep.n) && <span title="Bookmarked" style={{ fontSize: 15 }}>🔖</span>}
        <span style={{ color: 'var(--gold)', fontSize: 20 }}>›</span>
      </div>
    );
  };

  if (reading) {
    const idx = published.findIndex(e => e.n === reading.n);
    const prev = idx > 0 ? published[idx - 1] : null;
    const next = idx >= 0 && idx < published.length - 1 ? published[idx + 1] : null;
    const lineH = [2.05, 2.35, 2.65][ls - 1] || 2.35;
    const bm = bookmarks.includes(reading.n);
    return (
      <div className={'reader th-' + rTheme} ref={readerRef} onScroll={onReaderScroll}>
        <div className="reader-top">
          <button className="rbtn" onClick={() => setReading(null)} aria-label="Back to episodes">←</button>
          <span className="reader-title">Episode {reading.n} · {Math.round(prog * 100)}%</span>
          <span className="reader-tools">
            <button className="rbtn" onClick={() => changeFs(-1)}>A−</button>
            <button className="rbtn" onClick={() => changeFs(1)}>A+</button>
            <button className="rbtn" onClick={cycleLs} title="Line spacing">↕</button>
            <button className="rbtn" onClick={cycleTheme} title="Reading theme">{rTheme === 'dark' ? '🌙' : rTheme === 'light' ? '☀️' : '📜'}</button>
            <button className={'rbtn' + (bm ? ' on' : '')} onClick={() => toggleBookmark(reading.n)} title="Bookmark">🔖</button>
            <button className="rbtn" onClick={() => shareEpisode(reading)} title="Share episode">📤</button>
          </span>
        </div>
        <div className="reader-body">
          <div className="reader-ep-title" dir="rtl">{reading.urduTitle}</div>
          <div className="reader-ep-sub">{reading.title} • {reading.mins} min read</div>
          {reading.body.map((p, i) => p === '✦'
            ? <div key={i} className="novel-brk">✦ ✦ ✦</div>
            : <p key={i} className="novel-p" dir="rtl" style={{ fontSize: fs, lineHeight: lineH }}>{p}</p>)}
          <div className="reader-end">
            <div style={{ fontSize: 28 }}>📖</div>
            <b>End of Episode {reading.n}</b>
            {next
              ? <button className="btn btn-gold" onClick={() => { markRead(reading.n); openEp(next); }}>Next Episode →</button>
              : nextScheduled && nextScheduled.n === reading.n + 1
                ? <span className="muted" style={{ fontSize: 13 }}>Episode {nextScheduled.n} arrives {fmtPkDate(epPublishMs(nextScheduled))}.</span>
                : <span className="muted" style={{ fontSize: 13 }}>The next episode arrives tomorrow at 8:00 PM.</span>}
            {prev && <button className="btn" onClick={() => openEp(prev)}>← Previous Episode</button>}
            <button className="btn" onClick={() => setReading(null)}>← Back to episodes</button>
          </div>
        </div>
      </div>
    );
  }

  const firstUnread = published.find(e => !readSet.includes(e.n) && !(posMap[e.n] && posMap[e.n].pct >= 0.85)) || published[0];
  const latest = published[published.length - 1];
  const latestDate = latest ? (latest.publishAt ? fmtPkDate(epPublishMs(latest)) : (latest.date || '')) : '';
  return (
    <div>
      <div style={{ marginTop: 14 }}>
        <button className="btn" onClick={onBack}>← Novels</button>
      </div>
      <div className="ncover" style={{ marginTop: 12 }}>
        {nv.cover && <img className="ncover-img" src={nv.cover} alt={nv.title + ' cover'} />}
        <div className="ncover-urdu" dir="rtl">{nv.urduTitle}</div>
        <div className="ncover-title">{nv.title}</div>
        <span className="tag">MintNest Studio Originals</span>
        <p className="ncover-syn">{nv.synopsis}</p>
        <button className={'btn' + (novelFav ? ' active-fav' : '')} onClick={toggleNovelFav}>{novelFav ? '❤️ Favourite' : '🤍 Add to Favourites'}</button>
      </div>
      <div className="nd-meta">
        <div className="nd-row"><span>Author</span><b>{nv.author}</b></div>
        <div className="nd-row"><span>Genre</span><b>{genre}</b></div>
        <div className="nd-row"><span>Status</span><b>{status}</b></div>
        <div className="nd-row"><span>Episodes</span><b>{published.length} of {planned} published</b></div>
        {latest && <div className="nd-row"><span>Latest</span><b>Episode {latest.n} — {latest.title}{latestDate ? ' · ' + latestDate : ''}</b></div>}
      </div>
      <div style={{ display: 'flex', gap: 9, marginTop: 14, flexWrap: 'wrap' }}>
        {firstUnread && <button className="btn btn-gold" style={{ flex: '0 1 auto' }} onClick={() => openEp(firstUnread)}>▶ Start Reading</button>}
        {lastPos && <button className="btn" onClick={() => openEp(lastPos.ep)}>Continue · Episode {lastPos.ep.n} ({Math.round(lastPos.pct * 100)}%)</button>}
      </div>
      {nextScheduled && (
        <div className="sched-card">🕗 <b>Episode {nextScheduled.n}</b>&nbsp;arrives {fmtPkDate(epPublishMs(nextScheduled))} — right here in the app, no update needed.</div>
      )}
      <div className="section-title"><h2>Episodes</h2><small>{published.length} live</small></div>
      {published.map(epRow)}
    </div>
  );
}


/* Category cards ke liye scene thumbnails (sirf 4 scenes hain — tint se farq) */
const CAT_ART = {
  mohabbat: { img: 'scenes/gulab.jpg', tint: 'rgba(74,14,30,.52)' },
  udaasi: { img: 'scenes/baarish.jpg', tint: 'rgba(10,26,52,.52)' },
  zindagi: { img: 'scenes/chaand.jpg', tint: 'rgba(13,44,30,.50)' },
  umeed: { img: 'scenes/chaand.jpg', tint: 'rgba(92,56,6,.50)' },
  sufi: { img: 'scenes/mehfil.jpg', tint: 'rgba(48,30,10,.55)' },
  attitude: { img: null, tint: null },
};


/* ---------------- Intro splash ---------------- */
function IntroSplash({ onDone }) {
  const [leaving, setLeaving] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const t1 = setTimeout(() => setLeaving(true), 2150);
    const t2 = setTimeout(() => doneRef.current(), 2700);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  return (
    <div className={'intro' + (leaving ? ' leaving' : '')} onClick={() => doneRef.current()}>
      <div className="intro-glow" />
      <div className="intro-emblem"><img src="/brand/symbol.png" alt="DailyPoem" style={{ height: '1.15em', width: 'auto' }} /></div>
      <div className="intro-name">{'DailyPoem'.split('').map((c, i) => <span key={i} style={{ animationDelay: (0.15 + i * 0.055) + 's' }}>{c}</span>)}</div>
      <div className="intro-tag">SHAYARI • POETRY • REELS</div>
      <div className="intro-sher" dir="rtl">ستاروں سے آگے جہاں اور بھی ہیں</div>
      <div className="intro-bar"><span /></div>
    </div>
  );
}


/* ---------------- Home slider ---------------- */
function HomeSlider({ today, todayScene, poems, novelCount, isFav, onToggleFav, onOpenReel, onShare, onGo, onOpenPoem, lang }) {
  const ref = useRef(null);
  const [idx, setIdx] = useState(0);
  const pauseUntil = useRef(0);
  const goTo = (i) => { const el = ref.current; if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' }); };
  useEffect(() => {
    const t = setInterval(() => {
      if (Date.now() < pauseUntil.current) return;
      const el = ref.current; if (!el) return;
      const n = el.children.length; if (!n) return;
      const cur = Math.round(el.scrollLeft / el.clientWidth);
      goTo((cur + 1) % n);
    }, 4600);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const hold = () => { pauseUntil.current = Date.now() + 12000; };
  const sceneImg = (id) => (SCENES.find(x => x.id === id) || todayScene).img;
  const poemSlide = (p, label, sceneId) => p && (
    <section className="slide hero slide-tap" onClick={() => onOpenPoem(p, SCENES.find(x => x.id === sceneId) || todayScene)}>
      <img className="hero-img" src={sceneImg(sceneId)} alt="" />
      <div className="hero-shade" />
      <div className="hero-body">
        <span className="kicker">{label}</span>
        {p.lang === 'ur' ? (
          <>
            <div className={'urdu' + (!secondaryOf(p, lang) ? ' only' : '')}>{p.urdu.map((l, i) => <div key={i}>{l}</div>)}</div>
            <SecLines sec={secondaryOf(p, lang)} />
          </>
        ) : (
          <>
            {p.title && <div className="slide-title" style={{ marginTop: 16 }}>{p.title}</div>}
            <div className="en-lines" style={{ marginTop: 12 }}>{p.lines.slice(0, 4).map((l, i) => <div key={i}>{l}</div>)}</div>
          </>
        )}
        <div className="poet-line">— {poetOf(p.poet).name} <span>· {poetYears(p)}</span></div>
        <span className="slide-chip">🎬 Play Reel</span>
      </div>
    </section>
  );
  return (
    <div>
      <div className="hslider" ref={ref} onScroll={() => { const el = ref.current; if (el) setIdx(Math.round(el.scrollLeft / el.clientWidth)); }} onPointerDown={hold} onTouchStart={hold}>
        <section className="slide hero">
          <img className="hero-img" src={todayScene.img} alt="" />
          <div className="hero-shade" />
          <div className="hero-body">
            <span className="kicker">✦ Poem of the Day</span>
            {today.lang === 'ur' ? (
              <>
                <div className={'urdu' + (!secondaryOf(today, lang) ? ' only' : '')}>{today.urdu.map((l, i) => <div key={i}>{l}</div>)}</div>
                <SecLines sec={secondaryOf(today, lang)} />
              </>
            ) : (
              <div className="en-lines" style={{ marginTop: 18 }}>{today.lines.slice(0, 4).map((l, i) => <div key={i}>{l}</div>)}</div>
            )}
            <div className="poet-line">— {poetOf(today.poet).name} <span>· {poetYears(today)}</span></div>
            <div className="hero-actions">
              <button className="btn btn-gold" onClick={onOpenReel}>🎬 Play Reel</button>
              <button className={'btn' + (isFav ? ' active-fav' : '')} onClick={onToggleFav}>{isFav ? '❤️' : '🤍'}</button>
              <button className="btn" onClick={onShare}>📤</button>
            </div>
          </div>
        </section>

        <section className="slide hero slide-tap" onClick={() => onGo('novel')}>
          <img className="hero-img" src={sceneImg('chaand')} alt="" />
          <div className="hero-shade" />
          <div className="hero-body">
            <span className="kicker">📖 Original Novel</span>
            <div className="urdu" style={{ fontSize: 30 }}>آخری سجدہ</div>
            <div className="slide-title">Aakhri Sajda</div>
            <p className="slide-sub">{novelCount} episodes live — a new episode every day at 8:00 PM. A story of loss, search, and the long road back.</p>
            <span className="slide-chip">Read Now →</span>
          </div>
        </section>

        {poemSlide(poems.find(p => p.id === 'g1'), '🔥 Trending', 'mehfil')}

        {poemSlide(poems.find(p => p.id === 'i11'), '🔥 Trending', 'chaand')}

        {poemSlide(poems.find(p => p.id === 'e1'), '⭐ English Spotlight', 'baarish')}
      </div>
      <div className="slider-dots">
        {Array.from({ length: 2 + ['g1', 'i11', 'e1'].filter(id => poems.some(p => p.id === id)).length }).map((_, i) => (
          <button key={i} className={'dot' + (idx === i ? ' on' : '')} onClick={() => { hold(); goTo(i); }} aria-label={'Slide ' + (i + 1)} />
        ))}
      </div>
    </div>
  );
}

/* ---------------- More menu + Settings ---------------- */
function MoreMenu({ onOpen }) {
  const rows = [
    { id: 'noor', icon: '☪️', title: 'Noor', desc: 'Duas, Hadith & Daily Noor' },
    { id: 'create', icon: '✍️', title: 'Create / Studio', desc: 'Photo studio & your own reels' },
    { id: 'bio', icon: '✨', title: 'Bio Studio', desc: 'Bio lines & fancy text for your profiles' },
    { id: 'saved', icon: '❤️', title: 'Saved', desc: 'Your favourite poetry' },
    { id: 'settings', icon: '⚙️', title: 'Settings', desc: 'App preferences' },
  ];
  return (
    <div>
      <div className="section-title" style={{ marginTop: 18 }}><h2>More</h2><small>Explore</small></div>
      {rows.map(r => (
        <button key={r.id} className="more-row" onClick={() => onOpen(r.id)}>
          <span className="more-ic">{r.icon}</span>
          <span style={{ flex: 1, textAlign: 'left' }}>
            <span className="more-title">{r.title}</span>
            <span className="more-desc">{r.desc}</span>
          </span>
          <span className="more-chev">›</span>
        </button>
      ))}
      <p className="muted" style={{ fontSize: 12.5, textAlign: 'center', marginTop: 16 }}>DailyPoem · MintNest Studio</p>
    </div>
  );
}

/* ---------------- Bio Studio ----------------
   Part A: tayyar bio lines (classic couplets + DailyPoem originals) — Copy / Share / Frame.
   Part B: Fancy Text Maker — Unicode styles + bio frames, tap karke copy.
   Copy/share bilkul App ke maujooda idioms par (clipboard -> textarea fallback;
   native Share -> navigator.share -> clipboard). Koi network call nahi. */

async function copyPlain(text, toast, msg) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* noop */ }
    ta.remove();
  }
  if (toast) toast(msg);
}

async function sharePlain(text, toast) {
  try {
    if (Capacitor.isNativePlatform()) { await Share.share({ title: 'DailyPoem — Bio Studio', text }); return; }
    if (navigator.share) { await navigator.share({ title: 'DailyPoem — Bio Studio', text }); return; }
    throw new Error('noshare');
  } catch (e) {
    if (e && /cancel/i.test(e.message || '')) return;
    copyPlain(text, toast, '📋 Copied — paste it in your bio');
  }
}

function BioStudio({ toast }) {
  const notify = toast || (() => {});
  const [cat, setCat] = useState('all');
  const [frameIdx, setFrameIdx] = useState({});
  const [name, setName] = useState('');
  const sample = name.trim() ? name : 'Your Name';
  const styles = useMemo(() => fancyStyles(sample), [sample]);
  const lines = cat === 'all' ? BIO_LINES : BIO_LINES.filter(l => l.cat === cat);

  const cycleFrame = id => setFrameIdx(prev => {
    const cur = prev[id] ?? -1;
    return { ...prev, [id]: cur + 1 >= BIO_FRAMES.length ? -1 : cur + 1 };
  });

  return (
    <div>
      <div className="create-hero" style={{ marginTop: 14 }}>
        <h3>✨ Bio Studio</h3>
        <p>Ready-made lines for your Facebook, Instagram and WhatsApp bio — and a fancy text maker for your name and status. Tap, copy, paste. That is all.</p>
      </div>

      <div className="section-title"><h2>Bio Lines</h2><small>{lines.length} lines</small></div>
      <div className="chips">
        {BIO_CATEGORIES.map(c => (
          <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.icon} {c.label}</button>
        ))}
      </div>

      {lines.map(l => {
        const fi = frameIdx[l.id] ?? -1;
        const shown = framed(l.text, fi);
        return (
          <div key={l.id} className="pcard">
            {l.lang === 'ur'
              ? <div dir="rtl">{shown.split('\n').map((ln, i) => <div key={i} className="urdu" style={{ fontSize: 16.5 }}>{ln}</div>)}</div>
              : <div className="en-lines" style={{ fontSize: 16, whiteSpace: 'pre-line' }}>{shown}</div>}
            <footer>
              <span className="who">{l.poet || 'DailyPoem Originals'}</span>
              {fi >= 0 && <span className="tag">✦ {BIO_FRAMES[fi].name} frame</span>}
            </footer>
            <div className="bio-actions">
              <button className="btn" style={{ padding: '7px 13px', fontSize: 12.5 }} onClick={() => copyPlain(shown, notify, '📋 Copied — paste it in your bio')}>📋 Copy</button>
              <button className="btn" style={{ padding: '7px 13px', fontSize: 12.5 }} onClick={() => sharePlain(shown, notify)}>↗ Share</button>
              <button className="btn" style={{ padding: '7px 13px', fontSize: 12.5 }} onClick={() => cycleFrame(l.id)}>✦ Frame{fi >= 0 ? `: ${BIO_FRAMES[fi].name}` : ''}</button>
            </div>
          </div>
        );
      })}

      <div className="section-title"><h2>Fancy Text Maker</h2><small>Tap any style to copy</small></div>
      <div className="search" style={{ marginTop: 2 }}>
        <span>✍️</span>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Type your name or any text…" maxLength={60} />
        {name && <button className="icon-btn" title="Clear" onClick={() => setName('')}>✕</button>}
      </div>
      {styles.map(s => (
        <button key={s.name} className="fancy-row" onClick={() => copyPlain(s.out, notify, '📋 Copied')}>
          <span className="fancy-name">{s.name}</span>
          <span className="fancy-out">{s.out}</span>
        </button>
      ))}

      <div className="section-title"><h2>Bio Frames</h2><small>Tap any frame to copy</small></div>
      {BIO_FRAMES.map(f => (
        <button key={f.name} className="fancy-row" onClick={() => copyPlain(f.wrap(sample), notify, '📋 Copied')}>
          <span className="fancy-name">{f.name}</span>
          <span className="fancy-out">{f.wrap(sample)}</span>
        </button>
      ))}
      <p className="muted" style={{ fontSize: 12.5, textAlign: 'center', marginTop: 16 }}>Made with DailyPoem · Bio Studio</p>
    </div>
  );
}

function SettingsScreen({ theme, onToggleTheme, reelAnim, onReelAnim, toast, poemsCount, novelCount, lang, onLang }) {
  const notify = toast || (() => {});
  const [supportBusy, setSupportBusy] = useState(false);
  const onSupport = async () => {
    if (supportBusy) return;
    setSupportBusy(true);
    let ok = false;
    try { ok = await showRewardedAd(); } catch { ok = false; }
    setSupportBusy(false);
    notify(ok ? 'Thank you! Your support keeps DailyPoem free.' : 'Ads are not available right now — thank you anyway!');
  };
  const epAlerts = useAlertToggle('ep', notify, { on: 'Episode alerts on — daily at 8:00 PM', off: 'Episode alerts turned off' });
  return (
    <div>
      <div className="section-title" style={{ marginTop: 18 }}><h2>Settings</h2><small>Preferences</small></div>
      <div className="nd-meta" style={{ marginTop: 2 }}>
        <div className="nd-row">
          <span>Theme</span>
          <button className="btn" style={{ padding: '7px 13px', fontSize: 12.5 }} onClick={onToggleTheme}>{theme === 'dark' ? '🌙 Dark' : '☀️ Light'}</button>
        </div>
        <div className="nd-row" style={{ alignItems: 'flex-start' }}>
          <span>Poetry Language<span className="set-sub">The script your poetry is shown in</span></span>
          <span className="chips" style={{ paddingBottom: 0 }}>
            {LANG_OPTIONS.map(o => (
              <button key={o.id} className={`chip ${lang === o.id ? 'on' : ''}`} onClick={() => onLang(o.id)}>{o.name}</button>
            ))}
          </span>
        </div>
        <AlertToggleRow icon="🔔" title="Episode alerts" sub="Daily reminder at 8:00 PM" ctl={epAlerts} toast={notify} />
        <div className="nd-row" style={{ alignItems: 'flex-start' }}>
          <span>Reel animation<span className="set-sub">How poetry lines appear</span></span>
          <span className="chips" style={{ paddingBottom: 0 }}>
            {REEL_ANIMS.map(a => (
              <button key={a.id} className={`chip ${reelAnim === a.id ? 'on' : ''}`} onClick={() => onReelAnim(a.id)}>{a.label}</button>
            ))}
          </span>
        </div>
      </div>

      <div className="section-title"><h2>Support</h2></div>
      <div className="nd-meta" style={{ marginTop: 2 }}>
        <div className="nd-row">
          <span>❤️ Support DailyPoem<span className="set-sub">Watch a short ad — it keeps the app free for everyone</span></span>
          <button className="btn btn-gold" style={{ padding: '7px 13px', fontSize: 12.5 }} disabled={supportBusy} onClick={onSupport}>{supportBusy ? 'Loading…' : 'Watch Ad'}</button>
        </div>
      </div>

      <div className="section-title"><h2>About</h2></div>
      <div className="nd-meta" style={{ marginTop: 2 }}>
        <div className="nd-row"><span>App</span><b>DailyPoem</b></div>
        <div className="nd-row"><span>Version</span><b>0.20</b></div>
        <div className="nd-row"><span>Content</span><b>{poemsCount} poems · {novelCount} novel episodes</b></div>
        <div className="nd-row"><span>Studio</span><b>MintNest Studio</b></div>
        <div className="nd-row"><span>Reel music</span><b style={{ fontSize: 11.5, textAlign: 'right' }}>Kevin MacLeod · incompetech.com · CC BY 4.0</b></div>
      </div>
    </div>
  );
}

/* Pehli dafa app khulne par zaban ka intekhab — ek hi bar dikhta hai,
   dailypoem_lang save hone ke baad kabhi nahi. */
function LangChooser({ onPick }) {
  return (
    <div className="lang-pick">
      <div className="intro-emblem"><img src="/brand/symbol.png" alt="DailyPoem" style={{ height: '1.15em', width: 'auto' }} /></div>
      <h2 className="lang-title">Choose your language</h2>
      <div className="lang-title-ur" dir="rtl">اپنی زبان منتخب کریں</div>
      <p className="lang-sub">Poetry will be shown in this script. You can change it anytime in Settings.</p>
      <div className="lang-opts">
        {LANG_OPTIONS.map(o => (
          <button key={o.id} className="lang-opt" onClick={() => onPick(o.id)}>
            <span className="lang-name">{o.name}</span>
            <span className="lang-label">{o.label}</span>
            <span className={'lang-sample' + (o.id === 'ur' ? ' ur' : o.id === 'hi' ? ' hi' : '')} dir={o.id === 'ur' ? 'rtl' : 'ltr'}>{o.sample}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* Bell icon se khulne wala Notifications panel — dono reminders ek jagah */
function NotifPanel({ toast, nextEpText, onClose }) {
  const epAlerts = useAlertToggle('ep', toast, { on: 'Episode alerts on — daily at 8:00 PM', off: 'Episode alerts turned off' });
  const poemAlerts = useAlertToggle('poem', toast, { on: 'Daily poem reminder on — every morning at 9:00 AM', off: 'Daily poem reminder turned off' });
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <b>🔔 Notifications</b>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="nd-meta" style={{ marginTop: 4 }}>
          <AlertToggleRow icon="📖" title="Episode Alerts" sub="Daily 8:00 PM reminder when a new episode lands" ctl={epAlerts} toast={toast} />
          <AlertToggleRow icon="✦" title="Daily Poem Reminder" sub="Your Poem of the Day, every morning at 9:00 AM" ctl={poemAlerts} toast={toast} />
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>{nextEpText}</p>
        <button className="btn btn-gold" style={{ width: '100%', justifyContent: 'center', marginTop: 10 }} onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState('home');
  const [favs, setFavs] = useState(loadFavs);
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [poetFilter, setPoetFilter] = useState(null);
  const [reel, setReel] = useState(null);
  const [reelAnim, setReelAnimState] = useState(() => { try { return localStorage.getItem('dailypoem_reel_anim') || 'rise'; } catch { return 'rise'; } });
  const [ownText, setOwnText] = useState('');
  const [ownName, setOwnName] = useState('');
  const [ownScene, setOwnScene] = useState(SCENES[0]);
  const [noorTab, setNoorTab] = useState('dua');
  const [moreView, setMoreView] = useState('menu'); // More ke andar: 'menu' | 'noor' | 'create' | 'bio' | 'saved' | 'settings'
  const [homeQuery, setHomeQuery] = useState('');
  const [novelOpenReq, setNovelOpenReq] = useState(null);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('dailypoem_theme') || 'dark'; } catch { return 'dark'; } });
  const [intro, setIntro] = useState(true);
  /* Poetry display language — null matlab abhi tak choose nahi hui (chooser dikhao) */
  const [lang, setLang] = useState(loadLang);
  const [notifOpen, setNotifOpen] = useState(false);
  const pickLang = v => { lsSet(LANG_KEY, v); setDisplayLang(v); setLang(v); };
  useEffect(() => { rescheduleAlerts(); initAds(); }, []);

  /* Back button: pehle sab se upar wala khula screen/overlay band hota hai,
     sab band hon to hi app band hoti hai */
  useBack('reel', 60, !!reel, () => { setReel(null); stopSpeak(); });
  useBack('notif', 50, notifOpen, () => setNotifOpen(false));
  useBack('more-sub', 20, tab === 'more' && moreView !== 'menu', () => setMoreView('menu'));
  useBack('tab', 10, tab !== 'home', () => setTab('home'));
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      let handle = null;
      let dead = false;
      import('@capacitor/app')
        .then(({ App: CapApp }) => {
          if (dead) return;
          CapApp.addListener('backButton', () => { if (!runBack()) CapApp.exitApp(); })
            .then(h => { handle = h; })
            .catch(() => {});
        })
        .catch(() => {});
      return () => { dead = true; if (handle) handle.remove(); };
    }
    history.pushState({ dpBack: 1 }, '');
    const onPop = () => { if (runBack()) history.pushState({ dpBack: 1 }, ''); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  /* Unity banner sirf Poems (Library) tab par — tab badle ya koi overlay
     (Reel player, Notifications, intro, language chooser) khule to band.
     bannerOn sirf tab true hota hai jab native banner asal mein lag jaye,
     taake web par fazool padding na aaye. */
  const [bannerOn, setBannerOn] = useState(false);
  useEffect(() => {
    const shouldShow = tab === 'library' && !reel && !notifOpen && !intro && lang !== null;
    if (shouldShow) {
      let live = true;
      showBannerAd().then(ok => { if (live) setBannerOn(!!ok); }).catch(() => {});
      return () => { live = false; };
    }
    hideBannerAd();
    setBannerOn(false);
    return undefined;
  }, [tab, reel, notifOpen, intro, lang]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('dailypoem_theme', theme); } catch { /* noop */ }
  }, [theme]);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(null);

  const toast = msg => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2400);
  };

  const [poems, setPoems] = useState(() => { try { return sanitizePoems(JSON.parse(localStorage.getItem('dailypoem_poems_cache'))) || POEMS; } catch { return POEMS; } });
  useEffect(() => {
    let live = true;
    fetch(POEMS_REMOTE_URL, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { const clean = j && sanitizePoems(j.poems); if (live && clean) { setPoems(clean); try { localStorage.setItem('dailypoem_poems_cache', JSON.stringify(clean)); } catch { /* noop */ } } })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  const today = useMemo(() => poemOfTheDay(poems), [poems]);
  const noorToday = useMemo(() => noorOfTheDay(), []);
  const todayScene = SCENES[new Date().getDate() % SCENES.length];

  /* Novels data App level par — Home ke Continue Reading / Featured Novel / search aur
     Novels tab (library) dono ke liye ek hi source. Pehle novels.json try hota hai;
     na mile to legacy novel.json ko sanitizeNovels wrap kar leta hai (transition). */
  const [novels, setNovels] = useState(loadNovelsInitial);
  useEffect(() => {
    let live = true;
    (async () => {
      const get = async url => { try { const r = await fetch(url, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; } };
      const clean = sanitizeNovels(await get(NOVELS_REMOTE_URL)) || sanitizeNovels(await get(LEGACY_NOVEL_REMOTE_URL));
      if (live && clean) { setNovels(clean.novels); lsSet(NOVELS_CACHE_KEY, JSON.stringify(clean)); }
    })();
    return () => { live = false; };
  }, []);
  /* Notification schedulers (module level) ke liye taaza data ka mirror —
     bodies hamesha maujooda poems/novels se banti hain */
  useEffect(() => { setNotifData(poems, novels); }, [poems, novels]);
  const novelsPub = useMemo(
    () => novels.map(nv => ({ nv, published: publishedOf(nv) })),
    [novels],
  );
  const aakhriPub = (novelsPub.find(x => x.nv.id === LEGACY_NOVEL_ID) || novelsPub[0] || { published: [] }).published;
  const totalEpCount = novelsPub.reduce((s, x) => s + x.published.length, 0);


  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* noop */ }
      ta.remove();
    }
    toast('📋 Copied — paste it anywhere');
  };

  useEffect(() => {
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); } catch { /* noop */ }
  }, [favs]);

  const toggleFav = id => setFavs(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  /* Mood ke hisaab se scene (shared sceneForPoem): mohabbat -> gulab, udaasi -> baarish,
     umeed -> chaand, sufi -> mehfil; baqi din ke hisaab se ghoomti hain (random nahi) */
  const openReel = poem => setReel({ poem, scene: sceneForPoem(poem) });

  const setReelAnim = a => {
    setReelAnimState(a);
    try { localStorage.setItem('dailypoem_reel_anim', a); } catch { /* noop */ }
  };

  /* More tab ke andar kisi section ko kholo */
  const goMore = view => { setMoreView(view); setTab('more'); };

  /* Novels tab khol kar seedha kisi novel ki episode ke reader mein jao (saved position khud lag jati hai) */
  const openNovelEpisode = (novelId, n) => { setNovelOpenReq({ novelId, n, ts: Date.now() }); setTab('novel'); };
  /* Novels tab mein seedha kisi novel ki detail kholo (bina episode khole) */
  const openNovelDetail = novelId => { setNovelOpenReq({ novelId, n: null, ts: Date.now() }); setTab('novel'); };

  /* Episode alert notification par tap -> seedha Novel tab */
  useEffect(() => {
    let sub = null;
    let live = true;
    (async () => {
      try {
        const m = await import('@capacitor/local-notifications');
        if (!live) return;
        sub = await m.LocalNotifications.addListener('localNotificationActionPerformed', action => {
          const dest = (action && action.notification && action.notification.extra && action.notification.extra.tab) || 'novel';
          if (dest === 'home') { setTab('home'); } else setTab('novel');
        });
      } catch { /* web/dev par plugin nahi — khamoshi se skip */ }
    })();
    return () => { live = false; if (sub && sub.remove) { try { const r = sub.remove(); if (r && r.catch) r.catch(() => {}); } catch { /* noop */ } } };
  }, []);

  const filtered = useMemo(() => {
    let list = poems;
    if (catFilter !== 'all') list = list.filter(p => p.category === catFilter);
    if (poetFilter) list = list.filter(p => p.poet === poetFilter);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(p => {
        const poet = poetOf(p.poet).name.toLowerCase();
        const text = [...(p.urdu || []), ...(p.roman || []), ...(p.lines || []), p.title || ''].join(' ').toLowerCase();
        return poet.includes(q) || text.includes(q);
      });
    }
    return list;
  }, [catFilter, poetFilter, query, poems]);

  const favPoems = poems.filter(p => favs.has(p.id));

  /* ---------- Home: search + novel sections ka data ---------- */
  const hqRaw = homeQuery.trim();
  const hq = hqRaw.toLowerCase();
  const homePoemHits = hq ? poems.filter(p => {
    const poet = poetOf(p.poet).name.toLowerCase();
    const text = [...(p.urdu || []), ...(p.hi || []), ...(p.english || []), ...(p.lines || []), p.title || ''].join(' ').toLowerCase();
    return poet.includes(hq) || text.includes(hq) || (p.urdu || []).join(' ').includes(hqRaw) || (p.hi || []).join(' ').includes(hqRaw);
  }).slice(0, 6) : [];
  const homeMoodHits = hq ? CATEGORIES.filter(c => c.label.toLowerCase().includes(hq) || c.id.includes(hq) || (c.urdu || '').includes(hqRaw)) : [];
  const homeEpHits = hq ? novelsPub.flatMap(({ nv, published }) => published
    .filter(e => (e.title || '').toLowerCase().includes(hq) || (e.urduTitle || '').includes(hqRaw))
    .map(e => ({ nv, e }))).slice(0, 4) : [];
  const homeNovelHits = hq ? novels.filter(nv => (nv.title || '').toLowerCase().includes(hq) || (nv.urduTitle || '').includes(hqRaw)) : [];
  const homeHasHits = homePoemHits.length > 0 || homeMoodHits.length > 0 || homeEpHits.length > 0 || homeNovelHits.length > 0;

  /* Continue Reading — har novel ki apni pos key + shared helper; jis novel mein
     adhoori reading hai, us ki ek row banti hai */
  const homeContRows = novelsPub
    .map(({ nv, published }) => ({ nv, lastPos: novelLastPos(published, lsJson(novelPosKey(nv.id), {})) }))
    .filter(x => x.lastPos);

  /* Featured Novel = sab se taaza episode wala novel (sab se bari latest publishAt);
     kisi episode par date na ho to novels ki list mein sab se aakhir wala (jo novel sab
     se naya shamil hua) featured rehta hai. */
  const featuredEntry = novelsPub.reduce((best, x) => {
    const latestMs = x.published.length ? epPublishMs(x.published[x.published.length - 1]) : -1;
    return !best || latestMs >= best.latestMs ? { ...x, latestMs } : best;
  }, null);
  const featuredNv = featuredEntry ? featuredEntry.nv : null;
  const featuredPub = featuredEntry ? featuredEntry.published : [];
  const featuredLatest = featuredPub[featuredPub.length - 1] || null;
  const featuredLastPos = featuredNv ? novelLastPos(featuredPub, lsJson(novelPosKey(featuredNv.id), {})) : null;
  /* "New Episode" badge sirf tab jab latest episode asal mein pichle 48 ghante mein publish hua ho
     (publishAt maujood ho tab hi pata chalta hai; warna koi badge nahi — andaza nahi lagate) */
  const latestAgeMs = featuredLatest && featuredLatest.publishAt ? Date.now() - epPublishMs(featuredLatest) : null;
  const latestIsNew = latestAgeMs != null && latestAgeMs >= 0 && latestAgeMs < 48 * 3600 * 1000;

  const ownPoem = () => {
    const lines = ownText.split('\n').map(s => s.trim()).filter(Boolean);
    if (lines.length < 1) return null;
    const isUrdu = /[\u0600-\u06FF]/.test(ownText);
    return {
      id: 'own', lang: isUrdu ? 'ur' : 'en', poet: 'dailypoem', category: 'mohabbat',
      customPoet: ownName.trim() || 'Anonymous Poet',
      ...(isUrdu ? { urdu: lines, roman: [] } : { lines }),
    };
  };

  const startOwnReel = () => { const p = ownPoem(); if (p) setReel({ poem: p, scene: ownScene }); };

  return (
    <div className={'app' + (bannerOn ? ' banner-on' : '')}>
      {intro && <IntroSplash onDone={() => setIntro(false)} />}
      {!intro && lang === null && <LangChooser onPick={pickLang} />}
      {notifOpen && (
        <NotifPanel toast={toast} onClose={() => setNotifOpen(false)}
          nextEpText={(() => {
            let nxt = null;
            for (const nv of novels) {
              for (const e of nv.episodes) {
                const ms = epPublishMs(e);
                if (ms > Date.now() && (!nxt || ms < nxt.ms)) nxt = { nv, e, ms };
              }
            }
            if (nxt) return `🕗 ${nxt.nv.title} — Episode ${nxt.e.n} arrives ${fmtPkDate(nxt.ms)} — right here in the app.`;
            return featuredLatest ? `📖 ${featuredNv.title} — Episode ${featuredLatest.n} is the latest, live now. New episodes arrive daily at 8:00 PM.` : 'New episodes arrive daily at 8:00 PM.';
          })()} />
      )}
      <header className="topbar">
        <div className="logo">
          <div className="logo-mark">🌙</div>
          <div>
            <div className="logo-name">Daily<b>Poem</b></div>
            <div className="logo-sub">Shayari · Poetry · Reels</div>
          </div>
        </div>
        <span style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
          <span className="tag">{poems.length} poems</span>
          <button className="btn top-ic" onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))} aria-label="Toggle light or dark theme" title="Theme">{theme === 'dark' ? '☀️' : '🌙'}</button>
          <button className="btn top-ic" onClick={() => setNotifOpen(true)} aria-label="Notifications" title="Notifications">🔔</button>
        </span>
      </header>

      <div className="main">
        {tab === 'home' && (
          <>
            <HomeSlider
              today={today} todayScene={todayScene} poems={poems} lang={lang || 'ur'}
              novelCount={aakhriPub.length}
              isFav={favs.has(today.id)} onToggleFav={() => toggleFav(today.id)}
              onOpenReel={() => setReel({ poem: today, scene: todayScene })}
              onShare={() => sharePoem(today, todayScene, toast)}
              onGo={setTab} onOpenPoem={(p, sc) => setReel({ poem: p, scene: sc })}
            />

            <div className="search">
              <span>🔎</span>
              <input value={homeQuery} onChange={e => setHomeQuery(e.target.value)} placeholder="Search poems, poets, moods, episodes…" />
              {hqRaw && <button className="icon-btn" onClick={() => setHomeQuery('')} aria-label="Clear search">✕</button>}
            </div>
            {hqRaw && (
              <div className="sr-panel">
                {!homeHasHits && <div className="sr-empty">No poems found for &ldquo;{hqRaw}&rdquo; — try a poet name or mood.</div>}
                {homePoemHits.length > 0 && (
                  <>
                    <div className="sr-label">Poems</div>
                    {homePoemHits.map(p => {
                      const ssec = secondaryOf(p, lang || 'ur');
                      return (
                        <button key={p.id} className="sr-row" onClick={() => { setHomeQuery(''); openReel(p); }}>
                          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                            {p.lang === 'ur'
                              ? <span className="sr-urdu" dir="rtl" style={{ textAlign: 'right' }}>{p.urdu[0]}</span>
                              : <span className="sr-main">{p.title || p.lines[0]}</span>}
                            {ssec && <span className={'sr-sec' + (ssec.kind === 'hindi' ? ' hindi' : '')}>{ssec.lines[0]}</span>}
                          </span>
                          <span className="sr-sub">{poetOf(p.poet).name} · Poem</span>
                        </button>
                      );
                    })}
                  </>
                )}
                {homeMoodHits.length > 0 && (
                  <>
                    <div className="sr-label">Moods</div>
                    {homeMoodHits.map(c => (
                      <button key={c.id} className="sr-row" onClick={() => { setHomeQuery(''); setCatFilter(c.id); setPoetFilter(null); setTab('library'); }}>
                        <span className="sr-main">{c.icon} {c.label}</span>
                        <span className="sr-sub">Mood</span>
                      </button>
                    ))}
                  </>
                )}
                {(homeNovelHits.length > 0 || homeEpHits.length > 0) && (
                  <>
                    <div className="sr-label">Novels</div>
                    {homeNovelHits.map(nv => {
                      const pub = (novelsPub.find(x => x.nv.id === nv.id) || {}).published || [];
                      return (
                        <button key={nv.id} className="sr-row" onClick={() => { setHomeQuery(''); openNovelDetail(nv.id); }}>
                          <span className="sr-main">📖 {nv.title}</span>
                          <span className="sr-sub">Novel · {pub.length} episodes</span>
                        </button>
                      );
                    })}
                    {homeEpHits.map(({ nv, e }) => (
                      <button key={nv.id + '-' + e.n} className="sr-row" onClick={() => { setHomeQuery(''); openNovelEpisode(nv.id, e.n); }}>
                        <span className="sr-main">Episode {e.n} — {e.title}</span>
                        <span className="sr-sub">{nv.title} · Episode</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}

            <div className="section-title"><h2>Browse by Mood</h2><button className="link-btn" onClick={() => { setCatFilter('all'); setPoetFilter(null); setTab('library'); }}>View All →</button></div>
            <div className="cat-grid">
              {CATEGORIES.map(c => {
                const art = CAT_ART[c.id] || {};
                return (
                  <button key={c.id} className={'cat-card' + (art.img ? ' has-art' : ' cat-grad')} onClick={() => { setCatFilter(c.id); setPoetFilter(null); setTab('library'); }}>
                    {art.img && <img className="cat-bg" src={art.img} alt="" loading="lazy" />}
                    {art.img && <div className="cat-shade" style={{ background: 'linear-gradient(155deg, ' + art.tint + ', rgba(10,8,7,.86) 82%)' }} />}
                    <span className="urdu-sm">{c.urdu}</span>
                    <span className="ic">{c.icon}</span>
                    <h3>{c.label}</h3>
                    <p>{poems.filter(p => p.category === c.id).length} poems</p>
                  </button>
                );
              })}
            </div>

            {homeContRows.length > 0 ? (
              <>
                <div className="section-title"><h2>Continue Reading</h2><small>{homeContRows.length === 1 ? homeContRows[0].nv.title : 'Your novels'}</small></div>
                {homeContRows.map(({ nv, lastPos }, i) => (
                  <div key={nv.id} className="cont-card" style={{ marginTop: i === 0 ? 0 : 10 }} onClick={() => openNovelEpisode(nv.id, lastPos.ep.n)}>
                    <div style={{ fontSize: 22 }}>📖</div>
                    <div style={{ flex: 1 }}>
                      <b style={{ fontSize: 14.5 }}>Episode {lastPos.ep.n} — {lastPos.ep.title}</b>
                      <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{nv.title} · {Math.round(lastPos.pct * 100)}% read</div>
                      <div className="cont-bar"><span style={{ width: (lastPos.pct * 100) + '%' }} /></div>
                    </div>
                    <span style={{ color: 'var(--gold)', fontSize: 20 }}>›</span>
                  </div>
                ))}
              </>
            ) : featuredPub.length > 0 && (
              <div className="cont-card" onClick={() => openNovelEpisode(featuredNv.id, featuredPub[0].n)}>
                <div style={{ fontSize: 22 }}>📖</div>
                <div style={{ flex: 1 }}>
                  <b style={{ fontSize: 14.5 }}>Start {featuredNv.title}</b>
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>Episode 1 is ready — a new episode arrives daily at 8:00 PM.</div>
                </div>
                <span style={{ color: 'var(--gold)', fontSize: 20 }}>›</span>
              </div>
            )}

            {featuredNv && (
              <>
                <div className="section-title"><h2>Featured Novel</h2><small>Original</small></div>
                <div className="ncover ncover-tap" onClick={() => (featuredLastPos ? openNovelEpisode(featuredNv.id, featuredLastPos.ep.n) : openNovelDetail(featuredNv.id))}>
                  {latestIsNew && <span className="feat-badge">✦ New Episode</span>}
                  {featuredNv.cover && <img className="ncover-img" src={featuredNv.cover} alt={featuredNv.title + ' cover'} />}
                  <div className="ncover-urdu" dir="rtl">{featuredNv.urduTitle}</div>
                  <div className="ncover-title">{featuredNv.title}</div>
                  <span className="tag">{featuredNv.genre || 'Drama'}</span>
                  <p className="ncover-syn">{featuredNv.synopsis}</p>
                  <div className="ncover-meta">Episodes {featuredPub.length} of {featuredNv.plannedEpisodes || featuredPub.length} · {featuredNv.status || 'Ongoing'}</div>
                  <span className="slide-chip">{featuredLastPos ? 'Continue Reading →' : 'Read Now →'}</span>
                </div>
              </>
            )}

            <div className="section-title"><h2>Daily Noor</h2><small>Today</small></div>
            <div className="pcard" style={{ marginTop: 0 }}>
              <span className="tag">🤲 Dua of the Day · {noorToday.dua.source}</span>
              <div className="arabic" style={{ marginTop: 10 }}>{noorToday.dua.arabic}</div>
              <div className="en-lines" style={{ fontSize: 15.5, marginTop: 6 }}>{noorToday.dua.english}</div>
              <div style={{ borderTop: '1px solid var(--line)', marginTop: 14, paddingTop: 12 }}>
                <span className="tag">📜 Hadith of the Day · {noorToday.hadees.source}</span>
                <div className="en-lines" style={{ fontSize: 15.5, marginTop: 8 }}>{noorToday.hadees.english}</div>
              </div>
              <button className="btn btn-gold" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} onClick={() => goMore('noor')}>Open Noor →</button>
            </div>

            <div className="section-title"><h2>Recently Added</h2><button className="link-btn" onClick={() => { setCatFilter('all'); setPoetFilter(null); setTab('library'); }}>View All →</button></div>
            <div className="hstrip">
              {[...poems].slice(-8).reverse().map(p => {
                const cat = CATEGORIES.find(c => c.id === p.category);
                const rsec = secondaryOf(p, lang || 'ur');
                return (
                  <button key={p.id} className="recent-card" onClick={() => openReel(p)}>
                    {p.lang === 'ur'
                      ? <span className="recent-urdu" dir="rtl">{p.urdu[0]}</span>
                      : <span className="recent-en">{p.title || p.lines[0]}</span>}
                    {rsec && <span className={'recent-sec' + (rsec.kind === 'hindi' ? ' hindi' : '')}>{rsec.lines[0]}</span>}
                    <span className="recent-meta">{poetOf(p.poet).name}</span>
                    {cat && <span className="tag" style={{ alignSelf: 'flex-start' }}>{cat.icon} {cat.label}</span>}
                  </button>
                );
              })}
            </div>

            <div className="create-hero">
              <h3>✍️ Create Your Own</h3>
              <p>Write your own poetry and turn it into a beautiful image card or a reel — with your name on it.</p>
              <button className="btn btn-gold" style={{ flex: '0 1 auto', marginTop: 12 }} onClick={() => goMore('create')}>Open Studio →</button>
            </div>

            <button className="create-hero bio-shortcut" onClick={() => goMore('bio')}>
              <span style={{ fontSize: 22 }}>✨</span>
              <span style={{ flex: 1 }}>
                <span className="bio-shortcut-title">Bio Studio</span>
                <span className="bio-shortcut-desc">Bio lines & fancy text for your profiles</span>
              </span>
              <span className="more-chev">›</span>
            </button>

            <div className="section-title"><h2>Poets</h2><small>The masters</small></div>
            <div className="poet-row">
              {POETS.map(p => (
                <button key={p.id} className="poet" onClick={() => { setPoetFilter(p.id); setCatFilter('all'); setTab('library'); }}>
                  <span className="face">{p.urdu}</span>
                  <h4>{p.name}</h4>
                  <p>{p.years}</p>
                </button>
              ))}
            </div>

          </>
        )}

        {tab === 'library' && (
          <>
            <div className="search"><span>🔎</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search poems, poets or words…" /></div>
            <div className="chips" style={{ marginTop: 14 }}>
              <button className={`chip ${catFilter === 'all' && !poetFilter ? 'on' : ''}`} onClick={() => { setCatFilter('all'); setPoetFilter(null); }}>All</button>
              {CATEGORIES.map(c => (
                <button key={c.id} className={`chip ${catFilter === c.id ? 'on' : ''}`} onClick={() => { setCatFilter(c.id); setPoetFilter(null); }}>{c.icon} {c.label}</button>
              ))}
            </div>
            {poetFilter && (
              <div style={{ marginTop: 10 }}>
                <span className="tag">Poet: {poetOf(poetFilter).name}</span>{' '}
                <button className="btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setPoetFilter(null)}>✕ Clear</button>
              </div>
            )}
            {filtered.length === 0 && (
              <div className="empty"><span className="big">🌙</span>Nothing found for that search.<br />Try a poet's name — or browse the whole library.
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
                  <button className="btn btn-gold" style={{ flex: '0 1 auto' }} onClick={() => { setQuery(''); setCatFilter('all'); setPoetFilter(null); }}>Browse all poems</button>
                </div>
              </div>
            )}
            {filtered.map(p => (
              <PoemCard key={p.id} poem={p} isFav={favs.has(p.id)} onFav={toggleFav} onReel={openReel} toast={toast} lang={lang || 'ur'} />
            ))}
          </>
        )}

        {tab === 'more' && moreView === 'menu' && <MoreMenu onOpen={setMoreView} />}

        {tab === 'more' && moreView === 'settings' && (
          <>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => setMoreView('menu')}>← More</button></div>
            <SettingsScreen theme={theme} onToggleTheme={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
              reelAnim={reelAnim} onReelAnim={setReelAnim} toast={toast}
              poemsCount={poems.length} novelCount={totalEpCount}
              lang={lang || 'ur'} onLang={pickLang} />
          </>
        )}

        {tab === 'more' && moreView === 'create' && (
          <>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => setMoreView('menu')}>← More</button></div>
            <div className="create-hero">
              <h3>✍️ Your Poetry, Your Reel</h3>
              <p>Type your own poem below — one line per line, in Urdu or English. Choose a scene, and your reel is ready with your name on it.</p>
            </div>
            <div className="form-card">
              <label>Your Poem</label>
              <textarea rows={6} value={ownText} onChange={e => setOwnText(e.target.value)}
                placeholder={'Write your poem here, one line per line…'} />
              <label>Your Name (shown as the poet)</label>
              <input type="text" value={ownName} onChange={e => setOwnName(e.target.value)} placeholder="e.g. Ahmed Raza" />
              <label>Reel Scene</label>
              <ScenePicker
                selectedId={ownScene.id}
                onPick={(s) => setOwnScene(s)}
                listClassName="scene-row"
                renderItem={(s, isOn, pick) => (
                  <button key={s.id} className={`scene-pick ${isOn ? 'on' : ''}`} onClick={() => pick(s)}>
                    <img src={s.img} alt={s.label} /><span>{s.label}</span>
                  </button>
                )}
              />
              <label>Line Animation</label>
              <div className="chips">
                {REEL_ANIMS.map(a => (
                  <button key={a.id} className={`chip ${reelAnim === a.id ? 'on' : ''}`} onClick={() => setReelAnim(a.id)}>{a.label}</button>
                ))}
              </div>
              <button className="btn btn-gold" style={{ width: '100%', justifyContent: 'center', marginTop: 18, padding: '13px 16px' }}
                onClick={startOwnReel} disabled={!ownText.trim()}>
                🎬 Play My Reel
              </button>
              <button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: 9 }}
                disabled={!ownText.trim()}
                onClick={() => { const p = ownPoem(); if (p) sharePoem(p, ownScene, toast); }}>
                📤 Create Share Card
              </button>
            </div>
          </>
        )}

        {tab === 'more' && moreView === 'create' && (<Suspense fallback={null}><PhotoCardMaker poems={poems} toast={toast} /></Suspense>)}

      {tab === 'novel' && <NovelScreen toast={toast} novels={novels} openRequest={novelOpenReq} onConsumeOpenRequest={() => setNovelOpenReq(null)} />}

        {tab === 'more' && moreView === 'bio' && (
          <>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => setMoreView('menu')}>← More</button></div>
            <BioStudio toast={toast} />
          </>
        )}

        {tab === 'more' && moreView === 'noor' && (
          <>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => setMoreView('menu')}>← More</button></div>
            <div className="create-hero">
              <h3>☪️ Noor — Daily Light</h3>
              <p>Authentic duas and ahadees for every day — each one shown with its source, so you can trust and verify what you read.</p>
            </div>

            <div className="pcard">
              <span className="tag">Dua of the Day · {noorToday.dua.source}</span>
              <div className="arabic" style={{ marginTop: 10 }}>{noorToday.dua.arabic}</div>
              <div className="roman">{noorToday.dua.roman}</div>
              <div className="en-lines" style={{ fontSize: 16.5, marginTop: 6 }}>{noorToday.dua.english}</div>
            </div>
            <div className="pcard">
              <span className="tag">Hadees of the Day · {noorToday.hadees.source}</span>
              <div className="arabic" style={{ marginTop: 10 }}>{noorToday.hadees.arabic}</div>
              <div className="en-lines" style={{ fontSize: 16.5, marginTop: 6 }}>{noorToday.hadees.english}</div>
            </div>

            <div className="chips" style={{ marginTop: 18 }}>
              <button className={`chip ${noorTab === 'dua' ? 'on' : ''}`} onClick={() => setNoorTab('dua')}>🤲 Duas ({DUAS.length})</button>
              <button className={`chip ${noorTab === 'hadees' ? 'on' : ''}`} onClick={() => setNoorTab('hadees')}>📜 Ahadees ({HADEES.length})</button>
            </div>

            {noorTab === 'dua' && DUAS.map(d => (
              <div className="pcard" key={d.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b style={{ fontSize: 14.5 }}>{d.title}</b><span className="tag">{d.when}</span>
                </div>
                <div className="arabic" style={{ marginTop: 8 }}>{d.arabic}</div>
                <div className="roman">{d.roman}</div>
                <div className="en-lines" style={{ fontSize: 16, marginTop: 6 }}>{d.english}</div>
                <footer>
                  <span className="tag">{d.source}</span>
                  <button className="icon-btn" title="Copy" onClick={() => copyText(`${d.arabic}\n${d.english}\n(${d.source}) — via DailyPoem Noor`)}>📋</button>
                </footer>
              </div>
            ))}

            {noorTab === 'hadees' && HADEES.map(h => (
              <div className="pcard" key={h.id}>
                <div className="arabic">{h.arabic}</div>
                <div className="en-lines" style={{ fontSize: 16, marginTop: 6 }}>{h.english}</div>
                <footer>
                  <span className="tag">{h.source}</span>
                  <button className="icon-btn" title="Copy" onClick={() => copyText(`${h.arabic}\n${h.english}\n(${h.source}) — via DailyPoem Noor`)}>📋</button>
                </footer>
              </div>
            ))}

            <div className="empty" style={{ padding: '26px 24px' }}>Quran reading with recitation is coming in the next phase of Noor, in shaa Allah.</div>
          </>
        )}

        {tab === 'more' && moreView === 'saved' && (
          <>
            <div style={{ marginTop: 14 }}><button className="btn" onClick={() => setMoreView('menu')}>← More</button></div>
            <div className="section-title"><h2>Saved</h2><small>{favPoems.length} poems</small></div>
            {(() => {
              const fn = novels.filter(nv => lsGet(novelFavKey(nv.id), '') === '1');
              if (!fn.length) return null;
              return (<>
                <div className="section-title" style={{ marginTop: 18 }}><h2>Favourite Novels</h2><small>{fn.length} {fn.length === 1 ? 'novel' : 'novels'}</small></div>
                {fn.map(nv => (
                  <div key={nv.id} className="cont-card" style={{ marginTop: 10 }} onClick={() => openNovelDetail(nv.id)}>
                    {(nv.banner || nv.cover) && <img src={nv.banner || nv.cover} alt="" style={{ width: 76, height: 43, objectFit: 'cover', borderRadius: 8, flex: 'none' }} />}
                    <div style={{ flex: 1 }}>
                      <b style={{ fontSize: 14.5 }}>{nv.title}</b>
                      <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{nv.urduTitle} · {publishedOf(nv).length} episodes</div>
                    </div>
                    <span style={{ fontSize: 18 }}>❤️</span>
                  </div>
                ))}
              </>);
            })()}
            {favPoems.length === 0 && (
              <div className="empty"><span className="big">🤍</span>Nothing saved yet.<br />Tap the heart on any poem and it will be saved here.
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
                  <button className="btn btn-gold" style={{ flex: '0 1 auto' }} onClick={() => setTab('library')}>Browse the Library</button>
                </div>
              </div>
            )}
            {favPoems.map(p => (
              <PoemCard key={p.id} poem={p} isFav onFav={toggleFav} onReel={openReel} toast={toast} lang={lang || 'ur'} />
            ))}
          </>
        )}
      </div>

      <nav className="nav">
        <button className={tab === 'home' ? 'on' : ''} onClick={() => setTab('home')}><span className="ni">🏠</span>Home</button>
        <button className={tab === 'library' ? 'on' : ''} onClick={() => setTab('library')}><span className="ni">📚</span>Library</button>
        <button className={tab === 'novel' ? 'on' : ''} onClick={() => setTab('novel')}><span className="ni">📖</span>Novels</button>
        <button className={tab === 'more' && moreView === 'saved' ? 'on' : ''} onClick={() => goMore('saved')}><span className="ni">❤️</span>Saved</button>
        <button className={tab === 'more' ? 'on' : ''} onClick={() => { if (tab === 'more') setMoreView('menu'); else setTab('more'); }}><span className="ni">☰</span>More</button>
      </nav>

      {toastMsg && <div className="toast">{toastMsg}</div>}
      {reel && (<Suspense fallback={null}><ReelPlayer poem={reel.poem} scene={reel.scene} onClose={() => { setReel(null); stopSpeak(); }} toast={toast} anim={reelAnim} onAnimChange={setReelAnim} lang={lang || 'ur'} /></Suspense>)}
    </div>
  );
}
