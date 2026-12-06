/* Content-sync hardening ki contract test — App.jsx se asal sanitizePoems /
   sanitizeNovels functions nikaal kar chalayi jati hain (novel-init test ke
   andaaz mein).
   Maqsad: GitHub se download hua data cache ko SIRF tab badle jab wo valid
   ho — array/object shape theek, har item par id, duplicate ids nahi,
   khali nahi. Invalid/empty data par function null deta hai aur caller
   purana (last-good) cache hi rakhta hai. */
import fs from 'node:fs';
import { NOVEL_FALLBACK as LEGACY_NOVEL_FALLBACK } from '../src/data/novel.js';

const src = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name);
  if (i < 0) throw new Error('not found: ' + name);
  let depth = 0, j = src.indexOf('{', i);
  do { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; } while (depth > 0);
  return src.slice(i, j);
}
const code = `
const LEGACY_NOVEL_ID = 'aakhri-sajda';
${grab('sanitizePoems')}
${grab('sanitizeNovelEntry')}
${grab('sanitizeNovels')}
return { sanitizePoems, sanitizeNovels };`;
const { sanitizePoems, sanitizeNovels } = new Function('LEGACY_NOVEL_FALLBACK', code)(LEGACY_NOVEL_FALLBACK);

/* ---------- Poems ---------- */
const urPoem = { id: 'p1', lang: 'ur', urdu: ['ایک مصرع'] };
const enPoem = { id: 'p2', lang: 'en', lines: ['one line'] };

let out = sanitizePoems([urPoem, enPoem]);
if (!Array.isArray(out) || out.length !== 2) throw new Error('valid poems must pass');
if (sanitizePoems([]) !== null) throw new Error('empty array must be null (cache protected)');
if (sanitizePoems(null) !== null) throw new Error('null must be null');
if (sanitizePoems('garbage') !== null) throw new Error('non-array must be null');
if (sanitizePoems({ poems: [urPoem] }) !== null) throw new Error('bare object must be null');

out = sanitizePoems([{ lang: 'ur', urdu: ['x'] }, { id: 'p3', lang: 'ur' }, urPoem]);
if (!out || out.length !== 1 || out[0].id !== 'p1') throw new Error('items without id / urdu lines must drop: ' + JSON.stringify(out));

out = sanitizePoems([urPoem, { ...urPoem }, enPoem]);
if (!out || out.length !== 2) throw new Error('duplicate poem ids must dedupe, first wins');

/* ---------- Novels ---------- */
const ep = { n: 1, body: ['ایک سطر'] };
const novel = { id: 'n1', title: 'Test', episodes: [ep] };

out = sanitizeNovels({ novels: [novel] });
if (!out || out.novels.length !== 1 || out.novels[0].id !== 'n1') throw new Error('valid novels must pass');
if (sanitizeNovels({ novels: [] }) !== null) throw new Error('empty novels must be null (cache protected)');
if (sanitizeNovels(null) !== null) throw new Error('null must be null');
if (sanitizeNovels({ garbage: true }) !== null) throw new Error('garbage shape must be null');
if (sanitizeNovels({ novels: [{ id: 'n2', title: 'Empty', episodes: [] }] }) !== null) {
  throw new Error('novel with no valid episodes must drop');
}
out = sanitizeNovels({ novels: [novel, { ...novel }] });
if (!out || out.novels.length !== 1) throw new Error('duplicate novel ids must dedupe, first wins');

out = sanitizeNovels({ novel: { title: 'Legacy' }, episodes: [ep] });
if (!out || out.novels.length !== 1 || out.novels[0].id !== 'aakhri-sajda') {
  throw new Error('legacy shape must wrap as aakhri-sajda');
}

console.log('CONTENT SYNC: ALL OK');
