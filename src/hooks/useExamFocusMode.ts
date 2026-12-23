import { useEffect, useState, useCallback } from 'react';

export interface ExamFocusModeState {
  isFullscreen: boolean;
  tabSwitchCount: number;
  warningVisible: boolean;
  dismissWarning: () => void;
  toggleFullscreen: () => Promise<void>;
  exitFullscreen: () => Promise<void>;
}

/**
 * Manages Fullscreen Focus Mode and counts tab-switching / visibility departures during timed exams.
 */
export function useExamFocusMode(enabled: boolean): ExamFocusModeState {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [warningVisible, setWarningVisible] = useState(false);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const handleVisibility = () => {
      if (document.hidden) {
        setTabSwitchCount((c) => c + 1);
        setWarningVisible(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [enabled]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by iframe sandbox or browser policy; fail quietly.
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore exit errors
    }
  }, []);

  const dismissWarning = useCallback(() => setWarningVisible(false), []);

  return {
    isFullscreen,
    tabSwitchCount,
    warningVisible,
    dismissWarning,
    toggleFullscreen,
    exitFullscreen,
  };
}
