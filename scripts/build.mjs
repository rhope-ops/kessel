#!/usr/bin/env node
// Zero-dependency Node 22 site builder for Kessel (rhope-ops/kessel).
// Inputs: config/site.json, content/**, styles/00-head.css..80-pictures.css, and runtime .mjs/HTML files.
// Outputs: styles.css, questions.json, questions-B1..B5.json, source-links.json, glossary.json,
//   scholar.json, scholar-B1..B5.json, synced diagnostics.mjs/pagecount.mjs/index.html, and _headers.
// Usage: node scripts/build.mjs [--assets-only] [--dist DIR]
// Network: none. Credentials: none.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Dynamically discover numeric block IDs from content/questions/B<N>.json (sorted ascending).
 */
export function discoverBlocks(contentDir = path.join(ROOT, 'content')) {
  const qDir = path.join(contentDir, 'questions');
  if (!fs.existsSync(qDir)) return [];
  return fs.readdirSync(qDir)
    .map(f => f.match(/^B([1-9]\d*)\.json$/))
    .filter(Boolean)
    .map(m => Number(m[1]))
    .sort((a, b) => a - b);
}

const DEFAULT_TESTING = Object.freeze({
  status: 'pending_player_testing',
  notice: 'Testing pending · no concern identified',
  distinctness_assessment: Object.freeze({
    overlap_confidence: 'low',
    comparison_ids: Object.freeze([]),
    retention_decision: 'development_candidate',
  }),
  quality_assessment: Object.freeze({
    status: 'no_concern_identified',
    confidence: 'medium',
    concerns: Object.freeze([]),
  }),
});

// Exact deployable allowlist of public site assets at the repo root (matches Cloudflare Pages CDN output).
export const BASE_ALLOWED = new Set([
  '_headers', 'analytics.mjs', 'app.mjs', 'app-state.mjs', 'cards-ui.mjs', 'data-load.mjs', 'drill-ui.mjs', 'exam-ui.mjs',
  'features.mjs', 'flags.mjs', 'glossary-ui.mjs', 'nav.mjs', 'scholar-ui.mjs', 'session.mjs', 'settings.mjs',
  'setup-ui.mjs', 'srs.mjs', 'study-ui.mjs', 'diagnostics.mjs', 'engine.mjs', 'exam.mjs', 'exam-draw.mjs', 'faststart.mjs',
  'flashcards.mjs', 'flashcards-sets.mjs', 'glossary.json', 'glossary.mjs', 'index.html', 'learning.mjs',
  'pagecount.mjs', 'presentation.mjs', 'questions.json', 'reader.mjs', 'readiness.mjs', 'pictures.mjs',
  'pictures-svg.mjs', 'refresh.html', 'scholar.json', 'scholar.mjs', 'scholar-data.mjs', 'screens.mjs',
  'screens-exam.mjs', 'screens-flags.mjs', 'screens-glossary.mjs', 'screens-review.mjs', 'screens-scholar.mjs', 'screens-setup.mjs',
  'source-links.json', 'sources.mjs', 'storage.mjs', 'styles.css', 'sw.js', 'usaf-comm-badge.webp', 'tutorial.mjs',
  'manifest.webmanifest', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png',
  'icon-192.png', 'icon-512.png', 'icon-512-maskable.png',
  'font-display-500.woff2', 'font-display-italic-500.woff2', 'font-display-600.woff2', 'font-display-700.woff2',
  'font-body-400.woff2', 'font-body-500.woff2', 'font-body-600.woff2', 'font-body-700.woff2', 'font-body-italic-400.woff2',
]);

// Files never cached in #release-files (network-first entry, service worker, recovery page, host headers).
const NOT_STORED = new Set(['index.html', 'sw.js', 'refresh.html', '_headers']);

