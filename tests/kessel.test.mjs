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

test('Scholar RF and electronics SVG icons render cleanly and Block 1 uses zero mismatched IT icons', async () => {
  const { ICONS, pictureSvg } = await import('../pictures-svg.mjs');
  const rfIcons = ['antenna', 'radio', 'battery', 'resistor', 'capacitor', 'inductor', 'fuse', 'breaker', 'wave', 'meter', 'scope', 'atom', 'bolt', 'generator', 'calc'];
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


