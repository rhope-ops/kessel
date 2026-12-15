// Setup screen markup: mode and pool controls, study hub, and the Questions, card, exam and practice setups.
// Inputs: the arguments of each function. Outputs: HTML strings.
// Run: imported through screens.mjs, which re-exports its public functions.
// Network: none.
// Writes: none.
// Credentials: none.
import { studyModes } from './features.mjs';
import { FEATURES, LABEL, POOL_SIZES } from './settings.mjs';
import { escape, unitChoices, poolShortfall, plural, backLabel, nextLabel } from './presentation.mjs';
import { POOL_LABEL } from './analytics.mjs';
import { cardsInSet, MISSED_ID } from './flashcards.mjs';

// ---- Shared setup controls ----
// Question pool: one choice, Random / Smart; it replaces the Smart Mode checkbox.
export const POOL_HELP={random:`A random mix from the selected ${LABEL.sections}.`,smart:'Unseen questions first, then missed ones.'};
// The Random / Smart choice of the question pool (radio buttons) with the help line of the chosen kind.
export function poolKindControl({kind}) {
  return `<fieldset class="pool-kind" id="pool-kind"><legend class="sr-only">Question pool</legend><div class="seg pool-kind-seg">${['random','smart'].map(k=>`<label><input aria-describedby="pool-help" type="radio" name="pool-kind" value="${k}" ${kind===k?'checked':''}>${POOL_LABEL[k]}</label>`).join('')}</div><em class="pool-help" id="pool-help">${POOL_HELP[kind]}</em></fieldset>`;
}
// The Dynamic Flash Cards check box row; `on` sets it checked.
const dynamicControl = on => `<label class="card row" id="dynamic-choice"><input id="dynamic-cards" type="checkbox" aria-describedby="dynamic-help" ${on?'checked':''}><span><strong>Dynamic Flash Cards</strong><em id="dynamic-help">Automatically save missed questions as flash cards.</em></span></label>`;
// Mode cards: the Mode screen and Marked practice use the same cards.
const MODE_HELP={Assisted:'Timed key terms, then removes wrong choices.',Unassisted:'No timed help. Hint is available.',Hard:'Harder scenario questions. No help.'};
// Mode is the help level only: Exam has its own entry under the study setup.
export const modeCards=(name,current)=>studyModes().map(m=>`<label class="card" data-tone="${m==='Hard'?'gold':'blue'}"><input type="radio" name="${name}" value="${m}" ${current===m?'checked':''}><strong>${m}</strong><span>${MODE_HELP[m]}</span></label>`).join('');
// Pool chips. A selection smaller than the first size shows its own count in that
// slot (gold) and a note at the right; sizes larger than the selection are disabled.
// empty: the note at the right when nothing is available (Setup: no unit selected).
export const NO_UNITS=`You must select at least 1 ${LABEL.section}.`;
// The pool size chips (radio buttons) for a form field `name`; n is how many questions are available, `empty` the note when none are.
export const poolSeg=(name,current,n=Infinity,empty='')=>{
  const short=n<POOL_SIZES[0], shown=current!=='all'&&current>n?(short?POOL_SIZES[0]:'all'):current;
  // One pool size chip: gold with the available count when the selection is smaller than the first size, disabled when larger than the selection.
  const chip=size=>{const fit=short&&size===POOL_SIZES[0], over=!fit&&size!=='all'&&size>n;
    return `<label class="${fit?'pool-fit':''}"><input type="radio" name="${name}" value="${size}" ${shown===size?'checked':''} ${over?'disabled':''}>${size==='all'?'All':fit?n:size}</label>`;};
  return `<div class="pool-row"><div class="seg">${[...POOL_SIZES,'all'].map(chip).join('')}</div>${short&&n&&shown!=='all'?`<p class="pool-note">${poolShortfall(n,POOL_SIZES[0])}</p>`:!n&&empty?`<p class="pool-note">${escape(empty)}</p>`:''}</div>`;
};

// ---- Study hub and setups ----
// Study hub: three tiles (Questions, Flash cards, Glossary; on phones Glossary takes the full second row), then the
// Scholar entry and the Exam entry, each after an "Or" divider. Scholar is term study. scholar: the
// Practice pillar hub tiles (Quiz, Flashcards, SRS Drill, Missed Questions, Flagged Items).
const TILES = [
  ['questions', 'Quiz', 'Assisted, Unassisted, or Hard Mode practice.'],
  ['cards', 'Flash cards', 'Browse key terms and definitions.'],
  ['drill', 'SRS Drill', 'Spaced repetition with Again / Hard / Good / Easy intervals.'],
  ['missed', 'Missed Questions', 'Review and retry questions you missed.'],
  ['flagged', 'Flagged Items', 'Review saved flags and personal study notes.'],
];

// Compact Block switcher shown on Practice, Learn, and Exam hubs when 2+ blocks exist.
export function blockSwitcherHtml(blocks = [], activeId = null) {
  if (!Array.isArray(blocks) || blocks.length < 2) return '';
  return `<fieldset class="block-switcher"><legend class="sr-only">Choose ${LABEL.group}</legend><div class="seg" role="radiogroup" aria-label="Active ${LABEL.group}">${blocks.map(b => `<label><input type="radio" name="active-block" value="${b.id}" data-switch-block="${b.id}" ${b.id === activeId ? 'checked' : ''}>${LABEL.Group} ${b.id}</label>`).join('')}</div></fieldset>`;
}

