// Data files after the first screen: the tagged fetch of the site's own JSON files, lazy per-block question files
// (questions-B<n>.json), the glossary (from which flashcards are derived in memory), the Scholar index and the source
// excerpts (loaded on demand), and the redraw when late content arrives.
// Inputs: the release-files list (app.mjs) and the served JSON files. Outputs: the loaded data in shared state.
// Run: loaded by the browser as part of the app (site/dist/index.html).
// Network: the site's own files only (questions-B<n>.json, glossary.json, scholar.json, source-links.json and the excerpt modules).
// Writes: browser storage through persist() (scholar; card sets through cards-ui.writeWaitingMissed and the bookmark
// move) and the page DOM. Credentials: none.
import { FEATURES } from './settings.mjs';
import { shared } from './app-state.mjs';
import { EXCERPT_SCREENS, main, persist, read, releaseFiles } from './app.mjs';
import { writeWaitingMissed } from './cards-ui.mjs';
import { catalogFromGlossary } from './flashcards.mjs';
import { restoreGlossary } from './glossary.mjs';
import { focusHeading, keepScroll, render, syncScreens } from './nav.mjs';
import { loadScholarGroup } from './scholar-ui.mjs';
import { blockLoaded, restoreScholar, restoreScholarState } from './scholar.mjs';
import { migrateBookmarks } from './session.mjs';
import { mergeBlockQuestions } from './storage.mjs';

