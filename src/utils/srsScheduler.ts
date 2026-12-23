import type { ErrorNotebookItem, SrsRating } from '../types';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;

export interface SrsUpdateResult {
  interval: number;
  easeFactor: number;
  repetitions: number;
  nextReviewDate: number;
  lastReviewedAt: number;
  lastRating: SrsRating;
  mastered: boolean;
  resolved: boolean;
  masteredAt?: number;
}

/**
 * Computes the next SM-2 review schedule for an Error Notebook item.
 * Strict requirement: Once a student reviews a question and answers it correctly
 * (or confirms mastery with `markMasteredOnCorrect`), `mastered` is set to `true`
 * so it is permanently skipped and never reappears in Daily Review / Error Notebook.
 */
export function computeNextSrsState(
  item: Pick<ErrorNotebookItem, 'interval' | 'easeFactor' | 'repetitions' | 'mastered'>,
  rating: SrsRating,
  nowMs: number = Date.now(),
  answeredCorrectly: boolean = false
): SrsUpdateResult {
  const prevInterval = typeof item.interval === 'number' && item.interval > 0 ? item.interval : 0;
  const prevEase =
    typeof item.easeFactor === 'number' && item.easeFactor >= MIN_EASE_FACTOR
      ? item.easeFactor
      : DEFAULT_EASE_FACTOR;
  const prevReps = typeof item.repetitions === 'number' && item.repetitions >= 0 ? item.repetitions : 0;

  let interval = 1;
  let easeFactor = prevEase;
  let repetitions = prevReps;

  if (rating === 'forgot') {
    repetitions = 0;
    interval = 1;
    easeFactor = Math.max(MIN_EASE_FACTOR, Number((prevEase - 0.2).toFixed(2)));
  } else if (rating === 'hard') {
    repetitions = prevReps === 0 ? 1 : prevReps + 1;
    interval = prevInterval <= 1 ? 1 : Math.max(2, Math.round(prevInterval * 1.2));
    easeFactor = Math.max(MIN_EASE_FACTOR, Number((prevEase - 0.15).toFixed(2)));
  } else if (rating === 'good') {
    repetitions = prevReps + 1;
    if (repetitions === 1) interval = 1;
    else if (repetitions === 2) interval = 3;
    else interval = Math.max(4, Math.round(prevInterval * prevEase));
    easeFactor = Number(prevEase.toFixed(2));
  } else {
    // easy
    repetitions = prevReps + 1;
    if (repetitions === 1) interval = 4;
    else interval = Math.max(5, Math.round(Math.max(prevInterval, 2) * prevEase * 1.3));
    easeFactor = Number((prevEase + 0.15).toFixed(2));
  }

  const mastered = answeredCorrectly || rating === 'easy';
  const nextReviewDate = nowMs + interval * DAY_MS;

  return {
    interval,
    easeFactor,
    repetitions,
    nextReviewDate,
    lastReviewedAt: nowMs,
    lastRating: rating,
    mastered,
    resolved: mastered,
    masteredAt: mastered ? nowMs : undefined,
  };
}

/**
 * Returns ONLY unmastered active items (items reviewed & answered correctly are permanently hidden).
 */
export function getActiveErrorItems(items: ErrorNotebookItem[]): ErrorNotebookItem[] {
  return items.filter((item) => !item.mastered && !item.resolved);
}

/**
 * Returns active unmastered items that are due for review today (or never scheduled yet).
 */
export function getDueReviewItems(
  items: ErrorNotebookItem[],
  nowMs: number = Date.now()
): ErrorNotebookItem[] {
  return getActiveErrorItems(items)
    .filter((item) => !item.nextReviewDate || item.nextReviewDate <= nowMs)
    .sort((a, b) => (a.nextReviewDate || a.addedAt) - (b.nextReviewDate || b.addedAt));
}

/**
 * Formats remaining time until next review date in concise Vietnamese.
 */
export function formatSrsIntervalLabel(item: ErrorNotebookItem, nowMs: number = Date.now()): string {
  if (item.mastered || item.resolved) return 'Đã thành thạo';
  if (!item.nextReviewDate || item.nextReviewDate <= nowMs) return 'Cần ôn hôm nay';
  const days = Math.max(1, Math.ceil((item.nextReviewDate - nowMs) / DAY_MS));
  return `Ôn lại sau ${days} ngày`;
}
