# Kessel Administrator Handover Guide

This guide gives the Administrator exact procedures to maintain, build, test, and deploy **Kesseler** (`rhope-ops/kessel`) to `https://kesseler.pages.dev/`.

## 1. Repository Overview

Kesseler is a standalone, zero-dependency static ES-module web app built with Node 22. All study progress, flags, SRS intervals, and exam history stay device-local under `kessel:*` in `localStorage`.

| Path | Role |
|---|---|
| `config/site.json` | Site version, host (`kesseler.pages.dev`), repository (`rhope-ops/kessel`), and Cloudflare Web Analytics `beaconToken` |
| `content/questions/B<N>.json` | Authored Standard, Hard, Exam (`examForms` A & B), and `reserves` questions per block |
| `content/excerpts/B<N>.json` | Cleaned, paraphrased public study excerpts keyed by question ID (zero controlled/OPR/course-code/PDF strings) |
| `content/scholar/B<N>.json` | Authored Scholar lessons, animated SVG diagrams (`picture`), and guided checks |
| `content/glossary.json` | Authored Glossary entries (Flashcards and SRS Drill derive in memory at runtime) |
| `content/acronyms.json` | Block-scoped acronym expansions |
| `content/disabled.json` | Switchboard to hide/restore questions, Glossary terms, or Scholar lessons |
| `styles/00-head.css` to `90-sofos-polish.css` | Modular CSS partials compiled into root `styles.css` |
| `scripts/lint.mjs` | Content, Exam-form, Scholar animation, privacy/hygiene, and `.assetsignore` linter |
| `scripts/build.mjs` | Zero-dependency builder with dynamic `B<N>.json` discovery that compiles root site assets |
| `tests/*.test.mjs` | Node 22 unit and behavioral regression test suite |
| `functions/_middleware.js` + `.assetsignore` | Blocks public HTTP access to source, config, content, scripts, styles, tests, and Markdown files |
| `.github/workflows/build.yml` | Runs `npm run lint`, `npm run build`, `npm test`, and commits rebuilt assets on push to `main` |

## 2. Cloudflare Pages Deployment (`kesseler.pages.dev`)

Cloudflare Pages publishes the repository root of `rhope-ops/kessel` from branch `main` with **no build step required** (all root assets are prebuilt and verified by GitHub Actions).

- **Framework preset:** None
- **Production branch:** `main`
- **Build command:** *(leave blank)*
- **Build output directory:** *(leave blank / root)*

> [!IMPORTANT]
> Do not deploy Kesseler as a Cloudflare Worker with a Wrangler deploy command. Use **Workers & Pages → Create → Pages → Import an existing Git repository**.

## 3. Enable Cloudflare Web Analytics (`beaconToken`)

1. Open Cloudflare **Web Analytics** and add `kesseler.pages.dev`.
2. Copy the 32-character lowercase hex `"token"` from the JS snippet.
3. Set `"beaconToken"` in `config/site.json` to that 32-character hex string (or `""` to disable analytics).
4. Run `npm run lint && npm run build && npm test` (or commit on `main` and wait for **Lint, Build, and Test** to pass).

## 4. Add a New Block (Blocks 2..N)

Kesseler discovers blocks dynamically from `content/questions/B<N>.json` with zero code edits:

1. Add `content/questions/B<N>.json` (Standard, Hard, 30+30 disjoint Exam Forms A & B with `difficulty: "Exam"`, ≥1 reserve per unit).
2. Add `content/excerpts/B<N>.json` (100% active + reserve QIDs, scrubbed of controlled/OPR/course-code/PDF markers).
3. Add Block `<N>` terms and `questionEntry` mappings to `content/glossary.json` and block-scoped entries to `content/acronyms.json`.
4. Add `content/scholar/B<N>.json` covering 100% of Block `<N>` Glossary terms with integer `covers[].part` step indices and valid `picture` scenes.
5. Run `npm run lint && npm run build && npm test && npm run build` (confirm zero drift).
6. Push a feature branch, open a PR to `main`, wait for CI green, and merge.

## 5. Swap an Exam Item with a Reserve Item

1. Open `content/questions/B<N>.json`.
2. Move a same-unit replacement from `"reserves"` into `"questions"`.
3. Replace the retired QID with the replacement QID in `"examForms.forms.A"` or `"B"`.
4. Add the retired QID to `"questions"` in `content/disabled.json` (or move it to `"reserves"`).
5. Confirm `content/excerpts/B<N>.json` contains an excerpt for the replacement QID.
6. Run `npm run lint && npm run build && npm test` and merge via PR.

## 6. Roll Back a Release

`sw.js` accepts any valid manifest hash on rollback and does not lock returning browsers to a newer cache floor.

1. Run `git log -n 5 --oneline main` to find the faulty commit SHA.
2. Create a branch: `git checkout -b rollback-release main && git revert <sha>`.
3. Run `npm run lint && npm run build && npm test`.
4. Push, open a PR to `main`, and merge once CI passes.