// Fetch one of the site's own JSON files by its content tag (so a new build is never mixed with an old one) and parse it.
export async function fetchJson(path){const tag=releaseFiles[path.replace(/^\.?\//,'')],response=await fetch(tag?`${path}?v=${tag}`:path,{cache:tag?'default':'no-store'});if(!response.ok)throw Error(`${path} ${response.status}`);return response.json();}
// True when the block's questions are already merged into shared.bank.
export const blockQuestionsLoaded = block => Boolean(shared.bank?.questions?.some(q => q.block === block));
/**
 * Lazily fetch and merge one block's question file (questions-B<n>.json) into shared.bank.
 * Deduplicates concurrent requests; returns true once loaded, false on fetch/validation failure.
 * @param {number} block the block id.
 * @returns {Promise<boolean>} true when the block's questions are ready in shared.bank.
 */
export function loadBlockQuestions(block) {
  if (!Number.isInteger(block) || !shared.bank?.blocks?.some(b => b.id === block)) return Promise.resolve(false);
  if (blockQuestionsLoaded(block)) return Promise.resolve(true);
  shared.blockLoads ??= new Map();
  if (shared.blockLoads.has(block)) return shared.blockLoads.get(block);
  const run = fetchJson(`./questions-B${block}.json`)
    .then(raw => { mergeBlockQuestions(shared.bank, raw); shared.cardCatalog = null; shared.blockLoads.delete(block); return true; })
    .catch(() => { shared.blockLoads.delete(block); return false; });
  shared.blockLoads.set(block, run);
  return run;
}
// Load the two excerpt modules once (validation and markup); a failure allows a later try.
function loadExcerptKit(){
  if(shared.excerptKit)return Promise.resolve(shared.excerptKit);
  return shared.excerptKitLoad ||= Promise.all([import('./sources.mjs'),import('./reader.mjs')]).then(([logic,view])=>(shared.excerptKit={logic,view})).catch(error=>{shared.excerptKitLoad=null;throw error;});
}
// Load and check the source-link file once, with the excerpt modules; a failure allows a later try.
function loadLinks(){
  return shared.linkLoad ||= Promise.all([loadExcerptKit(),fetchJson('./source-links.json')])
    .then(([kit,raw])=>{shared.linkData=kit.logic.validateLinks(raw);shared.linkLoad=null;return shared.linkData;})
    .catch(error=>{shared.linkLoad=null;throw error;});
}
// Callers decide visibility first; this never runs for an unresolved appearance.
export function sourceExcerpt(q){
  if(!FEATURES.sourceExcerpts)return '';  // switched off: no excerpt, and its modules and file never load
  if(shared.linkData&&shared.excerptKit)return shared.excerptKit.view.excerptHtml(shared.excerptKit.logic.excerptsFor(shared.linkData,q.id));
  if(shared.linkFailed)return '<section class="source-excerpt" aria-label="Source excerpt"><p class="muted">Source excerpt unavailable. Check the connection.</p></section>';
  if(!shared.linkLoad)loadLinks().then(()=>{shared.linkFailed=false;if(EXCERPT_SCREENS.includes(shared.step))keepScroll(render);}).catch(()=>{shared.linkFailed=true;if(EXCERPT_SCREENS.includes(shared.step))keepScroll(render);});
  return '<section class="source-excerpt" aria-label="Source excerpt" aria-busy="true"><p class="muted">Loading source…</p></section>';
}
// Draws the screen again for content that arrived late, where that content shows, and puts focus back on the same control; when focus could not be kept, the next render shows the content instead.
function redrawLate(screens=['units',...EXCERPT_SCREENS]){const at=document.activeElement||document.body,inMain=main.contains(at),find=at.id?`#${CSS.escape(at.id)}`:at.dataset?.study?`[data-study="${at.dataset.study}"]`:at.matches('h1')?'h1':null;if(screens.includes(shared.step)&&(find||!inMain)){keepScroll(render);const to=inMain&&main.querySelector(find);if(find==='h1')focusHeading(to);else if(to)to.focus({preventScroll:true});}else syncScreens();}
// The screens that show cards (SAVE buttons, card counts, card sets): they are drawn again when the card catalog arrives.
const cardScreens=()=>['units','cards-setup','saved-card-sets',...EXCERPT_SCREENS];
// Populate shared.cardData in memory from shared.glossary when cardCatalog is enabled.
function deriveCardsFromGlossary() {
  if (!FEATURES.cardCatalog || !shared.glossary || shared.cardData) return;
  shared.cardData = catalogFromGlossary(shared.glossary);
  shared.cardCatalog = null;
  writeWaitingMissed();
  migrateBookmarks();
  redrawLate(cardScreens());
}
// Load and validate glossary.json once (shared by loadCards and loadExtras); a fetch failure allows a later retry.
function loadGlossary() {
  if (shared.glossary) return Promise.resolve(shared.glossary);
  return shared.glossaryLoad ||= fetchJson('./glossary.json')
    .then(raw => { shared.glossary = restoreGlossary(raw); if (shared.glossary) deriveCardsFromGlossary(); return shared.glossary; })
    .catch(() => { shared.glossaryLoad = null; return null; });
}
// Flash card catalog: derived in memory from glossary.json.
export function loadCards(){
  if(!FEATURES.cardCatalog)return Promise.resolve();
  if(shared.cardData)return Promise.resolve();
  if(shared.glossary){deriveCardsFromGlossary();return Promise.resolve();}
  return shared.cardLoad ||= loadGlossary().then(()=>{shared.cardLoad=null;});
}
/** Glossary (which also supplies the in-memory flash card catalog), Scholar index and active block questions load after
 * the first screen.
 * @returns {Promise<void>} settles when the glossary, Scholar index, active block and saved Scholar place are in
 */
export async function loadExtras(){
  const activeBlock = shared.groupId;
  [, shared.scholar] = await Promise.all([
    loadGlossary(),
    fetchJson('./scholar.json').then(restoreScholar).catch(()=>null),
    Number.isInteger(activeBlock) ? loadBlockQuestions(activeBlock) : Promise.resolve(false),
  ]);
  if(shared.cardData)migrateBookmarks();
  const raw=read('scholar',null),held=Number.isInteger(raw?.block)&&Boolean(shared.scholar?.index[String(raw.block)]);
  if(held)shared.scholarPending=raw;else{shared.scholarState=restoreScholarState(raw,shared.scholar);if(raw!==null&&!shared.scholarState&&shared.scholar)persist('scholar',null);}
  redrawLate(['blocks','units','learn','drill','cards-setup','saved-card-sets',...EXCERPT_SCREENS]);
  if(held&&await loadScholarGroup(raw.block)&&shared.scholarPending===raw){shared.scholarPending=null;shared.scholarState=restoreScholarState(raw,shared.scholar);if(!shared.scholarState)persist('scholar',null);}
  if(shared.scholarState&&!blockLoaded(shared.scholar,shared.scholarState.block))await loadScholarGroup(shared.scholarState.block);syncScreens();  // Resume Scholar
}
