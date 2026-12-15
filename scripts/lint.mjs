#!/usr/bin/env node
// Zero-dependency Node 22 content, Scholar animation, Exam-form, and privacy linter for Kessel (rhope-ops/kessel).
// Usage: node scripts/lint.mjs
// Network: none. Credentials: none.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverBlocks, loadSiteConfig } from './build.mjs';
import { pictureProblem } from '../pictures.mjs';
import { VIEW, BAND_H, SIZE, textW, packetBounds } from '../pictures-svg.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLOCKS = discoverBlocks(path.join(ROOT, 'content'));
const REQUIRED_ASSETSIGNORE = ['content/', 'scripts/', 'styles/', 'tests/', 'config/', '.github/', '*.md', 'package.json'];
const LEGACY_FACET_PATTERNS = [
  /\bOSI Layer Count$/i,
  /\bAPCO Parent Agency$/i,
  /\bMaximum Distance$/i,
];

const errors = [];
if (!BLOCKS.length) errors.push('content/questions: no B<N>.json block files found');
const fail = msg => errors.push(msg);
const readJson = rel => {
  const full = path.join(ROOT, rel);
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (err) {
    fail(`${rel}: invalid JSON (${err.message})`);
    return null;
  }
};

// 1. Site config
let siteCfg = null;
try {
  siteCfg = loadSiteConfig(path.join(ROOT, 'config/site.json'));
} catch (err) {
  fail(`config/site.json: ${err.message}`);
}

// 2. Disabled switchboard
const disabled = readJson('content/disabled.json');
if (!disabled || typeof disabled !== 'object' || !Array.isArray(disabled.questions) || !Array.isArray(disabled.terms) || !Array.isArray(disabled.scholar)) {
  fail('content/disabled.json: must be { "questions": [], "terms": [], "scholar": [] }');
}
const offQ = new Set(disabled?.questions || []);
const offT = new Set(disabled?.terms || []);
const offS = new Set(disabled?.scholar || []);

// 3. Glossary & Acronyms
const glossary = readJson('content/glossary.json');
const acronyms = readJson('content/acronyms.json');
const entryById = new Map();
const activeEntriesByBlock = new Map(BLOCKS.map(b => [b, new Set()]));

if (!glossary || !Array.isArray(glossary.entries) || typeof glossary.docs !== 'object') {
  fail('content/glossary.json: missing docs or entries array');
} else {
  for (const e of glossary.entries) {
    if (!e?.id || !e.term || !Number.isInteger(e.block) || !Number.isInteger(e.unit)) {
      fail(`content/glossary.json: malformed entry ${JSON.stringify(e?.id)}`);
      continue;
    }
    if (entryById.has(e.id)) fail(`content/glossary.json: duplicate entry id ${e.id}`);
    entryById.set(e.id, e);
    if (!offT.has(e.id)) {
      activeEntriesByBlock.get(e.block)?.add(e.id);
      if (LEGACY_FACET_PATTERNS.some(rx => rx.test(e.term))) {
        fail(`content/glossary.json: legacy facet pseudo-term detected: "${e.term}" (${e.id})`);
      }
    }
  }
}

if (!acronyms || typeof acronyms !== 'object' || Array.isArray(acronyms)) {
  fail('content/acronyms.json: expected JSON object');
} else {
  for (const [acr, rec] of Object.entries(acronyms)) {
    if (!rec || typeof rec.expansion !== 'string' || !rec.expansion.trim() || typeof rec.blocks !== 'object') {
      fail(`content/acronyms.json: invalid record for "${acr}"`);
      continue;
    }
    for (const [bKey, bRec] of Object.entries(rec.blocks)) {
      const blkNum = Number(bKey);
      if (bRec?.entry && entryById.get(bRec.entry)?.block !== blkNum) {
        fail(`content/acronyms.json: "${acr}" block ${bKey} references unknown or cross-block entry "${bRec.entry}"`);
      }
      for (const sId of bRec?.see || []) {
        if (entryById.get(sId)?.block !== blkNum) {
          fail(`content/acronyms.json: "${acr}" block ${bKey} see references unknown or cross-block glossary entry "${sId}"`);
        }
      }
    }
  }
}

