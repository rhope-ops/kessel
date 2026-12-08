// Dedicated Missed Review summary & launch screen for Kessel, ported from Sofos.
// Wraps Kessel's missed-question pool with clear empty state and direct practice launch.
// Network: none. Credentials: none.

import { escape } from './presentation.mjs';

export function missedListScreenHtml({ bank, block = null, missedIds = [] }) {
  const byId = new Map((bank?.questions || []).map(q => [q.id, q]));
  const items = missedIds
    .map(id => byId.get(id))
    .filter(q => q && (block == null || q.block === block.id));

  const header = `
    <div class="page-head">
      <p class="label">Review${block ? ` · Block ${block.id}` : ''}</p>
      <h1>Missed Questions</h1>
    </div>`;

  if (!items.length) {
    return `${header}
    <section class="panel empty-state">
      <h2>No missed questions right now</h2>
      <p class="muted">Questions you miss or reveal during Quiz or Exam sessions appear here for focused review.</p>
      <div class="actions">
        <button type="button" class="primary" id="missed-practice">Go to Practice</button>
      </div>
    </section>`;
  }

  const rows = items.slice(0, 50).map(q => {
    const correct = q.answers.find(a => a.id === q.correctAnswerId);
    return `
      <article class="panel review-item">
        <p class="label">Unit ${(q.units || [])[0] ?? 1} · ${escape(q.studyMode || 'Standard')}</p>
        <p class="review-stem">${escape(q.stem)}</p>
        ${correct ? `<p class="review-answer"><strong>Answer:</strong> ${escape(correct.text)}</p>` : ''}
        ${q.reviewCue ? `<p class="muted review-cue">${escape(q.reviewCue)}</p>` : ''}
      </article>`;
  }).join('');

  return `${header}
    <div class="actions review-toolbar">
      <button type="button" class="primary" id="start-missed-review">Practice ${items.length} missed question${items.length === 1 ? '' : 's'}</button>
      <button type="button" id="missed-practice">Back to Practice</button>
    </div>
    <div class="review-list">${rows}</div>`;
}
