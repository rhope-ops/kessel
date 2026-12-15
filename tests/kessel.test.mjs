import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverBlocks, loadSiteConfig } from '../scripts/build.mjs';
import { APP, FEATURES } from '../settings.mjs';
import { pictureProblem } from '../pictures.mjs';
import { TUTORIAL_CARDS, tutorialHtml } from '../tutorial.mjs';
import { drillScreenHtml } from '../drill-ui.mjs';
import { collectFlaggedItems, flaggedScreenHtml } from '../screens-flags.mjs';
import { missedListScreenHtml } from '../screens-review.mjs';
import { studyHubHtml, learnHubHtml, examHubHtml, questionsSetupHtml } from '../screens-setup.mjs';
import { welcomeHtml } from '../screens.mjs';
import { persistence, reviewFlag, cardFlag } from '../storage.mjs';
import { previewIntervals, rateCard, resetSrs, getCardState } from '../srs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('site config targets kesseler.pages.dev with valid beaconToken shape', () => {
  const cfg = loadSiteConfig(path.join(ROOT, 'config/site.json'));
  assert.equal(cfg.siteHost, 'kesseler.pages.dev');
  assert.equal(cfg.siteRepo, 'rhope-ops/kessel');
  assert.match(cfg.beaconToken, /^([0-9a-f]{32})?$/);
});

test('APP settings use Kesseler branding and kessel: storage prefix', () => {
  assert.equal(APP.name, 'Kesseler');
  assert.equal(APP.storagePrefix, 'kessel:');
  assert.equal(FEATURES.hard, true);
  assert.equal(FEATURES.examForms, true);
  assert.equal(FEATURES.cardCatalog, true);
});

test('dynamic block discovery finds Block 1', () => {
  const blocks = discoverBlocks(path.join(ROOT, 'content'));
  assert.ok(blocks.includes(1), 'Block 1 should be discovered');
});

test('index.html has 4-pillar nav, gear-only Settings button, footer publish date, PWA links, and zero ICF branding', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<title>Kesseler<\/title>/);
  assert.match(html, /data-screen-link="blocks"[^>]*>Home</);
  assert.match(html, /data-screen-link="units"[^>]*>Practice</);
  assert.match(html, /data-screen-link="learn"[^>]*>Learn</);
  assert.match(html, /data-screen-link="exam-hub"[^>]*>Exam</);
  assert.doesNotMatch(html, /id="theme-toggle"/);
  assert.match(html, /id="settings-btn"/);
  assert.match(html, /Kesseler · v\d+\.\d+\.\d+ · \d{1,2} [A-Z][a-z]{2} \d{4}/);
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /usaf-comm-badge\.webp/);
  assert.doesNotMatch(html, /ICF Companion|icf-companion|icf-build/i);
});

test('Sofos UI screens render cleanly (Welcome, Practice, Learn, Exam, Quiz Setup, SRS Drill, Flagged, Missed, Tutorial with Skip)', () => {
  const block = { id: 1, title: 'Career Field Fundamentals', units: [{ id: 1, title: 'Career Field' }] };
  assert.match(welcomeHtml({ nickname: '', open: false }), /<h1>Kesseler<\/h1>/);
  assert.match(welcomeHtml({ nickname: '', open: false }), /class="comm-badge"/);
  assert.match(studyHubHtml({ block, missedCount: 2, flaggedCount: 1 }), /SRS Drill/);
  assert.match(learnHubHtml({ block, scholar: true, glossaryCount: 50 }), /Open Scholar/);
  assert.match(examHubHtml({ block, examSetup: '<div>Exam</div>', hasExamResults: true }), /Last exam results/);
  assert.doesNotMatch(questionsSetupHtml({ block, mode: 'Assisted', units: [1], counts: { all: '10', units: { 1: 10 } }, pool: { kind: 'random', size: 30, n: 10 }, dynamic: false }), /assisted-timer-toggle/);
  assert.match(drillScreenHtml({ block, queue: [], index: 0, flipped: false, summary: { total: 5, mastered: 5, learning: 0, unseen: 0, due: 0 }, srsMap: {} }), /All caught up/);
  assert.match(flaggedScreenHtml({ items: [], block }), /No flagged items yet/);
  assert.match(missedListScreenHtml({ bank: { questions: [] }, block, missedIds: [] }), /No missed questions right now/);
  assert.equal(TUTORIAL_CARDS.length, 5);
  assert.match(tutorialHtml(0), /Welcome to Kessel/);
  assert.match(tutorialHtml(0), /id="tut-skip"/);
});

