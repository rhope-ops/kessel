// App start-up: reads saved data, sets the shared state (app-state.mjs), binds page-wide controls (header, gear menu,
// keys, scroll), loads questions.json and the save migrations, restores the session and exam, draws the first screen.
// Each screen and concern has its own module (session, nav, setup-ui, study-ui, cards-ui, scholar-ui, glossary-ui,
// exam-ui, flags, data-load).
// Inputs: browser storage and the site's own files. Outputs: the running app. Run: index.html loads it as a module.
// Network: the site's own files only (the question file and the save migrations; the rest through data-load.mjs) and
// the offline worker sw.js. Writes: browser storage through persist() and the page DOM. Credentials: none.
import { withFeatures } from './features.mjs';
import { APP, DEFAULTS, FEATURES } from './settings.mjs';
import { shared } from './app-state.mjs';
import { POOL_KINDS, inspectStats, toPoolKind } from './analytics.mjs';
import { persistCardSets } from './cards-ui.mjs';
import { blockQuestionsLoaded, fetchJson, loadBlockQuestions, loadExtras } from './data-load.mjs';
import { APP_VERSION } from './diagnostics.mjs';
import { transition } from './engine.mjs';
import { examTick, finalizeExam, sendExam, showExamQuestion } from './exam-ui.mjs';
import { examLive, restoreCycles, restoreExam, restoreHistory, settleExam } from './exam.mjs';
import { installStudyKeys } from './faststart.mjs';
import { diagnostics, download, flagCard, flagQuestion, resetLocalData, writeFlags } from './flags.mjs';
import { restoreCardSets } from './flashcards.mjs';
import { closeTermPop, placeTermPop } from './glossary-ui.mjs';
import { markMissed, restoreReview, restoreUnderstanding, sessionMissedIds, understandingRecord } from './learning.mjs';
import { INTENT_MS, MAIN_SCREEN, TOP_REVEAL, confirmDialog, dropKey, returnDialogFocus, intent, keepTopBar, navOnly, navigate, openDrops, phoneBars, render, screenAvailable, setDrop, showDialog, studyTarget, topRow, updateTopRow } from './nav.mjs';
import { toolsMenu } from './presentation.mjs';
import { holdScholarHeights, openScholar, scholarHold } from './scholar-ui.mjs';
import { itemById } from './scholar.mjs';
import * as screens from './screens.mjs';
import { allSections, noteGroup, pauseStudy, resumeStudy, save, saveUnderstanding, send, servedGroup, sessionDone, sessionOpen, updateStats, updateStudy } from './session.mjs';
import { persistence, restoreSession, savedBoolean, validateBank } from './storage.mjs';
import { positionStudyQuestion, updateTrack } from './study-ui.mjs';
// Short for document.querySelector: return the first page element that matches the selector.
export const $ = s => document.querySelector(s);
export const main = $('#main'), dialog = $('#dialog');