// The Practice pillar hub screen.
export function studyHubHtml({block, blocks = [], missedCount = 0, flaggedCount = 0, srsDueCount = 0}) {
  const badge = v => v === 'missed' && missedCount ? ` <span class="tag">${missedCount}</span>`
    : v === 'flagged' && flaggedCount ? ` <span class="tag">${flaggedCount}</span>`
    : v === 'drill' && srsDueCount ? ` <span class="tag due">${srsDueCount} due</span>` : '';
  const tile = ([v, t, d]) => `<button type="button" class="card" data-study="${v}"><strong>${t}${badge(v)}</strong><span>${d}</span></button>`;
  return `<div class="page-head"><p class="label">${LABEL.Group} ${block.id} · ${escape(block.title)}</p><h1>Practice</h1>${blockSwitcherHtml(blocks, block.id)}</div>
    <div class="type-grid study-tiles" role="group" aria-label="Practice modes">${TILES.filter(([v]) => (v !== 'cards' && v !== 'drill') || FEATURES.cardCatalog).map(tile).join('')}</div>`;
}

// The Learn pillar hub screen (Scholar lessons + Glossary).
export function learnHubHtml({block, blocks = [], scholar = false, glossaryCount = 0}) {
  return `<div class="page-head"><p class="label">${LABEL.Group} ${block.id} · ${escape(block.title)}</p><h1>Learn</h1>${blockSwitcherHtml(blocks, block.id)}</div>
    ${scholar ? `<section class="card exam-entry scholar-entry" data-tone="scholar" aria-labelledby="scholar-entry-title"><div class="exam-entry-text"><h2 id="scholar-entry-title">Scholar</h2><p class="exam-entry-sub">Interactive lessons, animated diagrams, and guided checks covering every term.</p></div><button id="scholar-open" class="primary" data-tone="scholar">${nextLabel('Open Scholar')}</button></section>` : ''}
    <section class="card exam-entry" data-tone="blue" aria-labelledby="glossary-entry-title"><div class="exam-entry-text"><h2 id="glossary-entry-title">Glossary</h2><p class="exam-entry-sub">${glossaryCount ? `${glossaryCount} searchable terms with definitions and study notes.` : 'Searchable course terms with definitions and study notes.'}</p></div><button id="glossary-open" class="primary" data-tone="blue">${nextLabel('Open Glossary')}</button></section>`;
}

// The Exam pillar hub screen.
export function examHubHtml({block, blocks = [], examSetup, hasExamResults = false}) {
  return `<div class="page-head"><p class="label">${LABEL.Group} ${block.id} · ${escape(block.title)}</p><h1>Exam</h1>${blockSwitcherHtml(blocks, block.id)}</div>
    ${examSetup}
    <p id="mode-availability" class="status" role="status"></p>
    <div class="navrow actions">
      ${hasExamResults ? '<button type="button" id="exam-last-results">Last exam results</button>' : ''}
      <button class="primary" data-tone="violet" id="mode-next">${nextLabel('Start exam')}</button>
    </div>`;
}

// One note on every path that starts a new Questions session over a paused one.
export const REPLACING_NOTE = '<p class="muted replacing-note">Starting replaces your paused study session; understanding choices and notes are kept.</p>';
// Questions setup: Assisted / Unassisted / Hard mode cards, units, pool, Dynamic Flash Cards.
export function questionsSetupHtml({block, mode, units, counts, pool, dynamic, replacing = false}) {
  const tone = mode === 'Hard' ? ' data-tone="gold"' : '';
  return `<div class="page-head"><p class="label">${LABEL.Group} ${block.id} · ${escape(block.title)}</p><h1>Quiz</h1></div>
    <fieldset class="modes mode-options"><legend class="sr-only">Study mode</legend>${modeCards('mode',mode)}</fieldset>
    <section class="panel unit-panel"${tone}><div class="step-head"><span class="num">${LABEL.Group} ${block.id}</span><h2>${escape(block.title)}</h2></div><fieldset><legend class="sr-only">${LABEL.Sections}</legend>${unitChoices(block,units,'unit',counts)}</fieldset></section>
    <section class="panel pool-panel"${tone} aria-labelledby="pool-title"><div class="step-head"><span class="num">Pool</span><h2 id="pool-title">Questions</h2></div>${poolKindControl({kind:pool.kind})}<fieldset id="pool-size" class="pool-size"><legend class="sr-only">Number of questions</legend>${poolSeg('pool-size',pool.size,pool.n,pool.empty||'')}</fieldset></section>
    ${FEATURES.cardCatalog?dynamicControl(dynamic).replace('id="dynamic-choice"',`id="dynamic-choice"${tone}`):''}<p id="mode-availability" class="status" role="status"></p>${replacing ? REPLACING_NOTE : ''}
    <div class="navrow actions"><button id="back">${backLabel('Practice')}</button><button class="primary"${tone} id="mode-next">${nextLabel('Study')}</button></div>`;
}

