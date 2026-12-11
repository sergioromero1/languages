// Repaso espaciado tipo Leitner.
// Cada palabra tiene un estado { b: caja, d: próxima fecha (ms), c: aciertos, w: fallos, l: último repaso }.

export const DAY = 86_400_000;
// Días hasta el próximo repaso según la caja (0..6).
export const INTERVALS = [0, 1, 3, 7, 14, 30, 60];
export const KNOWN_BOX = 3;      // desde aquí se cuenta como "aprendida"
export const FIRST_RIGHT_BOX = 2; // una palabra nueva acertada a la primera (ya la conocías) salta aquí
export const SESSION_SIZE = 15;  // preguntas por ronda
export const NEW_PER_SESSION = 7;

function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function review(prev, ok, now = Date.now()) {
  const s = { b: 0, c: 0, w: 0, ...(prev || {}) };
  if (ok) {
    s.b = prev ? Math.min(s.b + 1, INTERVALS.length - 1) : FIRST_RIGHT_BOX;
    s.c += 1;
    s.d = startOfDay(now) + INTERVALS[s.b] * DAY;
  } else {
    s.b = Math.max(0, s.b - 2);
    s.w += 1;
    s.d = now; // vuelve a estar pendiente enseguida
  }
  s.l = now;
  return s;
}

export function deckStats(deck, prog = {}, now = Date.now()) {
  let fresh = 0, due = 0, known = 0;
  for (const item of deck.items) {
    const st = prog[item.id];
    if (!st) { fresh++; continue; }
    if (st.d <= now) due++;
    if (st.b >= KNOWN_BOX) known++;
  }
  const total = deck.items.length;
  return { total, new: fresh, due, known, learning: total - fresh - known };
}

// Repasar algo que ya sabes no debe adelantar su calendario: un acierto solo se anota,
// un fallo sí la hace bajar de caja.
export function practiceReview(prev, ok, now = Date.now()) {
  if (!ok || !prev) return review(prev, ok, now);
  return { ...prev, c: (prev.c || 0) + 1, l: now };
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Ronda normal: primero lo pendiente (lo más atrasado primero) y luego algunas nuevas.
export function buildSession(deck, prog = {}, now = Date.now()) {
  const due = deck.items
    .filter(i => prog[i.id] && prog[i.id].d <= now)
    .sort((a, b) => prog[a.id].d - prog[b.id].d)
    .slice(0, SESSION_SIZE);
  const room = Math.max(0, Math.min(NEW_PER_SESSION, SESSION_SIZE - due.length));
  const fresh = shuffle(deck.items.filter(i => !prog[i.id])).slice(0, room);
  return shuffle([...due, ...fresh]);
}

// Repaso libre (cuando no hay nada pendiente): las más débiles primero.
export function buildFreeSession(deck, prog = {}) {
  const ranked = shuffle(deck.items).sort((a, b) => (prog[a.id]?.b ?? -1) - (prog[b.id]?.b ?? -1));
  return shuffle(ranked.slice(0, SESSION_SIZE));
}

// ---------- racha y estadísticas ----------
export function defaultStats() {
  return { streak: 0, best: 0, lastDay: null, answers: 0, correct: 0, sessions: 0 };
}

export function dayKey(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function updateStreak(stats, now = Date.now()) {
  const s = { ...defaultStats(), ...stats };
  const today = dayKey(now);
  if (s.lastDay === today) return s;
  s.streak = s.lastDay === dayKey(now - DAY) ? s.streak + 1 : 1;
  s.best = Math.max(s.best, s.streak);
  s.lastDay = today;
  return s;
}

// La racha que se muestra: si no practicaste ni hoy ni ayer, ya se rompió.
export function visibleStreak(stats, now = Date.now()) {
  if (!stats?.lastDay) return 0;
  return stats.lastDay === dayKey(now) || stats.lastDay === dayKey(now - DAY) ? stats.streak : 0;
}