try { shared.local = window.localStorage; } catch { shared.local = { getItem(){throw Error();}, setItem(){throw Error();}, removeItem(){throw Error();} }; }
export const store = persistence(shared.local);
// Read one saved value through the storage layer; show the storage notice when the read fails and return the value or fallback.
export function read(key, fallback) { const r = store.read(key, fallback); if (r.error) notice(r.error); return r.value; }
// Tracks whether the current #storage-notice came from a transient write failure and can clear on the next clean save.
let transientNotice = false;
// Show a message in the page's storage notice area; an empty message clears it.
export function notice(message, transient = false) { transientNotice = Boolean(message) && transient; $('#storage-notice').textContent = message || ''; }
// Clear a transient write-error notice after a subsequent clean save.
export function clearTransientNotice() { if (transientNotice) notice(''); }
// Write one saved value. A failed write shows a transient storage notice and returns false; success clears a transient notice.
export function persist(key, value) { const error = store.write(key, value); if (error) notice(error, true); else clearTransientNotice(); return !error; }
shared.theme = window.kesselTheme.choice;
const themeToggle = document.querySelector('#theme-toggle');
export const syncThemeSwitch = () => {
  const dark = document.documentElement.dataset.theme === 'dark';
  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', String(dark));
    themeToggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
  }
  const dlgDark = document.querySelector('#settings-dark');
  if (dlgDark) dlgDark.checked = dark;
};
if (themeToggle) {
  syncThemeSwitch();
  themeToggle.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    shared.theme = next;
    window.kesselTheme.set(next);
    syncThemeSwitch();
    persist('theme', next);
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => setTimeout(syncThemeSwitch));
}
shared.pinQuestion = savedBoolean(read('pinQuestion', true), true);
document.documentElement.dataset.pinQuestion = String(shared.pinQuestion);
// Copy the current header height into the --header-height CSS variable so the page layout can use it.
const updateHeaderHeight=()=>document.documentElement.style.setProperty('--header-height',`${Math.ceil($('header').getBoundingClientRect().height)}px`);
updateHeaderHeight();
if('ResizeObserver' in window)new ResizeObserver(updateHeaderHeight).observe($('header'));
else window.addEventListener('resize',updateHeaderHeight);
const rawProfile = read('profile', {});
shared.profile={ nickname: typeof rawProfile?.nickname === 'string' ? rawProfile.nickname.slice(0,40) : '', visited: rawProfile?.visited === true };
shared.flags=read('flags', {});
if (!shared.flags || typeof shared.flags !== 'object' || Array.isArray(shared.flags) || Object.values(shared.flags).some(f => !f || typeof f.questionId !== 'string' || typeof f.version !== 'string' || !Array.isArray(f.answerIds) || f.answerIds.some(id => typeof id !== 'string') || typeof f.note !== 'string' || !f.assessment)) { shared.flags = {}; notice('Review notes could not be restored.'); }

try { shared.understanding=restoreUnderstanding(read('understanding',{})); } catch { shared.understanding={};notice('Understanding history could not be restored. New decisions will be kept on this device.'); }
// Question pool: Random or Smart in kessel:poolKind; an older save kept Smart Mode as a boolean in kessel:smart.

{ const r=inspectStats(read('stats',null));shared.stats=r.stats;
  if(r.reset)notice('Question stats could not be read and were reset. Other progress is unchanged.');
  else if(r.dropped)notice(`${r.dropped} damaged question stats record${r.dropped===1?' was':'s were'} removed. The other stats are unchanged.`); }
