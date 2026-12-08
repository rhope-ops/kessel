// Saved data: the app's browser-storage keys, the bank and per-block checks, and restoring saved sessions and review
// flags on the clean handover schema (schema 2). Restores take only exact known versions and reject older, corrupt, or
// unknown saves (null or a throw).
// Inputs: a storage object (localStorage in the app), the parsed bank/block files and saved values.
// Outputs: checked or restored values and error messages. Run: imported by the app and the tests.
// Network: none.
// Writes: persistence() writes and removes keys in the storage object it is given, under the app's key prefix.
// Credentials: none.
import { APP, LABEL } from './settings.mjs';
import { questionsForMode, STUDY_MODES } from './engine.mjs';
import { sessionMissedIds } from './learning.mjs';

export const BANK_SCHEMA = 2;
export const SESSION_SCHEMA = 2;
export const MISSED_SET = Object.freeze({ id: 'missed', name: 'Missed Questions' });
export const MANUAL_SET = Object.freeze({ id: 'manual', name: 'Manual' });
/**
 * A small reader and writer over a storage object (the browser's localStorage). Keys get the app's prefix and values
 * are stored as JSON. Failures return a message instead of throwing.
 * @param {Storage} storage an object with getItem, setItem and removeItem.
 * @returns {{read: function, write: function, clear: function}} the three operations.
 */
export function persistence(storage) {
  return {
    // Read one key: {value, error}. A missing key gives the fallback; unreadable data gives the fallback and an error message.
    read(key, fallback = null) {
      try { const raw = storage.getItem(APP.storagePrefix + key); return { value: raw === null ? fallback : JSON.parse(raw), error: null }; }
      catch { return { value: fallback, error: 'Saved data could not be read. You can continue with temporary progress.' }; }
    },
    // Write one key; returns null on success, else an error message (storage unavailable or full).
    write(key, value) {
      try { storage.setItem(APP.storagePrefix + key, JSON.stringify(value)); return null; }
      catch { return 'Storage is unavailable or full. Progress is temporary; export review notes before closing.'; }
    },
    // Remove every key the app saves; returns null on success, else an error message.
    clear() { try { ['profile','session','flags','understanding','missedReview','device','theme','stats','smart','cardSets','highlights','dynamicCards','saveTarget','pinQuestion','assistedTimer','srs','tutorialDone','exam','examHistory','examHard','examMix','examCycle','poolKind','glossaryBookmarks','lastBlock','scholar'].forEach(k => storage.removeItem(APP.storagePrefix + k)); return null; } catch { return 'Local data could not be cleared.'; } }
  };
}
// Save IDs/version once, rather than duplicating all static content every second.
export function sessionSnapshot(session) {
  const { questions, ...snapshot } = session;
  return { ...snapshot, contentRef: session.version };
}
// Build a map of block id -> Set of unit ids while checking the block/unit catalog shape.
function blockCatalogMap(rawBlocks) {
  const blocks = new Map();
  if (!Array.isArray(rawBlocks) || !rawBlocks.length) throw Error(`Missing ${LABEL.group} catalog`);
  for (const block of rawBlocks) {
    if (!Number.isInteger(block.id) || block.id < 1 || blocks.has(block.id) || typeof block.title !== 'string' || !block.title.trim() ||
        !Array.isArray(block.units) || !block.units.length || new Set(block.units.map(u => u.id)).size !== block.units.length ||
        block.units.some(u => !Number.isInteger(u.id) || u.id < 1 || typeof u.title !== 'string' || !u.title.trim())) throw Error(`Invalid ${LABEL.group} catalog`);
    blocks.set(block.id, new Set(block.units.map(u => u.id)));
  }
  return blocks;
}
/**
 * Validate one question record against the block catalog and seen-id set.
 * @param {object} q the question record.
 * @param {Set<string>} ids already-seen question ids (updated in place).
 * @param {Map<number, Set<number>>} blocks map of block id to unit id set.
 */
