(() => {
'use strict';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const audio = $('audio'), fileInput = $('fileInput');
const coverEl = $('cover'), coverWrap = $('coverWrap');
const titleEl = $('title'), artistEl = $('artist'), albumEl = $('album');
const curEl = $('cur'), durEl = $('dur'), seek = $('seek');
const playBtn = $('playBtn'), prevBtn = $('prevBtn'), nextBtn = $('nextBtn');
const shuffleBtn = $('shuffleBtn'), queueBtn = $('queueBtn');
const sheet = $('sheet'), backdrop = $('backdrop'), list = $('list');
const countEl = $('count'), bgStack = $('bgStack'), viz = $('viz');
const themeMeta = document.querySelector('meta[name="theme-color"]');

const DEFAULT_COVER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
  '<stop offset="0" stop-color="#7c3aed"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>' +
  '<rect width="400" height="400" fill="url(#g)"/><circle cx="200" cy="200" r="130" fill="rgba(255,255,255,.12)"/>' +
  '<ellipse cx="165" cy="262" rx="40" ry="30" fill="#fff"/><rect x="198" y="112" width="14" height="150" fill="#fff"/>' +
  '<path d="M212 112c42 10 72 32 60 82c-12-28-34-38-60-42z" fill="#fff"/></svg>');

const PALETTES = {
  violeta: { h: 262, s: 70, c: 'hsl(262 70% 62%)' },
  azul:    { h: 215, s: 75, c: 'hsl(215 75% 58%)' },
  verde:   { h: 150, s: 60, c: 'hsl(150 60% 45%)' },
  rosa:    { h: 330, s: 75, c: 'hsl(330 75% 62%)' },
  naranja: { h: 25,  s: 85, c: 'hsl(25 85% 55%)' },
  rojo:    { h: 2,   s: 75, c: 'hsl(2 75% 55%)' }
};

const tracks = [];
let current = -1, shuffle = false, seeking = false;
let history = [], playedSet = new Set(), errorStreak = 0, themeToken = 0;
let accentCss = '#a78bfa', accent2Css = '#f472b6';
let themeMode = 'auto';
try { themeMode = localStorage.getItem('mm-theme') || 'auto'; } catch (e) {}
if (themeMode !== 'auto' && !PALETTES[themeMode]) themeMode = 'auto';

/* ---------- estilos extra (se agregan desde aquí) ---------- */
(function addExtraCss() {
  const st = document.createElement('style');
  st.textContent = `
  .themes{display:flex;gap:10px;align-items:center;overflow-x:auto;padding:2px 2px 4px}
  .theme-auto{flex:none;height:36px;padding:0 14px;border-radius:999px;background:var(--glass);
    border:1px solid var(--glass-border);font-size:.85rem;font-weight:600;color:var(--text)}
  .theme-auto.on{background:var(--accent);color:#0b0b12;border-color:transparent}
  .theme-dot{flex:none;width:36px;height:36px;border-radius:50%;border:2px solid rgba(255,255,255,.25)}
  .theme-dot.on{border-color:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.28)}
  .head-actions{display:flex;align-items:center;gap:4px}
  .sheet-head .clear-btn{color:#ff8a8a}
  .item .info{flex:1}
  .item .del{margin-left:auto;flex:none;width:38px;height:38px;border-radius:50%;color:var(--muted);font-size:1.1rem}
  .item .del:active{background:rgba(255,255,255,.14)}
  #toast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 24px);
    transform:translate(-50%,20px);background:rgba(30,30,42,.96);color:#fff;padding:12px 18px;
    border-radius:999px;font-size:.9rem;opacity:0;pointer-events:none;transition:.3s;z-index:30;
    max-width:90%;text-align:center}
  #toast.show{opacity:1;transform:translate(-50%,0)}
  `;
  document.head.appendChild(st);
})();

/* ---------- utilidades ---------- */
const fmt = s => {
  if (!isFinite(s) || s < 0) s = 0;
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
};
const updateCount = () => {
  const n = tracks.length;
  countEl.textContent = n + (n === 1 ? ' canción' : ' canciones');
};
let toastTimer;
function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- base de datos (guardar canciones) ---------- */
const DB_NAME = 'mi-musica-db', STORE = 'songs';
let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('sin indexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
function tx(mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    let result;
    const r = fn(t.objectStore(STORE));
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const dbPut = rec => tx('readwrite', s => s.put(rec));
const dbDelete = id => tx('readwrite', s => s.delete(id));
const dbClear = () => tx('readwrite', s => s.clear());
const dbAll = () => tx('readonly', s => s.getAll());

let saveWarned = false;
async function saveTrack(t) {
  try {
    const rec = {
      name: t.name, size: t.size, blob: t.blob,
      title: t.title, artist: t.artist, album: t.album,
      cover: t.coverBlob || null
    };
    if (t.id != null) rec.id = t.id;
    t.id = await dbPut(rec);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) {
    if (!saveWarned) { saveWarned = true; toast('No se pudo guardar. Quizá falta espacio.'); }
  }
}
async function loadLibrary() {
  let rows = [];
  try { rows = await dbAll(); } catch (e) { return; }
  if (!rows || !rows.length) return;
  rows.sort((a, b) => a.id - b.id);
  for (const r of rows) {
    if (!r.blob) continue;
    tracks.push({
      id: r.id, name: r.name, size: r.size, blob: r.blob,
      url: URL.createObjectURL(r.blob),
      title: r.title || String(r.name || '').replace(/\.[^.]+$/, ''),
      artist: r.artist || 'Artista desconocido',
      album: r.album || '',
      coverBlob: r.cover || null,
      cover: r.cover ? URL.createObjectURL(r.cover) : null,
      theme: null
    });
  }
  updateCount();
  renderList();
  if (current === -1 && tracks.length) loadTrack(0, false);
}

/* ---------- Web Audio ---------- */
let actx = null, analyser = null, freq = null;
function initAudio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = new AC();
    analyser = actx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    const src = actx.createMediaElementSource(audio);
    src.connect(analyser);
    analyser.connect(actx.destination);
    freq = new Uint8Array(analyser.frequencyBinCount);
  }
  if (actx.state === 'suspended') actx.resume();
}
['click', 'touchend'].forEach(ev => document.addEventListener(ev, initAudio, { passive: true }));

/* ---------- tema de color ---------- */
function rgb2hs(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  const l = (mx + mn) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return { h: Math.round(h), s: Math.round(s * 100) };
}
function colorsFrom(url) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        let r = 0, gg = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          const sat = (mx - mn) / (mx || 1);
          const lum = (R + G + B) / 765;
          const wt = 0.05 + sat * sat * 3 + (lum > 0.15 && lum < 0.9 ? 0.2 : 0);
          r += R * wt; gg += G * wt; b += B * wt; w += wt;
        }
        res(rgb2hs(r / w, gg / w, b / w));
      } catch (e) { res(null); }
    };
    img.onerror = () => res(null);
    img.src = url;
  });
}
async function getTheme(t) {
  if (t.theme) return t.theme;
  let th = null;
  if (t.cover) th = await colorsFrom(t.cover);
  if (!th) th = { h: 262, s: 70 };
  t.theme = th;
  return th;
}
function setTheme(h, s) {
  s = Math.min(85, s < 15 ? 15 : Math.max(s, 45));
  accentCss = `hsl(${h} ${s}% 66%)`;
  accent2Css = `hsl(${(h + 45) % 360} ${s}% 60%)`;
  root.style.setProperty('--accent', accentCss);
  root.style.setProperty('--accent2', accent2Css);
  if (themeMeta) themeMeta.content = `hsl(${h} 40% 9%)`;
}
function setBackground(t, h, s) {
  s = Math.min(85, s < 15 ? 15 : Math.max(s, 45));
  const layer = document.createElement('div');
  layer.className = 'bg-layer';
  const grad = `radial-gradient(circle at 25% 20%, hsl(${h} ${s}% 45%) 0%, transparent 60%), ` +
               `radial-gradient(circle at 80% 85%, hsl(${(h + 45) % 360} ${s}% 40%) 0%, transparent 55%), #0b0b12`;
  layer.style.background = (t && t.cover ? `url("${t.cover}") center/cover no-repeat, ` : '') + grad;
  const olds = Array.from(bgStack.children);
  bgStack.appendChild(layer);
  requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add('show')));
  setTimeout(() => olds.forEach(o => o.remove()), 1200);
}
function refreshTheme(t) {
  const token = ++themeToken;
  if (themeMode !== 'auto') {
    const p = PALETTES[themeMode];
    setTheme(p.h, p.s);
    setBackground(null, p.h, p.s);
    return;
  }
  if (!t) { setTheme(262, 70); setBackground(null, 262, 70); return; }
  getTheme(t).then(th => {
    if (token !== themeToken) return;
    setTheme(th.h, th.s);
    setBackground(t, th.h, th.s);
  });
}
function markTheme() {
  document.querySelectorAll('#themes [data-k]').forEach(b => b.classList.toggle('on', b.dataset.k === themeMode));
}
function setMode(k) {
  themeMode = k;
  try { localStorage.setItem('mm-theme', k); } catch (e) {}
  markTheme();
  refreshTheme(tracks[current] || null);
}