shared.poolKind=toPoolKind(read('poolKind',null),read('smart',false));
// Glossary (glossary.json, loaded after the first screen; the app works without it): screen state and the open term popover.
// glossReturn: 'flash-card' when the entry was opened from a card, so the Glossary offers the way back to that card.
shared.examNavOpen=false;
shared.glossary=null;shared.glossQuery='';shared.glossSection=0;shared.glossEntry=null;shared.termPop=null;shared.glossGroup='unit';shared.glossReturn=null;
shared.targetedPoolSize='all';
// Scholar (the index scholar.json loads after the first screen, a block's file when its Scholar opens; the app works without them). scholarState: the saved place (kessel:scholar).
// scholarReturn: {to:'glossary', entry} or {to:'flash-card'} when an item was opened from there (a way back).
// lastPlace: 'quiz' | 'scholar', the one the user was in last (the nav context button).
shared.scholar=null;shared.scholarState=null;shared.scholarReturn=null;shared.lastPlace=null;
// The term picture's step or chosen part, for the term on screen only (not saved).
// prev: the state before the last picture move, so that one render animates (then null: other re-renders do not replay it).
shared.scholarPic={item:null,index:0,prev:null};
// The picture is open or collapsed for every term until the page closes (not saved).
// Open or closed term-page sections (picture, deeper, analogy, scenario, example, questions), until the page closes.
shared.scholarOpen={};
// Guided-question hints shown (question ids), until the page closes; a hint is help, not a score.
export const scholarHints=new Set();
// Unit review: {block, unit, deck: [{item, q}], k, picks}; in memory only (practice; never saved or scored).
shared.scholarReview=null;export const reviewHints=new Set(),reviewDraft=new Map();
// Order and sort tasks: the arrangement being built, per question id (not saved; a check is saved as a try).
export const scholarDraft=new Map();
// The term whose section state was set: on a term's first visit every section is open, on later visits the reading
// sections start closed so the guided question sits near the top.
shared.scholarOpenFor=null;
shared.scholarPicOpen=null;  // an umbrella opened for a covered entry: its picture section opens even on a return visit
// scholarSay: set by a pick, so that the next render announces the answer line once. scholarQuery: the term list's search text (not saved).
shared.scholarSay=false;shared.scholarQuery='';
// Picture loop: on unless the
// reader paused it with the button (kept for every term until the page closes) or asked for reduced motion. A manual step
// or part pauses only the term on screen (scholarPic.manual). picMs per step (caption length).
shared.scholarPlay=!window.matchMedia('(prefers-reduced-motion: reduce)').matches;shared.picTimer=null;
shared.flashPreview=null;shared.flashSetId=null;shared.flashMessage='';
// Card source on setup, Saved-sets screen state and Dynamic Flash Cards.
shared.pickSetId=null;shared.setsReturn='blocks';shared.pendingCard=null;shared.cardCatalog=null;
// Flash cards are derived in memory from glossary.json (data-load.loadCards); missedWaiting holds missed questions
// until the glossary arrives. blockLoads deduplicates in-flight per-block question fetches.
shared.cardData=null;shared.cardLoad=null;shared.glossaryLoad=null;shared.blockLoads=new Map();shared.missedWaiting=new Map();
// Saved sets block filter: the current block by default; a choice holds while that block stays current.
shared.setsView=null;
shared.dynamicCards=read('dynamicCards', true) !== false;
// Card sets: Missed Questions and Manual (schema 3). Damaged or unknown data is left in storage untouched until the next card change.
shared.cardSetsRead=false;
{ const raw = read('cardSets', null);
  try { shared.cardSets = restoreCardSets(raw ?? undefined); shared.cardSetsRead = true; if (raw && raw.schema !== shared.cardSets.schema) persist('cardSets', shared.cardSets); }
  catch { shared.cardSets = restoreCardSets(); notice('Saved card sets could not be read. Other progress is unchanged.'); } }
shared.missedReview=null;shared.quizScope='all';
// Exam Mode: the live or last submitted exam (kessel:exam), its history (kessel:examHistory) and the form cycle (kessel:examCycle).
// The old question mix (kessel:examMix, kessel:examHard) is no longer read: exams are drawn by form.
// resultsKind: which results the Results tab opens (the latest finished study session or exam).
shared.reviewOpen=new Set();shared.exam=null;shared.examOpen=new Set();shared.examHistory=[];shared.examCycles={schema:1,blocks:{}};shared.examFilter='missed';shared.resultsKind='study';shared.examAnnounced=null;
// Source excerpts: modules and the excerpt asset load only on demand (a resolved question or a review).
shared.excerptKit=null;shared.excerptKitLoad=null;shared.linkData=null;shared.linkLoad=null;shared.linkFailed=false;export const EXCERPT_SCREENS=['study','results','missed-review','exam-results','flash-card'];  // screens that can show a source excerpt or key terms
shared.lastStudy=null;
shared.session=null;shared.step=shared.profile.visited ? 'blocks' : 'welcome';shared.groupId=null;shared.sections=[];shared.poolSize=DEFAULTS.poolSize;shared.filter=DEFAULTS.filter;shared.mode=DEFAULTS.mode;
shared.last=performance.now();shared.modalWasRunning=false;shared.hiddenWasRunning=false;shared.lastSaved=0;shared.crossTabPaused=false;
// Last studied block: saved when a question session, a block's flash cards, an exam or a
// marked review starts. Opening a block's Mode screen or the Glossary does not count. The Blocks list
// opens this block; an unknown block or one without questions falls back to the first block.
shared.lastGroup=null;
// The block whose Previous Attempts the For Review box opened; null shows every block.
shared.attemptsGroup=null;
// An open gear menu pauses the question; closing it resumes.
shared.menuWasRunning=false;
// Update the Settings menu offline-copy status line and Download button state.
function showOfflineStatus(status) {
  const row = $('#offline-status'), btn = $('#offline-fill');
  if (!row || !btn) return;
  if (status?.fullReady) { row.textContent = 'Offline copy: all files ready'; btn.disabled = true; }
  else if (status?.coreReady) { row.textContent = `Offline copy: core ready (${status.stored}/${status.total})`; btn.disabled = false; }
  else if (typeof status?.stored === 'number' && status?.total) { row.textContent = `Offline copy: ${status.stored}/${status.total}`; btn.disabled = false; }
  else { row.textContent = 'Offline copy: not ready'; btn.disabled = false; }
}
// Send a message to the active service worker with a MessageChannel port so replies update #offline-status.
function askOfflineWorker(type) {
  navigator.serviceWorker.ready.then(reg => {
    const worker = navigator.serviceWorker.controller || reg.active;
    if (!worker) { showOfflineStatus(null); return; }
    const ch = new MessageChannel();
    ch.port1.onmessage = e => { if (e.data?.type === 'offline-status') showOfflineStatus(e.data); };
    worker.postMessage({ type }, [ch.port2]);
  }).catch(() => showOfflineStatus(null));
}
// Query the active service worker for offline-cache readiness and update the Settings status row.
function requestOfflineStatus() {
  const row = $('#offline-status'), btn = $('#offline-fill');
  if (!row || !btn) return;
  if (!('serviceWorker' in navigator)) { row.textContent = 'Offline copy: unavailable'; btn.disabled = true; return; }
  askOfflineWorker('offline-status');
}
export const tools = {
  isOpen: () => dialog.open,
  close: () => { if (dialog.open) dialog.close(); },
};