// 4. Questions, Reserves, Excerpts, and 30+30 Exam Forms (B1..B5)
const allServedIds = new Set();
const servedBlockById = new Map();
const allQuestionIds = new Set();

function checkQuestionShape(q, fileLabel, unitSet, expectedBlock) {
  if (!q?.id || !q.stem || q.block !== expectedBlock || !Array.isArray(q.units) || !q.units.length) {
    fail(`${fileLabel}: malformed question ${q?.id}`);
    return;
  }
  if (![undefined, 'Hard', 'Exam'].includes(q.studyMode) || (q.studyMode === 'Hard' && q.difficulty !== 'Hard') || ((q.studyMode === 'Exam') !== (q.difficulty === 'Exam'))) {
    fail(`${fileLabel}: ${q.id} studyMode/difficulty mismatch (studyMode=${q.studyMode}, difficulty=${q.difficulty})`);
  }
  if (!['Easy', 'Medium', 'Hard', 'Exam'].includes(q.difficulty)) {
    fail(`${fileLabel}: ${q.id} invalid difficulty "${q.difficulty}"`);
  }
  if (q.units.some(u => !unitSet.has(u))) {
    fail(`${fileLabel}: ${q.id} references unknown unit ${JSON.stringify(q.units)}`);
  }
  if (!Array.isArray(q.answers) || q.answers.length !== 4) {
    fail(`${fileLabel}: ${q.id} must have exactly 4 answers`);
  } else {
    const aIds = new Set(q.answers.map(a => a.id));
    const aTexts = new Set(q.answers.map(a => a.text.trim().toLowerCase()));
    if (aIds.size !== 4) fail(`${fileLabel}: ${q.id} has duplicate answer IDs`);
    if (aTexts.size !== 4) fail(`${fileLabel}: ${q.id} has duplicate answer texts`);
    if (!aIds.has(q.correctAnswerId)) fail(`${fileLabel}: ${q.id} correctAnswerId not in answers`);
    if (q.answers.some(a => !a.text?.trim() || !a.rationale?.trim())) {
      fail(`${fileLabel}: ${q.id} has empty answer text or rationale`);
    }
  }
  if (!Array.isArray(q.keywords) || !q.keywords.length) {
    fail(`${fileLabel}: ${q.id} missing keywords`);
  } else {
    const spans = [];
    for (const k of q.keywords) {
      if (!Number.isInteger(k.start) || !Number.isInteger(k.end) || k.start < 0 || k.end <= k.start || k.end > q.stem.length || q.stem.slice(k.start, k.end) !== k.text) {
        fail(`${fileLabel}: ${q.id} keyword span mismatch for "${k.text}"`);
      } else if (spans.some(s => k.start < s.end && k.end > s.start)) {
        fail(`${fileLabel}: ${q.id} overlapping keyword span "${k.text}"`);
      }
      spans.push(k);
    }
  }
  if (q.reviewCue !== undefined && (typeof q.reviewCue !== 'string' || !q.reviewCue.trim() || q.reviewCue.split(/\s+/).length > 25)) {
    fail(`${fileLabel}: ${q.id} reviewCue exceeds 25 words or is empty`);
  }
}

