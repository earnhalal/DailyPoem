/* Notification content ki contract test — App.jsx se asal builder functions
   (poemForDate / poemAlertBody / buildPoemAlerts / epAlertBody /
   buildEpAlerts) nikaal kar chalayi jati hain (baqi tests ke andaaz mein).
   Maqsad: daily poem notification ki body mein US din ke poem ki pehli line
   + shayar ka naam ho (generic 'waiting' wali body nahi), aur episode
   notification ki body mein us episode ka title ho jo us din publish ho
   raha hai. */
import fs from 'node:fs';
import { POEMS, poemOfTheDay } from '../src/data/poems.js';

const src = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name);
  if (i < 0) throw new Error('not found: ' + name);
  let depth = 0, j = src.indexOf('{', i);
  do { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; } while (depth > 0);
  return src.slice(i, j);
}
function grabConst(name) {
  const m = src.match(new RegExp('const ' + name + ' = [^;]+;'));
  if (!m) throw new Error('const not found: ' + name);
  return m[0];
}
const code = `
${grabConst('POEM_ALERT_ID')}
${grabConst('POEM_ALERT_DAYS')}
${grabConst('EP_ALERT_DAYS')}
${grabConst('EP_ALERT_BASE_ID')}
${grab('epPublishMs')}
${grab('poemForDate')}
${grab('poemAlertBody')}
${grab('buildPoemAlerts')}
${grab('epAlertBody')}
${grab('buildEpAlerts')}
return { poemForDate, poemAlertBody, buildPoemAlerts, epAlertBody, buildEpAlerts };`;
const poetOf = id => ({ name: { ghalib: 'Mirza Ghalib' }[id] || 'Unknown Poet' });
const { poemForDate, poemAlertBody, buildPoemAlerts, epAlertBody, buildEpAlerts } = new Function('poetOf', code)(poetOf);

/* ---------- poemForDate: asal poemOfTheDay se mutabiqat ---------- */
if (poemForDate(POEMS, new Date()) !== poemOfTheDay(POEMS)) throw new Error('poemForDate must match poemOfTheDay for today');
if (poemForDate([], new Date()) !== null) throw new Error('empty list must give null');
if (poemForDate(POEMS, null) !== null) throw new Error('missing date must give null');

/* ---------- poemAlertBody ---------- */
const urPoem = { lang: 'ur', urdu: ['پہلی لائن', 'دوسری لائن'], poet: 'ghalib' };
if (poemAlertBody(urPoem) !== 'پہلی لائن — Mirza Ghalib') throw new Error('ur body must be first line + poet: ' + poemAlertBody(urPoem));
const enPoem = { lang: 'en', lines: ['First line here'], customPoet: 'Own Words' };
if (poemAlertBody(enPoem) !== 'First line here — Own Words') throw new Error('en body must be first line + customPoet');
if (poemAlertBody(null) !== '') throw new Error('null poem must give empty body');
if (poemAlertBody({ lang: 'ur', urdu: [] }) !== '') throw new Error('poem without lines must give empty body');

/* ---------- buildPoemAlerts ---------- */
const list = [urPoem, enPoem, { lang: 'ur', urdu: ['تیسری نظم'], poet: 'ghalib' }];
const morning = new Date(2026, 0, 5, 8, 0, 0).getTime(); // subah 8:00 — aaj ki 9 AM baqi hai
let alerts = buildPoemAlerts(morning, list);
if (alerts.length !== 7) throw new Error('morning must schedule 7 days, got ' + alerts.length);
const first = alerts[0];
const firstAt = new Date(first.at);
if (firstAt.getDate() !== 5 || firstAt.getHours() !== 9 || firstAt.getMinutes() !== 0) throw new Error('first alert must be today 9:00 AM');
if (first.body !== poemAlertBody(poemForDate(list, firstAt))) throw new Error('first body must be that day poem first line');
if (first.body.includes('waiting')) throw new Error('generic waiting body must not appear');
if (new Set(alerts.map(a => a.id)).size !== alerts.length) throw new Error('poem alert ids must be unique');
if (!alerts.every(a => a.title === 'DailyPoem' && a.extra.tab === 'home')) throw new Error('poem alert title/extra changed');

const late = new Date(2026, 0, 5, 10, 30, 0).getTime(); // 9 AM guzar chuki
alerts = buildPoemAlerts(late, list);
if (alerts.length !== 6) throw new Error('after 9 AM must schedule 6 days, got ' + alerts.length);
if (new Date(alerts[0].at).getDate() !== 6) throw new Error('after 9 AM first alert must be tomorrow');

/* ---------- epAlertBody / buildEpAlerts ---------- */
const nv = { title: 'Junoon', episodes: [] };
if (epAlertBody(nv, { n: 3, title: 'Ruk Jao, Arham' }) !== '\u201CRuk Jao, Arham\u201D — Junoon · Episode 3') {
  throw new Error('ep body must carry episode title: ' + epAlertBody(nv, { n: 3, title: 'Ruk Jao, Arham' }));
}
if (epAlertBody(null, { n: 1, title: 'X' }) !== '') throw new Error('missing novel must give empty body');

const now = new Date(2026, 0, 5, 10, 0, 0).getTime();
const tomorrow3pm = new Date(2026, 0, 6, 15, 0, 0);
const novels = [{
  title: 'Junoon',
  episodes: [
    { n: 1, title: 'Purana Episode', publishAt: new Date(2026, 0, 1, 20, 0, 0).toISOString() }, // kab ka live
    { n: 2, title: 'Kal Wala Episode', publishAt: tomorrow3pm.toISOString() }, // kal 8 PM se pehle live hoga
    { n: 3, title: 'Bina Date Wala' }, // publishAt nahi — hamesha live, kabhi "naya" nahi
  ],
}];
const epAlerts = buildEpAlerts(now, novels);
if (epAlerts.length !== 1) throw new Error('must schedule exactly 1 ep alert, got ' + epAlerts.length);
if (!epAlerts[0].body.includes('Kal Wala Episode')) throw new Error('ep alert body must carry the episode title');
const epAt = new Date(epAlerts[0].at);
if (epAt.getDate() !== 6 || epAt.getHours() !== 20) throw new Error('ep alert must fire on release day at 8:00 PM');
if (epAlerts[0].title !== 'DailyPoem — New Episode' || epAlerts[0].extra.tab !== 'novel') throw new Error('ep alert title/extra changed');
if (buildEpAlerts(now, []).length !== 0) throw new Error('no novels must give no ep alerts');
if (buildEpAlerts(now, [{ title: 'X', episodes: [{ n: 1, title: 'Live', publishAt: new Date(2025, 0, 1).toISOString() }] }]).length !== 0) {
  throw new Error('old episodes must not trigger ep alerts');
}

console.log('NOTIF CONTENT: ALL OK');