function validateQuestion(q, ids, blocks) {
  if (!q.id || ids.has(q.id) || !blocks.has(q.block) || !q.stem || !Array.isArray(q.units) || !q.units.length || q.units.some(u => !blocks.get(q.block).has(u)) ||
    // an Exam-tier item (studyMode and difficulty 'Exam') is exam-only; see engine.questionsForMode.
    ![undefined,'Hard','Exam'].includes(q.studyMode) || q.studyMode === 'Hard' && q.difficulty !== 'Hard' || (q.studyMode === 'Exam') !== (q.difficulty === 'Exam') ||
    !['slides','text'].includes(q.sourceGroup) || !['Easy','Medium','Hard','Exam'].includes(q.difficulty) || !Array.isArray(q.answers) || q.answers.length !== 4 ||
    new Set(q.answers.map(a => a.id)).size !== 4 || new Set(q.answers.map(a => a.text.trim().toLowerCase())).size !== 4 || q.answers.some(a => !a.id || !a.text || !a.rationale) || !q.answers.some(a => a.id === q.correctAnswerId) ||
    !['pending_player_testing','pending_owner_approval'].includes(q.testing?.status) || !['no_concern_identified','needs_testing'].includes(q.testing?.quality_assessment?.status) ||
    !['low','medium','high','very_high'].includes(q.testing?.distinctness_assessment?.overlap_confidence) ||
    !Array.isArray(q.testing?.quality_assessment?.concerns) || q.testing.quality_assessment.concerns.some(c => c.material_defect)) throw Error('Invalid question content');
  if (q.spec !== undefined && q.spec !== 3) throw Error('Invalid question content');
  if (!Array.isArray(q.keywords) || !q.keywords.length) throw Error('Missing key terms');
  if (q.reviewCue !== undefined && (typeof q.reviewCue !== 'string' || !q.reviewCue.trim() || q.reviewCue.split(/\s+/).length > 25)) throw Error('Invalid review cue');
  const spans = [];
  for (const k of q.keywords) {
    if (!Number.isInteger(k.start) || !Number.isInteger(k.end) || k.start < 0 || k.end <= k.start || k.end > q.stem.length ||
        q.stem.slice(k.start, k.end) !== k.text || spans.some(s => k.start < s.end && k.end > s.start)) throw Error('Invalid key terms');
    spans.push(k);
  }
  ids.add(q.id);
}
/**
 * Validate a block's examForms record against its loaded Exam questions.
 * @param {number} block block id.
 * @param {object} f the examForms entry ({order, forms, rules}).
 * @param {Map<string, object>} byId loaded questions keyed by id.
 */
function validateBlockForms(block, f, byId) {
  const used = new Set();
  if (!f || !Array.isArray(f.order) || !f.order.length || new Set(f.order).size !== f.order.length ||
    f.order.some(n => typeof n !== 'string' || !/^[A-Z]$/.test(n)) || !f.forms || Object.keys(f.forms).length !== f.order.length ||
    f.order.some(n => !Array.isArray(f.forms[n]) || !f.forms[n].length || f.forms[n].length !== f.forms[f.order[0]].length ||
      f.forms[n].some(id => used.has(id) || !used.add(id) || byId.get(id)?.studyMode !== 'Exam' || byId.get(id).block !== block)) ||
    f.rules !== undefined && (!Array.isArray(f.rules) || f.rules.some(r => typeof r !== 'string'))) throw Error('Invalid exam forms');
}
/**
 * Check the question bank (schema 2, version, blocks, any loaded questions and examForms).
 * Rejects legacy schema 1, textDictionary, or corrupt content.
 * @param {object} bank the parsed questions.json (catalog or full bank).
 * @returns {object} the validated bank.
 */
