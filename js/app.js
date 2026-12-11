import { LANGS, DECKS, getDeck, levelsFor, decksFor, levelName } from './decks/index.js';
import { firebaseConfig } from './firebase-config.js';
import { isFirebaseConfigured, initFirebase, createLocalStore, createFirestoreStore } from './store.js';
import {
  review, deckStats, buildSession, buildFreeSession, shuffle,
  defaultStats, updateStreak, visibleStreak, NEW_PER_SESSION,
} from './srs.js';
import { checkAnswer, speakable } from './grading.js';

const app = document.getElementById('app');
const PREFS_KEY = 'idiomas:prefs';
const MODES = { flash: 'Tarjetas', mc: 'Opción múltiple', type: 'Escribir' };

const state = {
  fb: null,
  authListening: false,
  store: null,
  progress: {},
  stats: defaultStats(),
  levels: null,      // { en: 'B2', it: 'A1' } — null en un idioma = no lo estudia
  levelDraft: null,  // selección en curso en la pantalla de niveles
  prefs: loadPrefs(),
  session: null,
  lastStart: null,
  view: 'loading',
};

// ---------- utilidades ----------
function loadPrefs() {
  const base = { dir: 'rec', localMode: false };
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

function render(view, html) {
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

function authError(e) {
  const map = {
    'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase (Authentication → Settings → Authorized domains).',
    'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.',
    'auth/network-request-failed': 'Sin conexión. Inténtalo de nuevo.',
    'auth/operation-not-allowed': 'El acceso con Google no está habilitado en Firebase (Authentication → Sign-in method).',
  };
  return map[e.code] || `No se pudo iniciar sesión (${e.code || e.message}).`;
}

// ---------- arranque y sesión de usuario ----------
async function boot() {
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
      renderLogin({ configured: true });
    }
  });
}

async function enter(store) {
  state.store = store;
  state.session = null;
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
  state.levelDraft = null;
  if (state.levels) renderHome();
  else renderLevels(true);
}

// ---------- vistas ----------
function renderLogin({ configured, error }) {
  render('login', `
    <section class="login">
      <div class="logo">Aa</div>
      <h1>Idiomas</h1>
      <p class="muted">Practica vocabulario de inglés e italiano a tu nivel, con repaso espaciado.</p>
      ${configured
        ? '<button class="btn primary big" data-action="google" data-autofocus>Entrar con Google</button>'
        : '<div class="notice">Firebase aún no está configurado. Edita <code>js/firebase-config.js</code> (ver README) para activar el acceso con Google.</div>'}
      <button class="btn" data-action="local">Probar sin cuenta</button>
      <p class="small muted">Sin cuenta, el progreso se guarda solo en este navegador.</p>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
    </section>`);
}

function renderHome() {
  const now = Date.now();
  const local = state.store.kind === 'local';
  const streak = visibleStreak(state.stats, now);
  const dir = state.prefs.dir;
  const segBtn = (value, label) =>
    `<button type="button" class="${dir === value ? 'active' : ''}" data-action="dir" data-dir="${value}" aria-pressed="${dir === value}">${label}</button>`;

  const studied = Object.keys(LANGS).filter(code => state.levels?.[code]);
  // Idiomas añadidos después de que la cuenta eligiera sus niveles (ni elegidos ni descartados).
  const newLangs = Object.keys(LANGS).filter(code => state.levels && !(code in state.levels));
  const langs = studied.map(code => {
    const L = LANGS[code];
    const lv = state.levels[code];
    const decks = decksFor(code, lv);
    return `
    <section class="lang" style="--lang: var(--${code})">
      <h2>
        <span class="badge">${code.toUpperCase()}</span> ${esc(L.name)}
        <button class="level" data-action="levels" title="Cambiar nivel">${esc(lv)} · ${esc(levelName(code, lv))} ▾</button>
      </h2>
      ${decks.length
        ? `<div class="decks">${decks.map(d => deckCard(d, now)).join('')}</div>`
        : '<p class="muted">Todavía no hay mazos para este nivel. Elige otro con el botón de nivel.</p>'}
    </section>`;
  }).join('') || `
    <section class="lang"><p class="muted">No has elegido ningún idioma.
      <button class="btn link" data-action="levels">Elegir nivel</button></p></section>`;

  render('home', `
    <header class="top">
      <div class="brand">Idiomas</div>
      <div class="user">
        <span class="streak" title="Días seguidos practicando (mejor: ${state.stats.best})">🔥 ${streak} ${streak === 1 ? 'día' : 'días'}</span>
        <span class="muted name">${esc(state.store.userName)}</span>
        <button class="btn link" data-action="logout">${local ? 'Salir' : 'Cerrar sesión'}</button>
      </div>
    </header>
    ${local ? `<div class="banner"><span>Modo local: el progreso se guarda solo en este navegador.</span>${isFirebaseConfigured(firebaseConfig) ? '<button class="btn link" data-action="logout">Entrar con Google</button>' : ''}</div>` : ''}
    ${newLangs.length ? `<div class="banner"><span>Nuevo: ${newLangs.map(c => esc(LANGS[c].name)).join(', ')}${newLangs.includes('es') ? ' para hablantes nativos' : ''}.</span><button class="btn link" data-action="levels">Elegir nivel</button></div>` : ''}
    <div class="settings">
      <span class="small muted">Dirección:</span>
      <div class="seg" role="group" aria-label="Dirección de las preguntas">
        ${segBtn('rec', 'Palabra → Significado')}
        ${segBtn('prod', 'Significado → Palabra')}
        ${segBtn('mix', 'Mezclado')}
      </div>
      <button class="btn link levels-link" data-action="levels">Cambiar nivel</button>
    </div>
    ${langs}
    <p class="small muted">Respuestas totales: ${state.stats.answers} · Aciertos: ${state.stats.answers ? Math.round((state.stats.correct / state.stats.answers) * 100) : 0}% · Rondas: ${state.stats.sessions}</p>`);
}

