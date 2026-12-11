// Flash Cards logic and markup: the card catalog check, which cards can be studied, card sets (Missed Questions and
// Manual) and the HTML of a card and of the saved-sets screen.
// Inputs: the question bank, the glossary-derived card catalog, the saved card-set library and the user's actions.
// Outputs: new state or library objects and HTML strings. Run: imported as an ES module by the app and the tests.
// Network: none.
// Writes: none directly (a caller passes a `store` object; its commit() does the saving, in cards-ui.mjs).
// Credentials: none.
import { LABEL } from './settings.mjs';
import { shuffle } from './engine.mjs';
import { MISSED_SET, MANUAL_SET } from './storage.mjs';
import { escape, backLabel, nextLabel, pageLabel } from './presentation.mjs';
import { MISSED_ID, MANUAL_ID } from './flashcards-sets.mjs';
export { MISSED_ID, MANUAL_ID, ALL_BLOCKS, cardBlock, cardsInSet, setEntries, setsBlockHtml, setsBlockValue, savedSetsHtml } from './flashcards-sets.mjs';

// Generated card links; do not edit.
// Each Hard question uses one existing normal card.
// There are no Hard-only cards.
export const HARD_CARD_MAP = Object.freeze({});

// Near-duplicate normal cards merged. The linked question keeps
// its own place in the bank and studies the kept card; saved sets migrate to the kept ID.
export const MERGED_CARDS = Object.freeze({  });
// End of generated card links.
const linkedFrom = Object.entries(MERGED_CARDS).reduce((m, [from, to]) => m.set(to, [...(m.get(to) || []), from]), new Map());
// True when a question can be a flash card: not Hard, Easy or Medium, and with a non-empty review cue.
const cardEligible = q => q && q.studyMode !== 'Hard' && ['Easy','Medium'].includes(q.difficulty) && typeof q.reviewCue === 'string' && Boolean(q.reviewCue.trim());

// Derive the flash card catalog in memory from the loaded glossary.
export function catalogFromGlossary(glossary) {
  if (!glossary || !Array.isArray(glossary.entries)) return [];
  return glossary.entries
    .filter(e => typeof e.sourceId === 'string' && e.sourceId.trim() && typeof e.term === 'string' && e.term.trim() && typeof e.short === 'string' && e.short.trim())
    .map(e => ({ questionId: e.sourceId, term: e.term, definition: e.short, questionIds: Array.isArray(e.questionIds) ? e.questionIds : [] }));
}
// Validate a raw card catalog object (schema 1) and return its cards.
const CATALOG_SCHEMA = 1;
export function restoreCatalog(raw) {
  const cards = raw?.schema === CATALOG_SCHEMA && Array.isArray(raw.cards) ? raw.cards : null;
  if (!cards || !cards.every(c => c && ['questionId', 'term', 'definition'].every(k => typeof c[k] === 'string' && c[k].trim())))
    throw Error('The flash card file could not be read.');
  return cards;
}

/** The cards that can be studied now: each catalog card whose question is in the bank, with that question's hint
 * (reviewCue), block and units. Hints resolve from the shared reviewCue; saved sets store only source IDs.
 * @param {Array<object>} questions the served questions
 * @param {Array<object>} catalog the cards of restoreCatalog (an empty list before the catalog has loaded)
 * @returns {Array<object>} the cards, each with reviewCue, block and units
 */
export function previewCards(questions, catalog) {
  const byId = new Map(questions.map(q => [q.id, q]));
  return catalog.flatMap(card => {
    // The card's own question first; otherwise a merged question in scope supplies cue and units.
    const q = [card.questionId, ...(linkedFrom.get(card.questionId) || [])].map(id => byId.get(id)).find(cardEligible);
    if (!q) return [];
    return [{ ...card, reviewCue: q.reviewCue, block: q.block, units: [...q.units] }];
  });
}

// Start a card session: shuffle the cards and give each a random first side; throw when there are no cards.
export function startCards(cards, random = Math.random) {
  if (!cards.length) throw Error(`No Flash Cards match these ${LABEL.sections}`);
  return { cards: shuffle(cards, random).map(card => ({ ...card,
    initialSide: random() < 0.5 ? 'definition' : 'term', flipped: false, hintUsed: false })), index: 0 };
}

// Apply one action (flip, hint, previous or next) to a card session and return the new state.
export function moveCards(state, event) {
  const next = { ...state, cards: state.cards.map(c => ({ ...c })) };
  const card = next.cards[next.index];
  if (event === 'flip') card.flipped = !card.flipped;
  else if (event === 'hint') card.hintUsed = true;
  else if (event === 'previous') next.index = Math.max(0, next.index - 1);
  else if (event === 'next') next.index = Math.min(next.cards.length - 1, next.index + 1);
  return next;
}