for (const b of BLOCKS) {
  const qFile = `content/questions/B${b}.json`;
  const eFile = `content/excerpts/B${b}.json`;
  const qData = readJson(qFile);
  const eData = readJson(eFile);
  if (!qData || !qData.block || !Array.isArray(qData.questions)) {
    fail(`${qFile}: missing block metadata or questions array`);
    continue;
  }
  const unitSet = new Set((qData.block.units || []).map(u => u.id));
  const byId = new Map();

  for (const q of qData.questions) {
    if (allQuestionIds.has(q.id)) fail(`${qFile}: duplicate question ID ${q.id}`);
    allQuestionIds.add(q.id);
    checkQuestionShape(q, qFile, unitSet, b);
    if (!offQ.has(q.id)) {
      allServedIds.add(q.id);
      servedBlockById.set(q.id, b);
      byId.set(q.id, q);
    }
  }

  // Reserves check
  const reserves = Array.isArray(qData.reserves) ? qData.reserves : [];
  for (const r of reserves) {
    if (allQuestionIds.has(r.id)) fail(`${qFile}: duplicate reserve ID ${r.id}`);
    allQuestionIds.add(r.id);
    checkQuestionShape(r, `${qFile} (reserves)`, unitSet, b);
  }
  const reserveUnits = new Set(reserves.flatMap(r => r.units || []));
  for (const u of unitSet) {
    if (!reserveUnits.has(u)) {
      fail(`${qFile}: unit ${u} has 0 Exam reserve questions`);
    }
  }

  // 30+30 Disjoint Exam forms check
  const ef = qData.examForms;
  if (!ef || JSON.stringify(ef.order) !== JSON.stringify(['A', 'B'])) {
    fail(`${qFile}: examForms.order must be ["A", "B"]`);
  } else {
    const formA = (ef.forms?.A || []).filter(id => !offQ.has(id));
    const formB = (ef.forms?.B || []).filter(id => !offQ.has(id));
    if (formA.length !== 30 || formB.length !== 30) {
      fail(`${qFile}: Exam forms must be 30+30 (got A=${formA.length}, B=${formB.length})`);
    }
    const overlap = formA.filter(id => formB.includes(id));
    if (overlap.length) fail(`${qFile}: Exam forms A and B overlap on ${overlap.join(', ')}`);

    for (const [formName, ids] of [['A', formA], ['B', formB]]) {
      for (const id of ids) {
        const item = byId.get(id);
        if (!item || item.studyMode !== 'Exam' || item.block !== b) {
          fail(`${qFile}: Exam form ${formName} references invalid Exam ID ${id}`);
        }
      }
      // Same-form giveaway check (preserving "Name (ACR)" intact)
      const items = ids.map(id => byId.get(id)).filter(Boolean);
      for (const a of items) {
        const keyAns = a.answers.find(x => x.id === a.correctAnswerId)?.text?.trim() || '';
        if (keyAns.length < 5 || keyAns.split(/\s+/).length > 5) continue;
        const escaped = keyAns.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rx = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'i');
        for (const other of items) {
          if (other.id === a.id) continue;
          if (rx.test(other.stem)) {
            fail(`${qFile}: Exam form ${formName} same-form giveaway: "${keyAns}" (${a.id}) appears in stem of ${other.id}`);
          }
        }
      }
    }
  }

  // Excerpts check
  if (!eData || typeof eData.documents !== 'object' || typeof eData.links !== 'object') {
    fail(`${eFile}: missing documents or links`);
  } else {
    for (const id of byId.keys()) {
      const rows = eData.links[id];
      if (!Array.isArray(rows) || !rows.length) {
        fail(`${eFile}: missing excerpt rows for active question ${id}`);
      } else {
        for (const row of rows) {
          if (!Object.hasOwn(eData.documents, row.doc)) {
            fail(`${eFile}: ${id} references unknown doc "${row.doc}"`);
          }
        }
      }
    }
  }
}

// Verify selfReferentialIds in config/site.json exist
for (const id of siteCfg?.selfReferentialIds || []) {
  if (!allServedIds.has(id)) {
    fail(`config/site.json: selfReferentialId ${id} not found in active questions`);
  }
}

// Verify glossary.questionEntry covers 100% of active questions and glossary.entries[].questionIds contain only active same-block IDs
if (glossary && Array.isArray(glossary.entries)) {
  const qEntry = glossary.questionEntry || {};
  for (const [qid, blk] of servedBlockById.entries()) {
    const eid = qEntry[qid];
    if (!eid || entryById.get(eid)?.block !== blk) {
      fail(`content/glossary.json: questionEntry missing or cross-block for active question ${qid}`);
    }
  }
  for (const e of glossary.entries) {
    if (offT.has(e.id)) continue;
    const qids = Array.isArray(e.questionIds) ? e.questionIds : [];
    if (!qids.length) fail(`content/glossary.json: entry "${e.id}" has 0 active questionIds`);
    for (const qid of qids) {
      if (!allServedIds.has(qid) || servedBlockById.get(qid) !== e.block) {
        fail(`content/glossary.json: entry "${e.id}" questionIds references non-active or cross-block question "${qid}"`);
      }
    }
  }
}

