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
import { flaggedScreenHtml } from '../screens-flags.mjs';
import { missedListScreenHtml } from '../screens-review.mjs';
import { studyHubHtml, learnHubHtml, examHubHtml, questionsSetupHtml } from '../screens-setup.mjs';
import { welcomeHtml } from '../screens.mjs';
import { previewIntervals, rateCard, resetSrs, getCardState } from '../srs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('site config targets kessel.pages.dev with empty beaconToken', () => {
  const cfg = loadSiteConfig(path.join(ROOT, 'config/site.json'));
  assert.equal(cfg.siteHost, 'kessel.pages.dev');
  assert.equal(cfg.siteRepo, 'rhope-ops/kessel');
  assert.equal(cfg.beaconToken, '');
});

test('APP settings use Kessel branding and kessel: storage prefix', () => {
  assert.equal(APP.name, 'Kessel');
  assert.equal(APP.storagePrefix, 'kessel:');
  assert.equal(FEATURES.hard, true);
  assert.equal(FEATURES.examForms, true);
  assert.equal(FEATURES.cardCatalog, true);
});

test('dynamic block discovery finds Block 1', () => {
  const blocks = discoverBlocks(path.join(ROOT, 'content'));
  assert.ok(blocks.includes(1), 'Block 1 should be discovered');
});

test('index.html has 4-pillar nav, 1-click theme toggle, Settings button, PWA links, and zero ICF branding', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<title>Kessel<\/title>/);
  assert.match(html, /data-screen-link="blocks"[^>]*>Home</);
  assert.match(html, /data-screen-link="units"[^>]*>Practice</);
  assert.match(html, /data-screen-link="learn"[^>]*>Learn</);
  assert.match(html, /data-screen-link="exam-hub"[^>]*>Exam</);
  assert.match(html, /id="theme-toggle"/);
  assert.match(html, /id="settings-btn"/);
  assert.match(html, /manifest\.webmanifest/);
  assert.doesNotMatch(html, /ICF Companion|icf-companion|icf-build|usaf-comm-badge/i);
});

test('Sofos UI screens render cleanly (Welcome, Practice, Learn, Exam, Quiz Setup, SRS Drill, Flagged, Missed, Tutorial)', () => {
  const block = { id: 1, title: 'Career Field Fundamentals', units: [{ id: 1, title: 'Career Field' }] };
  assert.match(welcomeHtml({ nickname: '', open: false }), /<h1>Kessel<\/h1>/);
  assert.match(studyHubHtml({ block, missedCount: 2, flaggedCount: 1 }), /SRS Drill/);
  assert.match(learnHubHtml({ block, scholar: true, glossaryCount: 50 }), /Open Scholar/);
  assert.match(examHubHtml({ block, examSetup: '<div>Exam</div>', hasExamResults: true }), /Last exam results/);
  assert.match(questionsSetupHtml({ block, mode: 'Assisted', units: [1], counts: { all: '10', units: { 1: 10 } }, pool: { kind: 'random', size: 30, n: 10 }, dynamic: false, assistedTimer: true }), /assisted-timer-toggle/);
  assert.match(drillScreenHtml({ block, queue: [], index: 0, flipped: false, summary: { total: 5, mastered: 5, learning: 0, unseen: 0, due: 0 }, srsMap: {} }), /All caught up/);
  assert.match(flaggedScreenHtml({ items: [], block }), /No flagged items yet/);
  assert.match(missedListScreenHtml({ bank: { questions: [] }, block, missedIds: [] }), /No missed questions right now/);
  assert.equal(TUTORIAL_CARDS.length, 5);
  assert.match(tutorialHtml(0), /Welcome to Kessel/);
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

test('built Block 1 bank, excerpts, glossary, and Scholar pass structural invariants', async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions.json'), 'utf8'));
  assert.ok(catalog.blocks.length >= 1);
  const b1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'questions-B1.json'), 'utf8'));
  assert.ok(b1.questions.length >= 240, `Expected >=240 active B1 questions, got ${b1.questions.length}`);
  assert.equal(b1.examForms.forms.A.length, 30);
  assert.equal(b1.examForms.forms.B.length, 30);
  const s1 = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar-B1.json'), 'utf8'));
  const sIdx = JSON.parse(fs.readFileSync(path.join(ROOT, 'scholar.json'), 'utf8'));
  const { restoreScholar } = await import('../scholar-data.mjs');
  const restored = restoreScholar(sIdx);
  assert.ok(restored, 'scholar.json must pass restoreScholar()');
  const items = Object.values(s1.units).flat();
  assert.ok(items.length >= 30, `Expected >=30 Scholar items, got ${items.length}`);
  for (const item of items) {
    assert.equal(pictureProblem(item.picture), null, `Invalid picture for ${item.entry}`);
  }
});