function openDiagnosticsDialog() {
  if (!shared.bank) { notice('Diagnostics needs the study content. Reload the page.'); return; }
  const n = Object.keys(shared.flags).length;
  showDialog('Diagnostics', screens.diagnosticsHtml(shared.flags, shared.bank), () => {
    $('#download-flags').onclick = () => download(JSON.stringify(diagnostics(), null, 2), 'kessel-diagnostics.json');
    $('#copy-flags').onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(diagnostics(), null, 2)); $('#copy-status').textContent = 'Copied.'; } catch { $('#copy-status').textContent = 'Copy is unavailable. Use Download.'; } };
    dialog.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
      const f = shared.flags[b.dataset.edit], q = shared.bank.questions.find(q => q.id === f.questionId);
      if (q && f.version === shared.bank.version) { if (f.target === 'card') flagCard(q, f.card); else flagQuestion(q); }
      else showDialog('Saved diagnostic note', screens.oldNoteHtml(f), () => { $('#clear-old-note').onclick = () => { if (writeFlags(b.dataset.edit, null)) dialog.close(); }; }, { label: f.questionId });
    });
  }, { label: `${n} saved ${n === 1 ? 'note' : 'notes'}` });
}

function openSettingsDialog() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const body = `
    <div class="settings-modal">
      <section class="settings-group" aria-label="Preferences">
        <p class="label">Preferences</p>
        <label class="settings-switch-row" for="settings-dark">
          <span class="settings-switch-label">Theme</span>
          <input type="checkbox" id="settings-dark" role="switch" class="sw-input"${dark ? ' checked' : ''}>
          <span class="track-sw" aria-hidden="true"><span class="knob"><svg class="ico-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg><svg class="ico-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg></span></span>
        </label>
        <label class="settings-switch-row" for="settings-pin-question">
          <span class="settings-switch-label">Pin question while scrolling</span>
          <input type="checkbox" id="settings-pin-question" role="switch" class="sw-input"${shared.pinQuestion ? ' checked' : ''}>
          <span class="track-sw" aria-hidden="true"><span class="knob"></span></span>
        </label>
      </section>
      <section class="settings-group" aria-label="Tools and offline">
        <p class="label">Tools &amp; Offline</p>
        <div class="settings-btn-grid">
          <button type="button" class="small" id="dlg-tutorial">Replay tutorial</button>
          <button type="button" class="small" id="dlg-help">How to use</button>
          <button type="button" class="small" id="dlg-reviews">Diagnostics</button>
          <a id="refresh-app" class="settings-link-btn" href="./refresh.html">Refresh app</a>
        </div>
        <div class="settings-offline-row">
          <p id="offline-status" class="muted settings-offline-text" role="status">Checking offline copy…</p>
          <button type="button" class="small" id="offline-fill">Download all</button>
        </div>
      </section>
      <section class="settings-group settings-danger-zone" aria-label="Local data">
        <p class="muted settings-danger-note">Progress, flags, and SRS history stay on this device.</p>
        <button type="button" id="dlg-reset" class="small danger">Delete local data</button>
      </section>
    </div>`;
  showDialog('Settings', body, () => {
    requestOfflineStatus();
    $('#settings-dark').onchange = e => {
      shared.theme = e.target.checked ? 'dark' : 'light';
      window.kesselTheme.set(shared.theme);
      syncThemeSwitch();
      persist('theme', shared.theme);
    };
    $('#settings-pin-question').onchange = e => {
      shared.pinQuestion = e.target.checked;
      document.documentElement.dataset.pinQuestion = String(shared.pinQuestion);
      persist('pinQuestion', shared.pinQuestion);
    };
    $('#dlg-tutorial').onclick = () => { dialog.close(); shared.tutorialStep = 0; navigate('tutorial'); };
    $('#dlg-help').onclick = () => showDialog('How to use', screens.helpHtml());
    $('#dlg-reviews').onclick = openDiagnosticsDialog;
    $('#offline-fill').onclick = () => { if (!('serviceWorker' in navigator)) return; const row = $('#offline-status'); if (row) row.textContent = 'Offline copy: downloading…'; askOfflineWorker('fill-all'); };
    $('#dlg-reset').onclick = () => confirmDialog('Delete local data', 'Deletes your nickname, sessions, exams and exam history, scores, SRS intervals, settings, saved card sets and review notes on this device. Export notes first: Diagnostics, then Download.', 'Delete', resetLocalData, 'This device');
  }, { headerClose: true });
}