/* ---------- lectura de etiquetas ---------- */
function readTags(t) {
  return new Promise(resolve => {
    if (!window.jsmediatags) return resolve();
    try {
      window.jsmediatags.read(t.blob, {
        onSuccess: tag => {
          const g = (tag && tag.tags) || {};
          if (g.title) t.title = g.title;
          if (g.artist) t.artist = g.artist;
          if (g.album) t.album = g.album;
          const p = g.picture;
          if (p && p.data && p.data.length) {
            try {
              t.coverBlob = new Blob([new Uint8Array(p.data)], { type: p.format || 'image/jpeg' });
              t.cover = URL.createObjectURL(t.coverBlob);
            } catch (e) {}
          }
          resolve();
        },
        onError: () => resolve()
      });
    } catch (e) { resolve(); }
  });
}
async function loadTagsFor(items) {
  for (const t of items) {
    if (!tracks.includes(t)) continue;
    await readTags(t);
    if (tracks[current] === t) updateUI(t);
    scheduleRender();
    await saveTrack(t);
  }
}

/* ---------- interfaz ---------- */
function setMedia(t) {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, album: t.album || '',
      artwork: t.cover ? [{ src: t.cover, sizes: '512x512', type: 'image/jpeg' }] : []
    });
  } catch (e) {}
}
function updateUI(t) {
  titleEl.textContent = t.title;
  artistEl.textContent = t.artist;
  albumEl.textContent = t.album || '';
  coverEl.src = t.cover || DEFAULT_COVER;
  document.title = t.title + ' · ' + t.artist;
  setMedia(t);
  refreshTheme(t);
  list.querySelectorAll('.item').forEach(li => li.classList.toggle('active', +li.dataset.i === current));
}
function showIdle() {
  coverEl.src = DEFAULT_COVER;
  refreshTheme(null);
}