const SECURITY_HEADERS = [
  ['Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'"],
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'no-referrer'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()'],
];

const HEADERS = [
  ['/', 'no-cache, must-revalidate'],
  ['/index.html', 'no-cache, must-revalidate'],
  ['/refresh.html', 'no-cache, must-revalidate'],
  ['/refresh', 'no-cache, must-revalidate'],
  ['/sw.js', 'no-cache, must-revalidate'],
  ['/*.mjs', 'public, max-age=31536000, immutable'],
  ['/*.css', 'public, max-age=31536000, immutable'],
  ['/*.json', 'public, max-age=31536000, immutable'],
];

const sha256Hex = data => crypto.createHash('sha256').update(data).digest('hex');
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeIfChanged = (p, text) => {
  if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === text) return false;
  fs.writeFileSync(p, text, 'utf8');
  return true;
};

/**
 * Validate config/site.json and return its parsed object.
 * @param {string} configPath path to config/site.json.
 */
export function loadSiteConfig(configPath = path.join(ROOT, 'config/site.json')) {
  const cfg = readJson(configPath);
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
    throw new Error(`Invalid site config ${configPath}: expected JSON object`);
  }
  if (typeof cfg.version !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(cfg.version)) {
    throw new Error(`Invalid version in ${configPath}: ${JSON.stringify(cfg.version)}`);
  }
  if (typeof cfg.siteHost !== 'string' || (cfg.siteHost !== '' && !/^[A-Za-z0-9.-]+$/.test(cfg.siteHost))) {
    throw new Error(`Invalid siteHost in ${configPath}: ${JSON.stringify(cfg.siteHost)}`);
  }
  if (typeof cfg.sitePath !== 'string' || !cfg.sitePath.endsWith('/') || !/^\/[A-Za-z0-9._/-]*$/.test(cfg.sitePath)) {
    throw new Error(`Invalid sitePath in ${configPath}: ${JSON.stringify(cfg.sitePath)}`);
  }
  if (typeof cfg.beaconToken !== 'string' || (cfg.beaconToken !== '' && !/^[0-9a-f]{32}$/.test(cfg.beaconToken))) {
    throw new Error(`Invalid beaconToken in ${configPath}: expected 32 lowercase hex characters or empty string`);
  }
  if (typeof cfg.siteRepo !== 'string' || !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(cfg.siteRepo)) {
    throw new Error(`Invalid siteRepo in ${configPath}: ${JSON.stringify(cfg.siteRepo)}`);
  }
  return cfg;
}

/**
 * Join styles/00-head.css..80-pictures.css in sorted filename order and strip block comments.
 * Matches Release 2.14.6 (5d17e2d) byte-for-byte.
 */
export function buildStyles(stylesDir = path.join(ROOT, 'styles'), outPath = path.join(ROOT, 'styles.css')) {
  const partials = fs.readdirSync(stylesDir).filter(f => f.endsWith('.css')).sort();
  if (!partials.length) throw new Error(`No CSS partials found in ${stylesDir}`);
  const raw = partials.map(f => fs.readFileSync(path.join(stylesDir, f), 'utf8')).join('');
  const compiled = raw.replace(/\/\*[\s\S]*?\*\/\n?/g, '');
  writeIfChanged(outPath, compiled);
  return sha256Hex(Buffer.from(compiled, 'utf8'));
}

/**
 * Transform one authored Scholar question (choose, tap, order, sort, branch) into its served shape with id, key, and v hash.
 */