function renderLevels(first) {
  const draft = state.levelDraft ||= { ...(state.levels || {}) };
  const opt = (code, lv, title, sub) => {
    const on = (draft[code] || '') === lv;
    return `<button type="button" class="level-opt${lv ? '' : ' none'}${on ? ' active' : ''}" data-action="pickLevel" data-lang="${code}" data-level="${lv}" aria-pressed="${on}">
      <strong>${esc(title)}</strong><span>${esc(sub)}</span></button>`;
  };
  const groups = Object.entries(LANGS).map(([code, L]) => `
    <section class="level-group" style="--lang: var(--${code})">
      <h2><span class="badge">${code.toUpperCase()}</span> ${esc(L.name)}</h2>
      ${L.note ? `<p class="small muted lang-note">${esc(L.note)}</p>` : ''}
      <div class="level-options">
        ${levelsFor(code).map(lv => opt(code, lv, lv, levelName(code, lv))).join('')}
        ${opt(code, '', '—', 'No lo estudio')}
      </div>
    </section>`).join('');
  const any = Object.keys(LANGS).some(code => draft[code]);
  render('levels', `
    <section class="levels-page">
      <h1>${first ? '¿Cuál es tu nivel?' : 'Cambiar nivel'}</h1>
      <p class="muted">Elige tu nivel en cada idioma. Puedes cambiarlo cuando quieras; el progreso de cada mazo se conserva.</p>
      ${groups}
      <div class="actions${first ? ' one' : ''}">
        ${first ? '' : '<button class="btn" data-action="cancelLevels">Cancelar</button>'}
        <button class="btn primary" data-action="saveLevels" ${any ? '' : 'disabled'}>${first ? 'Empezar' : 'Guardar'}</button>
      </div>
    </section>`);
}

function deckCard(deck, now) {
  const s = deckStats(deck, state.progress[deck.id], now);
  const pct = Math.round((s.known / s.total) * 100);
  const newToday = Math.min(s.new, NEW_PER_SESSION);
  const pill = s.due || newToday
    ? [s.due ? `${s.due} por repasar` : '', newToday ? `${newToday} nuevas` : ''].filter(Boolean).join(' · ')
    : 'Al día ✓';
  const btn = mode => `<button class="btn" data-action="start" data-deck="${deck.id}" data-mode="${mode}">${MODES[mode]}</button>`;
  return `
    <article class="deck">
      <div class="deck-head"><h3>${esc(deck.title)}</h3><span class="pill">${pill}</span></div>
      <p class="small muted">${esc(deck.description)}</p>
      <div class="meter" title="${pct}% aprendido"><span style="width:${pct}%"></span></div>
      <p class="small muted">${s.known} de ${s.total} aprendidas · ${s.new} sin ver</p>
      <div class="modes">${btn('flash')}${btn('mc')}${btn('type')}</div>
    </article>`;
}