let renderTimer;
function scheduleRender() { clearTimeout(renderTimer); renderTimer = setTimeout(renderList, 200); }
function renderList() {
  const st = list.scrollTop;
  list.textContent = '';
  if (!tracks.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'La cola está vacía';
    list.appendChild(li);
    return;
  }
  const frag = document.createDocumentFragment();
  tracks.forEach((t, i) => {
    const li = document.createElement('li');
    li.className = 'item' + (i === current ? ' active' : '');
    li.dataset.i = i;
    const img = document.createElement('img');
    img.src = t.cover || DEFAULT_COVER; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
    const d = document.createElement('div'); d.className = 'info';
    const a = document.createElement('strong'); a.textContent = t.title;
    const b = document.createElement('span'); b.textContent = t.artist + (t.album ? ' · ' + t.album : '');
    d.append(a, b);
    const del = document.createElement('button');
    del.className = 'del'; del.type = 'button'; del.textContent = '✕';
    del.setAttribute('aria-label', 'Quitar canción');
    li.append(img, d, del);
    frag.appendChild(li);
  });
  list.appendChild(frag);
  list.scrollTop = st;
}

/* ---------- reproducción ---------- */
function loadTrack(i, play) {
  if (i < 0 || i >= tracks.length) return;
  current = i;
  playedSet.add(i);
  const t = tracks[i];
  audio.src = t.url;
  curEl.textContent = '0:00';
  durEl.textContent = '0:00';
  setSeek(0);
  updateUI(t);
  if (play) { initAudio(); audio.play().catch(() => {}); }
}
function resetPlayer() {
  current = -1;
  history = [];
  playedSet.clear();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  titleEl.textContent = 'Nada sonando';
  artistEl.textContent = 'Elige canciones para empezar';
  albumEl.textContent = '';
  document.title = 'Mi Música';
  curEl.textContent = '0:00';
  durEl.textContent = '0:00';
  setSeek(0);
  setPlayIcon(false);
  showIdle();
}
function removeTrack(i) {
  const t = tracks[i];
  if (!t) return;
  const wasCurrent = i === current, wasPlaying = !audio.paused;
  if (t.id != null) dbDelete(t.id).catch(() => {});
  tracks.splice(i, 1);
  history = [];
  playedSet.clear();
  if (!tracks.length) resetPlayer();
  else if (wasCurrent) loadTrack(Math.min(i, tracks.length - 1), wasPlaying);
  else { if (i < current) current--; playedSet.add(current); }
  URL.revokeObjectURL(t.url);
  if (t.cover) URL.revokeObjectURL(t.cover);
  updateCount();
  renderList();
  toast('Canción quitada');
}
async function clearAll() {
  if (!tracks.length) return;
  if (!confirm('¿Quitar todas las canciones guardadas en la app? (No se borran de tu celular)')) return;
  tracks.forEach(t => { URL.revokeObjectURL(t.url); if (t.cover) URL.revokeObjectURL(t.cover); });
  tracks.length = 0;
  resetPlayer();
  updateCount();
  renderList();
  closeQueue();
  try { await dbClear(); } catch (e) {}
  toast('Biblioteca vaciada');
}
function nextIndex() {
  const n = tracks.length;
  if (!n) return -1;
  if (shuffle) {
    if (n === 1) return 0;
    let pool = tracks.map((_, i) => i).filter(i => !playedSet.has(i) && i !== current);
    if (!pool.length) {
      playedSet.clear();
      pool = tracks.map((_, i) => i).filter(i => i !== current);
    }
    return pool[Math.floor(Math.random() * pool.length)];
  }
  return (current + 1) % n;
}
function next() {
  const i = nextIndex();
  if (i < 0) return;
  if (current >= 0) { history.push(current); if (history.length > 200) history.shift(); }
  loadTrack(i, true);
}
function prev() {
  if (current < 0) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  let i;
  if (history.length) i = history.pop();
  else i = (current - 1 + tracks.length) % tracks.length;
  loadTrack(i, true);
}
function togglePlay() {
  initAudio();
  if (current === -1) {
    if (tracks.length) loadTrack(0, true);
    else fileInput.click();
    return;
  }
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
}

