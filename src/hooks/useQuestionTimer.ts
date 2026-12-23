import { useEffect, useRef, useState, useCallback } from 'react';

export interface QuestionTimerState {
  currentQuestionSeconds: number;
  getTimingsSnapshot: () => Record<string, number>;
  resetTimings: () => void;
}

/**
 * Tracks active seconds spent on each question while the exam tab is visible.
 * Pauses automatically when the document is hidden so idle/switched time doesn't inflate metrics.
 */
export function useQuestionTimer(questionId: string | undefined, paused = false): QuestionTimerState {
  const timingsRef = useRef<Record<string, number>>({});
  const [currentQuestionSeconds, setCurrentQuestionSeconds] = useState(0);

  useEffect(() => {
    if (!questionId) {
      setCurrentQuestionSeconds(0);
      return;
    }
    setCurrentQuestionSeconds(timingsRef.current[questionId] || 0);
  }, [questionId]);

  useEffect(() => {
    if (!questionId || paused) return;

    const interval = window.setInterval(() => {
      if (document.hidden) return;
      const next = (timingsRef.current[questionId] || 0) + 1;
      timingsRef.current[questionId] = next;
      setCurrentQuestionSeconds(next);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [questionId, paused]);

  const getTimingsSnapshot = useCallback((): Record<string, number> => {
    return { ...timingsRef.current };
  }, []);

  const resetTimings = useCallback(() => {
    timingsRef.current = {};
    setCurrentQuestionSeconds(0);
  }, []);

  return { currentQuestionSeconds, getTimingsSnapshot, resetTimings };
}
