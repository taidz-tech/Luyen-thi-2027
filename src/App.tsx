/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { User, Exam, ExamAttempt, StudentAnswerValue, ExamNotification } from './types';
import { StorageService } from './services/storage';
import { auth, isBootstrappedAdminEmail } from './services/firebase';
import { CloudSyncService } from './services/cloudSync';
import { ParticlesBackground } from './components/ParticlesBackground';
import { Header } from './components/Header';
import { AuthModal } from './components/AuthModal';
import { ExamList } from './components/ExamList';
import { ExamRoom } from './components/ExamRoom';
import { ResultModal } from './components/ResultModal';
import { LeaderboardModal } from './components/LeaderboardModal';
import { MyHistory } from './components/MyHistory';
import { AdminDashboard } from './components/AdminDashboard';
import { KnowledgeGraphModal } from './components/KnowledgeGraphModal';
import { ErrorNotebookModal } from './components/ErrorNotebookModal';
import { VisionTutorModal } from './components/VisionTutorModal';
import { DocumentLibrary } from './components/DocumentLibrary';
import { AttendanceModal } from './components/AttendanceModal';
import { ExamScheduleSettingsModal } from './components/ExamScheduleSettingsModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { StudyWithMeModal } from './components/StudyWithMeModal';
import { AlertCircle, Check, CheckCircle2, Copy, ExternalLink, RefreshCw, ShieldAlert, X } from 'lucide-react';
import firestoreRulesRaw from '../firestore.rules?raw';
import { useTheme } from './utils/theme';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [currentView, setCurrentView] = useState<'exams' | 'admin' | 'my_history' | 'leaderboard' | 'documents'>('exams');
  const [exams, setExams] = useState<Exam[]>([]);
  const [booksCount, setBooksCount] = useState<number>(0);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [notifications, setNotifications] = useState<ExamNotification[]>([]);

  // Feedback toast & Firestore rules permission helper (only shown if authenticated project rules aren't published yet)
  const [authToast, setAuthToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [needsFirestoreRulesHelp, setNeedsFirestoreRulesHelp] = useState(false);
  const [copiedRules, setCopiedRules] = useState(false);

  // Advanced 2027 AI Suite Modals
  const [showKnowledgeGraph, setShowKnowledgeGraph] = useState(false);
  const [showErrorNotebook, setShowErrorNotebook] = useState(false);
  const [showVisionTutor, setShowVisionTutor] = useState(false);
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [showScheduleSettings, setShowScheduleSettings] = useState(false);
  const [showStudyWithMe, setShowStudyWithMe] = useState(false);

  // Active taking exam
  const [activeExam, setActiveExam] = useState<Exam | null>(null);

  // Result modal state
  const [activeResultAttempt, setActiveResultAttempt] = useState<ExamAttempt | null>(null);

  const autoMigratedUidRef = useRef<string | null>(null);

  const refreshData = () => {
    const nextExams = StorageService.getExams();
    const nextDocs = StorageService.getDocuments();
    setExams(nextExams);
    setBooksCount(nextDocs.length);
    setAttempts(StorageService.getAttempts());
    setNotifications(StorageService.getNotifications());

    // Keep server-side Daily 2:00 AM AI RAG store synced with latest exams & documents
    fetch('/api/ai/sync-catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documents: nextDocs.slice(0, 30).map((d) => ({
          id: d.id,
          title: d.title,
          subject: d.subject,
          content: (d.pages || []).map((p) => p.content).join('\n').slice(0, 4000) || d.description || '',
          updatedAt: d.updatedAt || d.createdAt,
        })),
        exams: nextExams.slice(0, 30).map((ex) => ({
          id: ex.id,
          title: ex.title,
          subject: ex.subject,
          updatedAt: ex.updatedAt || ex.createdAt,
          questions: (ex.questions || []).slice(0, 30).map((q) => ({
            id: q.id,
            prompt: q.prompt,
            explanation: q.explanation,
            difficulty: q.difficulty,
          })),
        })),
      }),
    }).catch(() => {});
  };

  // 1. Auth Readiness Gate & Local Storage Sync (never attaches Firestore listeners before user is authenticated)
  useEffect(() => {
    StorageService.init();
    refreshData();

    const handleSync = () => {
      refreshData();
    };

    const handleCloudMetrics = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      const errText = String(detail?.lastError || '').toLowerCase();
      if (errText.includes('missing or insufficient permissions') || errText.includes('permission-denied')) {
        setNeedsFirestoreRulesHelp(true);
      } else if (detail?.connected && !detail?.lastError) {
        setNeedsFirestoreRulesHelp(false);
      }
    };

    window.addEventListener('vact_exams_updated', handleSync);
    window.addEventListener('vact_documents_updated', handleSync);
    window.addEventListener('vact_cloud_metrics_updated', handleCloudMetrics);
    window.addEventListener('storage', handleSync);

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const syncedUser = await CloudSyncService.syncVerifiedUserProfileToFirestore(fbUser);
          StorageService.setCloudUserSession(syncedUser);
          setCurrentUser(syncedUser);

          if (fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email)) {
            CloudSyncService.fetchCloudUsersForAdmin()
              .then((cloudUsers) => StorageService.mergeCloudUsers(cloudUsers))
              .catch(() => {});

            if (autoMigratedUidRef.current !== fbUser.uid) {
              autoMigratedUidRef.current = fbUser.uid;
              StorageService.syncAllLocalAdminDataToCloud().catch((err) => {
                console.warn('Auto cloud sync notice:', err);
              });
            }
          } else {
            setCurrentView((prev) => (prev === 'admin' ? 'exams' : prev));
          }
        } catch (err) {
          console.warn('Cloud session restore notice:', err);
          const fallbackUser = CloudSyncService.buildAppUserFromFirebaseUser(fbUser);
          StorageService.setCloudUserSession(fallbackUser);
          setCurrentUser(fallbackUser);
        }
      } else {
        StorageService.setCurrentUser(null);
        setCurrentUser(null);
        setNeedsFirestoreRulesHelp(false);
        setCurrentView('exams');
        setActiveExam(null);
        setActiveResultAttempt(null);
      }
      setAuthReady(true);
    });

    return () => {
      window.removeEventListener('vact_exams_updated', handleSync);
      window.removeEventListener('vact_documents_updated', handleSync);
      window.removeEventListener('vact_cloud_metrics_updated', handleCloudMetrics);
      window.removeEventListener('storage', handleSync);
      unsubAuth();
    };
  }, []);

  // 2. Authenticated Cloud Sync Listeners (only runs once authReady && currentUser is signed in)
  useEffect(() => {
    if (!authReady || !currentUser) return;

    const unsubExams = CloudSyncService.subscribePublicExams((cloudExams) => {
      setNeedsFirestoreRulesHelp(false);
      StorageService.mergeCloudExams(cloudExams);
    });
    const unsubDocs = CloudSyncService.subscribePublicDocuments((cloudDocs) => {
      setNeedsFirestoreRulesHelp(false);
      StorageService.mergeCloudDocuments(cloudDocs);
    });
    const unsubAttempts = CloudSyncService.subscribePublicAttempts((cloudAttempts) => {
      StorageService.mergeCloudAttempts(cloudAttempts);
    });
    const unsubSchedules = CloudSyncService.subscribePublicSchedules((cloudSchedules) => {
      StorageService.mergeCloudSchedules(cloudSchedules);
    });

    StorageService.refreshFromCloudNow()
      .then(() => setNeedsFirestoreRulesHelp(false))
      .catch((err) => {
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('permission') || msg.includes('insufficient')) {
          setNeedsFirestoreRulesHelp(true);
        }
      });

    // Record daily student presence across devices (never marks admin as student)
    if (currentUser.role === 'user') {
      StorageService.recordDailyPresence(currentUser);
    }

    // For Admin, fetch complete cross-device attempts & attendance history
    if (currentUser.role === 'admin') {
      Promise.all([
        CloudSyncService.fetchAllAttemptsForAdmin(),
        CloudSyncService.fetchAttendanceForAdmin(),
      ])
        .then(([cloudAtts, cloudAttRecs]) => {
          if (cloudAtts.length > 0) StorageService.mergeCloudAttempts(cloudAtts);
          if (cloudAttRecs.length > 0) StorageService.mergeCloudAttendance(cloudAttRecs);
        })
        .catch(() => {});
    }

    return () => {
      unsubExams();
      unsubDocs();
      unsubAttempts();
      unsubSchedules();
    };
  }, [authReady, currentUser?.id]);

  const handleCopyFirestoreRules = async () => {
    try {
      await navigator.clipboard.writeText(firestoreRulesRaw);
      setCopiedRules(true);
      window.setTimeout(() => setCopiedRules(false), 3000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = firestoreRulesRaw;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedRules(true);
      window.setTimeout(() => setCopiedRules(false), 3000);
    }
  };

  const handleAuthSuccess = (user: User, welcomeNotice?: string) => {
    StorageService.setCloudUserSession(user);
    setCurrentUser(user);
    refreshData();
    if (welcomeNotice) {
      setAuthToast({ type: 'success', text: welcomeNotice });
      window.setTimeout(() => setAuthToast(null), 6500);
    }
  };

  const handleLogout = () => {
    StorageService.logout();
    setCurrentUser(null);
    setCurrentView('exams');
    setActiveExam(null);
    setActiveResultAttempt(null);
    setAuthToast(null);
  };

  // Start taking an exam
  const handleSelectExam = (exam: Exam) => {
    if (currentUser && currentUser.role === 'user') {
      StorageService.recordDailyPresence(currentUser, exam.title);
    }
    setActiveExam(exam);
  };

  const handleSelectExamById = (examId: string) => {
    const found = exams.find((e) => e.id === examId);
    if (found) {
      handleSelectExam(found);
    }
  };

  // Submit exam and grade
  const handleSubmitExam = (
    answers: Record<string, StudentAnswerValue>,
    timeSpentSeconds: number,
    meta?: { questionTimings?: Record<string, number>; tabSwitchCount?: number }
  ) => {
    if (!activeExam || !currentUser) return;

    const grading = StorageService.gradeExam(activeExam, answers);
    const timings = meta?.questionTimings;
    const enrichedBreakdown = timings
      ? grading.breakdown.map((b) => ({
          ...b,
          timeSpentSeconds: timings[b.questionId] ?? b.timeSpentSeconds,
        }))
      : grading.breakdown;

    const isOfficial = activeExam.examType === 'official';
    const now = Date.now();

    const newAttempt: ExamAttempt = {
      id: 'att-' + now + '-' + Math.random().toString(36).substring(2, 6),
      examId: activeExam.id,
      examTitle: activeExam.title,
      examType: activeExam.examType,
      category: activeExam.category,
      subject: activeExam.subject,
      userId: currentUser.id,
      userName: currentUser.name,
      userEmail: currentUser.email,
      userSchool: currentUser.school,
      score: grading.scaledScore,
      maxScore: grading.maxScore,
      rawScore: grading.rawScore,
      maxPossibleScore: grading.maxPossibleScore,
      timeSpentSeconds,
      submittedAt: now,
      answers,
      breakdown: enrichedBreakdown,
      ...(timings && Object.keys(timings).length > 0 ? { questionTimings: timings } : {}),
      ...(typeof meta?.tabSwitchCount === 'number' && meta.tabSwitchCount > 0
        ? { tabSwitchCount: meta.tabSwitchCount }
        : {}),
      officialLeaderboardUnlockAt: isOfficial ? now + 5 * 60 * 1000 : now,
      motivationalFeedback: grading.motivationalFeedback,
    };

    StorageService.saveAttempt(newAttempt);
    refreshData();
    setActiveExam(null);
    setActiveResultAttempt(newAttempt);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 relative font-sans transition-colors duration-200">
      {/* Dynamic ambient particles background */}
      <ParticlesBackground />

      {!authReady ? (
        <div className="relative z-10 min-h-screen flex items-center justify-center">
          <div className="flex items-center gap-3 px-5 py-3 rounded-2xl bg-white/95 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-sm text-amber-600 dark:text-amber-300 font-semibold shadow-xl">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span>Đang đồng bộ tài khoản &amp; kho đề thi đám mây...</span>
          </div>
        </div>
      ) : !currentUser ? (
        <AuthModal
          onAuthSuccess={handleAuthSuccess}
          totalExamsCount={exams.length}
          totalBooksCount={booksCount}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : activeExam ? (
        /* Test Room */
        <div className="app-theme-shell">
          <ExamRoom
            exam={activeExam}
            currentUser={currentUser}
            onExit={() => setActiveExam(null)}
            onSubmitExam={handleSubmitExam}
          />
        </div>
      ) : (
        /* Main Portal */
        <div className="app-theme-shell relative z-10 flex flex-col min-h-screen">
          <Header
            currentUser={currentUser}
            currentView={currentView}
            notifications={notifications}
            onChangeView={(v) => {
              if (v === 'admin' && currentUser.role !== 'admin') return;
              setCurrentView(v);
            }}
            onLogout={handleLogout}
            onSelectExamById={handleSelectExamById}
            onOpenKnowledgeGraph={() => setShowKnowledgeGraph(true)}
            onOpenErrorNotebook={() => setShowErrorNotebook(true)}
            onOpenVisionTutor={() => setShowVisionTutor(true)}
            onOpenAttendance={() => setShowAttendanceModal(true)}
            onOpenStudyWithMe={() => setShowStudyWithMe(true)}
            theme={theme}
            onToggleTheme={toggleTheme}
          />

          {/* Lightweight Toast & One-Time Firestore Rules Helper */}
          {(authToast || needsFirestoreRulesHelp) && (
            <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4 space-y-3">
              {authToast && (
                <div
                  role="status"
                  className={`px-4 py-3 rounded-2xl border text-xs sm:text-sm flex items-center justify-between gap-3 ${
                    authToast.type === 'success'
                      ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                      : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {authToast.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>{authToast.text}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAuthToast(null)}
                    aria-label="Đóng thông báo"
                    className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {needsFirestoreRulesHelp && (
                <div
                  role="alert"
                  className="p-4 rounded-2xl bg-amber-500/12 border border-amber-400/40 text-amber-100 text-xs sm:text-sm space-y-3 shadow-lg"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold text-amber-300">
                          Cần bấm Publish Luật Firestore trên dự án {CloudSyncService.getProjectId()} (chỉ làm 1 lần — 15 giây)
                        </div>
                        <p className="text-amber-100/85 text-xs mt-0.5 leading-relaxed">
                          Dự án Firebase cá nhân <code className="font-mono text-amber-300">{CloudSyncService.getProjectId()}</code> đang dùng luật mặc định chặn đồng bộ đề thi &amp; sách 3D. Bấm sao chép bộ luật chuẩn bên dưới, dán vào mục Firestore Rules rồi bấm <strong>Publish</strong> là toàn bộ thí sinh đồng bộ tức thì!
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNeedsFirestoreRulesHelp(false)}
                      aria-label="Đóng hướng dẫn Firestore Rules"
                      className="p-1 text-amber-200/75 hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyFirestoreRules}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer shadow"
                    >
                      {copiedRules ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedRules ? 'Đã sao chép Firestore Rules!' : 'Sao chép Firestore Rules (1 chạm)'}</span>
                    </button>
                    <a
                      href={`https://console.firebase.google.com/project/${encodeURIComponent(CloudSyncService.getProjectId())}/firestore/rules`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition shadow"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở Firestore Rules ({CloudSyncService.getProjectId()})</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}

          <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 pt-6">
            {currentView === 'exams' && (
              <ExamList
                exams={exams}
                attempts={attempts}
                notifications={notifications}
                currentUser={currentUser}
                onSelectExam={handleSelectExam}
                onOpenKnowledgeGraph={() => setShowKnowledgeGraph(true)}
                onOpenErrorNotebook={() => setShowErrorNotebook(true)}
                onOpenVisionTutor={() => setShowVisionTutor(true)}
                onOpenAttendance={() => setShowAttendanceModal(true)}
                onOpenScheduleSettings={() => setShowScheduleSettings(true)}
              />
            )}

            {currentView === 'documents' && (
              <DocumentLibrary currentUser={currentUser} />
            )}

            {currentView === 'admin' && currentUser.role === 'admin' && (
              <AdminDashboard
                currentUser={currentUser}
                exams={exams}
                attempts={attempts}
                onExamsUpdated={refreshData}
                onOpenAttendance={() => setShowAttendanceModal(true)}
              />
            )}

            {currentView === 'my_history' && (
              <MyHistory
                currentUser={currentUser}
                attempts={attempts}
                exams={exams}
                onSelectAttempt={(att) => setActiveResultAttempt(att)}
              />
            )}

            {currentView === 'leaderboard' && (
              <LeaderboardModal
                exams={exams}
                attempts={attempts}
                currentUser={currentUser}
                onClose={() => setCurrentView('exams')}
              />
            )}
          </main>

          {/* Footer */}
          <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md py-6 px-4 text-center text-xs text-slate-500 mt-auto">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
              <div>
                © 2027 Cổng Luyện Thi &amp; Thi Thử THPT Quốc Gia - V-ACT Hoàng Gia. All rights reserved.
              </div>
              <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
                <span>Chuẩn cấu trúc 2027 Bộ GD&amp;ĐT</span>
                <span>•</span>
                <span>ĐHQG TP.HCM &amp; Hà Nội</span>
                <span>•</span>
                <span>Gemini AI Engine</span>
              </div>
            </div>
          </footer>
        </div>
      )}

      {/* Result Modal if active */}
      {activeResultAttempt && (
        <div className="app-theme-shell">
          <ResultModal
            attempt={activeResultAttempt}
            exam={
              exams.find((e) => e.id === activeResultAttempt.examId) || {
                id: activeResultAttempt.examId,
                title: activeResultAttempt.examTitle,
                category: activeResultAttempt.category,
                subject: activeResultAttempt.subject,
                examType: activeResultAttempt.examType,
                timeMinutes: 45,
                totalPoints: activeResultAttempt.category === 'vact' ? 1200 : 10.0,
                description: '',
                questions: [],
                createdBy: '',
                createdAt: Date.now(),
              }
            }
            onRetake={() => {
              const found = exams.find((e) => e.id === activeResultAttempt.examId);
              setActiveResultAttempt(null);
              if (found) setActiveExam(found);
            }}
            onGoHome={() => setActiveResultAttempt(null)}
            onViewLeaderboard={() => {
              setActiveResultAttempt(null);
              setCurrentView('leaderboard');
            }}
          />
        </div>
      )}

      {/* 2027 AI Suite Modals */}
      {showKnowledgeGraph && currentUser && (
        <div className="app-theme-shell">
          <KnowledgeGraphModal
            currentUser={currentUser}
            onClose={() => setShowKnowledgeGraph(false)}
            onStartCustomExam={(customExam) => {
              setShowKnowledgeGraph(false);
              setActiveExam(customExam);
            }}
          />
        </div>
      )}

      {showErrorNotebook && currentUser && (
        <div className="app-theme-shell">
          <ErrorNotebookModal
            currentUser={currentUser}
            onClose={() => setShowErrorNotebook(false)}
            onStartCustomExam={(customExam) => {
              setShowErrorNotebook(false);
              setActiveExam(customExam);
            }}
          />
        </div>
      )}

      {showVisionTutor && currentUser && (
        <div className="app-theme-shell">
          <VisionTutorModal
            currentUser={currentUser}
            onClose={() => setShowVisionTutor(false)}
          />
        </div>
      )}

      {showAttendanceModal && currentUser && (
        <div className="app-theme-shell">
          <AttendanceModal
            currentUser={currentUser}
            onClose={() => setShowAttendanceModal(false)}
          />
        </div>
      )}

      {showScheduleSettings && (
        <div className="app-theme-shell">
          <ExamScheduleSettingsModal
            onClose={() => setShowScheduleSettings(false)}
            onSaved={refreshData}
          />
        </div>
      )}

      {showStudyWithMe && currentUser && (
        <div className="app-theme-shell">
          <StudyWithMeModal
            currentUser={currentUser}
            onClose={() => setShowStudyWithMe(false)}
          />
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
