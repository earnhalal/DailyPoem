/* Unity Ads — DailyPoem ki halki ads policy:
   - Banner: sirf Poems (Library) tab par.
   - Interstitial: har 3rd "milestone" (novel episode mukammal ya Photo Studio
     PNG export) par. Guardrails (showInterstitialAd mein lazmi check):
     pehle 48 ghante (nayi install) koi interstitial nahi, do interstitials
     ke darmiyan kam az kam 3 minute, aur Back press ke 2 second ke andar
     kabhi nahi. Export/share kabhi ad par nahi rukta — milestone hamesha
     export ke BAAD note hota hai aur ad fire-and-forget chalta hai.
   - Rewarded: sirf Settings mein user ke apne tap par (Support DailyPoem).
   Web/test builds mein plugin maujood nahi hota — har function khamoshi se
   no-op ho jata hai taake ads kabhi app ko rok na saken. */
import { Capacitor } from '@capacitor/core';
import { UnityAds } from '@dailypoem/capacitor-unity-ads';

const GAME_ID = '6218828';
const TEST_MODE = true; // Play production par switch karte waqt false karna hai
const PLACEMENT_REWARDED = 'Rewarded_Android';
const PLACEMENT_INTERSTITIAL = 'Interstitial_Android';
const PLACEMENT_BANNER = 'Banner_Android';

const LS_LAST_INTERSTITIAL = 'dailypoem_ads_last_interstitial';
const LS_MILESTONES = 'dailypoem_ads_milestones';
const LS_FIRST_LAUNCH = 'dailypoem_ads_first_launch';
const LS_LAST_BACK_PRESS = 'dailypoem_last_back_press'; // App.jsx ka runBack likhta hai
const INTERSTITIAL_EVERY = 3;
const INTERSTITIAL_MIN_GAP_MS = 3 * 60 * 1000;
const INTERSTITIAL_MIN_AGE_MS = 48 * 60 * 60 * 1000;
const INTERSTITIAL_BACK_BLOCK_MS = 2000;

let initPromise = null;
let bannerOn = false;

const isNative = () => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

const lsGetNum = key => {
  try { return parseInt(localStorage.getItem(key) || '0', 10) || 0; } catch { return 0; }
};
const lsSetNum = (key, v) => {
  try { localStorage.setItem(key, String(v)); } catch { /* noop */ }
};

/* Pehli launch ka waqt — pehli dafa jab bhi poochha jaye, usi lamhe ko
   'install time' maan kar hamesha ke liye save kar lo. */
function firstLaunchTs() {
  let t = lsGetNum(LS_FIRST_LAUNCH);
  if (!t) { t = Date.now(); lsSetNum(LS_FIRST_LAUNCH, t); }
  return t;
}

/* Interstitial dikhana hai ya nahi — SAF faisla, koi side effect nahi
   (contract test isi function ko pakarti hai):
   - install ke pehle 48 ghante: nahi
   - pichhle interstitial se 3 minute se pehle: nahi
   - Back press ke 2 second ke andar: nahi */
export function interstitialAllowed(now, firstLaunch, lastShown, lastBack) {
  if (firstLaunch && now - firstLaunch < INTERSTITIAL_MIN_AGE_MS) return false;
  if (lastShown && now - lastShown < INTERSTITIAL_MIN_GAP_MS) return false;
  if (lastBack && now - lastBack < INTERSTITIAL_BACK_BLOCK_MS) return false;
  return true;
}

/* SDK ko ek hi dafa initialize karo — har call wahi promise share karta hai.
   Koi ghalti bhi bahar nahi nikalti: tayyar ho to true, warna false. */
export function initAds() {
  firstLaunchTs(); // app start par hi install ka waqt stamp kar do
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (!isNative()) return false;
    try {
      await UnityAds.initialize({ gameId: GAME_ID, testMode: TEST_MODE });
      return true;
    } catch {
      return false;
    }
  })();
  return initPromise;
}

/* Load + show interstitial. Asal mein ad dikha to true.
   Saare guardrails YAHIN check hote hain taake har caller ko waris milein. */
export async function showInterstitialAd() {
  if (!interstitialAllowed(Date.now(), firstLaunchTs(), lsGetNum(LS_LAST_INTERSTITIAL), lsGetNum(LS_LAST_BACK_PRESS))) return false;
  if (!(await initAds())) return false;
  try {
    await UnityAds.loadInterstitial({ placementId: PLACEMENT_INTERSTITIAL });
    const r = await UnityAds.showInterstitial({ placementId: PLACEMENT_INTERSTITIAL });
    if (r && r.result) {
      lsSetNum(LS_LAST_INTERSTITIAL, Date.now());
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/* Load + show rewarded. True SIRF tab jab user ne ad poora dekha ('completed'). */
export async function showRewardedAd() {
  if (!(await initAds())) return false;
  try {
    await UnityAds.loadRewarded({ placementId: PLACEMENT_REWARDED });
    const r = await UnityAds.showRewarded({ placementId: PLACEMENT_REWARDED });
    return !!(r && r.result === 'completed');
  } catch {
    return false;
  }
}

/* Episode mukammal / PNG export jaisi kamyabi par App ye pukarta hai:
   counter barhao; har 3rd milestone par (aur 3-minute cap ke baad) interstitial.
   Baqi guardrails (48 ghante, Back press) showInterstitialAd khud dekhta hai. */
export function noteAdMilestone() {
  try {
    const n = lsGetNum(LS_MILESTONES) + 1;
    lsSetNum(LS_MILESTONES, n);
    if (n % INTERSTITIAL_EVERY !== 0) return;
    if (Date.now() - lsGetNum(LS_LAST_INTERSTITIAL) < INTERSTITIAL_MIN_GAP_MS) return;
    showInterstitialAd();
  } catch { /* ads kabhi app ko rok nahi sakte */ }
}

/* Banner (sirf Poems/Library tab — App isay tab change par khud chalata/band karta hai) */
export async function showBannerAd() {
  if (bannerOn) return true;
  if (!(await initAds())) return false;
  try {
    await UnityAds.showBanner({ placementId: PLACEMENT_BANNER });
    bannerOn = true;
    return true;
  } catch {
    return false;
  }
}

export async function hideBannerAd() {
  if (!bannerOn) return;
  bannerOn = false;
  try { await UnityAds.hideBanner(); } catch { /* noop */ }
}
