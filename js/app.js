import { LANGS, LEVELS, DECKS, getDeck, levelsFor, decksFor, levelName } from './decks/index.js';
import { firebaseConfig } from './firebase-config.js';
import { isFirebaseConfigured, initFirebase, createLocalStore, createFirestoreStore } from './store.js';
import {
  review, practiceReview, deckStats, buildSession, buildFreeSession, shuffle,
  defaultStats, updateStreak, visibleStreak, NEW_PER_SESSION, KNOWN_BOX, SESSION_SIZE, INTERVALS, DAY,
} from './srs.js';
import { checkAnswer, speakable } from './grading.js';
import { flag } from './flags.js';
import { confetti, originOf } from './confetti.js';
import { reviewSentence, aiErrorMessage } from './ai.js';

const app = document.getElementById('app');
const PREFS_KEY = 'idiomas:prefs';
const MODES = { flash: 'Tarjetas', mc: 'Opción múltiple', type: 'Escribir' };

const state = {
  fb: null,
  authListening: false,
  store: null,
  ready: false,      // progreso y perfil cargados: ya se puede navegar
  progress: {},
  stats: defaultStats(),
  levels: null,      // { en: 'B2', it: 'A1', es: null } — null = no lo estudia
  prefs: loadPrefs(),
  session: null,
  lastStart: null,
  wordsTab: 'known',
  view: 'loading',
};

// ---------- utilidades ----------
function loadPrefs() {
  const base = { dir: 'rec', localMode: false, sentences: {} }; // sentences: { en: false } = sin frase propia
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
  } catch {
    return base;
  }
}
function savePrefs() {
  localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function render(view, html) {
  if (state.view !== view) window.scrollTo(0, 0);
  state.view = view;
  app.innerHTML = html;
  const f = app.querySelector('[data-autofocus]');
  if (f) f.focus({ preventScroll: true });
}

function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 4000);
}

const canSpeak = 'speechSynthesis' in window;