// Highlight cards carry their own user-edited faces and a source location;
// question cards stay ID-only and resolve against the current catalog.
export const cardKey = card => card.kind === 'highlight' ? card.id : card.questionId;

// Find the catalog card for a question id, following the Hard-question and merged-card maps; null when none.
export function cardForQuestion(catalogCards, id) {
  const target = HARD_CARD_MAP[id] || MERGED_CARDS[id] || id;
  return catalogCards.find(c => c.questionId === target) || catalogCards.find(c => Array.isArray(c.questionIds) && c.questionIds.includes(target)) || null;
}

/**
 * Build the HTML of the current flash card with its Back, Next and Hint controls. `missed` shows a Missed set tag
 * beside the unit. `tools` is extra buttons for the row under Back, at its left (Open in Glossary); Hint stays at the
 * right, under Next.
 * @param {object} state the card session (cards, index).
 * @param {object} [options] saveBox (HTML), unit (label), missed (boolean) and tools (HTML).
 * @returns {string} the HTML.
 */
export function cardHtml(state, { saveBox = '', unit = '', missed = false, tools = '' } = {}) {
  const c = state.cards[state.index], highlight = c.kind === 'highlight';
  const side = c.flipped ? (c.initialSide === 'definition' ? 'term' : 'definition') : c.initialSide;
  const cue = highlight ? `<span class="label">Source</span><p>${escape(pageLabel(c.source.label, c.source.page))}</p>` : `<span class="label">Review cue</span><p>${escape(c.reviewCue)}</p>`;
  const last = state.index === state.cards.length - 1;
  return `<button id="flash-card" class="flash-card" data-side="${side}" aria-describedby="flash-instruction">
      <span class="flash-head"><span class="flash-side label">${side === 'definition' ? 'Definition' : 'Term'}</span>${missed || unit ? `<span class="flash-meta">${missed ? '<span class="tag in-missed" data-tone="bad">Missed set</span>' : ''}${unit ? `<span class="flash-unit label">${escape(unit)}</span>` : ''}</span>` : ''}</span>
      <span class="flash-content">${escape(side === 'definition' ? c.definition : c.term)}</span>
      <span class="flash-affordance mono" aria-hidden="true"><span class="on-touch">Tap to flip</span><span class="on-pointer">Click to flip</span></span>
    </button>
    <p id="flash-instruction" class="sr-only">Card ${state.index + 1} of ${state.cards.length}. Recall the other side, then tap the card or press Enter or Space to flip.</p>
    <div id="flash-cue" class="flash-cue" role="status">${c.hintUsed ? cue : ''}</div>${saveBox}
    <div class="navrow actions question-actions"><button id="flash-previous" ${state.index === 0 ? 'disabled' : ''}>${backLabel('Back')}</button><button class="primary" id="flash-next">${nextLabel(last ? 'Finish cards' : 'Next')}</button></div>
    <div class="tool-row"><button id="flash-hint" class="card-hint" aria-controls="flash-cue" ${c.hintUsed ? 'disabled' : ''}>${c.hintUsed ? 'Hint shown' : 'Hint'}</button>${tools}</div>`;
}

// Card sets, schema 3: exactly two fixed sets, Missed Questions (automatic) and Manual (the SAVE button),
// in that order. Any other schema is strictly refused.
const CARD_SET_SCHEMA = 3, SET_LIMIT = 50000, ADD_LIMIT = 2000;
const SAFE_ID = /^[\w-]{1,100}$/, DOC_ID = /^[A-Z0-9-]{1,20}$/;
// True when the value is a string without edge spaces and with a length from 1 to `max`.
const clean = (value, max) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;
// True when the value is a well-formed highlight source: document, label, page and a start and end position.
const validSource = s => s && DOC_ID.test(s.doc ?? '') && clean(s.label, 80) && Number.isInteger(s.page) && s.page >= 1 &&
  Number.isInteger(s.start) && s.start >= 0 && Number.isInteger(s.end) && s.end > s.start && Object.keys(s).length === 5;
// True when the value is a well-formed saved highlight card.
const validCard = c => c && c.kind === 'highlight' && SAFE_ID.test(c.id ?? '') && clean(c.term, 80) && clean(c.definition, 1000) &&
  validSource(c.source) && Object.keys(c).length === 5;