function setSeek(r) {
  if (!isFinite(r) || r < 0) r = 0;
  seek.value = Math.round(r * 1000);
  seek.style.setProperty('--pct', (r * 100) + '%');
}
function setPlayIcon(p) {
  playBtn.querySelector('use').setAttribute('href', p ? '#i-pause' : '#i-play');
  coverWrap.classList.toggle('playing', p);
}

/* ---------- eventos del audio ---------- */
audio.addEventListener('play', () => { initAudio(); setPlayIcon(true); startViz(); });
audio.addEventListener('pause', () => setPlayIcon(false));
audio.addEventListener('playing', () => { errorStreak = 0; });
audio.addEventListener('loadedmetadata', () => { durEl.textContent = fmt(audio.duration); });
audio.addEventListener('timeupdate', () => {
  if (seeking) return;
  curEl.textContent = fmt(audio.currentTime);
  setSeek(audio.currentTime / audio.duration);
});
audio.addEventListener('ended', () => {
  if (!shuffle && current === tracks.length - 1) { loadTrack(0, false); return; }
  next();
});
audio.addEventListener('error', () => {
  if (current < 0 || tracks.length < 2) return;
  if (++errorStreak < tracks.length) setTimeout(next, 400);
});

seek.addEventListener('input', () => {
  seeking = true;
  const r = seek.value / 1000;
  seek.style.setProperty('--pct', (r * 100) + '%');
  curEl.textContent = fmt(r * (audio.duration || 0));
});
seek.addEventListener('change', () => {
  if (isFinite(audio.duration)) audio.currentTime = (seek.value / 1000) * audio.duration;
  seeking = false;
});

/* ---------- botones ---------- */
playBtn.addEventListener('click', togglePlay);
nextBtn.addEventListener('click', () => { initAudio(); next(); });
prevBtn.addEventListener('click', () => { initAudio(); prev(); });
shuffleBtn.addEventListener('click', () => {
  shuffle = !shuffle;
  shuffleBtn.classList.toggle('on', shuffle);
  shuffleBtn.setAttribute('aria-pressed', String(shuffle));
  playedSet.clear();
  if (current >= 0) playedSet.add(current);
});

function openQueue() {
  sheet.classList.add('open'); backdrop.classList.add('open');
  const a = list.querySelector('.active');
  if (a) a.scrollIntoView({ block: 'center' });
}
function closeQueue() { sheet.classList.remove('open'); backdrop.classList.remove('open'); }
queueBtn.addEventListener('click', openQueue);
$('closeQueue').addEventListener('click', closeQueue);
backdrop.addEventListener('click', closeQueue);
list.addEventListener('click', e => {
  const li = e.target.closest('.item');
  if (!li) return;
  initAudio();
  const i = +li.dataset.i;
  if (e.target.closest('.del')) { removeTrack(i); return; }
  if (i === current) {
    if (audio.paused) audio.play().catch(() => {});
  } else {
    if (current >= 0) history.push(current);
    loadTrack(i, true);
  }
  closeQueue();
});

