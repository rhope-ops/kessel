// Pure markup shared by study/review screens; no grading or storage effects.
// Inputs: questions, sessions, appearances and labels. Outputs: HTML strings, small icon markup, labels and a gear-menu
// controller. Run: imported as an ES module by the app, the other screen modules and the tests; it is not run on its own.
// Network: none.
// Writes: toolsMenu() changes the attributes of the two page elements it is given; everything else only returns strings.
// Credentials: none.
import { LABEL } from './settings.mjs';
// Escape a value for use in HTML text or an attribute (& < > " '); null and undefined become an empty string.
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

// Counts in running text: plural(3,'card') is "3 cards"; plural(1,'card') is "1 card".
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// 1st, 2nd, 3rd, 4th … for attempt and try labels.
export const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({1:'st',2:'nd',3:'rd'}[n % 10] || 'th')}`;
// Excerpt and highlight-card source line: "Block Text · p. 37".
export const pageLabel = (label, n) => `${label} · p. ${n}`;
// COMM badge, one flat accent colour (flat, not a duotone): Welcome and the Blocks screen head.
export const commBadge = '<span class="comm-badge" role="img" aria-label="USAF Communications and Information badge"></span>';

// The question stem as HTML with its key terms wrapped in <mark>, all text escaped.
export const formatSci = text => escape(text).replace(/\b10\^([+-]?\d+)\b/g, (_, exp) => `10<sup>${exp.replace('-', '−')}</sup>`);

export function highlightedStem(question) {
  let cursor = 0, output = '';
  for (const term of [...question.keywords].sort((a, b) => a.start - b.start)) {
    output += formatSci(question.stem.slice(cursor, term.start));
    output += `<mark>${formatSci(question.stem.slice(term.start, term.end))}</mark>`;
    cursor = term.end;
  }
  return output + formatSci(question.stem.slice(cursor));
}

// counts (optional): {all: 'label', units: {unitId: n}} for the right-hand count column.
// tone (optional): 'bad' colours the counts red (marked-for-review questions on the practice screen).
export function unitChoices(block, selected, name = 'unit', counts = null, tone = '') {
  const cls = `mono${tone ? ' unit-count' : ''}`, attr = tone ? ` data-tone="${escape(tone)}"` : '';
  return `<div class="all-row"><label class="card row">
    <input data-all-units type="checkbox" ${selected.length === block.units.length ? 'checked' : ''}><strong>All ${LABEL.sections}</strong>${counts ? `<span class="${cls}"${attr} data-count="all">${escape(counts.all)}</span>` : ''}</label></div>
    <div class="units">${block.units.map(unit => `<label class="card row"><input type="checkbox" name="${escape(name)}" value="${unit.id}" ${selected.includes(unit.id) ? 'checked' : ''}>
      <span><span class="unit-number">U${unit.id}</span>${escape(unit.title)}</span>${counts ? `<span class="${cls}"${attr} data-count="${unit.id}">${counts.units[unit.id] ?? 0}</span>` : ''}</label>`).join('')}</div>`;
}

// Drawn button icons: unified 24×24 optical grid with clean 1.9px rounded strokes.
const ICON_STROKE = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
export const ICON = {
  back: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19 12H5M11 6l-6 6 6 6" ${ICON_STROKE}/></svg>`,
  next: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6" ${ICON_STROKE}/></svg>`,
  // Up / down: move a step in a Scholar order task (buttons, no drag; WCAG 2.5.7).
  up: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 19V5M6 11l6-6 6 6" ${ICON_STROKE}/></svg>`,
  down: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M6 13l6 6 6-6" ${ICON_STROKE}/></svg>`,
  // Swap: a right arrow over a left arrow, before "Quiz" / "Scholar" on the nav context button.
  swap: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h16m-4-4 4 4-4 4M20 16H4m4-4-4 4 4 4" ${ICON_STROKE}/></svg>`,
  // Play / pause of the Scholar picture loop: Flag-sized button.
  play: `<svg class="flag-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polygon points="6 4 20 12 6 20 6 4" ${ICON_STROKE}/></svg>`,
  pause: `<svg class="flag-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6" y="4" width="4" height="16" rx="1" ${ICON_STROKE}/><rect x="14" y="4" width="4" height="16" rx="1" ${ICON_STROKE}/></svg>`,
  // Rewind / forward of a Scholar picture: two triangles, as on a media player.
  rewind: `<svg class="flag-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polygon points="11 19 2 12 11 5 11 19" ${ICON_STROKE}/><polygon points="22 19 13 12 22 5 22 19" ${ICON_STROKE}/></svg>`,
  forward: `<svg class="flag-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><polygon points="13 19 22 12 13 5 13 19" ${ICON_STROKE}/><polygon points="2 19 11 12 2 5 2 19" ${ICON_STROKE}/></svg>`,
  retry: `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" ${ICON_STROKE}/></svg>`,
  flag: `<svg class="flag-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 21V4" ${ICON_STROKE}/><path class="flag-cloth" d="M5 4.5c2.6-1 5.2 1 7.8 0s4.4-1 6.2 0v9.5c-1.8-1-3.6-1-6.2 0s-5.2-1-7.8 0Z" ${ICON_STROKE}/></svg>`,
  // Bookmark ribbon: hollow when unsaved, solid filled when saved to Manual.
  save: `<svg class="flag-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="flag-cloth" d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21l-5.5-3.8L6.5 21V4.5Z" ${ICON_STROKE}/></svg>`,
};
// Flag: a square icon button beside the Source row. A saved flag fills the cloth.
// card: the card Flag carries data-flag-card, so question-flag updates never touch it.
export const flagButton = ({id = '', question, label = 'Flag question', flagged = false, card = false}) =>
  `<button type="button" class="flag-btn" ${id ? `id="${escape(id)}" ` : ''}data-flag-${card ? 'card' : 'question'}="${escape(question)}" aria-label="${escape(label)}" title="${escape(label)}" aria-pressed="${flagged}">${ICON.flag}</button>`;