// True when the value is a well-formed card set for the given size limit.
const validSet = (s, limit) => s && typeof s.id === 'string' && SAFE_ID.test(s.id) &&
  typeof s.name === 'string' && s.name.trim() && s.name === s.name.trim() && s.name.length <= 40 &&
  Array.isArray(s.questionIds) && s.questionIds.length <= limit && new Set(s.questionIds).size === s.questionIds.length &&
  s.questionIds.every(id => typeof id === 'string' && SAFE_ID.test(id)) &&
  Array.isArray(s.cards) && s.cards.length <= limit && new Set(s.cards.map(c => c?.id)).size === s.cards.length && s.cards.every(validCard);
// Schema 3: Missed Questions then Manual, with their fixed IDs and names.
const FIXED = [MISSED_SET, MANUAL_SET];
// True when the sets are exactly the two fixed sets, Missed Questions then Manual.
const validFixedSets = sets => Array.isArray(sets) && sets.length === 2 &&
  sets.every((s, i) => validSet(s, SET_LIMIT) && s.id === FIXED[i].id && s.name === FIXED[i].name);
// Return a new library with the two fixed sets and no cards.
const emptyLibrary = () => ({ schema: CARD_SET_SCHEMA, sets: FIXED.map(f => ({ ...f, questionIds: [], cards: [] })) });

// Check a saved library and return a clean copy; throw when the schema is unknown, older, or damaged.
export function restoreCardSets(raw = emptyLibrary()) {
  if (!raw || raw.schema !== CARD_SET_SCHEMA || !validFixedSets(raw.sets)) throw Error('Saved card sets could not be read.');
  return { schema: CARD_SET_SCHEMA, sets: raw.sets.map(s => ({ id:s.id, name:s.name, questionIds:[...new Set(s.questionIds.map(id => MERGED_CARDS[id] || id))],
    cards: s.cards.map(c => ({ id:c.id, kind:c.kind, term:c.term, definition:c.definition, source:{ ...c.source } })) })) };
}

// Copy a highlight card, trimming its text, into the shape that is stored.
const storedCard = c => ({ id:c.id, kind:'highlight', term:String(c.term).trim(), definition:String(c.definition).trim(), source:{ doc:c.source.doc, label:c.source.label, page:c.source.page, start:c.source.start, end:c.source.end } });
// Add a card (a question card, or a saved highlight card) to Missed Questions or Manual.
export function addCardToSet(library, setId, card) {
  const next = restoreCardSets(library), set = next.sets.find(s => s.id === setId);
  if (!set) throw Error('That set does not exist.');
  const list = card.kind === 'highlight' ? set.cards : set.questionIds, key = cardKey(card);
  if (list.some(x => (x.id ?? x) === key)) return next;
  if (list.length >= ADD_LIMIT) throw Error(`A set holds up to ${ADD_LIMIT} cards.`);
  list.push(card.kind === 'highlight' ? storedCard(card) : card.questionId);
  return restoreCardSets(next);
}

// Remove a card (by key) from a set of the library and return the new library.
export function removeSavedCard(library, setId, key) {
  const next = restoreCardSets(library), set = next.sets.find(s => s.id === setId);
  if (set) { set.questionIds = set.questionIds.filter(id => id !== key); set.cards = set.cards.filter(c => c.id !== key); }
  return next;
}

// True when the set already holds the card.
export function setHasCard(set, card) {
  return Boolean(set && (card.kind === 'highlight' ? set.cards.some(c => c.id === card.id) : set.questionIds.includes(card.questionId)));
}
// True when the Manual set already holds the card.
export const manualHas = (library, card) => setHasCard(library.sets.find(s => s.id === MANUAL_ID), card);

// ---- Saving cards ----
// store: { library(): current library, commit(next): true when saved, fail(message) }.
export function writeSetCard(store, setId, card, on) {
  try { return store.commit(on ? addCardToSet(store.library(), setId, card) : removeSavedCard(store.library(), setId, cardKey(card))); }
  catch (error) { store.fail(error.message); return false; }
}
// Question screen: key names one resolved appearance. Dynamic Flash Cards adds a missed question's card to
// Missed Questions once per appearance (unchanged); the SAVE button writes to Manual on its own.
export function questionSaveBox(store, box, { key, card, missed, dynamic }) {
  if (box?.key === key) return box;
  if (dynamic && missed && !setHasCard(store.library().sets.find(s => s.id === MISSED_ID), card)) writeSetCard(store, MISSED_ID, card, true);
  return { key, card };
}
