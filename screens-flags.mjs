// Dedicated Flagged Items screen for Kessel, ported from Sofos.
// Displays flagged questions and cards with inline note editing, unflagging, and quiz launch.
// Network: none. Credentials: none.

import { escape } from './presentation.mjs';

const idBlock = id => {
  const m = typeof id === 'string' && /^B(\d+)-/.exec(id);
  return m ? Number(m[1]) : null;
};

export function collectFlaggedItems(flags = {}, bank = null, blockId = null) {
  const byId = new Map((bank?.questions || []).map(q => [q.id, q]));
  const items = [];
  for (const [key, entry] of Object.entries(flags || {})) {
    if (!entry || typeof entry !== 'object') continue;
    const qid = entry.questionId || entry.question || null;
    const q = qid ? byId.get(qid) : null;
    const itemBlock = q?.block ?? (Number.isInteger(entry.block) ? entry.block : idBlock(qid));
    if (blockId != null && itemBlock != null && itemBlock !== blockId) continue;
    const isCard = entry.target === 'card' || Boolean(entry.card);
    items.push({
      key,
      entry,
      question: q,
      kind: isCard ? 'card' : 'question',
      note: entry.note || '',
      updatedAt: entry.at || entry.updatedAt || '',
    });
  }
  return items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function flaggedScreenHtml({ items = [], block = null }) {
  const qCount = items.filter(x => x.kind === 'question' && x.question).length;
  const header = `
    <div class="page-head">
      <p class="label">Review${block ? ` · Block ${block.id}` : ''}</p>
      <h1>Flagged Items</h1>
    </div>`;

  if (!items.length) {
    return `${header}
    <section class="panel empty-state">
      <h2>No flagged items yet</h2>
      <p class="muted">Flag any question or flashcard during practice to save it here with your notes.</p>
      <div class="actions">
        <button type="button" class="primary" id="flagged-practice">Go to Practice</button>
      </div>
    </section>`;
  }

  const rows = items.map(item => {
    const title = item.kind === 'card'
      ? (item.entry.card?.text || item.question?.stem || item.entry.questionId || item.key)
      : (item.question?.stem || item.entry.questionId || item.entry.question || item.key);
    const meta = item.question
      ? `Block ${item.question.block} · Unit ${(item.question.units || [])[0] ?? 1} · ${item.question.studyMode || 'Standard'}`
      : (item.kind === 'card' ? 'Flashcard' : 'Archived item');
    return `
      <article class="panel flag-row" data-flag-row="${escape(item.key)}">
        <div class="flag-row-head">
          <span class="label">${escape(meta)}</span>
          <button type="button" class="ghost-btn danger" data-unflag-key="${escape(item.key)}">Remove flag</button>
        </div>
        <p class="flag-stem">${escape(title)}</p>
        <label class="field">
          <span class="label">Your note</span>
          <textarea class="flag-note-input" rows="2" data-flag-note="${escape(item.key)}" placeholder="Add a study note…">${escape(item.note)}</textarea>
        </label>
      </article>`;
  }).join('');

  return `${header}
    <div class="actions flag-toolbar">
      ${qCount ? `<button type="button" class="primary" id="quiz-flagged">Quiz ${qCount} flagged question${qCount === 1 ? '' : 's'}</button>` : ''}
      <button type="button" id="flagged-practice">Back to Practice</button>
    </div>
    <div class="flag-list">${rows}</div>`;
}