// Excerpt body (the question Source drop-down, term pop-ups and glossary entries): the build's blocks, paragraphs
// ({p}) and real lists ({ul: [{t, sub?}]}), or the text as one paragraph. A short first line with no end punctuation
// right above a list is its heading ("Patch Management": bullets show as real lists).
const excerptHeading = (b, next) => next?.ul && b.p.length <= 60 && b.p.split(' ').length <= 8 && !/[.,;!?]$/.test(b.p);
// The HTML of one excerpt: its paragraphs and lists, or its plain text as one paragraph.
export const excerptBody = x => { const blocks = x.blocks || [{p: x.text}];
  return blocks.map((b, i) => b.p !== undefined ? `<p${i === 0 && excerptHeading(b, blocks[1]) ? ' class="excerpt-head"' : ''}>${escape(b.p)}</p>`
    : `<ul>${b.ul.map(it => `<li>${escape(it.t)}${it.sub ? `<ul>${it.sub.map(t => `<li>${escape(t)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>`).join(''); };
// Save: the Flag button's twin at the left of the answer tools row. Pressed = the card is in Manual.
// key: the card key (question ID, or a highlight card ID).
export const saveButton = ({id = '', key, saved = false}) =>
  `<button type="button" class="flag-btn save-btn" ${id ? `id="${escape(id)}" ` : ''}data-save-card="${escape(key)}" aria-label="${saved ? 'Saved as a flash card' : 'Save as a flash card'}" title="Save as a flash card" aria-pressed="${saved}">${ICON.save}</button>`;
// Answer tools row: SAVE · KEY TERMS · SOURCE · FLAG on one row at every width (SAVE sits at the left). Each drop-down is a toggle
// button followed by its panel; the row is a grid, so the toggles and the Flag share line 1 and an open panel takes the
// full row width under them. DOM order (toggle, its panel, next toggle, Flag) is the keyboard and screen-reader order.
// count: the number on the toggle, in blue ("KEY TERMS 6"); unit: the screen-reader word after it ("excerpts", "terms").
export const dropHtml = (kind, label, count, unit, body) =>
  `<div class="drop drop-${escape(kind)}"><button type="button" class="drop-toggle" data-drop="${escape(kind)}" aria-expanded="false"><span class="label">${escape(label)} <span class="drop-count">${count}<span class="sr-only"> ${escape(unit)}</span></span></span></button><div class="drop-panel" hidden>${body}</div></div>`;
// source: the Source cell (drop-down, held or loading line) or ''; flag: the Flag button or ''; terms: the Key terms drop-down or '';
// save: the Save button or ''. DOM order is SAVE, KEY TERMS, SOURCE, FLAG.
export const sourceRow = (source, flag, terms = '', save = '') => source || terms || flag || save
  ? `<div class="source-row${terms ? '' : ' no-terms'}${source ? '' : ' no-source'}${flag ? '' : ' no-flag'}${save ? '' : ' no-save'}">${save}${terms}${source}${flag}</div>` : '';
// A Back button label: the back arrow icon and the escaped text.
export const backLabel = text => `<span class="lbl">${ICON.back}${escape(text)}</span>`;
// A Next button label: the escaped text and the next arrow icon.
export const nextLabel = text => `<span class="lbl">${escape(text)}${ICON.next}</span>`;

/**
 * The answer buttons of a question. Every tile carries its why from the start; a pending why is hidden but keeps its
 * space, so all tiles hold their answered height and a reveal moves nothing. The marker and tile colour show Correct /
 * Incorrect.
 * @param {object} q the question.
 * @param {object} c the current appearance (order, resolved, stage, eliminated, wrongIds, flippedWrong).
 * @param {object} options assisted (Assisted mode), reviewing, and neutralUnpicked (after the reveal, a wrong choice
 * nobody picked keeps its why but is not marked red).
 * @returns {string} the HTML.
 */
export function answersHtml(q,c,{assisted,reviewing=false,neutralUnpicked=false}) {
  const revealed=['correct','revealed'].includes(c.resolved)||assisted&&c.stage>=4;
  return c.order.map((id,i)=>{
    const a=q.answers.find(a=>a.id===id),correct=revealed&&id===q.correctAnswerId;
    const eliminated=assisted&&(c.eliminated.includes(id)||c.stage===5&&id!==q.correctAnswerId);
    const wrong=assisted&&c.flippedWrong.includes(id)&&!correct&&!eliminated;
    const chosenWrong=c.wrongIds.includes(id);
    const incorrect=chosenWrong||(revealed&&!correct&&!neutralUnpicked);
    const marker=correct||incorrect?`<svg class="answer-marker" data-marker="${correct?'correct':'incorrect'}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${correct?'M5.5 12.5l4.2 4.2L18.5 7.5':'M7.5 7.5l9 9M16.5 7.5l-9 9'}"/></svg>`:'ABCDEFGH'[i];
    const label=correct?(c.resolved==='revealed'?'Answer revealed':'Correct'):incorrect?'Incorrect':'';
    return `<button class="item${correct?' correct':''}${incorrect?' wrong':''}${eliminated&&!revealed?' eliminated':''}" data-answer="${escape(id)}" ${reviewing||c.resolved?'aria-disabled="true"':eliminated?'disabled':''}>
      <span class="letter ${correct?'correct-label':incorrect?'incorrect-label':''}" aria-hidden="true">${marker}</span>
      <span class="answer-body">${label?`<span class="sr-only">${label}: </span>`:''}<span class="answer-text"><span>${formatSci(a.text)}</span></span><span class="back${correct||wrong||revealed||c.resolved==='missed'&&chosenWrong?'':' pending'}"><em>${formatSci(a.rationale)}</em></span></span>
    </button>`;
  }).join('');
}

// Gear menu: the toggle opens and closes the panel; close() serves Escape, outside taps and menu actions.
export function toolsMenu({toggle, panel, onChange = () => {}}) {
  let open = false;
  // Open or close the panel, keep aria-expanded in step and tell the caller.
  const set = value => { open = value; panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); onChange(open); };
  toggle.addEventListener('click', () => set(!open));
  set(false);
  return {close: () => set(false), isOpen: () => open};
}

// Screen-reader text for the next Assisted step; empty when no step is pending.
export function assistanceTimer(current, mode) {
  if(!current||current.resolved||mode!=='Assisted')return '';
  const remaining=Math.max(0,(current.stage===0?20000:current.nextStageAt)-current.assistedMs);
  return `Next assistance in ${plural(Math.ceil(remaining/1000),'second')}`;
}

// The note to show when the pool is empty or smaller than the number asked for; an empty string when it is fine.
export function poolShortfall(available, requested) {
  if(!available)return `No questions match the selected ${LABEL.sections}.`;
  return requested!=='all'&&available<requested?`Your selection only has ${plural(available,'question')}.`:'';
}
// The unit line of a question: section number and title for each of its units, joined with a slash.
export function questionUnitLabel(question, blocks) {
  const block=blocks.find(block=>block.id===question.block);
  return question.units.map(id=>`${LABEL.Section} ${id} · ${block?.units.find(unit=>unit.id===id)?.title||`Course ${LABEL.section}`}`).join(' / ');
}

// Review answer card: the quiz .item in its correct or wrong state, with the ✓ / ✕ marker in the letter box.
// Review row numbers: two digits (#01–#09) so every row's number and stem line up.
export const reviewNumber = n => `#${String(n).padStart(2, '0')}`;
// One review answer card: the quiz item in its correct or wrong state, with the marker, the text and an optional why.
export const reviewItem = (tone, label, text, why = '') => `<div class="item ${tone}"><span class="letter" aria-hidden="true">${tone === 'correct' ? '✓' : '✕'}</span><span class="answer-body"><span class="feedback-label">${label}</span><span class="answer-text"><span>${text}</span></span>${why}</span></div>`;
/**
 * The answer review of a session. Only answered questions appear, in pool order; wrong attempts keep their order. The
 * correct answer appears once, with its memory cue and its explanation. Wrong attempts follow in order. A question
 * answered right on the first try is one line that opens to the full item.
 * @param {object} session the session.
 * @param {string[]} [missed] ids of the questions missed in this session.
 * @param {function} [source] gives the Source drop-down HTML of a question.
 * @param {function} [isFlagged] tells whether a question is flagged.
 * @param {object|null} [gloss] optional {text(q, part, answerId, text) -> linked html, terms(q) -> Key terms drop-down}.
 * @param {object} [options] save(q) (the SAVE button for the question's card, or '' where it has none) and isOpen(id) (a compact row was open).
 * @returns {string} the HTML.
 */
export function answerReviewHtml(session, missed = [], source = () => '', isFlagged = () => false, gloss = null, {save = () => '', isOpen = () => false} = {}) {
  /**
   * Text of a part of a question, with glossary links when a glossary is given, else just escaped.
   * @param {object} q the question.
   * @param {string} part the part name (for example 'answer' or 'rationale').
   * @param {string} id the answer id.
   * @param {string} text the text.
   * @returns {string} HTML.
   */
  const T = (q, part, id, text) => gloss ? gloss.text(q, part, id, text) : escape(text);
  return session.questions.filter(q=>session.attempts.some(a=>a.questionId===q.id)).map(q=>{
    const right=q.answers.find(a=>a.id===q.correctAnswerId), wrong=session.attempts.filter(a=>a.questionId===q.id&&!a.correct);
    // The explanation line of an answer, as HTML.
    const why=(text,id=null)=>`<em class="review-explanation">${id?T(q,'rationale',id,text):escape(text)}</em>`;
    const n=session.pool.indexOf(q.id)+1, compact=!wrong.length&&!missed.includes(q.id);
    const body=`${missed.includes(q.id)&&!wrong.length?'<p><span class="tag" data-tone="bad">Missed in this session</span></p>':''}${reviewItem('correct','Correct answer',T(q,'answer',right.id,right.text),(q.reviewCue&&q.reviewCue!==right.rationale?why(q.reviewCue):'')+why(right.rationale,right.id))}${wrong.length?`<div class="answer-attempts">${wrong.map((a,i)=>{const pick=q.answers.find(x=>x.id===a.answerId);return reviewItem('wrong',wrong.length===1?'Your answer':`${ordinal(i+1)} answer`,T(q,'answer',pick.id,pick.text),why(pick.rationale,pick.id));}).join('')}</div>`:''}${sourceRow(source(q),flagButton({question:q.id,label:`Flag question ${n}`,flagged:isFlagged(q.id)}),gloss?gloss.terms(q):'',save(q))}`;
    // First-try correct: one line that opens to the full item; the flag shows when it is open.
    if(compact)return `<details class="review-item review-compact" data-review-item="${escape(q.id)}"${isOpen(q.id)?' open':''}><summary><strong class="review-number">${reviewNumber(n)}</strong><span class="correct-label" aria-hidden="true">✓</span><span class="review-compact-stem">${escape(q.stem)}</span><span class="sr-only">Correct on the first try</span></summary>${body}</details>`;
    // Not first-try correct: the same ✕ as the Exam review rows (✓ rows have a mark, so missed rows have one too).
    // Header: number · mark · stem in three grid columns, 8 px apart, as the compact rows; the stem keeps its own span.
    return `<article class="review-item"><h3 class="review-head"><strong class="review-number">${reviewNumber(n)}</strong><span class="incorrect-label review-mark" aria-hidden="true">✕</span><span class="review-stem"><span class="sr-only">Missed on the first try. </span>${T(q,'stem',null,q.stem)}</span></h3>${body}</article>`;
  }).join('');
}

// A source excerpt names the supporting text, so it appears only once the
// correct answer is known: a correct selection or a reveal. A missed
// appearance (including Hard) keeps the answer hidden until review.
export function sourceVisible(appearance) {
  return ['correct','revealed'].includes(appearance?.resolved);
}

// Count appearances, including automatic reveals; manual wrong taps within one appearance stay one try.
export function tryLabel(session, current) {
  return `${ordinal(1 + (session.history || []).filter(h => h.id === current.id && h.appearance < current.appearance).length)} Try`;
}

// One top row across quiz and card sessions: End Session, a centered status pill,
// and the mode control. Assisted/Unassisted toggles in place; locked modes stay
// visible (disabled) without suggesting the current pool can convert. Hard wears the gold gleam.
export function studyToolbar({mode, modes = [mode], locked = false, endId = 'end', status = '', statusTone = ''}) {
  const other = modes.find(value => value !== mode);
  const control = `<button class="small study-mode" data-tone="${mode === 'Hard' ? 'gold' : 'blue'}" id="study-mode" ${locked || !other ? 'disabled' : `data-mode="${escape(other)}" title="Switch to ${escape(other)}" aria-label="Study mode: ${escape(mode)}. Switch to ${escape(other)}"`}>${escape(mode)}</button>`;
  return `<div class="toolbar study-toolbar study-top"><button class="small study-end" id="${escape(endId)}">End Session</button><span class="tag study-status">${escape(status)}</span><div class="meta">${control}</div></div>`;
}
