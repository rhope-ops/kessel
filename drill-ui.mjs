// Dedicated Spaced Repetition (SRS) Drill UI for Kessel, ported from Sofos.
// Separates active SRS recall from Flashcards browse, using glossary-derived cards.
// Network: none. Credentials: none.

import { escape } from './presentation.mjs';
import { getDueCards, getMasterySummary, loadSrs, previewIntervals, rateCard } from './srs.mjs';

export function buildDrillQueue(entries = [], blockId = null, { includeAll = false, now = Date.now() } = {}) {
  const scoped = entries.filter(e => blockId == null || e.block === blockId);
  const cards = scoped.map(e => ({
    id: `term:${e.id}`,
    termId: e.id,
    term: e.term,
    short: e.short,
    unit: e.unit,
    block: e.block,
    aliases: e.aliases || [],
  }));
  const srsMap = loadSrs();
  const summary = getMasterySummary(cards, now, srsMap);
  const due = includeAll ? cards : getDueCards(cards, now, srsMap);
  return { cards, queue: due, summary, srsMap };
}

export function drillScreenHtml({ block, queue, index = 0, flipped = false, summary, srsMap, includeAll = false }) {
  const pct = summary.total ? Math.round((summary.mastered / summary.total) * 100) : 0;
  const header = `
    <div class="page-head">
      <p class="label">Practice · Block ${block?.id ?? 1} · Spaced Repetition</p>
      <h1>SRS Drill</h1>
    </div>
    <div class="srs-summary panel" aria-label="Mastery summary">
      <div class="srs-metrics">
        <span><strong>${summary.due}</strong> due</span>
        <span><strong>${summary.learning}</strong> learning</span>
        <span><strong>${summary.mastered}</strong> mastered (${pct}%)</span>
        <span><strong>${summary.total}</strong> total</span>
      </div>
      <div class="srs-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Mastered percentage">
        <span style="width:${pct}%"></span>
      </div>
    </div>`;

  if (!summary.total) {
    return `${header}
    <section class="panel empty-state">
      <h2>No cards available yet</h2>
      <p class="muted">Block ${block?.id ?? 1} has no Glossary terms loaded for SRS Drill. Open Learn to explore available study material.</p>
      <div class="actions"><button type="button" class="primary" id="drill-back">Back to Practice</button></div>
    </section>`;
  }

  if (!queue.length || index >= queue.length) {
    return `${header}
    <section class="panel empty-state">
      <h2>All caught up</h2>
      <p class="muted">You have zero cards due right now in Block ${block?.id ?? 1}. Return later as intervals mature, or practice all cards now.</p>
      <div class="actions">
        <button type="button" class="primary" id="drill-all">Practice all ${summary.total} cards</button>
        <button type="button" id="drill-back">Back to Practice</button>
      </div>
    </section>`;
  }

  const card = queue[index];
  const iv = previewIntervals(card.id, srsMap);
  return `${header}
    <article class="panel srs-card" data-srs-card="${escape(card.id)}">
      <div class="srs-card-meta">
        <span class="label">Unit ${card.unit} · Card ${index + 1} of ${queue.length}${includeAll ? ' (All)' : ''}</span>
        <button type="button" class="ghost-btn" data-open-term="${escape(card.termId)}">Open in Glossary</button>
      </div>
      <h2 class="srs-term">${escape(card.term)}</h2>
      ${card.aliases.length ? `<p class="muted srs-aliases">Also known as: ${escape(card.aliases.join(', '))}</p>` : ''}
      ${flipped ? `
        <div class="srs-answer">
          <p>${escape(card.short)}</p>
        </div>
        <div class="srs-ratings" role="group" aria-label="Rate your recall">
          <button type="button" class="srs-rate srs-again" data-srs-rate="again"><span>Again</span><small>${iv.again}</small></button>
          <button type="button" class="srs-rate srs-hard" data-srs-rate="hard"><span>Hard</span><small>${iv.hard}</small></button>
          <button type="button" class="srs-rate srs-good" data-srs-rate="good"><span>Good</span><small>${iv.good}</small></button>
          <button type="button" class="srs-rate srs-easy" data-srs-rate="easy"><span>Easy</span><small>${iv.easy}</small></button>
        </div>
        <p class="muted srs-hint">Shortcuts: 1 Again · 2 Hard · 3 Good · 4 Easy</p>
      ` : `
        <div class="actions srs-reveal-row">
          <button type="button" class="primary" id="drill-flip">Show definition</button>
        </div>
        <p class="muted srs-hint">Press Space or Enter to reveal</p>
      `}
    </article>
    <div class="navrow actions">
      <button type="button" id="drill-back">Back to Practice</button>
    </div>`;
}

export function applyDrillRating(cardId, rating) {
  return rateCard(cardId, rating);
}