// 5. Scholar 100% Glossary coverage + SVG & animation integrity
let totalScholarItems = 0;
let totalFrozenTransitions = 0;
let totalDirectionalPackets = 0;

const SVG_BOXES = new Set(['frame', 'panel', 'stack', 'timeline']);
const svgNodeBox = n => n.type === 'text' ? { x: n.x - textW(n.label) / 2, y: n.y - 12, w: textW(n.label), h: 16 }
  : n.type === 'frame' ? { x: n.x, y: n.y, w: n.segments.reduce((a, s) => a + s.w, 0), h: 22 }
  : n.type === 'panel' ? { x: n.x, y: n.y, w: n.w, h: 14 * n.lines.length + 10 }
  : n.type === 'stack' ? { x: n.x, y: n.y, w: n.w, h: BAND_H * n.layers.length }
  : n.type === 'timeline' ? { x: n.x, y: n.y - 6, w: n.w, h: 28 }
  : { x: n.x - SIZE[n.type][0] / 2, y: n.y - SIZE[n.type][1] / 2, w: SIZE[n.type][0], h: SIZE[n.type][1] };
const svgOverlap = (a, b) => {
  const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return dx > 0 && dy > 0 ? dx * dy : 0;
};
function checkPictureGeometry(p, sFile, entryId) {
  const nodes = new Map(p.scene.nodes.map(n => [n.id, n]));
  const carried = new Set((p.steps || []).flatMap(x => (x.packets || []).map(k => k.on)));
  const iconRects = [], labelRects = [], groupRects = [];
  for (const n of p.scene.nodes) {
    const b = svgNodeBox(n);
    if (n.type === 'text') {
      if (!n.label) continue;
      const w = textW(n.label);
      labelRects.push({ kind: 'text', id: n.id, ownerId: n.id, text: n.label, x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h, phoneX0: n.x - w * 0.6, phoneX1: n.x + w * 0.6 });
      continue;
    }
    iconRects.push({ kind: n.type, id: n.id, text: n.label || n.id, x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });
    if (n.label && !SVG_BOXES.has(n.type)) {
      const w = textW(n.label);
      labelRects.push({ kind: 'node-label', id: n.id, ownerId: n.id, text: n.label, x0: n.x - w / 2, y0: b.y + b.h + 2, x1: n.x + w / 2, y1: b.y + b.h + 14, phoneX0: n.x - w * 0.6, phoneX1: n.x + w * 0.6 });
    } else if ((n.type === 'frame' || n.type === 'stack') && n.label) {
      const w = textW(n.label), wd = w * 0.88, cx = b.x + b.w / 2;
      labelRects.push({ kind: `${n.type}-label`, id: n.id, ownerId: n.id, text: n.label, x0: cx - wd / 2, y0: n.y - 16, x1: cx + wd / 2, y1: n.y - 4, phoneX0: cx - w / 2, phoneX1: cx + w / 2 });
    } else if (n.type === 'timeline') {
      const k = n.marks.length;
      n.marks.forEach((m, i) => {
        const mx = n.x + n.w * (i + 0.5) / k, w = textW(m.label), mw = w * 0.85;
        labelRects.push({ kind: 'timeline-mark', id: `${n.id}.${m.id}`, ownerId: n.id, text: m.label, x0: mx - mw / 2, y0: n.y + 9, x1: mx + mw / 2, y1: n.y + 21, phoneX0: mx - w / 2, phoneX1: mx + w / 2 });
      });
    } else if (n.type === 'panel') {
      for (const l of n.lines) {
        l.cells.forEach((c, ci) => {
          if (!c) return;
          if (n.cols[ci] < 0 || 6 + n.cols[ci] + c.length * 6.2 > n.w + 2) {
            fail(`${sFile}: ${entryId} SVG panel "${n.id}" cell "${c}" overflows panel width (${n.w})`);
          }
        });
      }
    }
  }
  const centre = n => { const b = svgNodeBox(n); return [b.x + b.w / 2, b.y + b.h / 2]; };
  const edgePt = (n, [x, y], [tx, ty]) => {
    const b = svgNodeBox(n), dx = tx - x, dy = ty - y, t = Math.min(1, dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity);
    return [x + dx * t, y + dy * t];
  };
  for (const l of p.scene.links || []) {
    if (!l.label) continue;
    const a = nodes.get(l.from), z = nodes.get(l.to), ca = centre(a), cz = centre(z);
    const [x1, y1] = edgePt(a, ca, cz), [x2, y2] = edgePt(z, cz, ca);
    const t = l.labelAt ?? 0.5, px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t, len = Math.hypot(x2 - x1, y2 - y1) || 1;
    let nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    if (ny > 0.05 || (Math.abs(ny) <= 0.05 && nx < 0)) [nx, ny] = [-nx, -ny];
    const w = textW(l.label), hw = w * 0.58, hh = 6, base = l.kind === 'trunk' ? 20 : carried.has(l.id) ? 17 : l.kind === 'cable' ? 14 : 11;
    const d = l.kind === 'trunk' && Math.abs(ny) > 0.9 ? base : Math.max(base, hw * Math.abs(nx) + hh * Math.abs(ny) + 4 + base - 11);
    const out = s => { const cx = px + s * nx * d, cy = py + s * ny * d; return Math.max(0, 4 - (cx - hw)) + Math.max(0, cx + hw - (VIEW.w - 4)) + Math.max(0, 4 - (cy - hh)) + Math.max(0, cy + hh - (VIEW.h - 4)); };
    if (out(-1) < out(1)) [nx, ny] = [-nx, -ny];
    const lx = Math.round(px + nx * d), ly = Math.round(py + ny * d + 4), wd = w * 0.88;
    labelRects.push({ kind: 'link-label', id: l.id, ownerId: null, text: l.label, x0: lx - wd / 2, y0: ly - 10, x1: lx + wd / 2, y1: ly + 2, phoneX0: lx - w / 2, phoneX1: lx + w / 2 });
  }
  for (const g of p.scene.groups || []) {
    const bs = g.members.map(id => nodes.get(id)).filter(Boolean).map(n => {
      const b = svgNodeBox(n), lw = textW(n.label);
      return lw > b.w && !SVG_BOXES.has(n.type) ? { ...b, x: n.x - lw / 2, w: lw } : b;
    });
    if (!bs.length) { fail(`${sFile}: ${entryId} SVG group "${g.id}" has no node members`); continue; }
    const x = Math.min(...bs.map(b => b.x)) - 10, y = Math.min(...bs.map(b => b.y)) - 18;
    const r = Math.max(Math.max(...bs.map(b => b.x + b.w)) + 10, Math.min(...bs.map(b => b.x)) - 4 + textW(g.label) * 1.05 + 4);
    const bt = Math.max(...bs.map(b => b.y + b.h)) + 22;
    groupRects.push({ id: g.id, text: g.label, x0: x, y0: y, x1: r, y1: bt });
    const gw = textW(g.label);
    labelRects.push({ kind: 'group-label', id: g.id, ownerId: null, text: g.label, x0: x + 6, y0: y + 1, x1: x + 6 + gw * 0.88, y1: y + 13, phoneX0: x + 6, phoneX1: x + 6 + gw });
  }
  const phoneRect = r => r.phoneX0 !== undefined ? { ...r, x0: r.phoneX0, x1: r.phoneX1 } : r;
  const oob = (r, desc) => { if (r.x0 < 0 || r.x1 > VIEW.w || r.y0 < 0 || r.y1 > VIEW.h) fail(`${sFile}: ${entryId} SVG out-of-bounds ${desc} "${r.text || r.id}"`); };
  for (const r of iconRects) oob(r, r.kind);
  for (const r of groupRects) oob(r, `group(${r.id})`);
  for (const r of labelRects) {
    oob(r, `${r.kind}(${r.id})`);
    if (r.phoneX0 !== undefined && (r.phoneX0 < 0 || r.phoneX1 > VIEW.w)) fail(`${sFile}: ${entryId} SVG phone-width out-of-bounds ${r.kind} "${r.text}"`);
  }
  const pb = packetBounds(p);
  if (pb && (pb.x < 0 || pb.r > VIEW.w || pb.y < 0 || pb.b > VIEW.h)) fail(`${sFile}: ${entryId} SVG packetBounds out-of-bounds`);
  for (let i = 0; i < labelRects.length; i++) {
    for (let j = i + 1; j < labelRects.length; j++) {
      const a = labelRects[i], b = labelRects[j];
      if (svgOverlap(phoneRect(a), phoneRect(b)) > 4) fail(`${sFile}: ${entryId} SVG label overlap "${a.text}" <-> "${b.text}"`);
    }
  }
  for (const lr of labelRects) {
    const plr = phoneRect(lr);
    for (const ir of iconRects) {
      if (lr.ownerId === ir.id) continue;
      if (svgOverlap(plr, ir) > 4) fail(`${sFile}: ${entryId} SVG label "${lr.text}" hits ${ir.kind}(${ir.id})`);
    }
  }
  for (let i = 0; i < iconRects.length; i++) {
    for (let j = i + 1; j < iconRects.length; j++) {
      if (svgOverlap(iconRects[i], iconRects[j]) > 4) fail(`${sFile}: ${entryId} SVG node overlap ${iconRects[i].id} <-> ${iconRects[j].id}`);
    }
  }
}