if ($('#settings-btn')) $('#settings-btn').onclick = openSettingsDialog;

// Exam, Drill, and Tutorial keyboard shortcuts.
document.addEventListener('keydown', event => {
  if (dialog.open || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable="true"]')) return;
  if (shared.step === 'tutorial') {
    if (event.key === 'ArrowRight') { event.preventDefault(); $('#tut-next')?.click(); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); $('#tut-prev')?.click(); }
    return;
  }
  if (shared.step === 'drill') {
    if (event.key === ' ' || event.key === 'Enter') {
      const flip = $('#drill-flip');
      if (flip) { event.preventDefault(); flip.click(); }
    } else if (/^[1-4]$/.test(event.key)) {
      const map = ['again', 'hard', 'good', 'easy'];
      const btn = main.querySelector(`[data-srs-rate="${map[Number(event.key) - 1]}"]`);
      if (btn) { event.preventDefault(); btn.click(); }
    }
    return;
  }
  if (shared.step !== 'exam' || !examLive(shared.exam) || (event.repeat && !/^Arrow/.test(event.key))) return;
  let ev = null;
  if (/^[1-9]$/.test(event.key)) { const id = shared.exam.orders[shared.exam.pool[shared.exam.index]][Number(event.key) - 1]; if (!id) return; ev = { type: 'answer', id }; }
  else if (event.key === 'f' || event.key === 'F') ev = { type: 'flag' };
  else if (event.key === 'ArrowLeft') ev = { type: 'previous' };
  else if (event.key === 'ArrowRight') ev = { type: 'next' };
  else return;
  event.preventDefault();
  const index = shared.exam.index; sendExam(ev);
  if (shared.step === 'exam' && shared.exam.index !== index) { $('#exam-stem')?.focus({ preventScroll: true }); showExamQuestion(); }
});
installStudyKeys(() => shared.step === 'study' && sessionOpen() && !shared.session.paused && shared.session.viewIndex == null && !dialog.open, () => main.querySelectorAll('[data-answer]'), { active: () => shared.step === 'study' && sessionOpen() && !shared.session.paused && !dialog.open && !shared.termPop, root: main });
shared.keepEmptySections = false;
export const cardStore = { library: () => shared.cardSets, commit: next => persistCardSets(next), fail: notice };
shared.saveNoteTimer = 0;
dialog.addEventListener('close', () => { returnDialogFocus(); if (shared.modalWasRunning && shared.step === 'study' && !shared.session.ended) send({ type: 'resume' }); shared.modalWasRunning = false; });
$('#home').onclick = e => { e.preventDefault(); tools.close(); if (examLive(shared.exam)) { if (shared.step !== 'exam') navigate('exam'); return; } pauseStudy(); navigate('blocks'); };
$('#context-link')?.addEventListener('click', () => {
  const to = $('#context-link').dataset.context; if (!shared.bank || !to || examLive(shared.exam)) return; tools.close();
  if (to === 'quiz' && sessionOpen()) { resumeStudy(); positionStudyQuestion(); return; }
  if (to === 'scholar' && shared.scholarState) openScholar(null, shared.scholarReturn, shared.scholarState.block, pauseStudy);
});
document.querySelectorAll('[data-screen-link]').forEach(link => link.addEventListener('click', async () => {
  const id = link.dataset.screenLink;
  if (!shared.bank || !screenAvailable(id) || MAIN_SCREEN[id]?.includes(shared.step) || examLive(shared.exam)) return;
  tools.close();
  pauseStudy();
  if (!shared.groupId) shared.groupId = shared.bank.blocks[0].id;
  if ((id === 'units' || id === 'exam-hub') && !blockQuestionsLoaded(shared.groupId)) {
    await loadBlockQuestions(shared.groupId);
  }
  navigate(id);
}));
shared.lastScrollY=0;shared.upRun=0;shared.intentUpAt=0;shared.touchY=null;
window.addEventListener('touchstart', e => { shared.touchY = e.touches[0]?.clientY ?? null; }, {passive:true});
window.addEventListener('touchmove', e => { const y = e.touches[0]?.clientY; if (shared.touchY === null || y === undefined) return; if (Math.abs(y - shared.touchY) >= 2) { intent(y > shared.touchY); shared.touchY = y; } }, {passive:true});
window.addEventListener('wheel', e => { if (e.deltaY) intent(e.deltaY < 0); }, {passive:true});
window.addEventListener('keydown', e => { if (e.target.closest?.('input, textarea, select, button, [contenteditable]')) return;
  if (['ArrowUp','PageUp','Home'].includes(e.key) || e.key === ' ' && e.shiftKey) intent(true); else if (['ArrowDown','PageDown','End',' '].includes(e.key)) intent(false); });