function buildScholarQuestion(q, qid) {
  const t = q.type || 'choose';
  const out = { id: qid, ...(t !== 'choose' ? { type: t } : {}), stem: q.stem };
  if (t === 'choose' || t === 'tap') {
    const key = q.answers.findIndex(a => a.correct === true);
    if (key < 0) throw new Error(`${qid}: missing correct answer`);
    out.key = key;
    out.answers = q.answers.map(a => ({
      text: a.text,
      why: a.why,
      ...(t === 'tap' ? { at: a.at } : {}),
    }));
  } else if (t === 'order') {
    out.steps = q.shown.map(i => ({ text: q.steps[i].text, why: q.steps[i].why }));
    out.key = q.steps.map((_, i) => q.shown.indexOf(i));
  } else if (t === 'sort') {
    out.groups = [...q.groups];
    out.items = q.items.map(x => ({ text: x.text, why: x.why }));
    out.key = q.items.map(x => x.group);
  } else if (t === 'branch') {
    out.steps = q.steps.map(s => {
      const key = s.choices.findIndex(c => c.correct === true);
      if (key < 0) throw new Error(`${qid}: branch step missing correct choice`);
      return {
        prompt: s.prompt,
        choices: s.choices.map(c => ({ text: c.text, why: c.why })),
        key,
      };
    });
  } else {
    throw new Error(`${qid}: unsupported Scholar question type ${t}`);
  }
  out.cites = q.cites;
  out.hint = q.hint;
  out.takeaway = q.takeaway;
  out.see = q.see;
  const { id: _ignored, ...body } = out;
  out.v = sha256Hex(JSON.stringify(body)).slice(0, 8);
  return out;
}

/**
 * Build questions.json, questions-B1..B5.json, source-links.json, glossary.json,
 * scholar.json, and scholar-B1..B5.json from content/** while honoring content/disabled.json.
 */
