/* Back-button navigation stack ki contract test — App.jsx se asal functions
   nikaal kar chalayi jati hai (novel-init test ke andaaz mein).
   Maqsad: sab se zyada priority wala handler pehle chale, unregister ke baad
   agla handler chale, aur khali stack par runBack() false de (app band wala rasta). */
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name);
  if (i < 0) throw new Error('not found: ' + name);
  let depth = 0, j = src.indexOf('{', i);
  do { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; } while (depth > 0);
  return src.slice(i, j);
}
const decl = src.indexOf('const backHandlers');
if (decl < 0) throw new Error('backHandlers not found');
const code = `
${src.slice(decl, src.indexOf(';', decl) + 1)}
${grab('registerBack')}
${grab('unregisterBack')}
${grab('runBack')}
return { registerBack, unregisterBack, runBack };`;
const { registerBack, unregisterBack, runBack } = new Function(code)();

if (runBack() !== false) throw new Error('empty stack must return false');

const order = [];
registerBack('tab', 10, () => order.push('tab'));
registerBack('novel-detail', 30, () => order.push('novel-detail'));
registerBack('novel-reader', 40, () => order.push('novel-reader'));
registerBack('reel', 60, () => order.push('reel'));

if (runBack() !== true || order.join(',') !== 'reel') throw new Error('topmost (reel) must run first: ' + order);
unregisterBack('reel');
if (runBack() !== true || order.join(',') !== 'reel,novel-reader') throw new Error('reader must run next: ' + order);
unregisterBack('novel-reader');
if (runBack() !== true || order.join(',') !== 'reel,novel-reader,novel-detail') throw new Error('detail must run next: ' + order);
unregisterBack('novel-detail');
unregisterBack('tab');
if (runBack() !== false) throw new Error('drained stack must return false');

/* Dobara register karne par purana handler replace ho jana chahiye */
let hits = 0;
registerBack('x', 5, () => { hits += 1; });
registerBack('x', 5, () => { hits += 10; });
runBack();
if (hits !== 10) throw new Error('re-register must replace, hits=' + hits);

console.log('BACK NAV: ALL OK');
