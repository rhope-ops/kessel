// Spaced-repetition (SM-2) engine for Kessel SRS Drill.
// Stores per-card scheduling state under kessel:srs in localStorage.
// Network: none. Credentials: none.

import { APP } from './settings.mjs';

export const SRS_KEY = `${APP.storagePrefix}srs`;

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;

function readRaw() {
  try {
    const text = globalThis.localStorage?.getItem(SRS_KEY);
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function loadSrs() {
  return readRaw();
}

export function saveSrs(map) {
  try {
    globalThis.localStorage?.setItem(SRS_KEY, JSON.stringify(map || {}));
  } catch {
    // Ignore quota/storage errors in private browsing.
  }
}

export function getCardState(cardId, srsMap = null) {
  const map = srsMap || loadSrs();
  const entry = map[cardId];
  if (!entry || typeof entry !== 'object') {
    return { reps: 0, intervalDays: 0, ease: DEFAULT_EASE, dueAt: 0, known: false, lastRating: null };
  }
  return {
    reps: Number(entry.reps) || 0,
    intervalDays: Number(entry.intervalDays) || 0,
    ease: Math.max(MIN_EASE, Number(entry.ease) || DEFAULT_EASE),
    dueAt: Number(entry.dueAt) || 0,
    known: Boolean(entry.known),
    lastRating: entry.lastRating || null,
  };
}

function nextSchedule(st, rating, now) {
  let { reps, intervalDays, ease } = st;
  if (rating === 'again') {
    reps = 0;
    intervalDays = 0;
    ease = Math.max(MIN_EASE, ease - 0.2);
    return { reps, intervalDays, ease, dueAt: now + 10 * 60 * 1000, known: false, lastRating: rating };
  }
  if (rating === 'hard') {
    reps = Math.max(1, reps);
    intervalDays = intervalDays ? Math.max(1, Math.round(intervalDays * 1.2)) : 1;
    ease = Math.max(MIN_EASE, ease - 0.15);
    return { reps, intervalDays, ease, dueAt: now + intervalDays * DAY_MS, known: false, lastRating: rating };
  }
  if (rating === 'good') {
    reps += 1;
    intervalDays = reps === 1 ? 1 : reps === 2 ? 4 : Math.max(1, Math.round(intervalDays * ease));
    return { reps, intervalDays, ease, dueAt: now + intervalDays * DAY_MS, known: intervalDays >= 7, lastRating: rating };
  }
  // easy
  reps += 1;
  intervalDays = reps === 1 ? 4 : Math.max(2, Math.round((intervalDays || 1) * ease * 1.3));
  ease = Math.min(3.0, ease + 0.15);
  return { reps, intervalDays, ease, dueAt: now + intervalDays * DAY_MS, known: true, lastRating: 'easy' };
}

export function formatInterval(days, rating) {
  if (rating === 'again' || days <= 0) return '10m';
  if (days === 1) return '1d';
  if (days < 30) return `${days}d`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months}mo`;
}

export function previewIntervals(cardId, srsMap = null) {
  const st = getCardState(cardId, srsMap);
  const now = Date.now();
  return {
    again: formatInterval(nextSchedule(st, 'again', now).intervalDays, 'again'),
    hard: formatInterval(nextSchedule(st, 'hard', now).intervalDays, 'hard'),
    good: formatInterval(nextSchedule(st, 'good', now).intervalDays, 'good'),
    easy: formatInterval(nextSchedule(st, 'easy', now).intervalDays, 'easy'),
  };
}

export function rateCard(cardId, rating, now = Date.now()) {
  const map = loadSrs();
  const next = nextSchedule(getCardState(cardId, map), rating, now);
  map[cardId] = next;
  saveSrs(map);
  return next;
}

export function isDue(cardId, now = Date.now(), srsMap = null) {
  const st = getCardState(cardId, srsMap);
  return st.dueAt === 0 || st.dueAt <= now;
}

export function isKnown(cardId, srsMap = null) {
  return getCardState(cardId, srsMap).known;
}

export function getDueCards(cards = [], now = Date.now(), srsMap = null) {
  const map = srsMap || loadSrs();
  return cards.filter(c => isDue(c.id || c.questionId, now, map));
}

export function getMasterySummary(cards = [], now = Date.now(), srsMap = null) {
  const map = srsMap || loadSrs();
  let mastered = 0;
  let learning = 0;
  let due = 0;
  let unseen = 0;
  for (const c of cards) {
    const id = c.id || c.questionId;
    const st = getCardState(id, map);
    if (st.reps === 0 && !st.lastRating) unseen++;
    else if (st.known) mastered++;
    else learning++;
    if (st.dueAt === 0 || st.dueAt <= now) due++;
  }
  return { total: cards.length, mastered, learning, unseen, due };
}

export function markKnown(cardId, knownFlag = true, now = Date.now()) {
  const map = loadSrs();
  const st = getCardState(cardId, map);
  map[cardId] = {
    ...st,
    known: Boolean(knownFlag),
    intervalDays: knownFlag ? Math.max(7, st.intervalDays) : 0,
    dueAt: knownFlag ? now + Math.max(7, st.intervalDays) * DAY_MS : now,
  };
  saveSrs(map);
  return map[cardId];
}

export function resetSrs() {
  try {
    globalThis.localStorage?.removeItem(SRS_KEY);
  } catch {
    // Ignore storage errors.
  }
}
