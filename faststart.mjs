// Fast start: a first-time player picks only the block and gets a short first session; in a
// question, the keys 1 to 4 answer. Inputs: the blocks of the question file and the callbacks the app passes in.
// Outputs: the "Which block are you in?" screen and one key listener. Loaded by app.mjs.
// Network: none
// Writes: none (the app's callbacks save the session)
// Credentials: none
import { LABEL } from './settings.mjs';
import { escape, commBadge } from './presentation.mjs';

// Questions in the first session: short enough for about five minutes.
export const FIRST_SESSION_SIZE = 10;
// The first session's help level and question order: timed help, unseen questions first.
export const FIRST_SESSION_MODE = 'Assisted', FIRST_SESSION_ORDER = 'smart';
// A block button takes no tap for this long after the screen opens, so the second tap of a double tap on Start does
// not start a session by accident (a double tap is two taps within about 500 ms).
export const DOUBLE_TAP_MS = 600;

// True only for the first Start on this device (visited: Start was pressed here before) by a player with no history:
// nothing answered, no open session, no exam taken, no block chosen.
export const firstRun = ({visited, answered, session, exams, lastBlock}) => !visited && !answered && !session && !exams && lastBlock == null;

// The screen, built from the parts of the Blocks screen so the two look alike: the same head (greeting, heading,
// badge), what a block does, one block card per block as a button (accent bar, "Block N", title, an arrow at the
// right), then the way to the full setup and the help panel.
export const firstBlockHtml = (blocks, nickname = '') => `<div class="page-head hub-head"><p class="label">${escape(nickname ? `Welcome, ${nickname}` : 'RF Transmission Operations')}</p><h1>Which ${LABEL.group} are you in?</h1></div>
  <p class="lede first-lede">Pick your ${LABEL.group} to start ${FIRST_SESSION_SIZE} practice questions.</p>
  <div class="first-blocks">${blocks.map(b => `<button type="button" class="panel block-card first-block" data-tone="blue" data-first-block="${b.id}"><span class="step-head"><span class="num">${LABEL.Group} ${b.id}</span><span class="first-title">${escape(b.title)}</span></span></button>`).join('')}</div>
  <p class="first-links"><button type="button" class="link-button" id="first-setup">Set up my own session</button><button type="button" class="link-button" id="first-help">How to use</button></p>`;

/**
 * Draws the screen and binds its controls. A block button ignores taps in the first DOUBLE_TAP_MS; such a tap puts
 * focus back on the heading, where the app put it, so a screen reader stays at the question.
 * @param {HTMLElement} main The app's main element.
 * @param {{blocks:Array<{id:number,title:string}>, nickname:string, start:(block:number)=>void, setup:()=>void, help:()=>void}} app The served blocks, the player's nickname and what each control does.
 * @returns {void}
 */
export function renderFirstBlock(main, {blocks, nickname, start, setup, help}) {
  main.innerHTML = firstBlockHtml(blocks, nickname);
  const shown = performance.now();
  main.querySelectorAll('[data-first-block]').forEach(b => b.onclick = () => { if (performance.now() - shown >= DOUBLE_TAP_MS) start(Number(b.dataset.firstBlock)); else main.querySelector('h1').focus({preventScroll: true}); });
  main.querySelector('#first-setup').onclick = setup;
  main.querySelector('#first-help').onclick = help;
}

// The answer tile a key picks: "1" to "4" pick the tile at that place on screen; any other key, or a place with no
// tile or a tile that is off (disabled: removed by the timed help; aria-disabled: the question is answered or an
// earlier one is on screen), picks nothing.
export function answerKeyTile(key, tiles) {
  const tile = /^[1-4]$/.test(key) ? tiles[Number(key) - 1] : null;
  return tile && tile.getAttribute('aria-disabled') !== 'true' && !tile.disabled ? tile : null;
}

// Silent study shortcut selectors: H (hint), S (source), F (flag), Left/Right (previous/next), Enter (next).
const STUDY_SHORTCUTS = Object.assign(Object.create(null), { h: '#hint', s: '[data-drop="source"]', f: '#flag-question', ArrowLeft: '#previous', ArrowRight: '#next', Enter: '#next' });
// Resolve a silent study shortcut key to its enabled target control inside root, or null.
export function studyShortcutTarget(key, root) {
  const selector = STUDY_SHORTCUTS[key] || STUDY_SHORTCUTS[key.toLowerCase()];
  const el = selector ? root?.querySelector?.(selector) : null;
  return el && !el.disabled && el.getAttribute?.('aria-disabled') !== 'true' ? el : null;
}

/**
 * Study keys: 1 to 4 press the answer tile at that place, and silent study shortcuts (H, S, F, ArrowLeft, ArrowRight,
 * Enter) press the matching enabled study control when studyNav is active, through each control's own click.
 * Enter triggers the visible Next/Continue action only when focus is not on an interactive control.
 * Never while typing, with a modifier key or on repeat.
 * @param {()=>boolean} live True while a question is on screen and takes answers (no dialog, menu or pause).
 * @param {()=>ArrayLike<HTMLElement>} tiles The answer tiles on screen, in order.
 * @param {{active:()=>boolean, root:Element}|null} [studyNav] Optional silent shortcut scope when the study screen is active.
 * @returns {void}
 */
export function installStudyKeys(live, tiles, studyNav = null) {
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.target?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable="true"]')) return;
    if (live()) {
      const tile = answerKeyTile(event.key, tiles());
      if (tile) { event.preventDefault(); tile.focus({preventScroll: true}); tile.click(); return; }
    }
    if (!studyNav?.active?.() || (event.shiftKey && /^(?:Arrow|Enter)/.test(event.key))) return;
    if (event.key === 'Enter' && event.target?.closest?.('button,a[href],[role="button"],summary')) return;
    const target = studyShortcutTarget(event.key, studyNav.root);
    if (target) { event.preventDefault(); target.focus({preventScroll: true}); target.click(); }
  });
}
