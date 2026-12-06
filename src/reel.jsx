/* Reel Maker — ReelPlayer + MP4 export (WebCodecs + mp4-muxer).
   Alag module is liye taake ye sirf tab load ho jab user reel khole
   (App.jsx mein React.lazy) — Home/initial bundle halka rehta hai. */
import { useEffect, useRef, useState } from 'react';
import { poetOf } from './data/poems.js';
import { linesOf, secondaryOf, speak, stopSpeak, synthHasVoice, sharePoem, shareBlobFile, REEL_ANIMS, ScenePicker, PHOTO_TPLS } from './poem-shared.jsx';

const MUSIC_REMOTE_BASE = 'https://raw.githubusercontent.com/earnhalal/DailyPoem/main/music/';

/* ------------- Reel -> real MP4 video (WebCodecs) ------------- */
/* opts: { height: 1280|1920, watermark: bool, cancelRef: {current:bool} } */
async function exportReelVideo(poem, scene, toast, setProgress, opts = {}) {
  if (!('VideoEncoder' in window)) { toast('Video export is not supported on this device yet'); return; }
  /* mp4-muxer bhari library hai — sirf export ke waqt load karo, initial bundle mein nahi */
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
  try {
    const H = opts.height === 1920 ? 1920 : 1280, W = Math.round(H * 9 / 16), FPS = 24;
    const K = H / 1280; // 720p par 1, 1080p par 1.5 — font/bar sizes isi se scale hote hain
    const watermark = opts.watermark !== false;
    const lines = linesOf(poem);
    let audioBuf = null;
    if (poem.audio) {
      try {
        const resp = await fetch(poem.audio);
        const ab = await resp.arrayBuffer();
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        try { audioBuf = await ac.decodeAudioData(ab); } finally { ac.close().catch(() => {}); }
      } catch { audioBuf = null; }
    }
    let dur = lines.length * 2.2 + 1.6;
    if (audioBuf) dur = Math.min(40, audioBuf.duration + 0.6);
    /* Bundled voice nahi hai (Urdu / apni poetry) to mood ki background music lagao:
       reel ki poori duration tak loop, halki awaaz (gain 0.6), aakhir mein fade-out.
       Music na mile to video khamosh export hogi aur aakhir mein toast se bata denge. */
    let musicMissed = false;
    if (!audioBuf && poem.category) {
      try {
        const resp = await fetch(MUSIC_REMOTE_BASE + poem.category + '.mp3');
        if (!resp.ok) throw new Error('music http ' + resp.status);
        const ab = await resp.arrayBuffer();
        const AC2 = window.AudioContext || window.webkitAudioContext;
        const ac2 = new AC2();
        try {
          const mb = await ac2.decodeAudioData(ab);
          const sr = mb.sampleRate, ch = Math.min(2, mb.numberOfChannels);
          const frames = Math.max(1, Math.floor(dur * sr));
          const fade = Math.min(frames, Math.floor(sr * 0.8));
          const lb = ac2.createBuffer(ch, frames, sr);
          for (let c = 0; c < ch; c++) {
            const src = mb.getChannelData(Math.min(c, mb.numberOfChannels - 1));
            const dst = lb.getChannelData(c);
            for (let i = 0; i < frames; i++) {
              let v = src[i % src.length] * 0.6;
              if (fade > 0 && i >= frames - fade) v *= (frames - i) / fade;
              dst[i] = v;
            }
          }
          audioBuf = lb;
        } finally { ac2.close().catch(() => {}); }
      } catch { musicMissed = true; }
    }
    const per = dur / lines.length;
    /* User ki photo (template) pehle load karo — scene sirf tab load hota hai jab photo na ho */
    let photoImg = null;
    if (opts.photo && opts.photo.dataUrl) {
      const pim = new Image();
      pim.src = opts.photo.dataUrl;
      try { await pim.decode(); } catch { /* proceed */ }
      if (pim.naturalWidth) photoImg = pim;
    }
    const tpl = photoImg ? (['full', 'framed', 'split'].indexOf(opts.photo.template) >= 0 ? opts.photo.template : 'full') : 'scene';
    const darkness = photoImg ? Math.min(0.8, Math.max(0, Number(opts.photo.darkness) || 0)) : 0;
    const img = new Image();
    if (!photoImg) {
      img.src = scene.img;
      try { await img.decode(); } catch { /* proceed */ }
    }
    try { await document.fonts.load('40px "Noto Nastaliq Urdu"'); await document.fonts.load('33px "Playfair Display"'); } catch { /* fonts optional */ }
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    /* Photo templates ke liye cover-fit draw — har hissa isi hisaab se banta hai,
       taake export aur preview ki layout ek jaisi rahe */
    const drawCover = (im, x, y, w, h, zoom = 1) => {
      const base = Math.max(w / im.naturalWidth, h / im.naturalHeight) * zoom;
      const dw = im.naturalWidth * base, dh = im.naturalHeight * base;
      ctx.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    };
    const rrPath = (x, y, w, h, r) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
    };
    const drawFrame = (t) => {
      ctx.fillStyle = '#0b0908'; ctx.fillRect(0, 0, W, H);
      if (tpl === 'scene') {
        if (img && img.naturalWidth) {
          const sc = 1 + 0.09 * (t / dur);
          const base = Math.max(W / img.naturalWidth, H / img.naturalHeight);
          const w = img.naturalWidth * base * sc, h = img.naturalHeight * base * sc;
          ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
        }
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, 'rgba(10,8,7,.42)'); g.addColorStop(0.55, 'rgba(10,8,7,.30)'); g.addColorStop(1, 'rgba(10,8,7,.80)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      } else if (tpl === 'full') {
        drawCover(photoImg, 0, 0, W, H, 1 + 0.09 * (t / dur));
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, 'rgba(10,8,7,.42)'); g.addColorStop(0.55, 'rgba(10,8,7,.30)'); g.addColorStop(1, 'rgba(10,8,7,.80)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        if (darkness > 0) { ctx.fillStyle = 'rgba(0,0,0,' + (darkness * 0.85).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
      } else if (tpl === 'framed') {
        /* Dhundli (blurred) badi photo peeche, asli photo gold frame mein upar.
           ctx.filter har WebView mein nahi hota — pehle parakh lo; na ho to
           halki alpha wali badi copy + gehre saye ka fallback istemal karo. */
        let blurred = false;
        try {
          ctx.filter = 'blur(' + Math.round(22 * K) + 'px) brightness(' + (0.62 - darkness * 0.3).toFixed(2) + ')';
          blurred = String(ctx.filter).indexOf('blur') >= 0;
          if (blurred) drawCover(photoImg, 0, 0, W, H, 1.18);
          ctx.filter = 'none';
        } catch { try { ctx.filter = 'none'; } catch { /* noop */ } }
        if (!blurred) {
          ctx.globalAlpha = 0.55; drawCover(photoImg, 0, 0, W, H, 1.18); ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(5,4,3,' + (0.35 + darkness * 0.3).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H);
        }
        const fx = W * 0.11, fw = W * 0.78, fy = H * 0.05, fh = H * 0.55;
        ctx.save(); rrPath(fx, fy, fw, fh, 14 * K); ctx.clip();
        drawCover(photoImg, fx, fy, fw, fh, 1);
        ctx.restore();
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = Math.max(2, 3 * K);
        rrPath(fx, fy, fw, fh, 14 * K); ctx.stroke();
        const g2 = ctx.createLinearGradient(0, H * 0.58, 0, H);
        g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,.5)');
        ctx.fillStyle = g2; ctx.fillRect(0, H * 0.58, W, H * 0.42);
      } else { /* split — photo upar 55%, gehra panel neeche */
        const ph = H * 0.55;
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, ph); ctx.clip();
        drawCover(photoImg, 0, 0, W, ph, 1);
        ctx.restore();
        if (darkness > 0) { ctx.fillStyle = 'rgba(0,0,0,' + (darkness * 0.5).toFixed(3) + ')'; ctx.fillRect(0, 0, W, ph); }
        ctx.fillStyle = '#0d0a08'; ctx.fillRect(0, ph, W, H - ph);
        ctx.fillStyle = '#d4af37'; ctx.fillRect(0, ph - K, W, 2 * K);
      }
      const barH = Math.max(3, Math.round(5 * K));
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(0, 0, W, barH);
      ctx.fillStyle = '#d4af37'; ctx.fillRect(0, 0, W * (t / dur), barH);
      ctx.textAlign = 'center';
      const isUr = poem.lang === 'ur';
      const fs = (isUr ? 40 : 33) * K;
      const step = (isUr ? 98 : 50) * K;
      ctx.font = isUr ? fs + 'px "Noto Nastaliq Urdu", serif' : '600 ' + fs + 'px "Playfair Display", serif';
      const totalH = lines.length * step;
      /* Lines ka region: scene/full mein poora frame (purani layout), framed mein
         frame ke neeche, split mein neeche wale panel mein — preview bhi yahi karti hai */
      const rg = tpl === 'framed' ? { top: H * 0.63, bottom: H * 0.955 }
        : tpl === 'split' ? { top: H * 0.565, bottom: H * 0.96 }
        : { top: 0, bottom: H };
      const y0 = rg.top + ((rg.bottom - rg.top) - totalH) / 2 + step * 0.72;
      lines.forEach((ln, i) => {
        const at = 0.4 + i * per;
        if (t < at) return;
        ctx.globalAlpha = Math.min(1, (t - at) / 0.45);
        ctx.fillStyle = '#fdf6e3';
        ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 10 * K;
        ctx.fillText(ln, W / 2, y0 + i * step);
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      });
      ctx.fillStyle = '#d4af37'; ctx.font = '600 ' + Math.round(25 * K) + 'px Inter, sans-serif';
      const poetY = (tpl === 'framed' || tpl === 'split')
        ? Math.min(H - 36 * K, y0 + totalH + 30 * K)
        : H - 84 * K;
      ctx.fillText('\u2014 ' + (poem.customPoet || poetOf(poem.poet).name) + ' \u2014', W / 2, poetY);
      if (watermark) {
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(243,234,216,.75)'; ctx.font = Math.round(20 * K) + 'px Inter, sans-serif';
        ctx.fillText('\u2726 DailyPoem', W - 18 * K, H - 22 * K);
        ctx.textAlign = 'center';
      }
    };
    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: 'avc', width: W, height: H },
      audio: audioBuf ? { codec: 'aac', sampleRate: audioBuf.sampleRate, numberOfChannels: Math.min(2, audioBuf.numberOfChannels) } : undefined,
      fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    });
    const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: () => {} });
    const vcfg = { codec: H >= 1920 ? 'avc1.64002a' : 'avc1.640028', width: W, height: H, bitrate: H >= 1920 ? 5000000 : 2400000, framerate: FPS };
    const sup = await VideoEncoder.isConfigSupported(vcfg);
    if (!sup.supported) { toast('Video format is not supported on this device'); return; }
    venc.configure(vcfg);
    if (audioBuf && 'AudioEncoder' in window) {
      try {
        const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: () => {} });
        const ch = Math.min(2, audioBuf.numberOfChannels);
        const acfg = { codec: 'mp4a.40.2', sampleRate: audioBuf.sampleRate, numberOfChannels: ch, bitrate: 128000 };
        const asup = await AudioEncoder.isConfigSupported(acfg);
        if (asup.supported) {
          aenc.configure(acfg);
          const chans = []; for (let c = 0; c < ch; c++) chans.push(audioBuf.getChannelData(c));
          const CF = 1024;
          for (let off = 0; off < audioBuf.length; off += CF) {
            const n = Math.min(CF, audioBuf.length - off);
            const buf = new ArrayBuffer(n * 4 * ch); const view = new Float32Array(buf);
            for (let c = 0; c < ch; c++) view.set(chans[c].subarray(off, off + n), c * n);
            const ad = new AudioData({ format: 'f32-planar', sampleRate: audioBuf.sampleRate, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round(off / audioBuf.sampleRate * 1e6), data: buf });
            aenc.encode(ad); ad.close();
          }
          await aenc.flush(); aenc.close();
        }
      } catch { /* silent video */ }
    }
    const total = Math.floor(dur * FPS);
    const cancelled = () => !!(opts.cancelRef && opts.cancelRef.current);
    for (let f = 0; f <= total; f++) {
      if (cancelled()) { try { venc.close(); } catch { /* noop */ } setProgress(0); toast('Export cancelled'); return; }
      drawFrame(f / FPS);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(f * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      venc.encode(frame, { keyFrame: f % (FPS * 2) === 0 });
      frame.close();
      if (venc.encodeQueueSize > 5) await new Promise(r => setTimeout(r, 10));
      if (f % 12 === 0) { setProgress(Math.round((f / total) * 100)); await new Promise(r => setTimeout(r, 0)); }
    }
    if (cancelled()) { try { venc.close(); } catch { /* noop */ } setProgress(0); toast('Export cancelled'); return; }
    await venc.flush(); venc.close();
    muxer.finalize();
    setProgress(100);
    await shareBlobFile(new Blob([muxer.target.buffer], { type: 'video/mp4' }), toast, 'dailypoem-reel.mp4');
    if (musicMissed) toast('Exported without music (music unavailable)');
  } catch { toast('Video export failed on this device'); }
}

