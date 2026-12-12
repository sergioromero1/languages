// Registro de idiomas, niveles y mazos. Para añadir un mazo: crea un archivo como los de esta carpeta
// e inclúyelo en DECKS con los niveles (MCER) en los que debe aparecer.
// El id de cada palabra sale del término (t) salvo que pongas "id" a mano:
// si cambias el texto de un término sin fijar su id, esa palabra empieza de cero.

import enB1 from './en-b1.js';
import enB2 from './en-b2.js';
import enC1 from './en-c1.js';
import enPhrasal from './en-phrasal.js';
import itA1 from './it-a1.js';
import itA2 from './it-a2.js';
import itB1 from './it-b1.js';
import itB2 from './it-b2.js';
import esCulto from './es-culto.js';
import esErudito from './es-erudito.js';
import esConfusiones from './es-confusiones.js';
import PRON from './pron.js';

export const LEVELS = {
  A1: 'Principiante',
  A2: 'Básico',
  B1: 'Intermedio',
  B2: 'Intermedio alto',
  C1: 'Avanzado',
  C2: 'Maestría',
};

// native: idioma para hablantes nativos (palabra ↔ definición en vez de traducción).
// levels: niveles propios del idioma en lugar de los del MCER.
export const LANGS = {
  en: { name: 'Inglés', tts: 'en-US' },
  it: { name: 'Italiano', tts: 'it-IT' },
  es: {
    name: 'Español',
    tts: 'es-ES',
    native: true,
    note: 'Para hablantes nativos: amplía tu vocabulario con palabras cultas y usos que suelen confundirse.',
    levels: { N1: 'Culto', N2: 'Erudito' },
  },
};

const levelsOf = lang => LANGS[lang]?.levels || LEVELS;
export const levelName = (lang, lv) => levelsOf(lang)[lv] || '';

const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// p = pronunciación escrita (AFI), desde pron.js si la palabra no la trae.
function prep(deckId, items) {
  const lang = deckId.split('-')[0];
  const seen = new Set();
  return items.map(it => {
    const id = it.id || slug(it.t);
    if (seen.has(id)) console.warn(`Id repetido en ${deckId}: ${id}`);
    seen.add(id);
    const p = it.p || PRON[lang]?.[it.t] || '';
    return { ...it, id, p };
  });
}

export const DECKS = [
  {
    id: 'en-b1',
    lang: 'en',
    levels: ['B1'],
    title: 'Vocabulario B1',
    description: 'Verbos, adjetivos y expresiones del día a día de nivel intermedio.',
    items: prep('en-b1', enB1),
  },
  {
    id: 'en-b2',
    lang: 'en',
    levels: ['B2'],
    title: 'Vocabulario B2',
    description: 'Verbos, adjetivos, conectores y falsos amigos de nivel intermedio-alto.',
    items: prep('en-b2', enB2),
  },
  {
    id: 'en-c1',
    lang: 'en',
    levels: ['C1'],
    title: 'Vocabulario C1',
    description: 'Vocabulario formal, conectores avanzados y expresiones idiomáticas.',
    items: prep('en-c1', enC1),
  },
  {
    id: 'en-phrasal',
    lang: 'en',
    levels: ['B1', 'B2', 'C1'],
    title: 'Phrasal verbs',
    description: 'Los phrasal verbs más usados, con ejemplos. En Escribir, además, los usas en una frase tuya.',
    sentence: true, // en el modo Escribir se pide una frase propia con el término
    items: prep('en-phrasal', enPhrasal),
  },
  {
    id: 'it-a1',
    lang: 'it',
    levels: ['A1'],
    title: 'Vocabolario A1',
    description: 'Saludos, números, familia, comida, verbos básicos y más.',
    items: prep('it-a1', itA1),
  },
  {
    id: 'it-a2',
    lang: 'it',
    levels: ['A2'],
    title: 'Vocabolario A2',
    description: 'Ropa, cuerpo, clima, compras, trabajo y expresiones frecuentes.',
    items: prep('it-a2', itA2),
  },
  {
    id: 'it-b1',
    lang: 'it',
    levels: ['B1'],
    title: 'Vocabolario B1',
    description: 'Verbos pronominales, emociones, conectores, expresiones y falsos amigos.',
    items: prep('it-b1', itB1),
  },
  {
    id: 'it-b2',
    lang: 'it',
    levels: ['B2'],
    title: 'Vocabolario B2',
    description: 'Vocabulario abstracto, conectores con subjuntivo y expresiones idiomáticas.',
    items: prep('it-b2', itB2),
  },
  {
    id: 'es-culto',
    lang: 'es',
    levels: ['N1'],
    title: 'Vocabulario culto',
    description: 'Palabras precisas que se leen en prensa y ensayo: efímero, soslayar, óbice…',
    items: prep('es-culto', esCulto),
  },
  {
    id: 'es-erudito',
    lang: 'es',
    levels: ['N2'],
    title: 'Vocabulario erudito',
    description: 'Palabras poco frecuentes de la literatura y los textos formales: abstruso, conculcar…',
    items: prep('es-erudito', esErudito),
  },
  {
    id: 'es-confusiones',
    lang: 'es',
    levels: ['N1', 'N2'],
    title: 'Usos que confunden',
    description: 'Significados que se usan mal, parónimos y dudas de ortografía.',
    items: prep('es-confusiones', esConfusiones),
  },
];

export const getDeck = id => DECKS.find(d => d.id === id);

// Niveles que tienen al menos un mazo en ese idioma (los que se pueden elegir).
export const levelsFor = lang => Object.keys(levelsOf(lang)).filter(lv => DECKS.some(d => d.lang === lang && d.levels.includes(lv)));

export const decksFor = (lang, level) => DECKS.filter(d => d.lang === lang && d.levels.includes(level));