for (const b of BLOCKS) {
  const sFile = `content/scholar/B${b}.json`;
  const sData = readJson(sFile);
  if (!sData || !Array.isArray(sData.items)) {
    fail(`${sFile}: missing items array`);
    continue;
  }

  const covered = new Set();
  for (const item of sData.items) {
    if (offS.has(item.entry) || offT.has(item.entry)) continue;
    totalScholarItems++;
    const gloss = entryById.get(item.entry);
    if (!gloss || gloss.block !== b) {
      fail(`${sFile}: orphan Scholar entry "${item.entry}" (not a Block ${b} Glossary term)`);
      continue;
    }
    if (covered.has(item.entry)) fail(`${sFile}: duplicate Scholar coverage for "${item.entry}"`);
    covered.add(item.entry);

    for (const cov of item.covers || []) {
      if (offT.has(cov.entry) || offS.has(cov.entry)) continue;
      const cg = entryById.get(cov.entry);
      if (!cg || cg.block !== b) {
        fail(`${sFile}: ${item.entry} covers orphan term "${cov.entry}"`);
      } else {
        if (covered.has(cov.entry)) fail(`${sFile}: "${cov.entry}" covered more than once`);
        covered.add(cov.entry);
      }
    }

    // Picture SVG & animation checks (exact runtime validator + geometry + directional arrow & glide checks)
    const pic = item.picture;
    if (!pic || typeof pic !== 'object') {
      fail(`${sFile}: ${item.entry} missing picture`);
      continue;
    }
    const picErr = pictureProblem(pic);
    if (picErr) {
      fail(`${sFile}: ${item.entry} picture invalid: ${picErr}`);
      continue;
    }
    checkPictureGeometry(pic, sFile, item.entry);
    const scene = pic.scene || {};
    const links = Array.isArray(scene.links) ? scene.links : [];
    const linkMap = new Map(links.map(l => [l.id, l]));

    const steps = Array.isArray(pic.steps) ? pic.steps : [];
    let prevPackets = null;
    for (let si = 0; si < steps.length; si++) {
      const step = steps[si];
      const pkts = Array.isArray(step.packets) ? step.packets : [];
      for (const p of pkts) {
        const link = linkMap.get(p.on);
        if (!link) {
          fail(`${sFile}: ${item.entry} step ${si} packet references unknown link "${p.on}"`);
          continue;
        }
        if (p.toward !== undefined) {
          totalDirectionalPackets++;
          if (p.toward !== link.from && p.toward !== link.to) {
            fail(`${sFile}: ${item.entry} step ${si} packet toward "${p.toward}" is not an endpoint of link "${p.on}" (${link.from}..${link.to})`);
          }
        }
      }
      if (prevPackets && pkts.length && prevPackets.length) {
        for (const p of pkts) {
          const prev = prevPackets.find(x => x.on === p.on && (x.label || '') === (p.label || ''));
          if (prev && prev.at === p.at && prev.toward === p.toward && prev.from === p.from) {
            if (pkts.length === 1 && prevPackets.length === 1) {
              totalFrozenTransitions++;
              fail(`${sFile}: ${item.entry} step ${si - 1}->${si} frozen same_link_no_glide on "${p.on}"`);
            }
          }
        }
      }
      prevPackets = pkts;
    }
  }

  for (const termId of activeEntriesByBlock.get(b) || []) {
    if (!covered.has(termId)) {
      fail(`${sFile}: Block ${b} Glossary term "${termId}" has no Scholar item or covers mapping`);
    }
  }
}