// ---------- práctica ----------
function makeQuestion(deck, item, dir, retry) {
  const rec = dir === 'rec';
  return {
    item, dir, retry,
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

function startSession(deckId, mode) {
  const deck = getDeck(deckId);
  const prog = state.progress[deckId] ||= {};
  let items = buildSession(deck, prog);
  let free = false;
  if (!items.length) {
    items = buildFreeSession(deck, prog);
    free = true;
    toast('No hay nada pendiente: repaso libre.');
  }
  state.lastStart = { deckId, mode };
  state.session = {
    deck, mode, free,
    queue: items.map(item => makeQuestion(deck, item, pickDir(), false)),
    idx: 0, results: [],
    answered: false, revealed: false, choice: null, typed: '', res: null,
  };
  renderPractice();
}

const cur = () => state.session.queue[state.session.idx];

function buildOptions(deck, q) {
  const key = q.dir === 'rec' ? 'es' : 't';
  const right = q.item[key];
  const pool = deck.items.filter(i => i.id !== q.item.id);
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

function record(ok) {
  const s = state.session;
  const q = cur();
  q.ok = ok;
  if (q.retry) return; // los repasos dentro de la misma ronda no cuentan para el SRS
  const prog = state.progress[s.deck.id] ||= {};
  q.prev = prog[q.item.id] || null;
  const next = review(q.prev, ok);
  prog[q.item.id] = next;
  s.results.push({ item: q.item, ok });
  state.store.saveItem(s.deck.id, q.item.id, next).catch(err => {
    console.error(err);
    toast('No se pudo guardar el progreso: ' + (err.message || err));
  });
  if (!ok) s.queue.push(makeQuestion(s.deck, q.item, q.dir, true));
}

function advance() {
  const s = state.session;
  s.idx++;
  Object.assign(s, { answered: false, revealed: false, choice: null, typed: '', res: null });
  if (s.idx >= s.queue.length) return finish(true);
  renderPractice();
}

function finish(showSummary) {
  const s = state.session;
  const total = s.results.length;
  const correct = s.results.filter(r => r.ok).length;
  if (total) {
    const st = updateStreak(state.stats);
    st.answers += total;
    st.correct += correct;
    st.sessions += 1;
    state.stats = st;
    const fail = err => { console.error(err); toast('No se pudieron guardar las estadísticas.'); };
    state.store.saveStats(st).catch(fail);
    state.store.logSession({ deckId: s.deck.id, mode: s.mode, dir: state.prefs.dir, total, correct, free: s.free }).catch(fail);
  }
  if (showSummary && total) renderSummary(total, correct);
  else {
    state.session = null;
    renderHome();
  }
}

function renderPractice() {
  const s = state.session;
  const q = cur();
  const { deck, mode } = s;
  const L = LANGS[deck.lang];
  if (mode === 'mc' && !q.options) q.options = buildOptions(deck, q);

  const pct = Math.round((s.idx / s.queue.length) * 100);
  const hint = q.dir === 'rec'
    ? '¿Qué significa?'
    : L.native ? '¿Qué palabra es?' : `¿Cómo se dice en ${L.name.toLowerCase()}?`;
  const chips = [
    q.item.cat ? `<span class="chip">${esc(q.item.cat)}</span>` : '',
    q.retry ? '<span class="chip retry">Otra vez</span>' : '',
    s.free ? '<span class="chip">Repaso libre</span>' : '',
  ].join('');

  render('practice', `
    <div class="practice" style="--lang: var(--${deck.lang})">
      <div class="practice-top">
        <button class="btn link" data-action="quit">← Salir</button>
        <span class="title">${esc(deck.title)} · ${MODES[mode]}</span>
        <span class="counter">${s.idx + 1}/${s.queue.length}</span>
      </div>
      <div class="bar"><span style="width:${pct}%"></span></div>
      <article class="card">
        ${chips ? `<div class="chips">${chips}</div>` : ''}
        <div class="prompt-row">
          <span class="prompt${q.prompt.length > 24 ? ' long' : ''}" lang="${q.promptLang}">${esc(q.prompt)}</span>
          ${q.promptLang !== 'es' ? speakBtn(q.prompt, q.promptLang) : ''}
        </div>
        <p class="hint">${hint}</p>
        ${mode === 'flash' ? flashZone(s, q) : mode === 'mc' ? mcZone(s, q) : typeZone(s, q)}
      </article>
    </div>`);
}

function answerBox(q, extra = '') {
  const deckLang = state.session.deck.lang;
  const { item } = q;
  return `
    <div class="answer-box">
      <div class="answer" lang="${q.answerLang}">${esc(q.answer)} ${q.answerLang !== 'es' ? speakBtn(q.answer, q.answerLang) : ''}</div>
      ${item.ex ? `<p class="example" lang="${deckLang}">“${esc(item.ex)}” ${speakBtn(item.ex, deckLang, true)}</p>` : ''}
      ${item.exEs ? `<p class="example-es">${esc(item.exEs)}</p>` : ''}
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
    const L = LANGS[s.deck.lang];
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
  const fb = r.ok
    ? `<div class="feedback ok"><strong>✓ ¡Correcto!</strong>${r.note ? `<span class="line">${esc(r.note)}</span>` : ''}</div>`
    : `<div class="feedback bad"><strong>✗ No es correcto</strong>${s.typed ? `<span class="line">Tu respuesta: <s>${esc(s.typed)}</s></span>` : ''}</div>`;
  const override = !r.ok && s.typed
    ? '<button class="btn" data-action="override">Tenía razón</button>'
    : '';
  return `
    ${fb}
    ${answerBox(q)}
    <div class="actions ${override ? '' : 'one'}">${override}<button class="btn primary" data-action="next" data-autofocus>Siguiente</button></div>`;
}

function renderSummary(total, correct) {
  const s = state.session;
  const pct = Math.round((correct / total) * 100);
  const missed = s.results.filter(r => !r.ok);
  const msg = pct === 100 ? '¡Perfecto!' : pct >= 80 ? '¡Muy bien!' : pct >= 50 ? 'Vas bien, sigue así.' : 'A seguir practicando.';
  render('summary', `
    <section class="summary" style="--lang: var(--${s.deck.lang})">
      <h2>${msg}</h2>
      <div class="score">${correct}/${total}</div>
      <p class="muted">${pct}% de aciertos · ${esc(s.deck.title)} · racha de ${visibleStreak(state.stats)} ${visibleStreak(state.stats) === 1 ? 'día' : 'días'} 🔥</p>
      ${missed.length ? `
        <div>
          <p class="small muted" style="margin-bottom:8px">Para repasar:</p>
          <ul class="missed">${missed.map(r => `<li><strong lang="${s.deck.lang}">${esc(r.item.t)}</strong> — ${esc(r.item.es)}</li>`).join('')}</ul>
        </div>` : ''}
      <div class="actions">
        <button class="btn" data-action="home">Inicio</button>
        <button class="btn primary" data-action="again" data-autofocus>Otra ronda</button>
      </div>
    </section>`);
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
    if (state.store?.kind === 'local') {
      state.prefs.localMode = false;
      savePrefs();
      state.store = null;
      return boot();
    }
    await state.fb.authMod.signOut(state.fb.auth);
  },
  levels() {
    state.levelDraft = null;
    renderLevels(!state.levels);
  },
  pickLevel(el) {
    state.levelDraft[el.dataset.lang] = el.dataset.level || null;
    renderLevels(!state.levels);
  },
  cancelLevels() {
    state.levelDraft = null;
    renderHome();
  },
  saveLevels() {
    const levels = Object.fromEntries(Object.keys(LANGS).map(code => [code, state.levelDraft?.[code] || null]));
    state.levels = levels;
    state.levelDraft = null;
    state.store.saveLevels(levels).catch(err => {
      console.error(err);
      toast('No se pudo guardar el nivel: ' + (err.message || err));
    });
    renderHome();
  },
  dir(el) {
    state.prefs.dir = el.dataset.dir;
    savePrefs();
    renderHome();
  },
  start(el) {
    startSession(el.dataset.deck, el.dataset.mode);
  },
  again() {
    const { deckId, mode } = state.lastStart;
    startSession(deckId, mode);
  },
  home() {
    state.session = null;
    renderHome();
  },
  quit() {
    finish(false);
  },
  flip() {
    const s = state.session;
    if (s.revealed) return;
    s.revealed = true;
    renderPractice();
  },
  know() {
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
  override() {
    const s = state.session;
    const q = cur();
    if (q.ok) return;
    q.ok = true;
    if (!q.retry) {
      const next = review(q.prev, true);
      state.progress[s.deck.id][q.item.id] = next;
      const r = s.results[s.results.length - 1];
      if (r && r.item.id === q.item.id) r.ok = true;
      const i = s.queue.findIndex((x, k) => k > s.idx && x.retry && x.item.id === q.item.id);
      if (i !== -1) s.queue.splice(i, 1);
      state.store.saveItem(s.deck.id, q.item.id, next).catch(err => console.error(err));
    }
    s.res = { ok: true, note: 'Marcada como correcta.' };
    renderPractice();
  },
  next() {
    advance();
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

// Algunas plataformas cargan las voces de forma asíncrona.
if (canSpeak) speechSynthesis.getVoices();

boot();
