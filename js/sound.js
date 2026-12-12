// 頒獎台音效引擎（Web Audio API，免外部音檔、離線可用）

let ctx = null;
let master = null;
let muted = false;
let activeNodes = [];

function ensureCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.75;
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function track(node) {
  activeNodes.push(node);
  node.onended = () => {
    activeNodes = activeNodes.filter((n) => n !== node);
  };
  return node;
}

export function setMuted(val) {
  muted = Boolean(val);
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.75, ctx.currentTime, 0.02);
}

export function isMuted() {
  return muted;
}

export function stopAll() {
  for (const n of activeNodes) {
    try { n.stop(); } catch {}
  }
  activeNodes = [];
}

/** 暖銅管單音（雙鋸齒波微失諧 + 動態低通濾波） */
function brass(freq, start, dur, vol = 0.16) {
  const c = ensureCtx();
  if (!c) return;
  const g = c.createGain();
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.Q.value = 1.6;
  f.frequency.setValueAtTime(550, start);
  f.frequency.exponentialRampToValueAtTime(2600, start + Math.min(0.09, dur * 0.35));
  f.frequency.exponentialRampToValueAtTime(1400, start + dur);

  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.03);
  g.gain.setValueAtTime(vol * 0.85, start + Math.max(0.04, dur - 0.12));
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur + 0.08);

  f.connect(g);
  g.connect(master);

  for (const detune of [-5, 5]) {
    const o = track(c.createOscillator());
    o.type = "sawtooth";
    o.frequency.setValueAtTime(freq, start);
    o.detune.value = detune;
    o.connect(f);
    o.start(start);
    o.stop(start + dur + 0.1);
  }
}

/** 清亮鐘琴音 */
function chime(freq, start, dur = 0.7, vol = 0.14) {
  const c = ensureCtx();
  if (!c) return;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  g.connect(master);

  const o1 = track(c.createOscillator());
  o1.type = "sine";
  o1.frequency.setValueAtTime(freq, start);
  o1.connect(g);
  o1.start(start);
  o1.stop(start + dur + 0.02);

  const o2 = track(c.createOscillator());
  const g2 = c.createGain();
  g2.gain.value = 0.25;
  o2.type = "triangle";
  o2.frequency.setValueAtTime(freq * 2, start);
  o2.connect(g2);
  g2.connect(g);
  o2.start(start);
  o2.stop(start + dur * 0.6);
}

/** 定音鼓重擊 */
function timpani(freq, start, vol = 0.38) {
  const c = ensureCtx();
  if (!c) return;
  const o = track(c.createOscillator());
  const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(freq * 1.25, start);
  o.frequency.exponentialRampToValueAtTime(freq, start + 0.09);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
  o.connect(g);
  g.connect(master);
  o.start(start);
  o.stop(start + 0.48);
}

/** 懸疑小鼓滾奏（漸強加速） */
export function playDrumroll(durSec = 1.2, peakVol = 0.22) {
  const c = ensureCtx();
  if (!c) return;
  const now = c.currentTime + 0.02;
  const sr = c.sampleRate;
  const hitLen = Math.floor(sr * 0.045);
  const buf = c.createBuffer(1, hitLen, sr);
  const data = buf.getChannelData(0);
  for (let i = 0; i < hitLen; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.012));
  }

  let t = 0;
  let step = 0.072;
  while (t < durSec) {
    const progress = t / durSec;
    const hitTime = now + t;
    const src = track(c.createBufferSource());
    src.buffer = buf;

    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1500 + progress * 900;
    bp.Q.value = 1.1;

    const g = c.createGain();
    g.gain.value = (0.04 + progress * progress * peakVol) * (0.85 + Math.random() * 0.3);

    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(hitTime);

    t += step;
    step = Math.max(0.038, step * 0.96);
  }
}

/** 銅／銀牌揭曉和弦 */
export function playPlaceReveal(rank) {
  const c = ensureCtx();
  if (!c) return;
  const now = c.currentTime + 0.01;
  if (rank === 3) {
    timpani(130.8, now, 0.32); // C3
    [523.25, 659.25, 783.99].forEach((f, i) => {
      brass(f, now + i * 0.05, 0.65, 0.13);
      chime(f * 2, now + i * 0.05, 0.7, 0.09);
    });
  } else if (rank === 2) {
    timpani(146.8, now, 0.36); // D3
    [587.33, 739.99, 880.0].forEach((f, i) => {
      brass(f, now + i * 0.05, 0.75, 0.15);
      chime(f * 2, now + i * 0.05, 0.8, 0.11);
    });
  }
}

/** 冠軍盛大頒獎號角＋星光琶音 */
export function playChampionFanfare() {
  const c = ensureCtx();
  if (!c) return;
  const t0 = c.currentTime + 0.01;

  // 經典頒獎旋律：G4 - C5 - E5 - G5! - E5 - G5+C6
  const melody = [
    [392.0, 0.0, 0.14, 0.15],
    [523.25, 0.15, 0.14, 0.16],
    [659.25, 0.30, 0.14, 0.17],
    [783.99, 0.46, 0.42, 0.20],
    [659.25, 0.92, 0.16, 0.16],
    [1046.5, 1.10, 1.85, 0.21],
  ];
  melody.forEach(([f, off, d, v]) => brass(f, t0 + off, d, v));

  // 低音與和聲襯底
  timpani(130.8, t0, 0.42);
  timpani(196.0, t0 + 0.46, 0.35);
  timpani(130.8, t0 + 1.10, 0.48);

  // 終止大三和弦飽滿銅管
  [261.63, 392.0, 523.25, 659.25, 783.99].forEach((f) => {
    brass(f, t0 + 1.10, 1.85, 0.11);
  });

  // 鈸片閃耀（高通白噪音）
  const sr = c.sampleRate;
  const cymLen = Math.floor(sr * 1.4);
  const cymBuf = c.createBuffer(1, cymLen, sr);
  const cd = cymBuf.getChannelData(0);
  for (let i = 0; i < cymLen; i++) {
    cd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.42));
  }
  const cym = track(c.createBufferSource());
  cym.buffer = cymBuf;
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 5500;
  const cg = c.createGain();
  cg.gain.value = 0.14;
  cym.connect(hp);
  hp.connect(cg);
  cg.connect(master);
  cym.start(t0 + 1.10);

  // 慶祝星光鐘琴琶音
  [1046.5, 1318.5, 1568.0, 1975.5, 2093.0, 2637.0].forEach((f, i) => {
    chime(f, t0 + 1.18 + i * 0.09, 1.1, 0.10);
  });
}

/** 輕點測試或解鎖音訊環境 */
export function unlockAudio() {
  ensureCtx();
}
