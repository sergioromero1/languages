// Corrección de respuestas escritas: tolerante con tildes, artículos y erratas pequeñas.

const ARTICLES = {
  en: /^(to|the|a|an) /,
  it: /^(il|lo|la|i|gli|le|un|uno|una) |^(l'|un')/,
  es: /^(el|la|los|las|un|una|unos|unas) /,
};

const stripAccents = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

function clean(s) {
  return String(s)
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/\.{2,}|…/g, ' ')
    .replace(/[¿?¡!.,;:"“”«»()]/g, ' ')
    .replace(/'\s+/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// "rendirse; dejar (un hábito)" -> ["rendirse", "dejar un hábito", "dejar"]
export function variants(answer) {
  const out = new Set();
  for (const part of String(answer).split(/[\/;,]/)) {
    const p = part.trim();
    if (!p) continue;
    out.add(clean(p.replace(/[()]/g, '')));
    out.add(clean(p.replace(/\([^)]*\)/g, '')));
  }
  out.delete('');
  return [...out];
}

// Texto para leer en voz alta: primera alternativa, sin paréntesis.
export function speakable(text) {
  return String(text).split('/')[0].replace(/\([^)]*\)/g, '').replace(/\.{3}|…/g, '').trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

export function checkAnswer(input, answer, lang) {
  // Varias alternativas escritas ("lograr, conseguir"): todas deben ser válidas.
  const parts = String(input).split(/[\/;,]/).filter(p => p.trim());
  if (parts.length > 1) {
    const rs = parts.map(p => checkOne(p, answer, lang));
    if (rs.every(r => r.ok)) return { ok: true, note: rs.find(r => r.note)?.note || null };
  }
  return checkOne(input, answer, lang);
}

function checkOne(input, answer, lang) {
  const typed = clean(input);
  if (!typed) return { ok: false };
  const vs = variants(answer);
  const art = ARTICLES[lang];
  const noArt = s => (art ? s.replace(art, '') : s).trim();

  if (vs.includes(typed)) return { ok: true };

  for (const v of vs) {
    if (stripAccents(typed) === stripAccents(v)) {
      return { ok: true, note: 'Ojo con las tildes.' };
    }
  }
  for (const v of vs) {
    if (noArt(stripAccents(typed)) === noArt(stripAccents(v))) {
      const notes = [];
      if (lang === 'it' && noArt(v) !== v) notes.push('Recuerda el artículo: forma parte de la palabra.');
      if (noArt(typed) !== noArt(v)) notes.push('Ojo con las tildes.');
      return { ok: true, note: notes.join(' ') || null };
    }
  }
  const a = noArt(stripAccents(typed));
  for (const v of vs) {
    const b = noArt(stripAccents(v));
    if ((b.length >= 6 && levenshtein(a, b) <= 1) || sameWords(a, b)) {
      return { ok: true, note: 'Casi perfecto: revisa la ortografía.' };
    }
  }
  // Traducciones al español: basta con dar las palabras clave (sin palabras de más que no estén).
  if (lang === 'es') {
    let partial = false;
    for (const v of vs) {
      const c = coversKeyWords(a, noArt(stripAccents(v)));
      if (c === 'full') return { ok: true, note: 'Correcto (con otras palabras de enlace).' };
      if (c === 'partial') partial = true;
    }
    if (partial) return { ok: true, note: 'Correcto, aunque la respuesta completa dice algo más: revísala abajo.' };
  }
  return { ok: false };
}

// ---------- comparación palabra por palabra ----------
// Palabras que no cambian el sentido de la respuesta ("encontrarse a/con alguien").
const FILLER_ES = new Set(('a al con de del el la las lo los le les por para un una unos unas y o u e en ' +
  'que se me te nos su sus algo alguien alguno alguna muy mas').split(' '));

// Verbos tan genéricos que solos no dicen nada ("hacer" no es "hacer ejercicio").
const LIGHT_ES = new Set(('hacer dar tener poner ir ser estar echar tomar llevar sacar pasar quedar meter ' +
  'coger salir volver estar haber').split(' '));

// Erratas permitidas según el largo de la palabra.
const tolerance = w => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0);

function nearWord(x, y) {
  if (x === y) return true;
  if (levenshtein(x, y) <= Math.min(tolerance(x), tolerance(y))) return true;
  return base(x) === base(y);
}

// encontrarse -> encontrar
const base = w => w.replace(/(r)se$/, '$1');

const words = s => s.split(' ').filter(Boolean);

// Misma frase con una errata pequeña en alguna palabra.
function sameWords(a, b) {
  const wa = words(a), wb = words(b);
  return wa.length === wb.length && wa.length > 1 && wa.every((w, i) => nearWord(w, wb[i]));
}

// 'full' si escribiste todas las palabras clave (cambian solo las de enlace); 'partial' si
// escribiste la primera y al menos la mitad, sin palabras que no estén en la respuesta.
function coversKeyWords(a, b) {
  const key = s => words(s).filter(w => !FILLER_ES.has(w));
  const typed = key(a), wanted = key(b);
  if (!typed.length || !wanted.length) return null;
  if (!typed.every(t => wanted.some(w => nearWord(t, w)))) return null;
  const hit = wanted.filter(w => typed.some(t => nearWord(t, w)));
  if (hit.length === wanted.length) return 'full';
  if (!typed.some(t => nearWord(t, wanted[0]))) return null;
  if (hit.every(w => LIGHT_ES.has(base(w)))) return null;
  return hit.length >= Math.ceil(wanted.length / 2) ? 'partial' : null;
}