fileInput.addEventListener('change', () => {
  const files = Array.from(fileInput.files || []);
  const added = [];
  for (const f of files) {
    if (tracks.some(t => t.name === f.name && t.size === f.size)) continue;
    const t = {
      id: null, name: f.name, size: f.size, blob: f, url: URL.createObjectURL(f),
      title: f.name.replace(/\.[^.]+$/, ''), artist: 'Artista desconocido',
      album: '', cover: null, coverBlob: null, theme: null
    };
    tracks.push(t);
    added.push(t);
  }
  fileInput.value = '';
  if (!added.length) { toast('Esas canciones ya estaban agregadas'); return; }
  updateCount();
  renderList();
  if (current === -1) loadTrack(tracks.indexOf(added[0]), true);
  loadTagsFor(added);
});

/* ---------- Media Session (controles de pantalla bloqueada) ---------- */
if ('mediaSession' in navigator) {
  const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch (e) {} };
  set('play', () => { initAudio(); audio.play().catch(() => {}); });
  set('pause', () => audio.pause());
  set('previoustrack', prev);
  set('nexttrack', next);
  set('seekto', d => { if (d && isFinite(d.seekTime)) audio.currentTime = d.seekTime; });
}

/* ---------- visualizador ---------- */
const g2 = viz.getContext('2d');
const BARS = 36, USABLE = 72;
const bars = new Array(BARS).fill(0);
let raf = 0;

function sizeCanvas() {
  const r = viz.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  viz.width = Math.max(1, Math.floor(r.width * dpr));
  viz.height = Math.max(1, Math.floor(r.height * dpr));
}
function drawBar(x, y, w, h) {
  g2.beginPath();
  if (g2.roundRect) g2.roundRect(x, y, w, h, Math.min(w / 2, h / 2)); else g2.rect(x, y, w, h);
  g2.fill();
}
function draw() {
  raf = 0;
  const w = viz.width, h = viz.height;
  g2.clearRect(0, 0, w, h);
  const playing = !audio.paused && analyser && actx && actx.state === 'running';
  if (playing) analyser.getByteFrequencyData(freq);

  const slot = w / BARS, bw = slot * 0.68, minH = Math.max(4, h * 0.06);
  const grad = g2.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, accent2Css);
  grad.addColorStop(1, accentCss);
  g2.fillStyle = grad;

  let alive = false;
  for (let i = 0; i < BARS; i++) {
    let target = 0;
    if (playing) {
      const idx = Math.floor(Math.pow(i / BARS, 1.6) * (USABLE - 1)) + 1;
      target = Math.pow(freq[idx] / 255, 1.3);
    }
    bars[i] += (target - bars[i]) * (target > bars[i] ? 0.55 : 0.12);
    if (bars[i] > 0.01) alive = true;
    const bh = Math.min(h, minH + bars[i] * (h - minH));
    drawBar(i * slot + (slot - bw) / 2, h - bh, bw, bh);
  }
  if (playing || alive) raf = requestAnimationFrame(draw);
}
function startViz() { if (!raf) raf = requestAnimationFrame(draw); }
window.addEventListener('resize', () => { sizeCanvas(); startViz(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) startViz(); });

/* ---------- elementos extra (colores y vaciar) ---------- */
function buildExtras() {
  const pick = document.querySelector('.pick');
  const row = document.createElement('div');
  row.className = 'themes';
  row.id = 'themes';
  const auto = document.createElement('button');
  auto.type = 'button';
  auto.className = 'theme-auto';
  auto.dataset.k = 'auto';
  auto.textContent = 'Auto (carátula)';
  row.appendChild(auto);
  Object.keys(PALETTES).forEach(k => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'theme-dot';
    b.dataset.k = k;
    b.style.background = PALETTES[k].c;
    b.setAttribute('aria-label', 'Tema ' + k);
    row.appendChild(b);
  });
  pick.insertAdjacentElement('afterend', row);
  row.addEventListener('click', e => {
    const b = e.target.closest('[data-k]');
    if (b) setMode(b.dataset.k);
  });
  markTheme();

  const head = document.querySelector('.sheet-head');
  const close = $('closeQueue');
  const wrap = document.createElement('div');
  wrap.className = 'head-actions';
  const clr = document.createElement('button');
  clr.type = 'button';
  clr.className = 'clear-btn';
  clr.textContent = 'Vaciar';
  clr.addEventListener('click', clearAll);
  head.appendChild(wrap);
  wrap.append(clr, close);
}

/* ---------- inicio ---------- */
buildExtras();
sizeCanvas();
updateCount();
renderList();
showIdle();
startViz();
loadLibrary();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
})();