export function ReelPlayer({ poem, scene, onClose, toast, anim = 'rise', onAnimChange, lang }) {
  const lines = linesOf(poem);
  const sec = secondaryOf(poem, lang);
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [sc, setSc] = useState(scene);
  const hasAudio = !!poem.audio;
  const [voice, setVoice] = useState(hasAudio);
  const [pace, setPace] = useState(2100);
  const [exporting, setExporting] = useState(0);
  const [expQ, setExpQ] = useState(() => { try { return localStorage.getItem('dailypoem_export_q') || '720'; } catch { return '720'; } });
  const [wm, setWm] = useState(() => { try { return localStorage.getItem('dailypoem_export_wm') !== '0'; } catch { return true; } });
  const audioRef = useRef(null);
  const cancelRef = useRef(false);
  /* Apni photo wala background — photo sirf phone par rehti hai, kahin upload nahi hoti */
  const [photo, setPhoto] = useState(null);
  const [bgMode, setBgMode] = useState('scene'); // 'scene' | 'photo'
  const [tpl, setTpl] = useState('full');
  const [dark, setDark] = useState(35);
  const photoRef = useRef(null);
  const poet = poetOf(poem.poet);

  useEffect(() => { setSc(scene); }, [scene]);

  // bundled audio (English poems): pace the lines to the recording
  useEffect(() => {
    if (!hasAudio) return;
    const el = audioRef.current;
    if (!el) return;
    const onMeta = () => {
      if (el.duration && isFinite(el.duration)) {
        const per = (el.duration * 1000) / lines.length;
        setPace(Math.min(5200, Math.max(2000, per)));
      }
    };
    el.addEventListener('loadedmetadata', onMeta);
    return () => el.removeEventListener('loadedmetadata', onMeta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasAudio]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (voice && playing) { el.play().catch(() => {}); } else { el.pause(); }
  }, [voice, playing, hasAudio]);

  // line progression
  useEffect(() => {
    if (!playing) return;
    if (shown >= lines.length) { setPlaying(false); return; }
    const t = setTimeout(() => setShown(s => s + 1), shown === 0 ? 500 : pace);
    return () => clearTimeout(t);
  }, [playing, shown, lines.length, pace]);

  // device-voice fallback (custom poems / Urdu where a voice exists)
  useEffect(() => {
    if (hasAudio || !voice || shown === 0 || shown > lines.length) return;
    const text = poem.lang === 'ur' ? (poem.roman && poem.roman[shown - 1]) || lines[shown - 1] : lines[shown - 1];
    speak(text, poem.lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, voice, hasAudio]);

  useEffect(() => () => { stopSpeak(); if (audioRef.current) audioRef.current.pause(); }, []);

  const toggleVoice = () => {
    if (voice) { setVoice(false); stopSpeak(); return; }
    if (!hasAudio && !synthHasVoice(poem.lang)) {
      toast(poem.lang === 'ur'
        ? 'Urdu voice is not available on this device yet'
        : 'Voice is not available on this device');
      return;
    }
    setVoice(true);
  };

  const restart = () => {
    setShown(0); setPlaying(true);
    if (audioRef.current) { audioRef.current.currentTime = 0; if (voice) audioRef.current.play().catch(() => {}); }
  };

  const pickQ = q => { setExpQ(q); try { localStorage.setItem('dailypoem_export_q', q); } catch { /* noop */ } };
  const toggleWm = () => setWm(w => { const n = !w; try { localStorage.setItem('dailypoem_export_wm', n ? '1' : '0'); } catch { /* noop */ } return n; });

  const onPickPhoto = e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      try {
        const MAX = 1440;
        const s = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * s);
        c.height = Math.round(im.naturalHeight * s);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        setPhoto(c.toDataURL('image/jpeg', 0.86));
        setBgMode('photo');
        toast('Photo added — it stays on your device');
      } catch { toast('That photo could not be loaded'); }
      URL.revokeObjectURL(url);
    };
    im.onerror = () => { URL.revokeObjectURL(url); toast('That photo could not be loaded'); };
    im.src = url;
    e.target.value = '';
  };

  const startExport = async () => {
    if (exporting) return;
    cancelRef.current = false;
    setPlaying(false);
    setExporting(1);
    await exportReelVideo(poem, sc, toast, setExporting, {
      height: expQ === '1080' ? 1920 : 1280, watermark: wm, cancelRef,
      photo: bgMode === 'photo' && photo ? { dataUrl: photo, template: tpl, darkness: dark / 100 } : null,
    });
    setExporting(0);
  };

  return (
    <div className="reel">
      {bgMode === 'photo' && photo ? (
        tpl === 'full' ? (
          <>
            <div className="reel-bg"><img src={photo} alt="" /></div>
            <div className="reel-shade" />
            <div className="reel-darklayer" style={{ opacity: (dark / 100 * 0.85).toFixed(2) }} />
          </>
        ) : tpl === 'framed' ? (
          <div className="reel-tpl">
            <div className="tpl-back" style={{ backgroundImage: `url("${photo}")`, filter: `blur(16px) brightness(${(0.62 - (dark / 100) * 0.3).toFixed(2)})` }} />
            <div className="tpl-frame"><img src={photo} alt="" /></div>
            <div className="tpl-shadeb" />
          </div>
        ) : (
          <div className="reel-tpl">
            <div className="tpl-top"><img src={photo} alt="" /><span style={{ background: `rgba(0,0,0,${(dark / 100 * 0.5).toFixed(2)})` }} /></div>
            <div className="tpl-panel" />
          </div>
        )
      ) : (
        <>
          <div className="reel-bg"><img src={sc.img} alt="" /></div>
          <div className="reel-shade" />
        </>
      )}
      {hasAudio && <audio ref={audioRef} src={poem.audio} preload="auto" />}
      <div className="reel-top">
        <span className="reel-brand">✦ DailyPoem Reel</span>
        <button className="reel-close" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className={'reel-mid' + (bgMode === 'photo' && photo && tpl !== 'full' ? ' low' : '')}>
        {lines.map((ln, i) => (
          <div key={i} className={`reel-line ${poem.lang === 'ur' ? 'ur' : 'en'}${!sec && poem.lang === 'ur' ? ' big' : ''} anim-${anim} ${i < shown ? 'show' : ''}`}>{ln}</div>
        ))}
        {sec && (
          <div className={`reel-line rm${sec.kind === 'hindi' ? ' hindi' : ''} ${shown >= lines.length ? 'show' : ''}`}>{sec.lines.join(' · ')}</div>
        )}
      </div>
      <div className="reel-poet">— {poem.customPoet || poet.name}</div>
      <div className="progress"><i style={{ width: `${(shown / lines.length) * 100}%` }} /></div>
      {exporting > 0 && (
        <div className="reel-export">
          <div>Rendering video… {exporting}%</div>
          <div className="reel-export-bar"><span style={{ width: exporting + '%' }} /></div>
          <small>Keep the app open while it renders</small>
          <div style={{ marginTop: 10 }}>
            <button className="btn" onClick={() => { cancelRef.current = true; }}>✕ Cancel export</button>
          </div>
        </div>
      )}
      <div className="reel-controls">
        {shown >= lines.length
          ? <button className="btn" onClick={restart}>↺ Replay</button>
          : <button className="btn" onClick={() => setPlaying(p => !p)}>{playing ? '⏸ Pause' : '▶ Play'}</button>}
        <button className="btn" onClick={toggleVoice}>{voice ? '🔊 Voice On' : '🔇 Voice'}</button>
        <button className="btn" onClick={() => sharePoem(poem, sc, toast)}>📤 Share</button>
        <button className="btn" onClick={startExport}>🎬 Video</button>
      </div>
      {exporting === 0 && (
        <div className="reel-opts">
          <div className="reel-opts-row">
            <span className="reel-opts-label">Animation</span>
            {REEL_ANIMS.map(a => (
              <button key={a.id} className={'reel-chip' + (anim === a.id ? ' on' : '')} onClick={() => onAnimChange && onAnimChange(a.id)}>{a.label}</button>
            ))}
          </div>
          <ScenePicker
            selectedId={bgMode === 'scene' ? sc.id : null}
            onPick={(s) => { setSc(s); setBgMode('scene'); }}
            listClassName="reel-opts-row"
            leading={<span className="reel-opts-label">Scene</span>}
            trailing={(
              <>
                <button className={'reel-chip' + (bgMode === 'photo' ? ' on' : '')}
                  onClick={() => { if (photo) setBgMode('photo'); else if (photoRef.current) photoRef.current.click(); }}>
                  {photo && <img className="thumb" src={photo} alt="" />}📷 My Photo
                </button>
                <input ref={photoRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onPickPhoto} />
              </>
            )}
            renderItem={(s, isOn, pick) => (
              <button key={s.id} className={'reel-scene' + (isOn ? ' on' : '')} onClick={() => pick(s)} title={s.label} aria-label={s.label}><img src={s.img} alt="" /></button>
            )}
          />
          {bgMode === 'photo' && photo && (
            <>
              <div className="reel-opts-row">
                <span className="reel-opts-label">Template</span>
                {PHOTO_TPLS.map(t => (
                  <button key={t.id} className={'reel-chip' + (tpl === t.id ? ' on' : '')} onClick={() => setTpl(t.id)}>{t.label}</button>
                ))}
                <button className="reel-chip" onClick={() => { if (photoRef.current) photoRef.current.click(); }}>↺ Change</button>
                <button className="reel-chip" onClick={() => { setPhoto(null); setBgMode('scene'); }}>✕ Remove</button>
              </div>
              <div className="reel-opts-row">
                <span className="reel-opts-label">Darkness</span>
                <input className="reel-range" type="range" min="0" max="80" step="1" value={dark}
                  onChange={e => setDark(Number(e.target.value))} aria-label="Photo darkness" />
                <span className="reel-photonote">🔒 Your photo stays on your device</span>
              </div>
            </>
          )}
          <div className="reel-opts-row">
            <span className="reel-opts-label">Export</span>
            <button className={'reel-chip' + (expQ === '720' ? ' on' : '')} onClick={() => pickQ('720')}>720p</button>
            <button className={'reel-chip' + (expQ === '1080' ? ' on' : '')} onClick={() => pickQ('1080')}>1080p</button>
            <button className={'reel-chip' + (wm ? ' on' : '')} onClick={toggleWm}>✦ Watermark</button>
          </div>
        </div>
      )}
    </div>
  );
}