export function buildContent(contentDir = path.join(ROOT, 'content'), distDir = ROOT) {
  const BLOCKS = discoverBlocks(contentDir);
  if (!BLOCKS.length) throw new Error(`No content/questions/B<N>.json files found in ${contentDir}`);
  const disabledRaw = readJson(path.join(contentDir, 'disabled.json'));
  const disabledQuestions = new Set(disabledRaw.questions || []);
  const disabledTerms = new Set(disabledRaw.terms || []);
  const disabledScholar = new Set(disabledRaw.scholar || []);

  // 1. Questions & Exam Forms (B1..B5)
  const blockPayloads = [];
  const blockCatalogs = [];
  let totalQuestions = 0;
  let totalHard = 0;

  for (const b of BLOCKS) {
    const src = readJson(path.join(contentDir, 'questions', `B${b}.json`));
    const activeQuestions = src.questions
      .filter(q => !disabledQuestions.has(q.id))
      .map(q => ({
        ...q,
        testing: q.testing ?? structuredClone(DEFAULT_TESTING),
      }));

    const activeIds = new Set(activeQuestions.map(q => q.id));
    const examForms = src.examForms
      ? {
          order: [...src.examForms.order],
          forms: Object.fromEntries(
            src.examForms.order.map(name => [
              name,
              (src.examForms.forms[name] || []).filter(id => activeIds.has(id)),
            ]),
          ),
          ...(src.examForms.rules ? { rules: [...src.examForms.rules] } : {}),
        }
      : undefined;

    const standardCount = activeQuestions.filter(q => !q.studyMode).length;
    const hardCount = activeQuestions.filter(q => q.studyMode === 'Hard').length;
    const examCount = activeQuestions.filter(q => q.studyMode === 'Exam').length;

    totalQuestions += activeQuestions.length;
    totalHard += hardCount;

    blockCatalogs.push({
      id: src.block.id,
      title: src.block.title,
      units: src.block.units,
      questionCount: activeQuestions.length,
      standardCount,
      hardCount,
      examCount,
      ...(examForms ? { examFormOrder: examForms.order } : {}),
    });

    blockPayloads.push({
      block: b,
      hardCount,
      questions: activeQuestions,
      examForms,
    });
  }

  const bankVersion = `sha256:${sha256Hex(JSON.stringify({ blocks: blockCatalogs, payloads: blockPayloads }))}`;

  const catalogJson = {
    schema: 2,
    version: bankVersion,
    approval: 'Authorized testing subset and novice revision; publication separate',
    blocks: blockCatalogs,
    hardMode: { status: 'approved', questionCount: totalHard },
    questions: [],
  };
  writeIfChanged(path.join(distDir, 'questions.json'), JSON.stringify(catalogJson, null, 2) + '\n');

  for (const bp of blockPayloads) {
    const blockOut = {
      schema: 2,
      bankVersion,
      block: bp.block,
      hardMode: { status: 'approved', questionCount: bp.hardCount },
      questions: bp.questions,
      ...(bp.examForms ? { examForms: bp.examForms } : {}),
    };
    writeIfChanged(path.join(distDir, `questions-B${bp.block}.json`), JSON.stringify(blockOut));
  }

  // 2. Source Excerpts (source-links.json)
  const mergedDocs = {};
  const mergedLinks = {};
  for (const b of BLOCKS) {
    const ex = readJson(path.join(contentDir, 'excerpts', `B${b}.json`));
    for (const [docId, label] of Object.entries(ex.documents || {})) {
      mergedDocs[docId] = label;
    }
    for (const [qid, rows] of Object.entries(ex.links || {})) {
      if (!disabledQuestions.has(qid)) mergedLinks[qid] = rows;
    }
  }
  const sourceLinksOut = {
    schema: 1,
    documents: Object.fromEntries(Object.keys(mergedDocs).sort().map(k => [k, mergedDocs[k]])),
    links: Object.fromEntries(Object.keys(mergedLinks).sort().map(k => [k, mergedLinks[k]])),
  };
  writeIfChanged(path.join(distDir, 'source-links.json'), JSON.stringify(sourceLinksOut));

  // 3. Glossary + Acronyms (glossary.json)
  const rawGlossary = readJson(path.join(contentDir, 'glossary.json'));
  const rawAcronyms = readJson(path.join(contentDir, 'acronyms.json'));

  const activeEntries = rawGlossary.entries
    .filter(e => !disabledTerms.has(e.id))
    .map(e => ({
      ...e,
      related: (e.related || []).filter(id => !disabledTerms.has(id)),
      questionIds: (e.questionIds || []).filter(qid => !disabledQuestions.has(qid)),
    }));
  const activeEntryMap = new Map(activeEntries.map(e => [e.id, e]));

  const activeQuestionEntry = {};
  for (const [qid, entryId] of Object.entries(rawGlossary.questionEntry || {})) {
    if (!disabledQuestions.has(qid) && activeEntryMap.has(entryId)) {
      activeQuestionEntry[qid] = entryId;
    }
  }

  const activeAcronyms = {};
  for (const key of Object.keys(rawAcronyms).sort()) {
    const rec = rawAcronyms[key];
    const blocks = {};
    for (const [bKey, bVal] of Object.entries(rec.blocks || {})) {
      const entry = bVal.entry && activeEntryMap.has(bVal.entry) ? bVal.entry : null;
      const see = (bVal.see || []).filter(id => activeEntryMap.has(id));
      blocks[bKey] = {
        entry,
        see,
        ...(bVal.expansion ? { expansion: bVal.expansion } : {}),
      };
    }
    activeAcronyms[key] = { expansion: rec.expansion, blocks };
  }

  const glossaryOut = {
    schema: 1,
    contentVersion: bankVersion,
    docs: rawGlossary.docs,
    generic: rawGlossary.generic || [],
    acronyms: activeAcronyms,
    entries: activeEntries,
    questionEntry: activeQuestionEntry,
  };
  writeIfChanged(path.join(distDir, 'glossary.json'), JSON.stringify(glossaryOut));

  // 4. Scholar (scholar.json + scholar-B1..B5.json)
  const scholarIndexBlocks = {};
  let totalScholarItems = 0;

  for (const b of BLOCKS) {
    const rawS = readJson(path.join(contentDir, 'scholar', `B${b}.json`));
    const unitsObj = {};
    const indexUnits = {};
    const indexCovers = {};

    for (const item of rawS.items || []) {
      if (disabledScholar.has(item.entry) || disabledTerms.has(item.entry)) continue;
      const gloss = activeEntryMap.get(item.entry);
      if (!gloss) continue;
      const unitKey = String(gloss.unit);
      if (!unitsObj[unitKey]) {
        unitsObj[unitKey] = [];
        indexUnits[unitKey] = [];
      }

      const coversOut = [];
      for (const cov of item.covers || []) {
        if (disabledTerms.has(cov.entry) || disabledScholar.has(cov.entry)) continue;
        const covGloss = activeEntryMap.get(cov.entry);
        if (!covGloss) continue;
        coversOut.push({ entry: cov.entry, term: covGloss.term, part: cov.part });
        indexCovers[cov.entry] = [item.entry, cov.part];
      }

      const itemId = `S-B${b}-U${gloss.unit}-${item.entry}`;
      const builtItem = {
        id: itemId,
        entry: item.entry,
        term: gloss.term,
        block: b,
        unit: gloss.unit,
        summary: item.summary,
        deeper: item.deeper,
        analogy: item.analogy,
        scenario: item.scenario,
        example: item.example,
        picture: item.picture,
        cites: item.cites,
        questions: (item.questions || []).map((q, idx) => buildScholarQuestion(q, `${itemId}-Q${idx + 1}`)),
        ...(coversOut.length ? { covers: coversOut } : {}),
      };

      unitsObj[unitKey].push(builtItem);
      indexUnits[unitKey].push(item.entry);
      totalScholarItems++;
    }

    const sortedUnits = Object.fromEntries(
      Object.keys(unitsObj).sort((a, c) => Number(a) - Number(c)).map(k => [k, unitsObj[k]]),
    );
    const sortedIndexUnits = Object.fromEntries(
      Object.keys(indexUnits).sort((a, c) => Number(a) - Number(c)).map(k => [k, indexUnits[k]]),
    );
    const sortedIndexCovers = Object.fromEntries(
      Object.keys(indexCovers).sort().map(k => [k, indexCovers[k]]),
    );

    const blockV = `sha256:${sha256Hex(JSON.stringify(sortedUnits))}`;
    const blockFile = `scholar-B${b}.json`;

    writeIfChanged(
      path.join(distDir, blockFile),
      JSON.stringify({ schema: 1, block: b, v: blockV, units: sortedUnits }),
    );

    scholarIndexBlocks[String(b)] = {
      file: blockFile,
      v: blockV,
      units: sortedIndexUnits,
      ...(Object.keys(sortedIndexCovers).length ? { covers: sortedIndexCovers } : {}),
    };
  }

  const scholarIndexOut = {
    schema: 2,
    contentVersion: bankVersion,
    docs: rawGlossary.docs,
    blocks: scholarIndexBlocks,
  };
  writeIfChanged(path.join(distDir, 'scholar.json'), JSON.stringify(scholarIndexOut));

  return {
    bankVersion,
    totalQuestions,
    glossaryEntries: activeEntries.length,
    scholarItems: totalScholarItems,
  };
}