function speak(text, lang) {
  if (!canSpeak || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = 0.95;
  const voices = speechSynthesis.getVoices();
  const norm = v => v.lang.replace('_', '-');
  u.voice = voices.find(v => norm(v) === lang) || voices.find(v => norm(v).startsWith(lang.slice(0, 2))) || null;
  speechSynthesis.speak(u);
}

function speakBtn(text, langCode, small = false) {
  if (!canSpeak || langCode === 'es') return '';
  return `<button type="button" class="icon${small ? ' sm' : ''}" data-action="speak" data-text="${esc(speakable(text))}" data-lang="${LANGS[langCode].tts}" aria-label="Escuchar pronunciación" title="Escuchar">🔊</button>`;
}

// Confeti al acertar, con el color del idioma. Se calcula el origen antes de volver a pintar.
function celebrate(el, opts = {}) {
  const box = document.querySelector('.practice, .summary');
  const color = box ? getComputedStyle(box).getPropertyValue('--lang').trim() : '';
  confetti({ ...originOf(el), colors: color ? [color, color] : [], ...opts });
}

const ipa = (item, cls = '') => item.p ? `<span class="ipa${cls ? ' ' + cls : ''}" title="Pronunciación (AFI)">/${esc(item.p)}/</span>` : '';

function authError(e) {
  const map = {
    'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase (Authentication → Settings → Authorized domains).',
    'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.',
    'auth/network-request-failed': 'Sin conexión. Inténtalo de nuevo.',
    'auth/operation-not-allowed': 'El acceso con Google no está habilitado en Firebase (Authentication → Sign-in method).',
  };
  return map[e.code] || `No se pudo iniciar sesión (${e.code || e.message}).`;
}

const studied = () => Object.keys(LANGS).filter(code => state.levels?.[code]);
const available = () => Object.keys(LANGS).filter(code => !state.levels?.[code]);

// Todas las palabras vistas de un idioma (de cualquier nivel), sin repetir términos.
function wordsOf(code) {
  const byTerm = new Map();
  for (const deck of DECKS.filter(d => d.lang === code)) {
    const prog = state.progress[deck.id] || {};
    for (const item of deck.items) {
      const st = prog[item.id];
      if (!st) continue;
      const prev = byTerm.get(item.t);
      if (!prev || st.b > prev.st.b) byTerm.set(item.t, { item, deck, st });
    }
  }
  return [...byTerm.values()];
}

function langSummary(code, now = Date.now()) {
  let due = 0, fresh = 0;
  for (const d of decksFor(code, state.levels[code])) {
    const s = deckStats(d, state.progress[d.id], now);
    due += s.due;
    fresh += Math.min(s.new, NEW_PER_SESSION);
  }
  const words = wordsOf(code);
  const known = words.filter(w => w.st.b >= KNOWN_BOX).length;
  return { due, fresh, known, learning: words.length - known };
}

// ---------- navegación (rutas con #, para que funcione el botón atrás del celular) ----------
// #/            inicio (banderas)          #/agregar      añadir idioma
// #/it          página del idioma          #/it/nivel     elegir nivel
// #/it/palabras mis palabras               #/it/ronda     práctica en curso
function go(hash, replace = false) {
  if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState']({ app: true }, '', hash);
  route();
}

function goBack(fallback) {
  if (history.state?.app) history.back();
  else go(fallback, true);
}

function route() {
  if (!state.ready) return;
  const [code, sub] = location.hash.replace(/^#\/?/, '').split('/');
  if (state.session && sub !== 'ronda') closeSession();

  if (!code) return studied().length ? renderHome() : renderAdd(true);
  if (code === 'agregar') return available().length ? renderAdd(false) : go('#/', true);
  if (!LANGS[code]) return go('#/', true);
  if (sub === 'nivel') return renderLevel(code);
  if (!state.levels?.[code]) return go('#/', true);
  if (sub === 'palabras') return renderWords(code);
  if (sub === 'ronda') {
    const s = state.session;
    if (!s || s.ctx.lang !== code) return go(`#/${code}`, true);
    return s.idx >= s.queue.length ? renderSummary() : renderPractice();
  }
  return renderLang(code);
}

window.addEventListener('popstate', route);

// ---------- arranque y sesión de usuario ----------
async function boot() {
  state.ready = false;
  if (state.prefs.localMode) return enter(createLocalStore());
  if (!isFirebaseConfigured(firebaseConfig)) return renderLogin({ configured: false });

  render('loading', '<p class="loading">Conectando…</p>');
  try {
    state.fb = await initFirebase(firebaseConfig);
  } catch (e) {
    console.error(e);
    return renderLogin({ configured: false, error: 'No se pudo cargar Firebase. Revisa tu conexión.' });
  }

  if (state.authListening) {
    const u = state.fb.auth.currentUser;
    return u ? enter(createFirestoreStore(state.fb, u)) : renderLogin({ configured: true });
  }
  state.authListening = true;
  state.fb.authMod.onAuthStateChanged(state.fb.auth, user => {
    if (state.prefs.localMode) return;
    if (user) enter(createFirestoreStore(state.fb, user));
    else {
      state.store = null;
      state.ready = false;
      renderLogin({ configured: true });
    }
  });
}

async function enter(store) {
  state.store = store;
  state.session = null;
  state.ready = false;
  render('loading', '<p class="loading">Cargando tu progreso…</p>');
  try {
    const [progress, profile] = await Promise.all([store.loadProgress(DECKS.map(d => d.id)), store.loadProfile()]);
    state.progress = progress;
    state.stats = { ...defaultStats(), ...(profile.stats || {}) };
    state.levels = profile.levels || null;
  } catch (e) {
    console.error(e);
    toast('No se pudo cargar el progreso: ' + (e.message || e));
    state.progress = {};
    state.stats = defaultStats();
    state.levels = null;
  }
  state.ready = true;
  route();
}

function saveLevels() {
  state.store.saveLevels(state.levels).catch(err => {
    console.error(err);
    toast('No se pudo guardar el nivel: ' + (err.message || err));
  });
}

// ---------- vistas ----------
function renderLogin({ configured, error }) {
  render('login', `
    <section class="login">
      <div class="logo">Aa</div>
      <h1>Idiomas</h1>
      <p class="muted">Practica vocabulario a tu nivel, con repaso espaciado: inglés, italiano y español culto.</p>
      ${configured
        ? '<button class="btn primary big" data-action="google" data-autofocus>Entrar con Google</button>'
        : '<div class="notice">Firebase aún no está configurado. Edita <code>js/firebase-config.js</code> (ver README) para activar el acceso con Google.</div>'}
      <button class="btn" data-action="local">Probar sin cuenta</button>
      <p class="small muted">Sin cuenta, el progreso se guarda solo en este navegador.</p>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
    </section>`);
}

function topBar(back) {
  const local = state.store.kind === 'local';
  const streak = visibleStreak(state.stats);
  return `
    <header class="top">
      ${back
        ? `<button class="btn link back" data-action="back" data-to="${back.to}">← ${esc(back.label)}</button>`
        : '<div class="brand">Idiomas</div>'}
      <div class="user">
        <span class="streak" title="Días seguidos practicando (mejor: ${state.stats.best})">🔥 ${plural(streak, 'día', 'días')}</span>
        ${back ? '' : `<span class="muted name">${esc(state.store.userName)}</span>
        <button class="btn link" data-action="logout">${local ? 'Salir' : 'Cerrar sesión'}</button>`}
      </div>
    </header>`;
}

function renderHome() {
  const local = state.store.kind === 'local';
  const now = Date.now();
  const tiles = studied().map(code => {
    const L = LANGS[code];
    const lv = state.levels[code];
    const s = langSummary(code, now);
    const todo = s.due ? `${s.due} por repasar` : s.fresh ? `${s.fresh} nuevas` : 'Al día ✓';
    return `
      <button class="lang-tile" data-action="go" data-to="#/${code}" style="--lang: var(--${code})">
        ${flag(code, 'lg')}
        <span class="lt-name">${esc(L.name)}</span>
        <span class="lt-level">${esc(lv)} · ${esc(levelName(code, lv))}</span>
        <span class="lt-stats"><span class="lt-todo${s.due ? ' due' : ''}">${todo}</span><span>${plural(s.known, 'aprendida', 'aprendidas')}</span></span>
      </button>`;
  }).join('');
  const add = available().length
    ? `<button class="lang-tile add" data-action="go" data-to="#/agregar"><span class="plus">+</span><span class="lt-name">Añadir idioma</span></button>`
    : '';

  render('home', `
    ${topBar()}
    ${local ? `<div class="banner"><span>Modo local: el progreso se guarda solo en este navegador.</span>${isFirebaseConfigured(firebaseConfig) ? '<button class="btn link" data-action="logout">Entrar con Google</button>' : ''}</div>` : ''}
    <h1 class="page-title">Tus idiomas</h1>
    <div class="lang-grid">${tiles}${add}</div>
    <p class="small muted">Respuestas totales: ${state.stats.answers} · Aciertos: ${state.stats.answers ? Math.round((state.stats.correct / state.stats.answers) * 100) : 0}% · Rondas: ${state.stats.sessions}</p>`);
}

function renderAdd(first) {
  const list = available();
  const tiles = list.map(code => {
    const L = LANGS[code];
    return `
      <button class="lang-tile" data-action="go" data-to="#/${code}/nivel" style="--lang: var(--${code})">
        ${flag(code, 'lg')}
        <span class="lt-name">${esc(L.name)}</span>
        <span class="lt-level">${L.native ? 'Para hablantes nativos' : `${levelsFor(code)[0]} – ${levelsFor(code).at(-1)}`}</span>
      </button>`;
  }).join('');
  render('add', `
    ${first ? `<header class="top"><div class="brand">Idiomas</div><div class="user"><span class="muted name">${esc(state.store.userName)}</span><button class="btn link" data-action="logout">${state.store.kind === 'local' ? 'Salir' : 'Cerrar sesión'}</button></div></header>` : topBar({ to: '#/', label: 'Idiomas' })}
    <h1 class="page-title">${first ? '¿Qué idioma quieres practicar?' : 'Añadir idioma'}</h1>
    ${first ? '<p class="muted intro">Elige uno para empezar. Después podrás añadir más desde el inicio.</p>' : ''}
    ${list.length ? `<div class="lang-grid">${tiles}</div>` : '<p class="muted">Ya estudias todos los idiomas disponibles.</p>'}`);
}

function renderLevel(code) {
  const L = LANGS[code];
  const current = state.levels?.[code] || '';
  const adding = !current;
  const opts = levelsFor(code).map(lv => {
    const on = current === lv;
    return `<button type="button" class="level-opt${on ? ' active' : ''}" data-action="setLevel" data-lang="${code}" data-level="${lv}" aria-pressed="${on}">
      <strong>${esc(lv)}</strong><span>${esc(levelName(code, lv))}</span></button>`;
  }).join('');
  render('level', `
    ${topBar({ to: adding ? '#/agregar' : `#/${code}`, label: adding ? 'Volver' : L.name })}
    <section class="levels-page" style="--lang: var(--${code})">
      <div class="lang-head">${flag(code, 'lg')}<h1>${esc(L.name)}</h1></div>
      <p class="muted">${adding ? '¿Cuál es tu nivel?' : 'Cambia tu nivel. El progreso de cada mazo se conserva.'}</p>
      ${L.note ? `<p class="small muted lang-note">${esc(L.note)}</p>` : ''}
      <div class="level-options">${opts}</div>
      ${adding ? '' : `<button class="btn link danger" data-action="removeLang" data-lang="${code}">Dejar de estudiar ${esc(L.name.toLowerCase())}</button>`}
    </section>`);
}

function renderLang(code) {
  const L = LANGS[code];
  const lv = state.levels[code];
  const now = Date.now();
  const dir = state.prefs.dir;
  const segBtn = (value, label) =>
    `<button type="button" class="${dir === value ? 'active' : ''}" data-action="dir" data-dir="${value}" aria-pressed="${dir === value}">${label}</button>`;
  const decks = decksFor(code, lv);
  const s = langSummary(code, now);

  render('lang', `
    ${topBar({ to: '#/', label: 'Idiomas' })}
    <section class="lang-page" style="--lang: var(--${code})">
      <div class="lang-head">
        ${flag(code, 'lg')}
        <h1>${esc(L.name)}</h1>
        <button class="level" data-action="go" data-to="#/${code}/nivel" title="Cambiar nivel">${esc(lv)} · ${esc(levelName(code, lv))} ▾</button>
      </div>
      <button class="words-bar" data-action="go" data-to="#/${code}/palabras">
        <span class="wb-title">📚 Mis palabras</span>
        <span class="wb-stats">${plural(s.known, 'aprendida', 'aprendidas')} · ${s.learning} en aprendizaje</span>
        <span class="wb-go">Ver y repasar →</span>
      </button>
      <div class="settings">
        <span class="small muted">Dirección:</span>
        <div class="seg" role="group" aria-label="Dirección de las preguntas">
          ${segBtn('rec', 'Palabra → Significado')}
          ${segBtn('prod', 'Significado → Palabra')}
          ${segBtn('mix', 'Mezclado')}
        </div>
      </div>
      <label class="toggle">
        <input type="checkbox" data-action="sentences" data-lang="${code}" ${sentencesOn(code) ? 'checked' : ''}>
        <span><strong>✍️ Frase propia en Escribir</strong>
        <span class="small muted">${aiAvailable() ? 'Después de cada palabra la usas en una frase y la IA la revisa.' : 'Después de cada palabra la usas en una frase y la comparas con el ejemplo.'}</span></span>
      </label>
      ${decks.length
        ? `<div class="decks">${decks.map(d => deckCard(d, now)).join('')}</div>`
        : '<p class="muted">Todavía no hay mazos para este nivel. Elige otro con el botón de nivel.</p>'}
    </section>`);
}

function deckCard(deck, now) {
  const s = deckStats(deck, state.progress[deck.id], now);
  const pk = (s.known / s.total) * 100;
  const pl = (s.learning / s.total) * 100;
  const newToday = Math.min(s.new, NEW_PER_SESSION);
  const pill = s.due || newToday
    ? [s.due ? `${s.due} por repasar` : '', newToday ? `${newToday} nuevas` : ''].filter(Boolean).join(' · ')
    : 'Al día ✓';
  const btn = mode => `<button class="btn" data-action="start" data-deck="${deck.id}" data-mode="${mode}">${MODES[mode]}</button>`;
  return `
    <article class="deck">
      <div class="deck-head"><h3>${esc(deck.title)}</h3><span class="pill">${pill}</span></div>
      <p class="small muted">${esc(deck.description)}</p>
      <div class="meter" title="${Math.round(pk)}% aprendido"><span style="width:${pk}%"></span><span class="learning" style="width:${pl}%"></span></div>
      <p class="small muted">${s.known} de ${s.total} aprendidas · ${s.learning} en aprendizaje · ${s.new} sin ver</p>
      <div class="modes">${btn('flash')}${btn('mc')}${btn('type')}</div>
    </article>`;
}

function dueText(st, now) {
  if (st.d <= now) return 'toca hoy';
  const days = Math.round((st.d - new Date(now).setHours(0, 0, 0, 0)) / DAY);
  return days <= 1 ? 'toca mañana' : `toca en ${days} días`;
}

function renderWords(code) {
  const L = LANGS[code];
  const now = Date.now();
  const all = wordsOf(code);
  const known = all.filter(w => w.st.b >= KNOWN_BOX).sort((a, b) => a.item.t.localeCompare(b.item.t, code));
  const learning = all.filter(w => w.st.b < KNOWN_BOX).sort((a, b) => b.st.b - a.st.b || a.item.t.localeCompare(b.item.t, code));
  const tab = state.wordsTab;
  const list = tab === 'known' ? known : learning;
  const maxBox = INTERVALS.length - 1;
  const dots = b => `<span class="dots" title="Nivel de memoria ${b}/${maxBox}">${'●'.repeat(b)}${'○'.repeat(maxBox - b)}</span>`;
  const tabBtn = (value, label, n) =>
    `<button type="button" class="${tab === value ? 'active' : ''}" data-action="wordsTab" data-tab="${value}" aria-pressed="${tab === value}">${label} (${n})</button>`;
  const btn = mode => `<button class="btn" data-action="startLearned" data-lang="${code}" data-mode="${mode}">${MODES[mode]}</button>`;

  const items = list.map(({ item, deck, st }) => `
    <li class="word">
      <div class="w-main">
        <strong lang="${code}">${esc(item.t)}</strong>${speakBtn(item.t, code, true)}
        ${ipa(item)}
      </div>
      <div class="w-es">${esc(item.es)}</div>
      ${L.native && item.def ? `<div class="w-def small muted">${esc(item.def)}</div>` : ''}
      ${st.f ? `<div class="w-sent small" lang="${code}">✍️ “${esc(st.f)}”</div>` : ''}
      <div class="w-meta small muted">${dots(st.b)} · ${dueText(st, now)} · ${esc(deck.title)}</div>
    </li>`).join('');

  render('words', `
    ${topBar({ to: `#/${code}`, label: L.name })}
    <section class="words-page" style="--lang: var(--${code})">
      <div class="lang-head">${flag(code)}<h1>Mis palabras</h1></div>
      ${known.length ? `
        <div class="review-box">
          <p><strong>Repasar lo aprendido</strong><span class="small muted"> · ${Math.min(known.length, SESSION_SIZE)} palabras, las que llevas más tiempo sin ver</span></p>
          <div class="modes">${btn('flash')}${btn('mc')}${btn('type')}</div>
        </div>` : ''}
      <div class="seg tabs" role="group" aria-label="Lista">
        ${tabBtn('known', 'Aprendidas', known.length)}
        ${tabBtn('learning', 'En aprendizaje', learning.length)}
      </div>
      ${list.length
        ? `<ul class="word-list">${items}</ul>`
        : `<p class="muted empty">${tab === 'known'
          ? 'Aún no tienes palabras aprendidas. Sigue practicando: aparecerán aquí.'
          : 'No hay palabras en aprendizaje. Empieza una ronda en cualquier mazo.'}</p>`}
      <p class="small muted explain">Una palabra cuenta como <strong>aprendida</strong> cuando la aciertas en repasos de días distintos y llega al nivel ${KNOWN_BOX} de ${maxBox} (●●●). Si es nueva y la aciertas a la primera, basta con acertarla otra vez en el repaso de dentro de 3 días. Cada fallo la baja dos niveles.</p>
    </section>`);
}

// ---------- práctica ----------
function makeQuestion(deck, item, dir, retry) {
  const rec = dir === 'rec';
  return {
    deck, item, dir, retry,
    prompt: rec ? item.t : item.def || item.es,
    answer: rec ? item.es : item.t,
    promptLang: rec ? deck.lang : 'es',
    answerLang: rec ? 'es' : deck.lang,
    options: null,
  };
}

function pickDir() {
  const d = state.prefs.dir;
  return d === 'mix' ? (Math.random() < 0.5 ? 'rec' : 'prod') : d;
}

// spec: { kind: 'deck', deckId, mode } o { kind: 'learned', lang, mode }
function startSession(spec, replace = false) {
  let ctx, pairs, back, free = false, practice = false;
  if (spec.kind === 'learned') {
    const words = wordsOf(spec.lang).filter(w => w.st.b >= KNOWN_BOX)
      .sort((a, b) => (a.st.l || 0) - (b.st.l || 0))
      .slice(0, SESSION_SIZE);
    if (!words.length) return toast('Aún no tienes palabras aprendidas.');
    pairs = shuffle(words).map(w => ({ deck: w.deck, item: w.item }));
    ctx = { id: `learned-${spec.lang}`, lang: spec.lang, title: 'Palabras aprendidas' };
    back = `#/${spec.lang}/palabras`;
    practice = true;
  } else {
    const deck = getDeck(spec.deckId);
    const prog = state.progress[deck.id] ||= {};
    let items = buildSession(deck, prog);
    if (!items.length) {
      items = buildFreeSession(deck, prog);
      free = true;
      toast('No hay nada pendiente: repaso libre.');
    }
    pairs = items.map(item => ({ deck, item }));
    ctx = { id: deck.id, lang: deck.lang, title: deck.title };
    back = `#/${deck.lang}`;
  }
  state.lastStart = spec;
  state.session = {
    ctx, back, mode: spec.mode, free, practice, logged: false,
    queue: pairs.map(({ deck, item }) => makeQuestion(deck, item, pickDir(), false)),
    idx: 0, results: [],
    answered: false, revealed: false, choice: null, typed: '', res: null, sent: null,
  };
  go(`#/${ctx.lang}/ronda`, replace);
}

const cur = () => state.session.queue[state.session.idx];

function buildOptions(q) {
  const key = q.dir === 'rec' ? 'es' : 't';
  const right = q.item[key];
  const pool = q.deck.items.filter(i => i.id !== q.item.id);
  const same = shuffle(pool.filter(i => i.cat && i.cat === q.item.cat));
  const other = shuffle(pool.filter(i => !(i.cat && i.cat === q.item.cat)));
  const seen = new Set([right]);
  const picks = [];
  for (const i of [...same, ...other]) {
    if (picks.length === 3) break;
    if (seen.has(i[key])) continue;
    seen.add(i[key]);
    picks.push({ text: i[key], correct: false });
  }
  return shuffle([{ text: right, correct: true }, ...picks]);
}

function saveItem(q, next) {
  state.progress[q.deck.id] ||= {};
  state.progress[q.deck.id][q.item.id] = next;
  state.store.saveItem(q.deck.id, q.item.id, next).catch(err => {
    console.error(err);
    toast('No se pudo guardar el progreso: ' + (err.message || err));
  });
}

function record(ok) {
  const s = state.session;
  const q = cur();
  q.ok = ok;
  if (q.retry) return; // los repasos dentro de la misma ronda no cuentan para el SRS
  q.prev = state.progress[q.deck.id]?.[q.item.id] || null;
  saveItem(q, (s.practice ? practiceReview : review)(q.prev, ok));
  s.results.push({ item: q.item, ok });
  if (!ok) s.queue.push(makeQuestion(q.deck, q.item, q.dir, true));
}

function advance() {
  const s = state.session;
  s.idx++;
  Object.assign(s, { answered: false, revealed: false, choice: null, typed: '', res: null, sent: null });
  if (s.idx >= s.queue.length) return finish();
  renderPractice();
}

// Guarda racha y estadísticas de la ronda (una sola vez).
function logSession() {
  const s = state.session;
  if (!s || s.logged) return;
  s.logged = true;
  const total = s.results.length;
  if (!total) return;
  const correct = s.results.filter(r => r.ok).length;
  const st = updateStreak(state.stats);
  st.answers += total;
  st.correct += correct;
  st.sessions += 1;
  state.stats = st;
  const fail = err => { console.error(err); toast('No se pudieron guardar las estadísticas.'); };
  state.store.saveStats(st).catch(fail);
  state.store.logSession({ deckId: s.ctx.id, mode: s.mode, dir: state.prefs.dir, total, correct, free: s.free }).catch(fail);
}

function finish() {
  const s = state.session;
  logSession();
  if (s.results.length) renderSummary();
  else goBack(s.back);
}

function closeSession() {
  logSession();
  state.session = null;
}

function renderPractice() {
  const s = state.session;
  const q = cur();
  const { ctx, mode } = s;
  const L = LANGS[ctx.lang];
  if (mode === 'mc' && !q.options) q.options = buildOptions(q);

  const pct = Math.round((s.idx / s.queue.length) * 100);
  const hint = q.dir === 'rec'
    ? '¿Qué significa?'
    : L.native ? '¿Qué palabra es?' : `¿Cómo se dice en ${L.name.toLowerCase()}?`;
  const chips = [
    q.item.cat ? `<span class="chip">${esc(q.item.cat)}</span>` : '',
    q.retry ? '<span class="chip retry">Otra vez</span>' : '',
    s.free ? '<span class="chip">Repaso libre</span>' : '',
    s.practice ? '<span class="chip">Repaso de aprendidas</span>' : '',
  ].join('');
  const foreignPrompt = q.promptLang !== 'es';

  render('practice', `
    <div class="practice" style="--lang: var(--${ctx.lang})">
      <div class="practice-top">
        <button class="btn link" data-action="quit">← Salir</button>
        <span class="title">${esc(ctx.title)} · ${MODES[mode]}</span>
        <span class="counter">${s.idx + 1}/${s.queue.length}</span>
      </div>
      <div class="bar"><span style="width:${pct}%"></span></div>
      <article class="card">
        ${chips ? `<div class="chips">${chips}</div>` : ''}
        <div class="prompt-row">
          <span class="prompt${q.prompt.length > 24 ? ' long' : ''}" lang="${q.promptLang}">${esc(q.prompt)}</span>
          ${foreignPrompt ? speakBtn(q.prompt, q.promptLang) : ''}
        </div>
        ${foreignPrompt ? ipa(q.item, 'prompt-ipa') : ''}
        <p class="hint">${hint}</p>
        ${mode === 'flash' ? flashZone(s, q) : mode === 'mc' ? mcZone(s, q) : typeZone(s, q)}
      </article>
    </div>`);
}

// showExample = false mientras se escribe la frase propia (para no copiar la del ejemplo).
function answerBox(q, extra = '', showExample = true) {
  const lang = q.deck.lang;
  const { item } = q;
  const foreignAnswer = q.answerLang !== 'es';
  return `
    <div class="answer-box">
      <div class="answer" lang="${q.answerLang}">${esc(q.answer)} ${foreignAnswer ? speakBtn(q.answer, q.answerLang) : ''}</div>
      ${foreignAnswer ? ipa(item) : ''}
      ${item.ex && showExample ? `<p class="example" lang="${lang}">“${esc(item.ex)}” ${speakBtn(item.ex, lang, true)}</p>` : ''}
      ${item.exEs && showExample ? `<p class="example-es">${esc(item.exEs)}</p>` : ''}
      ${item.def && q.dir === 'rec' ? `<p class="def">${esc(item.def)}</p>` : ''}
      ${item.note ? `<p class="note">${esc(item.note)}</p>` : ''}
      ${extra}
    </div>`;
}

function flashZone(s, q) {
  if (!s.revealed) {
    return `
      <div class="actions one"><button class="btn primary" data-action="flip" data-autofocus>Mostrar respuesta</button></div>
      <p class="kbd-hint">Espacio para mostrar</p>`;
  }
  return `
    ${answerBox(q)}
    <div class="actions">
      <button class="btn bad" data-action="dontknow">No lo sabía</button>
      <button class="btn ok" data-action="know">Lo sabía</button>
    </div>
    <p class="kbd-hint">Teclas: 1 = no lo sabía · 2 = lo sabía</p>`;
}

function mcZone(s, q) {
  const opts = q.options.map((o, i) => {
    let cls = 'option';
    if (s.answered) {
      if (o.correct) cls += ' correct';
      else if (i === s.choice) cls += ' wrong';
    }
    return `<button class="${cls}" data-action="choose" data-i="${i}" ${s.answered ? 'disabled' : ''} lang="${q.answerLang}"><span class="num">${i + 1}</span><span>${esc(o.text)}</span></button>`;
  }).join('');
  return `
    <div class="options">${opts}</div>
    ${s.answered
      ? `${answerBox(q)}<div class="actions one"><button class="btn primary" data-action="next" data-autofocus>Siguiente</button></div>`
      : '<p class="kbd-hint">Teclas 1–4 para elegir</p>'}`;
}

function typeZone(s, q) {
  if (!s.answered) {
    const L = LANGS[s.ctx.lang];
    const ph = q.dir === 'rec'
      ? (L.native ? 'Escribe un sinónimo' : 'Escribe el significado en español')
      : (L.native ? 'Escribe la palabra' : `Escribe en ${L.name.toLowerCase()}`);
    return `
      <form class="type-form" data-form="check" autocomplete="off">
        <input name="answer" type="text" placeholder="${ph}" lang="${q.answerLang}" autocapitalize="off" autocorrect="off" spellcheck="false" data-autofocus>
        <div class="actions">
          <button type="button" class="btn" data-action="giveup">No lo sé</button>
          <button type="submit" class="btn primary">Comprobar</button>
        </div>
      </form>`;
  }
  const r = s.res;
  const canOverride = !r.ok && !!s.typed;
  const writing = needsSentence(s, q) && !s.sent?.done;
  const fb = r.ok
    ? `<div class="feedback ok"><strong>✓ ¡Correcto!</strong>${r.note ? `<span class="line">${esc(r.note)}</span>` : ''}</div>`
    : `<div class="feedback bad"><strong>✗ No es correcto</strong>${s.typed ? `<span class="line">Tu respuesta: <s>${esc(s.typed)}</s>${canOverride && writing ? ' <button type="button" class="btn link inline" data-action="override">Tenía razón</button>' : ''}</span>` : ''}</div>`;
  if (writing) return fb + answerBox(q, '', false) + (s.sent?.checking ? sentenceChecking(s, q) : sentenceForm(s, q));

  const sentFb = sentenceFeedback(s.sent, q.deck.lang);
  const override = canOverride ? '<button class="btn" data-action="override">Tenía razón</button>' : '';
  return `
    ${fb}
    ${sentFb}
    ${answerBox(q, '', true)}
    <div class="actions ${override ? '' : 'one'}">${override}<button class="btn primary" data-action="next" data-autofocus>Siguiente</button></div>`;
}

// ---------- frase propia (mazos con sentence: true, modo Escribir) ----------
const sentencesOn = lang => state.prefs.sentences?.[lang] !== false;
const needsSentence = (s, q) => s.mode === 'type' && !q.retry && sentencesOn(q.deck.lang);

// Explicaciones en el idioma que aprendes desde B2; antes, en español.
function explainLanguage(lang) {
  const L = LANGS[lang];
  if (L.native) return 'español';
  const rank = Object.keys(LEVELS).indexOf(state.levels?.[lang]);
  return rank >= Object.keys(LEVELS).indexOf('B2') ? L.name.toLowerCase() : 'español';
}

// La frase la revisa Gemini (js/ai.js) si Firebase está configurado; si no, solo se guarda
// y se compara con el ejemplo.
function sentenceForm(s, q) {
  const L = LANGS[q.deck.lang];
  return `
    <form class="type-form sentence-form" data-form="sentence" autocomplete="off">
      <label class="sentence-label" for="sentence">✍️ Ahora úsalo en una frase tuya en ${esc(L.name.toLowerCase())}:</label>
      <input id="sentence" name="sentence" type="text" placeholder="Ej.: Yesterday I…" lang="${q.deck.lang}" autocapitalize="sentences" autocorrect="off" spellcheck="true" data-autofocus>
      <div class="actions">
        <button type="button" class="btn" data-action="skipSentence">Omitir</button>
        <button type="submit" class="btn primary">${aiAvailable() ? 'Revisar frase' : 'Guardar frase'}</button>
      </div>
    </form>`;
}

function sentenceChecking(s, q) {
  return `
    <div class="feedback mine checking">
      <strong>✍️ Tu frase</strong>
      <span class="line" lang="${q.deck.lang}">“${esc(s.sent.text)}”</span>
      <span class="small muted"><span class="spinner" aria-hidden="true"></span> Revisando tu frase…</span>
    </div>`;
}

function sentenceFeedback(sent, lang) {
  if (!sent?.text) return '';
  const mine = `<span class="line" lang="${lang}">“${esc(sent.text)}” ${speakBtn(sent.text, lang, true)}</span>`;
  const r = sent.review;
  const tip = r?.tip ? `<span class="line tip">💡 ${esc(r.tip)}</span>` : '';
  if (r?.ok) {
    return `<div class="feedback ok"><strong>✓ ¡Bien usado!</strong>${mine}${r.feedback ? `<span class="line">${esc(r.feedback)}</span>` : ''}${tip}</div>`;
  }
  if (r) {
    const fix = r.corrected && r.corrected !== sent.text
      ? `<span class="line better" lang="${lang}">Mejor: “${esc(r.corrected)}” ${speakBtn(r.corrected, lang, true)}</span>`
      : '';
    return `<div class="feedback fix"><strong>✏️ ${r.usesTerm ? 'Casi: revisa esto' : 'Ojo: no usaste la palabra'}</strong>${mine}${fix}${r.feedback ? `<span class="line">${esc(r.feedback)}</span>` : ''}${tip}</div>`;
  }
  const note = sent.error ? `${esc(sent.error)} Compárala con el ejemplo de abajo.` : 'Compárala con el ejemplo de abajo.';
  return `<div class="feedback mine"><strong>✍️ Tu frase</strong>${mine}<span class="small muted">${note}</span></div>`;
}

const aiAvailable = () => isFirebaseConfigured(firebaseConfig);

// Guarda la última frase propia junto al progreso de la palabra (se ve en Mis palabras).
function saveSentence(q, text) {
  const st = state.progress[q.deck.id]?.[q.item.id];
  if (st) saveItem(q, { ...st, f: text.slice(0, 300) });
}

function renderSummary() {
  const s = state.session;
  const total = s.results.length;
  const correct = s.results.filter(r => r.ok).length;
  const pct = Math.round((correct / total) * 100);
  const missed = s.results.filter(r => !r.ok);
  const msg = pct === 100 ? '¡Perfecto!' : pct >= 80 ? '¡Muy bien!' : pct >= 50 ? 'Vas bien, sigue así.' : 'A seguir practicando.';
  const streak = visibleStreak(state.stats);
  render('summary', `
    <section class="summary" style="--lang: var(--${s.ctx.lang})">
      <h2>${msg}</h2>
      <div class="score">${correct}/${total}</div>
      <p class="muted">${pct}% de aciertos · ${esc(s.ctx.title)} · racha de ${plural(streak, 'día', 'días')} 🔥</p>
      ${missed.length ? `
        <div>
          <p class="small muted" style="margin-bottom:8px">Para repasar:</p>
          <ul class="missed">${missed.map(r => `<li><strong lang="${s.ctx.lang}">${esc(r.item.t)}</strong> ${ipa(r.item, 'sm')} — ${esc(r.item.es)}</li>`).join('')}</ul>
        </div>` : ''}
      <div class="actions">
        <button class="btn" data-action="back" data-to="${s.back}">Volver</button>
        <button class="btn primary" data-action="again" data-autofocus>Otra ronda</button>
      </div>
    </section>`);
  if (pct === 100) celebrate(app.querySelector('.score'), { count: 160, spread: 1.4 });
}

// ---------- acciones ----------
const actions = {
  async google() {
    try {
      await state.fb.authMod.signInWithPopup(state.fb.auth, new state.fb.authMod.GoogleAuthProvider());
    } catch (e) {
      if (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request') return;
      console.error(e);
      toast(authError(e));
    }
  },
  local() {
    state.prefs.localMode = true;
    savePrefs();
    enter(createLocalStore());
  },
  async logout() {
    state.ready = false;
    history.replaceState(null, '', location.pathname + location.search);
    if (state.store?.kind === 'local') {
      state.prefs.localMode = false;
      savePrefs();
      state.store = null;
      return boot();
    }
    await state.fb.authMod.signOut(state.fb.auth);
  },
  go(el) {
    go(el.dataset.to);
  },
  back(el) {
    goBack(el.dataset.to);
  },
  setLevel(el) {
    const code = el.dataset.lang;
    const adding = !state.levels?.[code];
    state.levels = { ...Object.fromEntries(Object.keys(LANGS).map(c => [c, null])), ...(state.levels || {}), [code]: el.dataset.level };
    saveLevels();
    if (adding) go(`#/${code}`, true);
    else goBack(`#/${code}`);
  },
  removeLang(el) {
    const code = el.dataset.lang;
    if (!confirm(`¿Quitar ${LANGS[code].name.toLowerCase()} de tus idiomas? Tu progreso se conserva por si vuelves.`)) return;
    state.levels = { ...state.levels, [code]: null };
    saveLevels();
    go('#/', true);
  },
  dir(el) {
    state.prefs.dir = el.dataset.dir;
    savePrefs();
    route();
  },
  sentences(el) {
    state.prefs.sentences = { ...state.prefs.sentences, [el.dataset.lang]: el.checked };
    savePrefs();
  },
  wordsTab(el) {
    state.wordsTab = el.dataset.tab;
    route();
  },
  start(el) {
    startSession({ kind: 'deck', deckId: el.dataset.deck, mode: el.dataset.mode });
  },
  startLearned(el) {
    startSession({ kind: 'learned', lang: el.dataset.lang, mode: el.dataset.mode });
  },
  again() {
    closeSession();
    startSession(state.lastStart, true);
  },
  quit() {
    goBack(state.session.back);
  },
  flip() {
    const s = state.session;
    if (s.revealed) return;
    s.revealed = true;
    renderPractice();
  },
  know(el) {
    celebrate(el);
    record(true);
    advance();
  },
  dontknow() {
    record(false);
    advance();
  },
  choose(el) {
    const s = state.session;
    if (s.answered) return;
    const q = cur();
    s.choice = Number(el.dataset.i);
    s.answered = true;
    if (q.options[s.choice].correct) celebrate(el);
    record(q.options[s.choice].correct);
    renderPractice();
  },
  giveup() {
    const s = state.session;
    if (s.answered) return;
    s.typed = '';
    s.res = { ok: false };
    s.answered = true;
    record(false);
    renderPractice();
  },
  override(el) {
    const s = state.session;
    const q = cur();
    if (q.ok) return;
    q.ok = true;
    celebrate(el);
    if (!q.retry) {
      saveItem(q, (s.practice ? practiceReview : review)(q.prev, true));
      const r = s.results[s.results.length - 1];
      if (r && r.item.id === q.item.id) r.ok = true;
      const i = s.queue.findIndex((x, k) => k > s.idx && x.retry && x.item.id === q.item.id);
      if (i !== -1) s.queue.splice(i, 1);
    }
    s.res = { ok: true, note: 'Marcada como correcta.' };
    renderPractice();
  },
  next() {
    advance();
  },
  skipSentence() {
    state.session.sent = { done: true };
    renderPractice();
  },
  speak(el) {
    speak(el.dataset.text, el.dataset.lang);
  },
};

app.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  actions[el.dataset.action]?.(el, e);
});

app.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.dataset.form === 'sentence') return submitSentence(e.target);
  if (e.target.dataset.form !== 'check') return;
  const s = state.session;
  if (!s || s.answered) return;
  const value = e.target.elements.answer.value;
  if (!value.trim()) {
    toast('Escribe una respuesta o pulsa “No lo sé”.');
    return;
  }
  const q = cur();
  s.typed = value.trim();
  s.res = checkAnswer(value, q.answer, q.answerLang);
  s.answered = true;
  if (s.res.ok) celebrate(e.target.elements.answer);
  record(s.res.ok);
  renderPractice();
});

