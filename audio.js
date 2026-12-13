(() => {
'use strict';

const audio = document.getElementById('audio');
const app = document.querySelector('.app');
if (!audio || !app) return;

const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const BAND_NAMES = ['32 Hz', '64 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz'];
const BAND_SHORT = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

const PRESETS = {
  'Plano': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Graves potentes': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Rock': [4, 3, 2, -1, -2, -1, 2, 3, 4, 4],
  'Pop': [-1, 1, 3, 4, 3, 1, -1, -1, 1, 2],
  'Vocal': [-3, -2, -1, 2, 4, 4, 3, 1, 0, -1],
  'Clásica': [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  'Electrónica': [5, 4, 1, 0, -2, 2, 1, 1, 4, 5],
  'Hip-hop': [5, 5, 2, 3, -1, -1, 2, 0, 2, 3],
  'Jazz': [3, 2, 1, 2, -2, -2, 0, 1, 2, 3],
  'Acústico': [4, 4, 3, 1, 1, 1, 3, 3, 3, 2],
  'Agudos claros': [-2, -1, 0, 0, 0, 1, 3, 4, 5, 6],
  'Volumen bajo': [5, 3, 0, -1, -1, 0, 1, 2, 4, 4]
};
const ROOMS = {
  sala: { name: 'Sala', sec: 0.7, decay: 3 },
  estudio: { name: 'Estudio', sec: 1.4, decay: 2.6 },
  concierto: { name: 'Concierto', sec: 2.6, decay: 2.2 },
  catedral: { name: 'Catedral', sec: 4.5, decay: 2 }
};
const DEFAULTS = {
  on: true, preset: 'Plano', eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  pre: 0, bass: 0, treble: 0, balance: 0, volume: 100,
  comp: false, room: 'sala', reverb: 0,
  spatial: 0, spatialSpeed: 0.12,
  speed: 1, pitch: true, fade: 0
};

const clamp = (v, a, b, d) => { v = Number(v); return isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const dB = v => Math.pow(10, v / 20);
const clone = o => JSON.parse(JSON.stringify(o));

let st = clone(DEFAULTS);
try {
  const s = JSON.parse(localStorage.getItem('mm-fx') || 'null');
  if (s && typeof s === 'object') {
    st.on = s.on !== false;
    st.preset = typeof s.preset === 'string' ? s.preset : 'Plano';
    if (Array.isArray(s.eq) && s.eq.length === 10) st.eq = s.eq.map(v => clamp(v, -12, 12, 0));
    st.pre = clamp(s.pre, -12, 12, 0);
    st.bass = clamp(s.bass, -12, 12, 0);
    st.treble = clamp(s.treble, -12, 12, 0);
    st.balance = clamp(s.balance, -100, 100, 0);
    st.volume = clamp(s.volume, 0, 150, 100);
    st.comp = !!s.comp;
    st.room = ROOMS[s.room] ? s.room : 'sala';
    st.reverb = clamp(s.reverb, 0, 100, 0);
    st.spatial = clamp(s.spatial, 0, 100, 0);
    st.spatialSpeed = clamp(s.spatialSpeed, 0.03, 0.5, 0.12);
    st.speed = clamp(s.speed, 0.5, 2, 1);
    st.pitch = s.pitch !== false;
    st.fade = [0, 2, 4, 6].includes(s.fade) ? s.fade : 0;
  }
} catch (e) {}
if (!PRESETS[st.preset] && st.preset !== 'Personalizado') st.preset = 'Personalizado';
const save = () => { try { localStorage.setItem('mm-fx', JSON.stringify(st)); } catch (e) {} };

/* ---------- motor de audio ---------- */
let ctx = null, nodes = null;
const irCache = {};
function getIR(c, key) {
  const k = key + '@' + c.sampleRate;
  if (irCache[k]) return irCache[k];
  const r = ROOMS[key], rate = c.sampleRate, len = Math.floor(rate * r.sec);
  const buf = c.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      lp += ((Math.random() * 2 - 1) - lp) * (0.85 - 0.65 * t);
      d[i] = lp * Math.pow(1 - t, r.decay);
    }
  }
  irCache[k] = buf;
  return buf;
}

function build(c, real) {
  const n = {};
  n.pre = c.createGain();
  n.filters = BANDS.map((f, i) => {
    const b = c.createBiquadFilter();
    b.type = i === 0 ? 'lowshelf' : (i === BANDS.length - 1 ? 'highshelf' : 'peaking');
    b.frequency.value = f;
    if (b.type === 'peaking') b.Q.value = 1.1;
    return b;
  });
  n.bass = c.createBiquadFilter(); n.bass.type = 'lowshelf'; n.bass.frequency.value = 90;
  n.treble = c.createBiquadFilter(); n.treble.type = 'highshelf'; n.treble.frequency.value = 7000;
  n.comp = c.createDynamicsCompressor();
  n.compTrim = c.createGain();
  n.balance = c.createStereoPanner();
  n.spatial = c.createStereoPanner();
  n.lfo = c.createOscillator(); n.lfo.type = 'sine';
  n.lfoDepth = c.createGain(); n.lfoDepth.gain.value = 0;
  n.dry = c.createGain();
  n.conv = c.createConvolver();
  n.wet = c.createGain();
  n.mix = c.createGain();
  n.fxOn = c.createGain();
  n.direct = c.createGain();
  n.out = c.createGain();
  n.fade = c.createGain();
  n.sleep = c.createGain();
  n.volume = c.createGain();
  n.limiter = c.createDynamicsCompressor();
  n.limiter.threshold.value = -1;
  n.limiter.knee.value = 0;
  n.limiter.ratio.value = 20;
  n.limiter.attack.value = 0.002;
  n.limiter.release.value = 0.12;

  real.connect(n.pre);
  let prev = n.pre;
  n.filters.forEach(f => { prev.connect(f); prev = f; });
  prev.connect(n.bass); n.bass.connect(n.treble); n.treble.connect(n.comp);
  n.comp.connect(n.compTrim); n.compTrim.connect(n.balance); n.balance.connect(n.spatial);
  n.spatial.connect(n.dry); n.dry.connect(n.mix);
  n.spatial.connect(n.conv); n.conv.connect(n.wet); n.wet.connect(n.mix);
  n.mix.connect(n.fxOn); n.fxOn.connect(n.out);
  real.connect(n.direct); n.direct.connect(n.out);
  n.out.connect(n.fade); n.fade.connect(n.sleep); n.sleep.connect(n.volume); n.volume.connect(n.limiter);
  n.lfo.connect(n.lfoDepth); n.lfoDepth.connect(n.spatial.pan); n.lfo.start();
  n.conv.buffer = getIR(c, st.room);
  n.convRoom = st.room;
  return n;
}

function applySpeed() {
  try {
    audio.defaultPlaybackRate = st.speed;
    audio.playbackRate = st.speed;
    audio.preservesPitch = st.pitch;
    audio.webkitPreservesPitch = st.pitch;
  } catch (e) {}
}

function apply(imm) {
  applySpeed();
  if (!nodes) return;
  const t = ctx.currentTime;
  const set = (p, v) => { if (imm) p.value = v; else p.setTargetAtTime(v, t, 0.02); };
  set(nodes.pre.gain, dB(st.pre));
  nodes.filters.forEach((f, i) => set(f.gain, st.eq[i]));
  set(nodes.bass.gain, st.bass);
  set(nodes.treble.gain, st.treble);
  if (st.comp) {
    nodes.comp.threshold.value = -22; nodes.comp.knee.value = 24; nodes.comp.ratio.value = 3.5;
    nodes.comp.attack.value = 0.01; nodes.comp.release.value = 0.25;
    set(nodes.compTrim.gain, 0.55);
  } else {
    nodes.comp.threshold.value = 0; nodes.comp.knee.value = 0; nodes.comp.ratio.value = 1;
    nodes.comp.attack.value = 0.003; nodes.comp.release.value = 0.25;
    set(nodes.compTrim.gain, 1);
  }
  set(nodes.balance.pan, st.balance / 100);
  set(nodes.lfoDepth.gain, st.spatial / 100);
  nodes.lfo.frequency.value = st.spatialSpeed;
  const mix = st.reverb / 100;
  set(nodes.wet.gain, mix * 0.9);
  set(nodes.dry.gain, 1 - mix * 0.4);
  if (nodes.convRoom !== st.room) { nodes.conv.buffer = getIR(ctx, st.room); nodes.convRoom = st.room; }
  set(nodes.fxOn.gain, st.on ? 1 : 0);
  set(nodes.direct.gain, st.on ? 0 : 1);
  set(nodes.volume.gain, st.volume / 100);
}

/* Se intercepta la creación de la fuente de audio para insertar el motor */
const AC = window.AudioContext || window.webkitAudioContext;
if (AC) {
  let proto = AC.prototype;
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'createMediaElementSource')) {
    proto = Object.getPrototypeOf(proto);
  }
  if (proto) {
    const orig = proto.createMediaElementSource;
    proto.createMediaElementSource = function (el) {
      const real = orig.call(this, el);
      if (el !== audio || nodes) return real;
      try {
        ctx = this;
        nodes = build(this, real);
        apply(true);
        return nodes.limiter;
      } catch (err) {
        nodes = null;
        return real;
      }
    };
  }
}