/**
 * Sync config/site.json into diagnostics.mjs, pagecount.mjs, index.html (#release-files, importmap, ?v= tags),
 * and write _headers.
 */
export function buildAssets(distDir = ROOT, configPath = path.join(ROOT, 'config/site.json')) {
  const cfg = loadSiteConfig(configPath);

  // Sync diagnostics.mjs APP_VERSION
  const diagPath = path.join(distDir, 'diagnostics.mjs');
  const diagCurrent = fs.readFileSync(diagPath, 'utf8');
  const diagUpdated = diagCurrent.replace(
    /(export const APP_VERSION = ')[^']*(';)/,
    `$1${cfg.version}$2`,
  );
  if (!diagUpdated.includes(`export const APP_VERSION = '${cfg.version}';`)) {
    throw new Error('diagnostics.mjs is missing APP_VERSION export');
  }
  writeIfChanged(diagPath, diagUpdated);

  // Sync pagecount.mjs PAGECOUNT_CONFIG
  const pcPath = path.join(distDir, 'pagecount.mjs');
  let pcUpdated = fs.readFileSync(pcPath, 'utf8');
  for (const [key, val] of [
    ['siteHost', cfg.siteHost],
    ['sitePath', cfg.sitePath],
    ['beaconToken', cfg.beaconToken],
  ]) {
    const re = new RegExp(`(${key}:\\s*')[^']*(')`);
    if (!re.test(pcUpdated)) throw new Error(`pagecount.mjs is missing ${key} entry`);
    pcUpdated = pcUpdated.replace(re, `$1${val}$2`);
  }
  writeIfChanged(pcPath, pcUpdated);

  // Build allowlist of root deployable files
  const allowed = new Set(BASE_ALLOWED);
  for (const name of fs.readdirSync(distDir)) {
    if (/^(?:scholar|questions)-B[1-9]\d*\.json$/.test(name)) allowed.add(name);
  }

  const tag = name => sha256Hex(fs.readFileSync(path.join(distDir, name))).slice(0, 12);

  // Build number from APP_VERSION (major * 1_000_000 + minor * 1_000 + patch)
  const [maj, min, pat] = cfg.version.split('.').map(Number);
  const buildNum = maj * 1_000_000 + min * 1_000 + pat;

  const indexPath = path.join(distDir, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html.replace(
    /<script type="(?:importmap|application\/json" id="release-files)">[\s\S]*?<\/script>\n|<meta name="kessel-build" content="\d+">\n/g,
    '',
  );
  html = html.replace(
    /(href|src)="\.\/([\w-]+\.(?:mjs|css))(?:\?v=[0-9a-f]+)?"/g,
    (_, attr, file) => `${attr}="./${file}?v=${tag(file)}"`,
  );

  const mjsFiles = fs.readdirSync(distDir).filter(f => f.endsWith('.mjs') && allowed.has(f)).sort();
  const modules = Object.fromEntries(mjsFiles.map(f => [`./${f}`, `./${f}?v=${tag(f)}`]));

  const storedNames = [...allowed].filter(name => !NOT_STORED.has(name) && fs.existsSync(path.join(distDir, name))).sort();
  const releaseFiles = Object.fromEntries(storedNames.map(name => [name, tag(name)]));

  const tags =
    `<meta name="kessel-build" content="${buildNum}">\n` +
    `<script type="application/json" id="release-files">${JSON.stringify(releaseFiles)}</script>\n` +
    `<script type="importmap">${JSON.stringify({ imports: modules })}</script>\n`;

  const anchor = '<link rel="preload"';
  if (!html.includes(anchor)) {
    throw new Error('index.html has no font preload to place the import map before');
  }
  html = html.replace(anchor, tags + anchor);
  writeIfChanged(indexPath, html);

  const securityBlock = `/*\n${SECURITY_HEADERS.map(([k, v]) => `  ${k}: ${v}\n`).join('')}`;
  const headersText = securityBlock + HEADERS.map(([p, v]) => `${p}\n  Cache-Control: ${v}\n`).join('');
  writeIfChanged(path.join(distDir, '_headers'), headersText);

  return {
    version: cfg.version,
    build: buildNum,
    stored_files: storedNames.length,
    offline_cache: 'sw.js: hash-checked copy of the newest build',
  };
}

function main() {
  const args = process.argv.slice(2);
  let distDir = ROOT;
  let assetsOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--assets-only') assetsOnly = true;
    else if (args[i] === '--dist' && args[i + 1]) {
      distDir = path.resolve(args[++i]);
    }
  }

  let summary = {};
  if (!assetsOnly) {
    const stylesSha = buildStyles(path.join(ROOT, 'styles'), path.join(distDir, 'styles.css'));
    const contentSummary = buildContent(path.join(ROOT, 'content'), distDir);
    summary = { stylesSha, ...contentSummary };
  }
  const assetSummary = buildAssets(distDir, path.join(ROOT, 'config/site.json'));
  console.log(JSON.stringify({ ...summary, ...assetSummary }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
