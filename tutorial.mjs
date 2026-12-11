// Interactive first-visit Onboarding Tutorial for Kessel, ported from Sofos.
// Replayable anytime from Settings; supports keyboard ArrowLeft / ArrowRight navigation.
// Network: none. Credentials: none.

import { APP } from './settings.mjs';
import { escape } from './presentation.mjs';

export const TUTORIAL_KEY = `${APP.storagePrefix}tutorialDone`;

export const TUTORIAL_CARDS = Object.freeze([
  {
    id: 'welcome',
    tone: 'blue',
    title: 'Welcome to Kesseler',
    summary: 'Kesseler helps you master RF Transmission Operations with original practice questions, animated Scholar lessons, Glossary, Flashcards, SRS Drill, and timed Exams.',
    points: [
      'Use the four top tabs — Home, Practice, Learn, and Exam — to jump anywhere in one click.',
      'Switch between light and dark themes anytime from the sun/moon button in the header.',
    ],
  },
  {
    id: 'privacy',
    tone: 'scholar',
    title: 'Private and Device-Local',
    summary: 'All study history, flags, SRS intervals, and exam results stay on this device.',
    points: [
      'No account, login, or tracking cookies are required.',
      'Use Settings to download everything for offline study or reset local data.',
    ],
  },
  {
    id: 'practice',
    tone: 'blue',
    title: 'Practice: Quiz, Hard Mode, Flashcards & SRS',
    summary: 'Choose Assisted mode for timed hints and strike-outs, Unassisted for clean recall, or Hard Mode for tougher multi-step scenarios.',
    points: [
      'Flashcards let you browse key terms quickly.',
      'SRS Drill schedules due cards with Again / Hard / Good / Easy intervals.',
    ],
  },
  {
    id: 'learn',
    tone: 'scholar',
    title: 'Learn: Scholar & Glossary',
    summary: 'Every Glossary term maps to a Scholar lesson with plain-language explanations, animated diagrams, and interactive checks.',
    points: [
      'Click any highlighted term inside a question or rationale to inspect it immediately.',
    ],
  },
  {
    id: 'exam',
    tone: 'violet',
    title: 'Exam Mode & Review',
    summary: 'Take 30-question timed Exams (disjoint Forms A and B) with a 60-minute clock and 70% pass target.',
    points: [
      'Missed and Flagged items collect automatically for fast focused review.',
    ],
  },
]);

export function tutorialDone() {
  try {
    return globalThis.localStorage?.getItem(TUTORIAL_KEY) === 'true';
  } catch {
    return false;
  }
}

export function markTutorialDone() {
  try {
    globalThis.localStorage?.setItem(TUTORIAL_KEY, 'true');
  } catch {
    // Ignore storage errors.
  }
}

export function tutorialHtml(stepIndex = 0) {
  const idx = Math.max(0, Math.min(TUTORIAL_CARDS.length - 1, stepIndex));
  const card = TUTORIAL_CARDS[idx];
  const isLast = idx === TUTORIAL_CARDS.length - 1;
  return `
    <section class="panel tutorial-card" data-tone="${card.tone}" data-tutorial-step="${idx}">
      <p class="label">Getting Started · Step ${idx + 1} of ${TUTORIAL_CARDS.length}</p>
      <h1>${escape(card.title)}</h1>
      <p class="lede">${escape(card.summary)}</p>
      <ul class="tutorial-points">
        ${card.points.map(p => `<li>${escape(p)}</li>`).join('')}
      </ul>
      <div class="tutorial-dots" aria-hidden="true">
        ${TUTORIAL_CARDS.map((_, i) => `<span class="dot${i === idx ? ' active' : ''}"></span>`).join('')}
      </div>
      <div class="actions tutorial-actions">
        <button type="button" id="tut-prev"${idx === 0 ? ' disabled' : ''}>Back</button>
        <div class="tutorial-actions-right">
          ${isLast ? '' : '<button type="button" class="small" id="tut-skip">Skip</button>'}
          <button type="button" class="primary" id="tut-next">${isLast ? 'Start studying' : 'Next'}</button>
        </div>
      </div>
    </section>`;
}