/* ---------- fundido entre canciones ---------- */
let fadeOutDone = false;
function fadeGainTo(v) {
  if (!nodes) return;
  const g = nodes.fade.gain, t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(v, t);
}
audio.addEventListener('loadstart', () => { fadeOutDone = false; fadeGainTo(st.fade > 0 ? 0 : 1); applySpeed(); });
audio.addEventListener('loadedmetadata', applySpeed);
audio.addEventListener('play', () => {
  if (!nodes) return;
  if (st.fade > 0 && audio.currentTime < 0.5) {
    const g = nodes.fade.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(1, t + st.fade);
  } else {
    fadeGainTo(1);
  }
});
audio.addEventListener('timeupdate', () => {
  if (!nodes || st.fade <= 0 || fadeOutDone || !isFinite(audio.duration)) return;
  const left = audio.duration - audio.currentTime;
  if (left <= st.fade && left > 0.2 && audio.duration > st.fade * 2.5) {
    fadeOutDone = true;
    const g = nodes.fade.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + left / Math.max(audio.playbackRate, 0.1));
  }
});
audio.addEventListener('seeked', () => { fadeOutDone = false; fadeGainTo(1); });
audio.addEventListener('pause', () => {
  if (fadeOutDone && isFinite(audio.duration) && audio.currentTime < audio.duration - 0.3) {
    fadeOutDone = false; fadeGainTo(1);
  }
});