export function validateBank(bank) {
  if (!bank || typeof bank !== 'object' || bank.schema !== BANK_SCHEMA || typeof bank.version !== 'string' || !Array.isArray(bank.questions)) throw Error('Invalid study content');
  if (bank.textDictionary !== undefined) throw Error('Invalid study content');
  const blocks = blockCatalogMap(bank.blocks), ids = new Set();
  for (const q of bank.questions) validateQuestion(q, ids, blocks);
  if (bank.examForms !== undefined) {
    if (!bank.examForms || typeof bank.examForms !== 'object' || Array.isArray(bank.examForms)) throw Error('Invalid exam forms');
    const byId = new Map(bank.questions.map(q => [q.id, q]));
    for (const [key, f] of Object.entries(bank.examForms)) {
      const block = Number(key);
      if (!blocks.has(block) || String(block) !== key) throw Error('Invalid exam forms');
      validateBlockForms(block, f, byId);
    }
  }
  return bank;
}
/**
 * Validate a per-block question file (questions-B<n>.json) against the validated bank catalog.
 * @param {object} raw the parsed questions-B<n>.json.
 * @param {object} bank the validated bank catalog.
 * @returns {object} the validated block payload.
 */
export function validateBlockQuestions(raw, bank) {
  if (!raw || typeof raw !== 'object' || raw.schema !== BANK_SCHEMA || raw.bankVersion !== bank.version ||
    !Number.isInteger(raw.block) || !Array.isArray(raw.questions) || !raw.questions.length) throw Error('Invalid block study content');
  const blocks = blockCatalogMap(bank.blocks), ids = new Set();
  if (!blocks.has(raw.block)) throw Error('Invalid block study content');
  for (const q of raw.questions) {
    if (q.block !== raw.block) throw Error('Invalid block study content');
    validateQuestion(q, ids, blocks);
  }
  if (raw.examForms !== undefined) validateBlockForms(raw.block, raw.examForms, new Map(raw.questions.map(q => [q.id, q])));
  return raw;
}
/**
 * Validate and merge one per-block question file into the in-memory bank (replacing any prior questions of that block).
 * @param {object} bank the validated bank catalog (updated in place and returned).
 * @param {object} raw the parsed questions-B<n>.json.
 * @returns {object} the updated bank.
 */
export function mergeBlockQuestions(bank, raw) {
  const part = validateBlockQuestions(raw, bank);
  bank.questions = [...bank.questions.filter(q => q.block !== part.block), ...part.questions];
  if (part.examForms) bank.examForms = { ...(bank.examForms || {}), [String(part.block)]: part.examForms };
  return bank;
}
/**
 * Restore a saved study session against the current bank. A compact save (contentRef) is expanded to full questions.
 * Only exact schema 2 saves for the current bank version are accepted; older, unknown, or corrupt saves return null.
 * @param {object} saved the parsed saved session.
 * @param {object} bank the current question bank.
 * @returns {object|null} the restored session, or null.
 */
