/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { User, Exam, ExamAttempt, StudentAnswerValue, ExamNotification } from './types';
import { StorageService } from './services/storage';
import { auth, isBootstrappedAdminEmail, PRIMARY_ADMIN_EMAIL, PRIMARY_RENDER_DOMAIN } from './services/firebase';
import { CloudSyncService } from './services/cloudSync';
import { classifyFirebaseAuthError, ClassifiedAuthError } from './utils/pdfChunkUtils';
import { ParticlesBackground } from './components/ParticlesBackground';
import { Header } from './components/Header';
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
import { FirebaseDomainHelpBanner } from './components/FirebaseDomainHelpBanner';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export default function App() {
  // Zero-friction instant entry: never block visitors behind a mandatory login wall
  const [currentUser, setCurrentUser] = useState<User>(() => {
    StorageService.init();
    return StorageService.resolveInitialPortalUser();
  });
  const [currentView, setCurrentView] = useState<'exams' | 'admin' | 'my_history' | 'leaderboard' | 'documents'>('exams');
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [notifications, setNotifications] = useState<ExamNotification[]>([]);

  // Lightweight 1-click Google sign-in feedback
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [authToast, setAuthToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [domainAuthHelp, setDomainAuthHelp] = useState<ClassifiedAuthError | null>(null);

  // Advanced 2027 AI Suite Modals
  const [showKnowledgeGraph, setShowKnowledgeGraph] = useState(false);
  const [showErrorNotebook, setShowErrorNotebook] = useState(false);
  const [showVisionTutor, setShowVisionTutor] = useState(false);
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [showScheduleSettings, setShowScheduleSettings] = useState(false);

  // Active taking exam
  const [activeExam, setActiveExam] = useState<Exam | null>(null);

  // Result modal state
  const [activeResultAttempt, setActiveResultAttempt] = useState<ExamAttempt | null>(null);

  const autoMigratedUidRef = useRef<string | null>(null);

  // Initial load & live real-time sync (Firebase Firestore + localStorage + IndexedDB)
  useEffect(() => {
    StorageService.init();
    refreshData();

    const handleSync = () => {
      refreshData();
    };

    window.addEventListener('vact_exams_updated', handleSync);
    window.addEventListener('storage', handleSync);

    // Subscribe to real-time shared cloud catalog so EVERY student on ANY device / Render sees Admin's exams & 3D E-Books immediately without signing in
    const unsubExams = CloudSyncService.subscribePublicExams((cloudExams) => {
      StorageService.mergeCloudExams(cloudExams);
    });
    const unsubDocs = CloudSyncService.subscribePublicDocuments((cloudDocs) => {
      StorageService.mergeCloudDocuments(cloudDocs);
    });
    const unsubAttempts = CloudSyncService.subscribePublicAttempts((cloudAttempts) => {
      StorageService.mergeCloudAttempts(cloudAttempts);
    });
    const unsubSchedules = CloudSyncService.subscribePublicSchedules((cloudSchedules) => {
      StorageService.mergeCloudSchedules(cloudSchedules);
    });

    // Immediate one-shot cloud fetch on startup so fresh devices / Render cold starts render cloud catalog right away
    StorageService.refreshFromCloudNow().catch((err) => {
      console.warn('Initial cloud catalog pull notice:', err);
    });

    // Listen for Firebase Auth state -> strictly preserve single-Admin (nguyenthetai0309@gmail.com) session across reloads
    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && fbUser.emailVerified && isBootstrappedAdminEmail(fbUser.email)) {
        try {
          const syncedUser = await CloudSyncService.syncVerifiedUserProfileToFirestore(fbUser);
          StorageService.setCloudUserSession(syncedUser);
          setCurrentUser(syncedUser);
        } catch (err) {
          console.warn('Cloud session restore notice:', err);
        }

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
        if (fbUser) {
          void CloudSyncService.signOutCloud();
        }
        // All students & visitors stay cleanly in zero-login Guest Mode and see 100% of Cloud-synced exams & 3D E-Books
        const guest = StorageService.getOrCreateGuestUser();
        StorageService.setCurrentUser(guest);
        setCurrentUser(guest);
        setCurrentView((prev) => (prev === 'admin' ? 'exams' : prev));
      }
    });

    return () => {
      window.removeEventListener('vact_exams_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      unsubExams();
      unsubDocs();
      unsubAttempts();
      unsubSchedules();
      unsubAuth();
    };
  }, []);

  const refreshData = () => {
    setExams(StorageService.getExams());
    setAttempts(StorageService.getAttempts());
    setNotifications(StorageService.getNotifications());
  };

  const handleGoogleSignIn = async () => {
    setAuthToast(null);
    setDomainAuthHelp(null);
    setGoogleAuthLoading(true);
    try {
      const cloudUser = await CloudSyncService.signInWithGoogle();
      if (cloudUser.role !== 'admin') {
        await CloudSyncService.signOutCloud();
        const guest = StorageService.getOrCreateGuestUser();
        StorageService.setCurrentUser(guest);
        setCurrentUser(guest);
        setAuthToast({
          type: 'error',
          text: `Cổng đăng nhập này dành riêng cho Quản Trị Viên (${PRIMARY_ADMIN_EMAIL}). Thí sinh không cần đăng nhập — bạn đã có thể làm mọi đề thi và đọc toàn bộ sách 3D ngay!`,
        });
        return;
      }
      StorageService.setCloudUserSession(cloudUser);
      setCurrentUser(cloudUser);
      refreshData();
      setAuthToast({
        type: 'success',
        text: `Đã kết nối Quản Trị Đám Mây (${PRIMARY_ADMIN_EMAIL})! Chỉ cần đăng nhập 1 lần — mọi đề thi & sách 3D tự đồng bộ tới toàn bộ thí sinh & mọi thiết bị.`,
      });
      window.setTimeout(() => setAuthToast(null), 6000);
    } catch (err: any) {
      const host =
        typeof window !== 'undefined' && window.location.hostname
          ? window.location.hostname
          : PRIMARY_RENDER_DOMAIN;
      const classified = classifyFirebaseAuthError(
        err,
        host,
        CloudSyncService.getProjectId()
      );
      if (classified.needsAuthorizedDomain) {
        setDomainAuthHelp(classified);
      } else if (classified.code !== 'auth/popup-closed-by-user') {
        setAuthToast({ type: 'error', text: classified.message });
      }
    } finally {
      setGoogleAuthLoading(false);
    }
  };

  const handleUpdateGuestProfile = (name: string, school: string) => {
    const updated = StorageService.updateGuestProfile(name, school);
    setCurrentUser(updated);
    setAuthToast({
      type: 'success',
      text: `Đã cập nhật tên thí sinh: ${updated.name} (${updated.school}).`,
    });
    window.setTimeout(() => setAuthToast(null), 3500);
  };

  const handleLogout = () => {
    const guest = StorageService.logout();
    setCurrentUser(guest);
    setCurrentView('exams');
    setActiveExam(null);
    setActiveResultAttempt(null);
    setAuthToast({
      type: 'success',
      text: 'Đã đăng xuất Google — bạn vẫn có thể làm đề và đọc sách 3D tự do ngay lập tức.',
    });
    window.setTimeout(() => setAuthToast(null), 4000);
  };

  // Start taking an exam
  const handleSelectExam = (exam: Exam) => {
    setActiveExam(exam);
  };

  const handleSelectExamById = (examId: string) => {
    const found = exams.find((e) => e.id === examId);
    if (found) {
      setActiveExam(found);
    }
  };

  // Submit exam and grade
  const handleSubmitExam = (
    answers: Record<string, StudentAnswerValue>,
    timeSpentSeconds: number
  ) => {
    if (!activeExam || !currentUser) return;

    const grading = StorageService.gradeExam(activeExam, answers);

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
      breakdown: grading.breakdown,
      officialLeaderboardUnlockAt: isOfficial ? now + 5 * 60 * 1000 : now,
      motivationalFeedback: grading.motivationalFeedback,
    };

    StorageService.saveAttempt(newAttempt);
    refreshData();
    setActiveExam(null);
    setActiveResultAttempt(newAttempt);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 relative font-sans">
      {/* Dynamic ambient particles background */}
      <ParticlesBackground />

      {activeExam ? (
        /* Test Room */
        <ExamRoom
          exam={activeExam}
          currentUser={currentUser}
          onExit={() => setActiveExam(null)}
          onSubmitExam={handleSubmitExam}
        />
      ) : (
        /* Main Portal — Instant Zero-Login Access */
        <div className="relative z-10 flex flex-col min-h-screen">
          <Header
            currentUser={currentUser}
            currentView={currentView}
            notifications={notifications}
            googleAuthLoading={googleAuthLoading}
            onChangeView={(v) => {
              if (v === 'admin' && currentUser.role !== 'admin') return;
              setCurrentView(v);
            }}
            onGoogleSignIn={handleGoogleSignIn}
            onUpdateGuestProfile={handleUpdateGuestProfile}
            onLogout={handleLogout}
            onSelectExamById={handleSelectExamById}
            onOpenKnowledgeGraph={() => setShowKnowledgeGraph(true)}
            onOpenErrorNotebook={() => setShowErrorNotebook(true)}
            onOpenVisionTutor={() => setShowVisionTutor(true)}
            onOpenAttendance={() => setShowAttendanceModal(true)}
          />

          {/* Lightweight Toast / Render Authorized Domain Helper */}
          {(authToast || domainAuthHelp) && (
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

              {domainAuthHelp && (
                <FirebaseDomainHelpBanner
                  mode="authorized-domain"
                  hostname={domainAuthHelp.hostname}
                  consoleUrl={domainAuthHelp.consoleUrl}
                  onDismiss={() => setDomainAuthHelp(null)}
                />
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
          <footer className="border-t border-slate-800/80 bg-slate-950/80 backdrop-blur-md py-6 px-4 text-center text-xs text-slate-500 mt-auto">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
              <div>
                © 2027 Cổng Luyện Thi & Thi Thử THPT Quốc Gia - V-ACT Hoàng Gia. All rights reserved.
              </div>
              <div className="flex items-center gap-3 text-slate-400">
                <span>Chuẩn cấu trúc 2027 Bộ GD&ĐT</span>
                <span>•</span>
                <span>ĐHQG TP.HCM & Hà Nội</span>
                <span>•</span>
                <span>Gemini AI Engine</span>
              </div>
            </div>
          </footer>
        </div>
      )}

      {/* Result Modal if active */}
      {activeResultAttempt && (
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
      )}

      {/* 2027 AI Suite Modals */}
      {showKnowledgeGraph && (
        <KnowledgeGraphModal
          currentUser={currentUser}
          onClose={() => setShowKnowledgeGraph(false)}
          onStartCustomExam={(customExam) => {
            setShowKnowledgeGraph(false);
            setActiveExam(customExam);
          }}
        />
      )}

      {showErrorNotebook && (
        <ErrorNotebookModal
          currentUser={currentUser}
          onClose={() => setShowErrorNotebook(false)}
          onStartCustomExam={(customExam) => {
            setShowErrorNotebook(false);
            setActiveExam(customExam);
          }}
        />
      )}

      {showVisionTutor && (
        <VisionTutorModal
          currentUser={currentUser}
          onClose={() => setShowVisionTutor(false)}
        />
      )}

      {showAttendanceModal && (
        <AttendanceModal
          currentUser={currentUser}
          onClose={() => setShowAttendanceModal(false)}
        />
      )}

      {showScheduleSettings && (
        <ExamScheduleSettingsModal
          onClose={() => setShowScheduleSettings(false)}
          onSaved={refreshData}
        />
      )}
    </div>
  );
}
