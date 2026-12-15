# Kessel

Device-local practice, Scholar lessons, Glossary, Flashcards, Spaced Repetition (SRS) Drill, and timed Exams for Radio Frequency (RF) Transmission Operations.

- **Live site:** https://kesseler.pages.dev/
- **Runtime:** Zero-dependency static ES modules + Node 22 build/lint/test pipeline.
- **Privacy:** All progress, scores, flags, SRS intervals, and exam history stay in local browser storage (`kessel:*`).

## Local Development

```bash
npm run lint
npm run build
npm test
```

## Adding Future Blocks

Drop `content/questions/B<N>.json`, `content/excerpts/B<N>.json`, and `content/scholar/B<N>.json` (plus any new Glossary/Acronym entries) into `content/`, then run `npm run lint && npm run build && npm test`. The build and linter auto-discover all `B<N>.json` blocks with zero code edits.