test('collectFlaggedItems resolves reviewFlag and cardFlag records and renders Quiz N flagged button (BLOCKER #2 regression)', () => {
  const q1 = { id: 'B1-U1-Q001', block: 1, units: [1], stem: 'What does AFSC stand for?', studyMode: undefined };
  const q2 = { id: 'B2-U1-Q001', block: 2, units: [1], stem: 'Block 2 question', studyMode: undefined };
  const bank = { version: 'v1', questions: [q1, q2] };
  const flags = {
    'v1/B1-U1-Q001': reviewFlag({ version: 'v1', question: q1, questionFlag: true, note: 'Check table' }),
    'v1/B2-U1-Q001': reviewFlag({ version: 'v1', question: q2, questionFlag: true, note: 'Other block' }),
    'v1/B1-U1-Q001/card': cardFlag({ version: 'v1', question: q1, cardFlag: true, note: 'Card note', card: { side: 'term', text: 'AFSC' } }),
  };
  const b1Items = collectFlaggedItems(flags, bank, 1);
  assert.equal(b1Items.length, 2, 'Should filter to Block 1 items only');
  const qItem = b1Items.find(x => x.kind === 'question');
  assert.ok(qItem?.question, 'Flagged question must resolve against bank');
  assert.equal(qItem.question.stem, 'What does AFSC stand for?');
  const html = flaggedScreenHtml({ items: b1Items, block: { id: 1 } });
  assert.match(html, /Quiz 1 flagged question/);
  assert.match(html, /What does AFSC stand for\?/);
  assert.doesNotMatch(html, /Archived item/);
});

test('persistence.clear() removes srs and tutorialDone keys (BLOCKER #1 regression)', () => {
  const mem = new Map();
  const fakeStorage = {
    getItem: k => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  };
  const store = persistence(fakeStorage);
  fakeStorage.setItem('kessel:srs', JSON.stringify({ 'term:afsc': { reps: 2 } }));
  fakeStorage.setItem('kessel:tutorialDone', 'true');
  store.write('profile', { nickname: 'Test', visited: true });
  assert.equal(store.clear(), null);
  assert.equal(fakeStorage.getItem('kessel:srs'), null);
  assert.equal(fakeStorage.getItem('kessel:tutorialDone'), null);
  assert.equal(fakeStorage.getItem('kessel:profile'), null);
});

test('Settings theme toggle knob CSS shows sun in light mode and moon in dark mode (ICF parity)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  assert.match(css, /\.track-sw\s+\.ico-sun\{display:block\}/);
  assert.match(css, /\.track-sw\s+\.ico-moon\{display:none\}/);
  assert.match(css, /\.sw-input:checked\+\.track-sw[\s\S]*?\.ico-moon\{display:block\}/);
});

test('SRS engine schedules intervals cleanly', () => {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: k => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  };
  resetSrs();
  const iv = previewIntervals('term:test');
  assert.equal(iv.again, '10m');
  assert.equal(iv.good, '1d');
  rateCard('term:test', 'good', 1_000_000);
  const st = getCardState('term:test');
  assert.equal(st.reps, 1);
  assert.equal(st.intervalDays, 1);
  resetSrs();
});