document.addEventListener('keydown', e => {
  const s = state.session;
  if (state.view !== 'practice' || !s) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, textarea')) return;
  if (s.mode === 'flash') {
    if (!s.revealed && e.key === ' ') {
      e.preventDefault();
      actions.flip();
    } else if (s.revealed && e.key === '1') actions.dontknow();
    else if (s.revealed && e.key === '2') actions.know();
  } else if (s.mode === 'mc' && !s.answered && /^[1-4]$/.test(e.key)) {
    actions.choose({ dataset: { i: Number(e.key) - 1 } });
  }
});

async function submitSentence(form) {
  const s = state.session;
  if (!s || !s.answered) return;
  const q = cur();
  const text = form.elements.sentence.value.trim();
  if (!text) {
    toast('Escribe una frase o pulsa “Omitir”.');
    return;
  }
  if (text.split(/\s+/).length < 3) {
    toast('Escribe una frase completa (al menos 3 palabras).');
    return;
  }
  if (!aiAvailable()) {
    s.sent = { text, done: true };
    saveSentence(q, text);
    return renderPractice();
  }
  s.sent = { text, checking: true };
  renderPractice();
  const still = () => state.session === s && cur() === q && s.sent?.checking;
  try {
    // En modo local Firebase puede no estar iniciado: AI Logic no necesita iniciar sesión.
    state.fb ||= await initFirebase(firebaseConfig);
    const review = await reviewSentence(state.fb.app, {
      sentence: text,
      term: q.item.t,
      meaning: q.item.def ? `${q.item.es} (${q.item.def})` : q.item.es,
      language: LANGS[q.deck.lang].name,
      level: state.levels?.[q.deck.lang],
      explainIn: explainLanguage(q.deck.lang),
    });
    if (!still()) return;
    s.sent = { text, done: true, review };
    saveSentence(q, review.ok ? text : review.corrected || text);
    renderPractice();
    if (review.ok) celebrate([...app.querySelectorAll('.feedback.ok')].at(-1));
  } catch (err) {
    console.error(err);
    if (!still()) return;
    s.sent = { text, done: true, error: aiErrorMessage(err) };
    saveSentence(q, text);
    renderPractice();
  }
}

// Algunas plataformas cargan las voces de forma asíncrona.
if (canSpeak) speechSynthesis.getVoices();

boot();
