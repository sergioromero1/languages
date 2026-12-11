// Registro de idiomas y mazos. Para añadir un mazo: crea un archivo como los de esta carpeta
// e inclúyelo en DECKS. El id de cada palabra sale del término (t) salvo que pongas "id" a mano:
// si cambias el texto de un término sin fijar su id, esa palabra empieza de cero.

import enB2 from './en-b2.js';
import enPhrasal from './en-phrasal.js';
import itA1 from './it-a1.js';

export const LANGS = {
  en: { name: 'Inglés', level: 'B2', tts: 'en-US' },
  it: { name: 'Italiano', level: 'A1', tts: 'it-IT' },
};

const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function prep(deckId, items) {
  const seen = new Set();
  return items.map(it => {
    const id = it.id || slug(it.t);
    if (seen.has(id)) console.warn(`Id repetido en ${deckId}: ${id}`);
    seen.add(id);
    return { ...it, id };
  });
}

export const DECKS = [
  {
    id: 'en-b2',
    lang: 'en',
    title: 'Vocabulario B2',
    description: 'Verbos, adjetivos, conectores y falsos amigos de nivel intermedio-alto.',
    items: prep('en-b2', enB2),
  },
  {
    id: 'en-phrasal',
    lang: 'en',
    title: 'Phrasal verbs',
    description: 'Los phrasal verbs más usados, con ejemplos en contexto.',
    items: prep('en-phrasal', enPhrasal),
  },
  {
    id: 'it-a1',
    lang: 'it',
    title: 'Vocabolario A1',
    description: 'Saludos, números, familia, comida, verbos básicos y más.',
    items: prep('it-a1', itA1),
  },
];

export const getDeck = id => DECKS.find(d => d.id === id);