test('built Block 1 bank, excerpts, glossary, Scholar, and psychometrics pass invariants', async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8'));
  assert.ok(catalog.blocks.length >= 1);
  const b1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions-B1.json'), 'utf8'));
  assert.ok(b1.questions.length >= 240, `Expected >=240 active B1 questions, got ${b1.questions.length}`);
  assert.equal(b1.examForms.forms.A.length, 30);
  assert.equal(b1.examForms.forms.B.length, 30);
  // Verify zero severe length-ratio giveaways (>= 1.8x) and zero self-referential stems
  for (const q of b1.questions) {
    assert.doesNotMatch(q.stem, /Table\s+\d|Unit\s+\d/i, `Self-referential stem in ${q.id}`);
    const c = q.answers.find(a => a.id === q.correctAnswerId).text;
    const dists = q.answers.filter(a => a.id !== q.correctAnswerId).map(a => a.text);
    const avgD = dists.reduce((s, t) => s + t.length, 0) / dists.length;
    assert.ok(c.length / Math.max(1, avgD) < 1.8, `Length ratio >= 1.8x in ${q.id}`);
  }
  const s1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B1.json'), 'utf8'));
  const sIdx = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar.json'), 'utf8'));
  const { restoreScholar, addScholarBlock } = await import('../scholar-data.mjs');
  const restored = restoreScholar(sIdx);
  assert.ok(restored, 'scholar.json must pass restoreScholar()');
  const merged = addScholarBlock(restored, s1);
  assert.ok(merged, 'scholar-B1.json must pass addScholarBlock()');
  assert.equal(Object.keys(merged.blocks['1']).length, 6, 'All 6 Block 1 units must load in Scholar');
  const items = Object.values(s1.units).flat();
  assert.ok(items.length >= 30, `Expected >=30 Scholar items, got ${items.length}`);
  for (const item of items) {
    assert.equal(pictureProblem(item.picture), null, `Invalid picture for ${item.entry}`);
  }
});

test('Scholar RF and electronics SVG icons render cleanly and Blocks 1–2 use zero mismatched IT icons', async () => {
  const { ICONS, pictureSvg } = await import('../pictures-svg.mjs');
  const rfIcons = [
    'antenna', 'radio', 'battery', 'resistor', 'capacitor', 'inductor', 'fuse', 'breaker', 'wave', 'meter', 'scope', 'atom', 'bolt', 'generator', 'calc',
    'diode', 'transistor', 'amplifier', 'transformer', 'relay', 'crystal', 'gate', 'lamp', 'ground'
  ];
  for (const t of rfIcons) {
    assert.ok(ICONS.includes(t), `Missing icon ${t} in ICONS`);
    const pic = { kind: 'steps', alt: t, scene: { nodes: [{ id: 'n1', type: t, x: 100, y: 100, label: t }], links: [] }, steps: [{ caption: t, light: ['n1'] }] };
    const svg = pictureSvg(pic, 0, { title: t });
    assert.match(svg, /class="pic-shape"/, `Icon ${t} must draw a .pic-shape element`);
  }
  const s1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B1.json'), 'utf8'));
  const s2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B2.json'), 'utf8'));
  const items = [...Object.values(s1.units).flat(), ...Object.values(s2.units).flat()];
  const legacyIt = new Set(['pc', 'router', 'server', 'switch', 'cloud']);
  for (const item of items) {
    for (const n of item.picture.scene.nodes) {
      assert.ok(!legacyIt.has(n.type), `Scholar item ${item.entry} node ${n.id} still uses legacy IT icon "${n.type}"`);
    }
  }
});

test('built Block 2 bank, excerpts, glossary, Scholar, and psychometrics pass invariants', async () => {
  const blocks = discoverBlocks(path.join(ROOT, 'content'));
  assert.ok(blocks.includes(2), 'Block 2 should be discovered');
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8'));
  assert.ok(catalog.blocks.some(b => b.id === 2 && b.title === 'Specialized Circuits'), 'Catalog must include Block 2');
  const b2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions-B2.json'), 'utf8'));
  assert.ok(b2.questions.length >= 240, `Expected >=240 active B2 questions, got ${b2.questions.length}`);
  assert.equal(b2.examForms.forms.A.length, 30);
  assert.equal(b2.examForms.forms.B.length, 30);
  for (const q of b2.questions) {
    assert.doesNotMatch(q.stem, /Table\s+\d|Unit\s+\d|Figure\s+\d/i, `Self-referential stem in ${q.id}`);
    const c = q.answers.find(a => a.id === q.correctAnswerId).text;
    const dists = q.answers.filter(a => a.id !== q.correctAnswerId).map(a => a.text);
    const avgD = dists.reduce((s, t) => s + t.length, 0) / dists.length;
    assert.ok(c.length / Math.max(1, avgD) < 1.8, `Length ratio >= 1.8x in ${q.id}`);
  }
  const s2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B2.json'), 'utf8'));
  const sIdx = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar.json'), 'utf8'));
  const { restoreScholar, addScholarBlock } = await import('../scholar-data.mjs');
  const restored = restoreScholar(sIdx);
  assert.ok(restored, 'scholar.json must pass restoreScholar()');
  const merged = addScholarBlock(restored, s2);
  assert.ok(merged, 'scholar-B2.json must pass addScholarBlock()');
  assert.equal(Object.keys(merged.blocks['2']).length, 5, 'All 5 Block 2 units must load in Scholar');
  const items = Object.values(s2.units).flat();
  assert.ok(items.length >= 35, `Expected >=35 Block 2 Scholar items, got ${items.length}`);
  for (const item of items) {
    assert.equal(pictureProblem(item.picture), null, `Invalid picture for ${item.entry}`);
  }
});

