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
    .replace(/[¿?¡!.,;:"“”«»]/g, ' ')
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
  for (const v of vs) {
    const a = noArt(stripAccents(typed));
    const b = noArt(stripAccents(v));
    if (b.length >= 6 && levenshtein(a, b) <= 1) {
      return { ok: true, note: 'Casi perfecto: revisa la ortografía.' };
    }
  }
  return { ok: false };
}