/* ---------- temporizador para dormir ---------- */
let sleepMin = 0, sleepEnd = 0, sleepTimer = null, sleepFading = false, sleepInfo = null;
function sleepGainReset() {
  if (!nodes) return;
  const g = nodes.sleep.gain, t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(1, t);
}
function renderSleep() {
  if (!sleepInfo) return;
  if (!sleepEnd) { sleepInfo.textContent = 'Temporizador apagado'; return; }
  const s = Math.max(0, Math.round((sleepEnd - Date.now()) / 1000));
  sleepInfo.textContent = 'La música se detiene en ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function tickSleep() {
  const left = sleepEnd - Date.now();
  if (left <= 0) {
    clearInterval(sleepTimer); sleepTimer = null; sleepEnd = 0; sleepMin = 0;
    audio.pause();
    setTimeout(() => { sleepFading = false; sleepGainReset(); }, 300);
    syncAll();
    return;
  }
  if (left <= 10000 && !sleepFading && nodes) {
    sleepFading = true;
    const g = nodes.sleep.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + left / 1000);
  }
  renderSleep();
}
function setSleep(min) {
  clearInterval(sleepTimer); sleepTimer = null; sleepEnd = 0; sleepFading = false; sleepMin = min;
  sleepGainReset();
  if (min > 0) { sleepEnd = Date.now() + min * 60000; sleepTimer = setInterval(tickSleep, 1000); }
  renderSleep();
}

/* ---------- interfaz ---------- */
const css = document.createElement('style');
css.textContent = `
.fx-open{display:flex;align-items:center;justify-content:center;gap:10px;min-height:56px;border-radius:22px;
  background:var(--glass);border:1px solid var(--glass-border);color:var(--text);font-weight:700;font-size:1rem;
  -webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);flex:none}
.fx-open:active{transform:scale(.98)}
#fxBackdrop{position:fixed;inset:0;z-index:12;background:rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .3s}
#fxBackdrop.open{opacity:1;pointer-events:auto}
#fxSheet{position:fixed;left:0;right:0;bottom:0;z-index:13;max-width:520px;margin:0 auto;max-height:88%;
  display:flex;flex-direction:column;background:rgba(20,20,30,.95);
  -webkit-backdrop-filter:blur(28px);backdrop-filter:blur(28px);
  border:1px solid var(--glass-border);border-bottom:0;border-radius:28px 28px 0 0;
  transform:translateY(110%);transition:transform .35s cubic-bezier(.2,.8,.2,1);
  padding-bottom:env(safe-area-inset-bottom,0px)}
#fxSheet.open{transform:translateY(0)}
.fx-grab{width:44px;height:5px;border-radius:5px;background:rgba(255,255,255,.3);margin:10px auto 0}
.fx-head{display:flex;justify-content:space-between;align-items:center;padding:10px 20px}
.fx-head h3{margin:0;font-size:1.05rem}
.fx-head button{color:var(--accent);font-weight:700;padding:8px}
.fx-body{overflow-y:auto;overscroll-behavior:contain;padding:0 18px 24px}
.fx-body h4{margin:22px 0 10px;font-size:.76rem;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.fx-chips{display:flex;flex-wrap:wrap;gap:8px}
.fx-chip{padding:9px 14px;border-radius:999px;background:var(--glass);border:1px solid var(--glass-border);
  font-size:.85rem;font-weight:600;color:var(--text)}
.fx-chip.on{background:var(--accent);color:#0b0b12;border-color:transparent}
.fx-eq{display:flex;justify-content:space-between;margin-top:14px}
.fx-band{display:flex;flex-direction:column;align-items:center;gap:6px;flex:1}
.fx-wrap{position:relative;width:30px;height:150px}
.fx-wrap input{position:absolute;left:50%;top:50%;width:150px;height:30px;margin:0;flex:none;
  transform:translate(-50%,-50%) rotate(-90deg);touch-action:none}
.fx-band span{font-size:.62rem;color:var(--muted)}
.fx-read{text-align:center;font-size:.85rem;color:var(--muted);margin-top:8px;min-height:1.3em}
.fx-row{display:flex;align-items:center;gap:10px;margin:6px 0}
.fx-l{width:112px;flex:none;font-size:.85rem}
.fx-v{width:78px;flex:none;text-align:right;font-size:.8rem;color:var(--muted);font-variant-numeric:tabular-nums}
.fx-desc{font-size:.78rem;color:var(--muted);margin:8px 0 0}
`;
document.head.appendChild(css);

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