test('multi-block UI renders Block 1 and Block 2 cards and hub block switcher', async () => {
  const { blocksHtml } = await import('../screens.mjs');
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8'));
  const html = blocksHtml({ bank: { ...catalog, questions: [] }, nickname: '', open: false, understanding: {}, missedReview: null, stats: { questions: {} }, current: 2 });
  assert.match(html, /Block 1/);
  assert.match(html, /Career Field Fundamentals/);
  assert.match(html, /Block 2/);
  assert.match(html, /Specialized Circuits/);
  const b2 = catalog.blocks.find(b => b.id === 2);
  for (const hub of [
    studyHubHtml({ block: b2, blocks: catalog.blocks }),
    learnHubHtml({ block: b2, blocks: catalog.blocks, scholar: true, glossaryCount: 84 }),
    examHubHtml({ block: b2, blocks: catalog.blocks, examSetup: '<div>Exam</div>' }),
  ]) {
    assert.match(hub, /data-switch-block="1"/, 'Hub switcher must include Block 1');
    assert.match(hub, /data-switch-block="2" checked/, 'Hub switcher must mark active Block 2 checked');
  }
});

test('strict Block 1 and Block 2 scoping prevents cross-block leakage across questions, exams, flags, missed, drill, glossary, and Scholar', async () => {
  const { eligible, questionsForMode } = await import('../engine.mjs');
  const { startExam } = await import('../exam.mjs');
  const { buildDrillQueue } = await import('../drill-ui.mjs');
  const { restoreGlossary, findLinks, popover } = await import('../glossary.mjs');
  const { restoreScholar, addScholarBlock } = await import('../scholar-data.mjs');
  const { itemForEntry } = await import('../scholar.mjs');

  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8'));
  const b1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions-B1.json'), 'utf8'));
  const b2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions-B2.json'), 'utf8'));
  const allQs = [...b1.questions, ...b2.questions];

  // 1. Practice/Hard question pools never mix blocks
  const b1Std = eligible(questionsForMode(allQs, 'Unassisted'), [1, 2, 3, 4, 5, 6], 'Slides and Text', 1);
  const b2Std = eligible(questionsForMode(allQs, 'Unassisted'), [1, 2, 3, 4, 5], 'Slides and Text', 2);
  const b1Hard = eligible(questionsForMode(allQs, 'Hard'), [1, 2, 3, 4, 5, 6], 'Slides and Text', 1);
  const b2Hard = eligible(questionsForMode(allQs, 'Hard'), [1, 2, 3, 4, 5], 'Slides and Text', 2);
  assert.ok(b1Std.length > 0 && b1Std.every(q => q.block === 1));
  assert.ok(b2Std.length > 0 && b2Std.every(q => q.block === 2));
  assert.ok(b1Hard.length > 0 && b1Hard.every(q => q.block === 1));
  assert.ok(b2Hard.length > 0 && b2Hard.every(q => q.block === 2));

  // 2. Exam Forms A & B strictly scoped to their block
  for (const [blk, data] of [[1, b1], [2, b2]]) {
    for (const form of ['A', 'B']) {
      const ex = startExam(allQs, { version: catalog.version, block: blk, form, formIds: data.examForms.forms[form], now: 1_000_000, id: `ex-${blk}-${form}` });
      assert.equal(ex.pool.length, 30);
      assert.ok(ex.pool.every(qid => allQs.find(q => q.id === qid)?.block === blk), `Exam B${blk} Form ${form} leaked another block`);
    }
  }

  // 3. Flagged items exclude unloaded other-block flags (regression for lazy per-block loading)
  const flags = {
    'v1/B1-U1-Q001': reviewFlag({ version: 'v1', question: b1.questions[0], questionFlag: true, note: 'B1 note' }),
    'v1/B2-U1-Q001': reviewFlag({ version: 'v1', question: b2.questions[0], questionFlag: true, note: 'B2 note' }),
  };
  const b1OnlyBank = { version: 'v1', questions: b1.questions };
  const b2OnlyBank = { version: 'v1', questions: b2.questions };
  const b1Flags = collectFlaggedItems(flags, b1OnlyBank, 1);
  const b2Flags = collectFlaggedItems(flags, b2OnlyBank, 2);
  assert.equal(b1Flags.length, 1, 'Block 1 flags must exclude unloaded Block 2 flags');
  assert.equal(b1Flags[0].question.id, 'B1-U1-Q001');
  assert.equal(b2Flags.length, 1, 'Block 2 flags must exclude unloaded Block 1 flags');
  assert.equal(b2Flags[0].question.id, 'B2-U1-Q001');

  // 4. Missed list strictly scoped to block
  const missedHtmlB1 = missedListScreenHtml({ bank: { questions: allQs }, block: { id: 1 }, missedIds: [b1.questions[0].id, b2.questions[0].id] });
  assert.match(missedHtmlB1, /Practice 1 missed question/);
  assert.doesNotMatch(missedHtmlB1, new RegExp(b2.questions[0].stem.slice(0, 25).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  // 5. SRS Drill & Glossary strictly scoped to block
  const gRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'glossary.json'), 'utf8'));
  const g = restoreGlossary(gRaw);
  const d1 = buildDrillQueue(g.entries, 1, { includeAll: true }).queue;
  const d2 = buildDrillQueue(g.entries, 2, { includeAll: true }).queue;
  assert.ok(d1.length > 0 && d1.every(e => e.block === 1));
  assert.ok(d2.length > 0 && d2.every(e => e.block === 2));
  assert.equal(popover(g, 'acr:AFSC', { block: 2 }), null, 'Block 1 acronym AFSC must not resolve in Block 2');
  assert.equal(popover(g, 'acr:MOSFET', { block: 1 }), null, 'Block 2 acronym MOSFET must not resolve in Block 1');
  assert.equal(findLinks(g, 'The MOSFET and VCO drive the circuit.', { block: 1 }).length, 0, 'Block 2 terms must not link inside Block 1 text');
  assert.equal(findLinks(g, 'Check DAFECD and CFETP training standards.', { block: 2 }).length, 0, 'Block 1 terms must not link inside Block 2 text');

  // 6. Scholar strictly scoped to block
  const sIdx = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar.json'), 'utf8'));
  const s1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B1.json'), 'utf8'));
  const s2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B2.json'), 'utf8'));
  const sch = addScholarBlock(addScholarBlock(restoreScholar(sIdx), s1), s2);
  assert.equal(itemForEntry(sch, 2, 'afsc'), null, 'Block 1 Scholar entry must not resolve in Block 2');
  assert.equal(itemForEntry(sch, 1, 'pn-junction-diodes'), null, 'Block 2 Scholar entry must not resolve in Block 1');
});

test('runtime storage.mjs validateBank and mergeBlockQuestions accept every built block and 100% of active questions resolve Key Terms', async () => {
  const { validateBank, mergeBlockQuestions } = await import('../storage.mjs');
  const { restoreGlossary, keyTerms } = await import('../glossary.mjs');
  const catalog = validateBank(JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8')));
  const blocks = discoverBlocks(path.join(ROOT, 'content'));
  const g = restoreGlossary(JSON.parse(fs.readFileSync(path.join(ROOT, 'glossary.json'), 'utf8')));
  assert.ok(g, 'glossary.json must pass restoreGlossary()');
  for (const b of blocks) {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, `questions-B${b}.json`), 'utf8'));
    mergeBlockQuestions(catalog, raw);
    const blockQs = catalog.questions.filter(q => q.block === b);
    assert.ok(blockQs.length >= 240, `Block ${b} must merge >=240 active questions`);
    for (const q of blockQs) {
      assert.ok(keyTerms(g, q).length > 0, `${q.id} returned 0 Key Terms at runtime`);
    }
  }
});




