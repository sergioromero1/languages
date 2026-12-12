// Dónde se guarda el progreso: en Firestore (con cuenta de Google) o en este navegador (modo local).

import { appCheckSiteKey } from './firebase-config.js';

export const SDK = 'https://www.gstatic.com/firebasejs/13.5.0';

export function isFirebaseConfigured(c) {
  return !!(c && c.apiKey && c.projectId && !/^TU_/.test(c.apiKey));
}

let fbPromise = null;

// Carga el SDK de Firebase desde el CDN (sin Node.js, sin build).
export function initFirebase(config) {
  fbPromise ||= (async () => {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
    ]);
    const app = appMod.initializeApp(config);
    await startAppCheck(app);
    const auth = authMod.getAuth(app);
    let db;
    try {
      // Caché local: la app sigue funcionando si se cae la conexión un rato.
      db = fsMod.initializeFirestore(app, {
        localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
      });
    } catch {
      db = fsMod.getFirestore(app);
    }
    return { app, auth, db, authMod, fsMod };
  })().catch(err => {
    fbPromise = null;
    throw err;
  });
  return fbPromise;
}

// App Check: demuestra que las peticiones vienen de esta app (lo exige Firebase AI Logic).
// En localhost usa un token de depuración: la primera vez sale en la consola del navegador y hay que
// registrarlo en Firebase → App Check → Apps → ⋮ → Administrar tokens de depuración.
async function startAppCheck(app) {
  if (!appCheckSiteKey) return;
  try {
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    const { initializeAppCheck, ReCaptchaV3Provider } = await import(`${SDK}/firebase-app-check.js`);
    initializeAppCheck(app, { provider: new ReCaptchaV3Provider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  } catch (err) {
    console.warn('No se pudo iniciar App Check:', err);
  }
}

// ---------- modo local (localStorage) ----------
const LK = 'idiomas:local:';

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(LK + key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key, value) {
  localStorage.setItem(LK + key, JSON.stringify(value));
}

export function createLocalStore() {
  return {
    kind: 'local',
    userName: 'Modo local',
    async loadProgress(deckIds) {
      return Object.fromEntries(deckIds.map(id => [id, read('progress:' + id, {})]));
    },
    async saveItem(deckId, itemId, st) {
      const p = read('progress:' + deckId, {});
      p[itemId] = st;
      write('progress:' + deckId, p);
    },
    async loadProfile() {
      return { stats: read('stats', null), levels: read('levels', null) };
    },
    async saveStats(stats) {
      write('stats', stats);
    },
    async saveLevels(levels) {
      write('levels', levels);
    },
    async logSession(entry) {
      const log = read('sessions', []);
      log.push({ ...entry, at: Date.now() });
      write('sessions', log.slice(-100));
    },
  };
}

// ---------- Firestore ----------
// users/{uid}                      -> { name, email, levels: { en, it }, stats, lastSeen }
// users/{uid}/progress/{deckId}    -> { items: { [itemId]: {b,d,c,w,l} }, updatedAt }
// users/{uid}/sessions/{auto}      -> { deckId, mode, dir, total, correct, free, at }
export function createFirestoreStore(fb, user) {
  const { db, fsMod: F } = fb;
  const uid = user.uid;
  const userRef = F.doc(db, 'users', uid);
  const progRef = deckId => F.doc(db, 'users', uid, 'progress', deckId);

  return {
    kind: 'cloud',
    userName: user.displayName || user.email || 'Usuario',
    async loadProgress(deckIds) {
      const snaps = await Promise.all(deckIds.map(id => F.getDoc(progRef(id))));
      return Object.fromEntries(snaps.map((s, i) => [deckIds[i], s.exists() ? s.data().items || {} : {}]));
    },
    saveItem(deckId, itemId, st) {
      return F.setDoc(progRef(deckId), { items: { [itemId]: st }, updatedAt: F.serverTimestamp() }, { merge: true });
    },
    async loadProfile() {
      const s = await F.getDoc(userRef);
      const d = s.exists() ? s.data() : {};
      return { stats: d.stats || null, levels: d.levels || null };
    },
    saveLevels(levels) {
      return F.setDoc(userRef, { levels, name: user.displayName || '', email: user.email || '' }, { merge: true });
    },
    saveStats(stats) {
      return F.setDoc(
        userRef,
        { stats, name: user.displayName || '', email: user.email || '', lastSeen: F.serverTimestamp() },
        { merge: true },
      );
    },
    logSession(entry) {
      return F.addDoc(F.collection(db, 'users', uid, 'sessions'), { ...entry, at: F.serverTimestamp() });
    },
  };
}