updateTopRow(); window.addEventListener('resize', () => { updateTopRow(); if (!phoneBars()) navOnly(false); });
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  // At the top the first row shows: below its height a hidden first row would leave a gap over the page.
  if (keepTopBar() || y <= topRow()) { navOnly(false); shared.lastScrollY = y; shared.upRun = 0; return; }
  const dy = y - shared.lastScrollY;
  if (Math.abs(dy) < 4) return;
  shared.lastScrollY = y;
  if (dy > 0) { navOnly(true); shared.upRun = 0; return; }
  if (Date.now() - shared.intentUpAt > INTENT_MS) { shared.upRun = 0; return; }
  shared.upRun -= dy;
  if (shared.upRun >= TOP_REVEAL) navOnly(false);
}, {passive:true});
 shared.dropScope='';
document.addEventListener('click', e => {
  const toggle = e.target.closest?.('[data-drop]'); if (!toggle || !main.contains(toggle)) return;
  const open = toggle.getAttribute('aria-expanded') !== 'true', key = dropKey(toggle);
  setDrop(toggle, open); if (open) openDrops.add(key); else openDrops.delete(key);
});
// Set by a flip click so the next card render starts edge-on and turns into view.
shared.flipIn=false;
shared.scholarPending=null;  // a saved place whose block file is not here yet (still loading, or it failed at an offline start)
// Counts the Scholar opens (scholar-ui.openScholar): a newer open, or a move to another screen while a block file loads,
// cancels the older open, so there is no late jump into Scholar.
shared.scholarOpenSeq=0;
// An open term popover pauses the question like the gear menu; Tab out of it closes it.
shared.termWasRunning=false;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&shared.termPop){e.preventDefault();closeTermPop();}});
// Term links in running text are spans with role="button": Enter and Space act like a click.
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('span.term-link')){e.preventDefault();e.target.click();}});
document.addEventListener('pointerdown',e=>{if(shared.termPop&&!shared.termPop.el.contains(e.target)&&!e.target.closest('.term-link'))closeTermPop();});
// Each data URL carries this build's content hash (index.html, #release-files), so code and data always match and
// sw.js can keep a checked offline copy. Without the list (a host that serves the files as they are) the plain path is used.
export const releaseFiles=(()=>{try{return JSON.parse(document.getElementById('release-files').textContent);}catch{return {};}})();
// Browser storage keys whose cross-tab updates must pause this tab so two open tabs do not overwrite progress.
const CROSS_TAB_KEYS=new Set(['session','exam','stats'].map(k=>APP.storagePrefix+k));
window.addEventListener('storage',event=>{
  if(event.key!==null&&!CROSS_TAB_KEYS.has(event.key))return;
  shared.crossTabPaused=true;
  if(shared.session&&!shared.session.paused)shared.session=transition(shared.session,{type:'pause'});
  notice('Progress was updated in another tab. Reload this tab before continuing.');
});
setInterval(()=>{
  if(!shared.crossTabPaused)examTick();
  const now=performance.now(),ms=now-shared.last;shared.last=now;
  if (!shared.session || shared.step!=='study' || shared.session.paused || document.hidden || dialog.open) return;
  const before=shared.session.current,signature=JSON.stringify([before?.appearance,before?.stage,before?.resolved]);
  updateStudy(transition(shared.session,{type:'tick',ms}));
  const after=shared.session.current,next=JSON.stringify([after?.appearance,after?.stage,after?.resolved]);
  if (signature!==next) {save();render(); if(before?.appearance!==after?.appearance){closeTermPop();$('#stem')?.focus({preventScroll:true});} else placeTermPop();}
  else updateTrack();
  if(now-shared.lastSaved>=1000){save();shared.lastSaved=now;}
},200);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){shared.hiddenWasRunning=shared.step==='study'&&shared.session&&!shared.session.paused;if(shared.hiddenWasRunning)send({type:'pause'},false);}
  else{shared.last=performance.now();if(shared.hiddenWasRunning&&shared.step==='study'&&!dialog.open)send({type:'resume'});shared.hiddenWasRunning=false;if(!shared.crossTabPaused)examTick();}
});
window.addEventListener('pagehide',()=>{if(!shared.crossTabPaused&&shared.session){shared.session=transition(shared.session,{type:'pause'});save();}});
window.addEventListener('online',()=>{shared.linkFailed=false;if(shared.bank&&(!shared.glossary||!shared.scholar))loadExtras().catch(()=>{});});
try {
  try { const fresh=!navigator.serviceWorker.controller,tell=message=>navigator.serviceWorker.ready.then(r=>r.active?.postMessage(message)).catch(()=>{});
    const activate=worker=>{const go=()=>worker.state==='installed'&&(worker.postMessage({type:'activate'}),true);if(worker&&!go())worker.addEventListener('statechange',go);};navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>{activate(r.waiting||r.installing);if(fresh)tell({type:'stage',files:releaseFiles,build:Number(document.querySelector('meta[name="kessel-build"]')?.content)||0});}).catch(()=>{});
    navigator.serviceWorker?.addEventListener?.('message',e=>{if(e.data?.type==='offline-status')showOfflineStatus(e.data);});
    window.addEventListener('online',()=>tell({type:'fill'}));document.addEventListener('visibilitychange',()=>{if(!document.hidden)tell({type:'fill'});}); } catch {}
  requestOfflineStatus();
  shared.bank=validateBank(withFeatures(await fetchJson('./questions.json')));
  shared.bank.blocks=shared.bank.blocks.filter(b=>(b.questionCount??0)>0||shared.bank.questions.some(q=>q.block===b.id));
  shared.lastGroup=servedGroup(read('lastBlock',null))?read('lastBlock',null):null;
  shared.groupId=shared.lastGroup??shared.bank.blocks[0].id; shared.sections=allSections();
  const saved=read('session'), scholarSaved=saved?.mode==='Scholar', savedExam=read('exam'), savedReview=read('missedReview');
  const idBlock=id=>Number(String(id||'').match(/^B(\d+)-/)?.[1]||0);
  const needed=new Set([!scholarSaved&&saved?.pool?.[0]?idBlock(saved.pool[0]):0, savedExam?.block||0, savedReview?.ids?.[0]?idBlock(savedReview.ids[0]):0].filter(Boolean));
  if(needed.size)await Promise.all([...needed].map(loadBlockQuestions));
  shared.session=scholarSaved?null:restoreSession(saved,shared.bank);
  if(shared.lastGroup===null&&shared.session)noteGroup(shared.session.questions[0]?.block);
  if(scholarSaved){persist('session',null);notice('Your session from an older Scholar mode was closed; its answers stay in your stats.');}
  if(shared.session&&!POOL_KINDS.includes(shared.session.poolKind))delete shared.session.poolKind;
  shared.missedReview=restoreReview(savedReview,shared.bank);
  if(shared.session){updateStats();save();const missing=sessionMissedIds(shared.session).filter(id=>!understandingRecord(shared.understanding,shared.session.version,id));if(missing.length){shared.understanding=markMissed(shared.understanding,shared.session.version,missing,new Date().toISOString());saveUnderstanding();}}
  if(saved&&!shared.session&&!scholarSaved)notice('The saved session is incompatible or damaged. Start a new session; review notes are kept.');
  shared.examHistory=restoreHistory(read('examHistory',[]));
  { const raw=read('examCycle',null);shared.examCycles=restoreCycles(raw,shared.examHistory,shared.bank);if(JSON.stringify(raw)!==JSON.stringify(shared.examCycles))persist('examCycle',shared.examCycles); }
  shared.exam=restoreExam(savedExam,shared.bank);if(savedExam&&!shared.exam){persist('exam',null);notice('The saved exam does not match this question set and was closed.');}
  if(shared.exam){
    const wasLive=examLive(shared.exam);shared.exam=settleExam(shared.exam,Date.now());
    if(shared.exam.submitted){finalizeExam();shared.resultsKind=sessionDone()&&!wasLive?'study':'exam';if(wasLive){shared.step='exam-results';shared.examFilter='missed';shared.groupId=shared.exam.block;shared.sections=allSections();}}
    else{shared.step='exam';shared.groupId=shared.exam.block;shared.sections=allSections();}
  }
  const pubDate = $('#app-version')?.textContent?.split('·')?.[2]?.trim() || '15 Dec 2026';
  $('#app-version').textContent = `${APP.name} · v${APP_VERSION} · ${pubDate}`;
  render();loadExtras().catch(()=>{});  // optional data never stops the app
} catch (error) {
  // Offline is the likely cause only when the browser reports it; Diagnostics needs a bank.
  const offline=navigator.onLine===false;
  main.innerHTML=`<h1>Study content could not be opened.</h1><p>${offline?'You are offline. Connect to the Internet, then reload.':'Reload the page. If this message stays, your saved progress is still on this device.'}</p><div class="actions"><button class="primary" id="reload-app">Reload</button><a class="link-button" href="./refresh.html">Refresh app files</a></div>`;
  $('#reload-app').onclick=()=>location.reload();
  document.querySelectorAll('[data-screen-link]').forEach(b=>b.setAttribute('aria-disabled','true'));
}

if('ResizeObserver' in window)new ResizeObserver(()=>{if(shared.step==='scholar'&&shared.scholarState?.item){const it=itemById(shared.scholar,shared.scholarState.item);holdScholarHeights(it,it?.questions[shared.scholarState.q]);}}).observe(main);
document.fonts?.ready.then(()=>{scholarHold.clear();if(shared.step==='scholar'&&shared.scholarState?.item){const it=itemById(shared.scholar,shared.scholarState.item);holdScholarHeights(it,it?.questions[shared.scholarState.q]);}});