const backdrop = el('div'); backdrop.id = 'fxBackdrop';
const sheet = el('aside'); sheet.id = 'fxSheet';
sheet.setAttribute('aria-label', 'Sonido y ecualizador');
sheet.innerHTML =
  '<div class="fx-grab"></div>' +
  '<div class="fx-head"><h3>Sonido</h3><div>' +
  '<button type="button" id="fxReset">Restablecer</button>' +
  '<button type="button" id="fxClose">Cerrar</button></div></div>' +
  '<div class="fx-body" id="fxBody"></div>';
document.body.append(backdrop, sheet);
const body = sheet.querySelector('#fxBody');

const syncers = [];
const syncAll = () => syncers.forEach(f => f());
function changed() { apply(); save(); syncAll(); }
const setPct = inp => {
  inp.style.setProperty('--pct', ((inp.value - inp.min) / (inp.max - inp.min) * 100) + '%');
};
const fmtDb = v => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10) + ' dB';
const h4 = t => body.appendChild(el('h4', null, t));
const desc = t => body.appendChild(el('p', 'fx-desc', t));

function row(label, key, min, max, step, fmt) {
  const r = el('div', 'fx-row');
  r.innerHTML = '<span class="fx-l">' + label + '</span><input type="range"><span class="fx-v"></span>';
  const inp = r.querySelector('input'), val = r.querySelector('.fx-v');
  inp.min = min; inp.max = max; inp.step = step;
  inp.setAttribute('aria-label', label);
  inp.addEventListener('input', () => { st[key] = parseFloat(inp.value); changed(); });
  syncers.push(() => { inp.value = st[key]; val.textContent = fmt(st[key]); setPct(inp); });
  body.appendChild(r);
}
function chips(items, isOn, pick) {
  const box = el('div', 'fx-chips');
  const btns = items.map(it => {
    const b = el('button', 'fx-chip');
    b.type = 'button';
    b.textContent = it.label;
    b.addEventListener('click', () => pick(it));
    box.appendChild(b);
    return [b, it];
  });
  syncers.push(() => btns.forEach(([b, it]) => b.classList.toggle('on', isOn(it))));
  body.appendChild(box);
}

chips(
  [{ label: 'Efectos activados', v: true }, { label: 'Desactivados (sonido original)', v: false }],
  it => st.on === it.v,
  it => { st.on = it.v; changed(); }
);