export function restoreSession(saved, bank) {
  try {
    if (saved?.contentRef !== undefined) {
      if (saved.contentRef !== bank.version || saved.questions !== undefined || !Array.isArray(saved.pool)) return null;
      const { contentRef, ...state } = saved;
      saved = { ...state, questions: saved.pool.map(id => bank.questions.find(q => q.id === id)) };
    }
    const kind = saved?.kind ?? 'study';
    if (!['study','not_understood'].includes(kind)) return null;
    if (!saved || saved.schema !== SESSION_SCHEMA || saved.version !== bank.version || !Array.isArray(saved.pool) || !saved.pool.length || saved.pool.length > bank.questions.length ||
      new Set(saved.pool).size !== saved.pool.length || !Array.isArray(saved.questions) ||
      JSON.stringify(saved.questions) !== JSON.stringify(saved.pool.map(id => bank.questions.find(q => q.id === id))) ||
      !Array.isArray(saved.queue) || saved.queue.some(id => !saved.pool.includes(id)) || new Set(saved.queue).size !== saved.queue.length ||
      !STUDY_MODES.includes(saved.mode) || typeof saved.paused !== 'boolean' || typeof saved.finished !== 'boolean' || typeof saved.ended !== 'boolean' ||
      !Number.isFinite(saved.activeMs) || saved.activeMs < 0 || !Number.isInteger(saved.appearances) || saved.appearances < 1 ||
      !Array.isArray(saved.attempts) || !Array.isArray(saved.correctIds) || !Array.isArray(saved.independentIds) || new Set(saved.correctIds).size !== saved.correctIds.length || new Set(saved.independentIds).size !== saved.independentIds.length ||
      [...saved.correctIds,...saved.independentIds].some(id => !saved.pool.includes(id)) ||
      !Number.isInteger(saved.reveals) || saved.reveals < 0 || !Number.isInteger(saved.retryCount) || saved.retryCount < 0) return null;
    if(questionsForMode(saved.questions,saved.mode).length!==saved.pool.length)return null;
    if (saved.mode==='Hard') {
      if(saved.nextMode!=null||saved.reveals!==0||(saved.hints||[]).length||saved.attempts.some(a=>a.assisted||a.hintUsed||a.mode!=='Hard'))return null;
      for(const c of [...(saved.history||[]),...(saved.current?[saved.current]:[])]) {
        if(c.mode!=='Hard'||c.assisted||c.hintUsed||c.stage!==0||c.assistedMs!==0||c.eliminated?.length||c.resolved==='revealed')return null;
      }
    } else if ([...(saved.history||[]),...(saved.current?[saved.current]:[])].some(c=>c.mode==='Hard')||saved.attempts.some(a=>a.mode==='Hard'))return null;
    if (saved.nextMode != null && !['Assisted','Unassisted'].includes(saved.nextMode)) return null;
    const history = saved.history ?? [];
    if (!Array.isArray(history) || history.length > saved.appearances - 1) return null;
    for (const [i, h] of history.entries()) {
      const q = bank.questions.find(q => q.id === h.id);
      if (!q || !saved.pool.includes(h.id) || !Number.isInteger(h.appearance) || h.appearance < 1 || h.appearance >= saved.appearances ||
        i && history[i-1].appearance >= h.appearance || !['correct','revealed','missed'].includes(h.resolved) ||
        !Array.isArray(h.order) || h.order.length !== 4 || new Set(h.order).size !== 4 || h.order.some(id => !q.answers.some(a=>a.id===id)) ||
        ![h.eliminated,h.wrongIds,h.flippedWrong].every(a=>Array.isArray(a)&&a.every(id=>h.order.includes(id)&&id!==q.correctAnswerId)) ||
        !Number.isInteger(h.stage) || h.stage<0 || h.stage>5 || typeof h.assisted!=='boolean' || typeof h.hintUsed!=='boolean' ||
        ![h.assistedMs,h.elapsedMs,h.nextStageAt,h.resolvedMs].every(n=>Number.isFinite(n)&&n>=0)) return null;
    }
    if (saved.viewIndex != null && (!Number.isInteger(saved.viewIndex) || saved.viewIndex < 0 || saved.viewIndex >= history.length)) return null;
    const missedIds = saved.missedIds ?? sessionMissedIds(saved);
    if (!Array.isArray(missedIds) || new Set(missedIds).size!==missedIds.length || missedIds.some(id=>!saved.pool.includes(id)) || sessionMissedIds(saved).some(id=>!missedIds.includes(id))) return null;
    const hints = saved.hints === undefined ? [] : saved.hints;
    if (!Array.isArray(hints) || hints.some(h => !h || !saved.pool.includes(h.questionId) ||
      !Number.isInteger(h.appearance) || h.appearance < 1 || h.appearance > saved.appearances ||
      !Number.isFinite(h.elapsedMs) || h.elapsedMs < 0 ||
      !Number.isInteger(h.attemptsBeforeHint) || h.attemptsBeforeHint < 0 || h.attemptsBeforeHint > saved.attempts.length) ||
      new Set(hints.map(h => `${h.questionId}/${h.appearance}`)).size !== hints.length) return null;
    for (const [index, a] of saved.attempts.entries()) {
      const q = bank.questions.find(q => q.id === a.questionId);
      if (!q || !saved.pool.includes(q.id) || !q.answers.some(x => x.id === a.answerId) || a.correct !== (a.answerId === q.correctAnswerId) ||
        !Number.isFinite(a.elapsedMs) || a.elapsedMs < 0 || !Number.isInteger(a.appearance) || a.appearance < 1 || a.appearance > saved.appearances ||
        a.hintUsed !== undefined && typeof a.hintUsed !== 'boolean' ||
        Boolean(a.hintUsed) !== hints.some(h => h.questionId === a.questionId && h.appearance === a.appearance && h.attemptsBeforeHint <= index) ||
        a.hintUsed && !a.assisted) return null;
    }
    if (saved.correctIds.some(id => !saved.attempts.some(a => a.questionId === id && a.correct))) return null;
    if (saved.independentIds.some(id => !saved.attempts.some(a => a.questionId === id && a.correct && !a.assisted &&
      !saved.attempts.some(other => other.questionId === id && other.appearance === a.appearance && !other.correct)))) return null;
    const c = saved.current;
    if (c) {
      const q = bank.questions.find(q => q.id === c.id);
      if (!q || !saved.pool.includes(c.id) || c.appearance !== saved.appearances || !Array.isArray(c.order) || c.order.length !== 4 ||
        new Set(c.order).size !== 4 || c.order.some(id => !q.answers.some(a => a.id === id)) ||
        !Number.isInteger(c.stage) || c.stage < 0 || c.stage > 5 ||
        ![c.assistedMs,c.elapsedMs,c.nextStageAt,c.resolvedMs].every(n => Number.isFinite(n) && n >= 0) ||
        ![null,'correct','missed','revealed'].includes(c.resolved) || typeof c.assisted !== 'boolean' || typeof c.retryScheduled !== 'boolean' ||
        c.hintUsed !== undefined && typeof c.hintUsed !== 'boolean' || c.hintUsed && !c.assisted ||
        Boolean(c.hintUsed) !== hints.some(h => h.questionId === c.id && h.appearance === c.appearance && h.elapsedMs <= c.elapsedMs) ||
        ![c.eliminated,c.wrongIds,c.flippedWrong].every(a => Array.isArray(a) && a.every(id => c.order.includes(id) && id !== q.correctAnswerId)) ||
        c.resolved === 'correct' && !saved.correctIds.includes(c.id) || c.retryScheduled && !saved.queue.includes(c.id)) return null;
    } else if (!saved.finished || saved.queue.length || saved.correctIds.length !== saved.pool.length) return null;
    const restored = { ...structuredClone(saved), kind, history: structuredClone(history), nextMode: saved.nextMode ?? null, viewIndex: saved.viewIndex ?? null, missedIds: [...missedIds], hints: structuredClone(hints), paused: true };
    if (restored.current) restored.current.hintUsed ??= false;
    return restored;
  } catch { return null; }
}
// Build the saved review flag of a question: the chosen answers, the question flag, a note (up to 2000 characters) and the testing data. Throws on an invalid target.
export function reviewFlag({ version, question, answerIds = [], questionFlag = false, note = '', now = new Date().toISOString() }) {
  if (!version || !question || !Array.isArray(answerIds) || answerIds.some(id => !question.answers.some(a => a.id === id))) throw Error('Invalid review target');
  return { version, questionId: question.id, answerIds: [...new Set(answerIds)], questionFlag: Boolean(questionFlag),
    note: String(note).slice(0, 2000), updatedAt: now, assessment: structuredClone(question.testing) };
}
// A card flag: the review flag plus the card face it names (and the cue only when it was shown).
// No tick and no note means no flag (null), so saving a blank form clears it.
export const cardFlag = ({ version, question, note, cardFlag, card }) => !cardFlag && !String(note).trim() ? null
  : { ...reviewFlag({ version, question, note }), target: 'card', cardFlag, card: { ...card } };
// Flag notes: write a changed copy and keep it only when the write succeeds. entry null removes the key.
export function updateFlags(store, flags, key, entry) {
  const next = { ...flags };
  if (entry) next[key] = entry; else delete next[key];
  const error = store.write('flags', next);
  return { flags: error ? flags : next, error };
}
// A saved on/off setting: anything but a boolean falls back.
export const savedBoolean = (value, fallback) => typeof value === 'boolean' ? value : fallback;
