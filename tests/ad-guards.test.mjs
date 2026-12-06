/* Interstitial guardrails ki contract test — ads.js se asal interstitialAllowed
   function aur us ke constants nikaal kar chalayi jati hai (novel-init /
   back-nav tests ke andaaz mein).
   Maqsad: nayi install ke pehle 48 ghante koi interstitial nahi, do
   interstitials ke darmiyan kam az kam 3 minute, aur Back press ke
   2 second ke andar kabhi nahi. */
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/ads.js', import.meta.url), 'utf8');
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
${grabConst('INTERSTITIAL_MIN_GAP_MS')}
${grabConst('INTERSTITIAL_MIN_AGE_MS')}
${grabConst('INTERSTITIAL_BACK_BLOCK_MS')}
${grab('interstitialAllowed')}
return interstitialAllowed;`;
const allowed = new Function(code)();

const MIN = 60 * 1000, HOUR = 60 * MIN;
const now = 1000000000000;
const old = now - 72 * HOUR; // 3 din purani install — 48h wala guard khatam

if (allowed(now, now, 0, 0) !== false) throw new Error('fresh install (0h) must block');
if (allowed(now, now - 47 * HOUR, 0, 0) !== false) throw new Error('47h old install must block');
if (allowed(now, now - 49 * HOUR, 0, 0) !== true) throw new Error('49h old install must allow');
if (allowed(now, old, now - 2 * MIN, 0) !== false) throw new Error('interstitial 2 min ago must block');
if (allowed(now, old, now - 4 * MIN, 0) !== true) throw new Error('interstitial 4 min ago must allow');
if (allowed(now, old, 0, now - 1000) !== false) throw new Error('back press 1s ago must block');
if (allowed(now, old, 0, now - 3000) !== true) throw new Error('back press 3s ago must allow');
if (allowed(now, old, 0, 0) !== true) throw new Error('old install, nothing recent must allow');
if (allowed(now, 0, 0, 0) !== true) throw new Error('unset timestamps must not block by themselves');

console.log('AD GUARDS: ALL OK');