h4('Ecualizador');
chips(
  Object.keys(PRESETS).map(n => ({ label: n })),
  it => st.preset === it.label,
  it => { st.eq = PRESETS[it.label].slice(); st.preset = it.label; changed(); }
);
const eqBox = el('div', 'fx-eq');
body.appendChild(eqBox);
const eqInputs = [];
const eqRead = el('div', 'fx-read');
BANDS.forEach((f, i) => {
  const band = el('div', 'fx-band');
  const wrap = el('div', 'fx-wrap');
  const inp = document.createElement('input');
  inp.type = 'range'; inp.min = -12; inp.max = 12; inp.step = 0.5;
  inp.setAttribute('aria-label', BAND_NAMES[i]);
  inp.addEventListener('input', () => {
    st.eq[i] = parseFloat(inp.value);
    st.preset = 'Personalizado';
    changed();
    eqRead.textContent = BAND_NAMES[i] + ' · ' + fmtDb(st.eq[i]);
  });
  wrap.appendChild(inp);
  band.append(wrap, el('span', null, BAND_SHORT[i]));
  eqBox.appendChild(band);
  eqInputs.push(inp);
});
body.appendChild(eqRead);
syncers.push(() => {
  eqInputs.forEach((inp, i) => { inp.value = st.eq[i]; setPct(inp); });
  if (!eqRead.dataset.touched) eqRead.textContent = 'Preset: ' + st.preset;
});
eqBox.addEventListener('input', () => { eqRead.dataset.touched = '1'; });
chips([{ label: 'x' }], () => false, () => {}); body.lastChild.remove(); syncers.pop();

h4('Tono y nivel');
row('Preamplificador', 'pre', -12, 12, 0.5, fmtDb);
row('Graves', 'bass', -12, 12, 0.5, fmtDb);
row('Agudos', 'treble', -12, 12, 0.5, fmtDb);
row('Balance', 'balance', -100, 100, 1, v => v === 0 ? 'Centro' : (v < 0 ? 'Izq ' + (-v) : 'Der ' + v));
row('Volumen general', 'volume', 0, 150, 1, v => v + ' %');

h4('Ambiente (reverb)');
chips(
  Object.keys(ROOMS).map(k => ({ label: ROOMS[k].name, k })),
  it => st.room === it.k,
  it => { st.room = it.k; if (st.reverb === 0) st.reverb = 25; changed(); }
);
row('Cantidad', 'reverb', 0, 100, 1, v => v === 0 ? 'Apagado' : v + ' %');

h4('Espacial 8D');
row('Intensidad', 'spatial', 0, 100, 1, v => v === 0 ? 'Apagado' : v + ' %');
row('Velocidad de giro', 'spatialSpeed', 0.03, 0.5, 0.01, v => 'cada ' + Math.round(1 / v) + ' s');
desc('El sonido viaja de un oído al otro. Se disfruta mejor con auriculares.');

h4('Nivelador de volumen');
chips(
  [{ label: 'Apagado', v: false }, { label: 'Encendido', v: true }],
  it => st.comp === it.v,
  it => { st.comp = it.v; changed(); }
);
desc('Iguala las partes fuertes y suaves de cada canción. Si sube mucho el volumen, bájalo en "Volumen general".');

h4('Velocidad');
row('Velocidad', 'speed', 0.5, 2, 0.05, v => v.toFixed(2) + 'x');
chips(
  [{ label: 'Mantener el tono', v: true }, { label: 'Cambiar el tono', v: false }],
  it => st.pitch === it.v,
  it => { st.pitch = it.v; changed(); }
);

h4('Fundido entre canciones');
chips(
  [{ label: 'Apagado', v: 0 }, { label: '2 s', v: 2 }, { label: '4 s', v: 4 }, { label: '6 s', v: 6 }],
  it => st.fade === it.v,
  it => { st.fade = it.v; fadeOutDone = false; fadeGainTo(1); changed(); }
);
desc('Sube el volumen al empezar cada canción y lo baja al terminar.');

h4('Temporizador para dormir');
chips(
  [{ label: '15 min', m: 15 }, { label: '30 min', m: 30 }, { label: '45 min', m: 45 },
   { label: '60 min', m: 60 }, { label: '90 min', m: 90 }, { label: 'Cancelar', m: 0 }],
  it => it.m > 0 && sleepMin === it.m,
  it => { setSleep(it.m); syncAll(); }
);
sleepInfo = el('p', 'fx-desc');
body.appendChild(sleepInfo);
syncers.push(renderSleep);
desc('Tus ajustes se guardan solos.');

const openBtn = el('button', 'fx-open',
  '<svg class="ico" viewBox="0 0 24 24"><path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"/></svg><span>Sonido y ecualizador</span>');
openBtn.type = 'button';
app.appendChild(openBtn);

const openFx = () => { sheet.classList.add('open'); backdrop.classList.add('open'); };
const closeFx = () => { sheet.classList.remove('open'); backdrop.classList.remove('open'); };
openBtn.addEventListener('click', openFx);
backdrop.addEventListener('click', closeFx);
sheet.querySelector('#fxClose').addEventListener('click', closeFx);
sheet.querySelector('#fxReset').addEventListener('click', () => {
  st = clone(DEFAULTS);
  eqRead.dataset.touched = '';
  fadeOutDone = false; fadeGainTo(1);
  changed();
});

syncAll();
applySpeed();
})();