// 6. .assetsignore & privacy hygiene
const assetsIgnorePath = path.join(ROOT, '.assetsignore');
if (!fs.existsSync(assetsIgnorePath)) {
  fail('.assetsignore is missing');
} else {
  const ignoreLines = fs.readFileSync(assetsIgnorePath, 'utf8').split(/\r?\n/).map(s => s.trim());
  for (const req of REQUIRED_ASSETSIGNORE) {
    if (!ignoreLines.includes(req)) fail(`.assetsignore must exclude "${req}"`);
  }
}

const FORBIDDEN_PATTERNS = [
  { name: 'Blackboard URL', rx: /blackboard\./i },
  { name: 'raw PDF reference', rx: /\.pdf\b/i },
  { name: '7z archive reference', rx: /\.7z\b/i },
  { name: 'Claude artifact URL', rx: /claude\.ai\/artifact/i },
  { name: 'PII_DENYLIST reference', rx: /\bPII_DENYLIST\b/ },
  { name: 'icf-source reference', rx: /\bicf-source\b/ },
  { name: 'icf-companion reference', rx: /\bicf-companion\b/i },
  { name: 'CUI banner', rx: /\bCUI\b/ },
  { name: 'OPR 338TRS reference', rx: /338\s*TRS/i },
  { name: 'AETC course code', rx: /E3ABR1D73[12]R01AD/i },
];