// Flash card setup: saved sets (for this block) and units; with no saved card in this block the sets panel is one line.
export function cardsSetupHtml({block, library, pickSetId, catalog, units, counts}) {
  const setRows = library.sets.map(set => { const n = cardsInSet(set,catalog,block.id).length; return `<label class="card row"><input type="radio" name="card-set" value="${escape(set.id)}" ${set.id===pickSetId?'checked':''} ${n?'':'disabled'}><span><strong>${escape(set.name)}</strong>${set.id===MISSED_ID?' <span class="tag">Auto</span>':''}</span><span class="set-pick-count mono">${plural(n,'card')}</span></label>`; }).join('');
  return `<div class="page-head"><p class="label">${LABEL.Group} ${block.id} · ${escape(block.title)}</p><h1>Flash cards</h1></div>
      ${library.sets.every(set => !cardsInSet(set, catalog, block.id).length) ? `<section class="panel card-set-pick card-set-none"><p class="muted">No saved cards yet. Missed questions and cards you SAVE show up here.</p><button class="small" id="manage-sets">Manage sets</button></section>` : `<section class="panel card-set-pick"><div class="step-head"><span class="num">Saved</span><h2>Card sets</h2><button class="small" id="manage-sets">Manage sets</button></div><div class="setlist" role="radiogroup" aria-label="Saved card sets">${setRows}</div></section>`}
      <section class="panel unit-panel${pickSetId?' is-dimmed':''}"><div class="step-head"><span class="num">${LABEL.Group} ${block.id}</span><h2>${escape(block.title)}</h2></div><fieldset><legend class="sr-only">${LABEL.Sections}</legend>${unitChoices(block,pickSetId?[]:units,'unit',counts)}</fieldset><p id="eligible-count" class="status count" role="status"></p></section>
      <div class="navrow actions"><button id="back">${backLabel('Practice')}</button><button class="primary" id="units-next">${nextLabel('Study')}</button></div>`;
}

// Status line under the units: the card count or the saved set in use.
export function cardCountText({pickName, n}) {
  return pickName ? `Using saved set “${pickName}”. Choose a ${LABEL.section} to switch back.` : n ? `${plural(n,'card')} in this selection.` : `No cards match these ${LABEL.sections}.`;
}

// Exam setup (from the hub's Take exam): the Exam panel, Back to study, Start exam.
export function examSetupScreenHtml({blockId, examSetup}) {
  return `<div class="page-head"><p class="label">${LABEL.Group} ${blockId} · Exam</p><h1>Take exam</h1></div>${examSetup}<p id="mode-availability" class="status" role="status"></p><div class="navrow actions"><button id="back">${backLabel('Practice')}</button><button class="primary" data-tone="violet" id="mode-next">${nextLabel('Start exam')}</button></div>`;
}

// The line under the mode cards: only Hard can lack questions for these units.
export function modeAvailability({mode, count, poolSize, hardPending}) {
  if (mode !== 'Hard') return '';
  return count ? poolShortfall(count,poolSize) : hardPending ? 'Hard questions are awaiting review.' : `No Hard questions match these ${LABEL.sections}.`;
}

// counts (optional): {all, units: {unitId: n}} marked questions available per unit for this mode, shown in red (bad tone).
export function practiceSetupHtml({block, quizScope, units, mode, poolKind = 'random', poolSize, available, replacing, counts = null}) {
  const tone = mode === 'Hard' ? ' data-tone="gold"' : '';
  return `<div class="page-head"><p class="label">${LABEL.Group} ${block.id} · Marked for review${quizScope === 'all' ? ` · All ${block.units.length} ${LABEL.sections}` : ''}</p><h1>${quizScope === 'all' ? `Practice all ${LABEL.sections}` : `Choose practice ${LABEL.sections}`}</h1></div>
    ${quizScope === 'units' ? `<section class="panel unit-panel"${tone}><div class="step-head"><span class="num">${LABEL.Group} ${block.id}</span><h2>${escape(block.title)}</h2></div><fieldset><legend class="sr-only">${LABEL.Sections}</legend>${unitChoices(block,units,'review-unit',counts,'bad')}</fieldset></section>` : ''}
    <fieldset class="modes mode-options" id="practice-mode"><legend class="sr-only">Study mode</legend>${modeCards('practice-mode',mode)}</fieldset>
    <section class="panel pool-panel"${tone}><div class="step-head"><span class="num">Pool</span><h2>Questions</h2></div>${poolKindControl({kind:poolKind==='smart'?'smart':'random'})}<fieldset id="practice-pool-size"><legend class="sr-only">Number of questions</legend>${poolSeg('practice-pool',poolSize,available)}</fieldset><p id="practice-count" class="status" role="status"></p></section>
    ${replacing ? REPLACING_NOTE : ''}
    <div class="navrow actions"><button id="practice-cancel">${backLabel('Blocks')}</button><button class="primary"${tone} id="practice-confirm">${nextLabel('Study')}</button></div>`;
}