const scanDirs = ['config', 'content', 'scripts', 'styles', '.github'];
const scanFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(json|mjs|js|css|html|yml|yaml)$/.test(entry.name)) scanFiles.push(full);
  }
}
for (const d of scanDirs) {
  const full = path.join(ROOT, d);
  if (fs.existsSync(full)) walk(full);
}
for (const f of fs.readdirSync(ROOT)) {
  if (/\.(mjs|js|html)$/.test(f)) scanFiles.push(path.join(ROOT, f));
}

const EMAIL_RX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAILS = new Set(['administrator@users.noreply.github.com']);

for (const file of scanFiles) {
  if (path.resolve(file) === fileURLToPath(import.meta.url)) continue;
  const rel = path.relative(ROOT, file);
  const text = fs.readFileSync(file, 'utf8');
  for (const pat of FORBIDDEN_PATTERNS) {
    if (pat.rx.test(text)) fail(`${rel}: contains forbidden ${pat.name}`);
  }
  for (const m of text.matchAll(EMAIL_RX)) {
    const email = m[0].toLowerCase();
    if (!ALLOWED_EMAILS.has(email) && !email.endsWith('@example.com') && !email.endsWith('@example.mil')) {
      fail(`${rel}: contains non-noreply email address "${m[0]}"`);
    }
  }
}

if (errors.length) {
  console.error(`LINT FAILED (${errors.length} issue${errors.length === 1 ? '' : 's'}):`);
  for (const e of errors.slice(0, 50)) console.error(`  - ${e}`);
  if (errors.length > 50) console.error(`  ... and ${errors.length - 50} more`);
  process.exit(1);
}

console.log(JSON.stringify({
  status: 'PASS',
  servedQuestions: allServedIds.size,
  glossaryEntries: entryById.size - offT.size,
  scholarItems: totalScholarItems,
  directionalPackets: totalDirectionalPackets,
  frozenTransitions: totalFrozenTransitions,
  filesScanned: scanFiles.length,
}));
