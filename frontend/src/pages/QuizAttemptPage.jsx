import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import API from '../api';
import {
  Clock,
  AlertCircle,
  CheckCircle2,
  Cloud,
  Code2,
  Play,
  RotateCcw,
  WifiOff,
  AlertTriangle,
  X,
  FileQuestion,
  Save,
  ChevronLeft,
  ChevronRight,
  Eye,
} from 'lucide-react';
import toast from 'react-hot-toast';

const QuizCodeEditor = React.lazy(() => import('../components/QuizCodeEditor'));

function buildPreviewDocument(code, lang) {
  if (lang === 'react') {
    const cleanedReactCode = String(code || '')
      .replace(/^\s*import\s+[^;\n]+;?\s*$/gm, '')
      .replace(/^\s*export\s+default\s+/gm, '')
      .replace(/^\s*export\s+/gm, '');
    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
    <script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
    <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
    <script src="https://cdn.tailwindcss.com"></script>
    <style>body { font-family: sans-serif; padding: 12px; margin: 0; background: #fff; color: #111; }</style>
  </head>
  <body>
    <div id="root"></div>
    <script type="text/babel">
      try {
        ${cleanedReactCode}
        if (typeof App !== 'undefined') {
          ReactDOM.createRoot(document.getElementById('root')).render(<App />);
        }
      } catch(e) {
        document.getElementById('root').innerHTML = '<div style="color:red;font-family:monospace;padding:10px;">Runtime Error: ' + e.message + '</div>';
      }
    </script>
  </body>
</html>`;
  }
  if (lang === 'javascript') {
    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>body { font-family: monospace; padding: 12px; margin: 0; background: #0f172a; color: #4ade80; white-space: pre-wrap; font-size: 13px; line-height: 1.5; }</style>
  </head>
  <body>
    <div id="log"></div>
    <script>
      const logEl = document.getElementById('log');
      const log = (...args) => { logEl.innerText += args.join(' ') + '\\n'; };
      console.log = log;
      console.error = (...args) => { logEl.innerHTML += '<span style="color:#f87171;">' + args.join(' ') + '</span>\\n'; };
      try {
        ${code || ''}
      } catch(e) {
        console.error('Error: ' + e.message);
      }
    </script>
  </body>
</html>`;
  }
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>body { font-family: sans-serif; margin: 0; padding: 12px; box-sizing: border-box; }</style>
  </head>
  <body>
    ${code || ''}
  </body>
</html>`;
}

const QuizAttemptPage = () => {
  const { quizId } = useParams();
  const navigate = useNavigate();

  const student = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('studentInfo'));
    } catch {
      return null;
    }
  }, []);

  const storageKey = useMemo(
    () => (student ? `quiz_draft_${quizId}_${student.studentId}` : null),
    [quizId, student]
  );

  const [quiz, setQuiz] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [attemptInfo, setAttemptInfo] = useState(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [userAnswers, setUserAnswers] = useState([]);
  const [timeLeft, setTimeLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [syncState, setSyncState] = useState('saved'); // 'saved' | 'saving' | 'offline'

  // Offline, Coding & Confirmation Modal states
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [codeTab, setCodeTab] = useState('code'); // 'code' | 'preview'
  const [codeViewMode, setCodeViewMode] = useState('split'); // 'split' | 'editor' | 'preview'

  const deadlineMsRef = useRef(null);
  const dirtyRef = useRef(false);
  const latestAnswersRef = useRef([]);
  const timeLeftRef = useRef(0);

  useEffect(() => {
    timeLeftRef.current = timeLeft;
  }, [timeLeft]);

  useEffect(() => {
    latestAnswersRef.current = userAnswers;
  }, [userAnswers]);

  // Sync latest answers to the server immediately (used by autosave interval and Save buttons)
  const saveProgressNow = useCallback(
    async ({ toastMessage = '' } = {}) => {
      if (!student) return false;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncState('offline');
        if (toastMessage) {
          toast.error('You are offline. Your work is saved locally and will sync when you reconnect.');
        }
        return false;
      }
      setSyncState('saving');
      try {
        await API.put(`/student/quiz/${quizId}/autosave`, {
          studentId: student.studentId,
          attemptId: attemptInfo?._id,
          userAnswers: latestAnswersRef.current,
        });
        dirtyRef.current = false;
        setSyncState('saved');
        if (toastMessage) toast.success(toastMessage);
        return true;
      } catch {
        dirtyRef.current = true;
        setSyncState('offline');
        if (toastMessage) {
          toast.error('Could not sync. Your work is saved locally and will retry.');
        }
        return false;
      }
    },
    [quizId, student, attemptInfo]
  );

  // Online / Offline fair pause & resume listeners
  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
      setSyncState('offline');
      toast.error('Network disconnected. Quiz paused and your work is safely saved offline.', {
        duration: 6000,
      });
      if (student && attemptInfo?._id) {
        API.put(`/student/quiz/${quizId}/pause`, {
          studentId: student.studentId,
          attemptId: attemptInfo._id,
        }).catch(() => {});
      }
    };

    const handleOnline = () => {
      setIsOffline(false);
      setSyncState('saving');
      toast.success('Network reconnected! Resuming quiz timer.', { duration: 4000 });
      deadlineMsRef.current = Date.now() + timeLeftRef.current * 1000;
      if (student) {
        API.put(`/student/quiz/${quizId}/autosave`, {
          studentId: student.studentId,
          attemptId: attemptInfo?._id,
          userAnswers: latestAnswersRef.current,
        })
          .then(() => {
            dirtyRef.current = false;
            setSyncState('saved');
          })
          .catch(() => {});
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [quizId, student, attemptInfo]);

  // Idempotent submit function
  const submitQuiz = useCallback(
    async (finalAnswers = latestAnswersRef.current) => {
      if (submitting || !student) return;
      setSubmitting(true);
      try {
        const { data } = await API.post('/student/submit', {
          studentName: student.fullName,
          studentId: student.studentId,
          quizId,
          attemptId: attemptInfo?._id,
          userAnswers: finalAnswers,
        });
        if (storageKey) localStorage.removeItem(storageKey);
        toast.success('Quiz submitted!');
        navigate(`/result/${data._id}`, { replace: true });
      } catch (error) {
        toast.error(error.response?.data?.message || 'Error submitting quiz');
        navigate('/quizzes', { replace: true });
      } finally {
        setSubmitting(false);
      }
    },
    [quizId, student, attemptInfo, storageKey, navigate, submitting]
  );

  // Fetch quiz + questions + server-side timer in ONE request
  useEffect(() => {
    const startOrResume = async () => {
      if (!student) {
        navigate('/', { replace: true });
        return;
      }
      try {
        const { data } = await API.get(`/student/quiz/${quizId}/${student.studentId}`);
        setQuiz(data.quiz);
        setQuestions(data.questions || []);
        setAttemptInfo(data.attempt || null);

        // Merge server draftAnswers with localStorage draftAnswers
        const serverDraft = Array.isArray(data.attempt?.draftAnswers) ? data.attempt.draftAnswers : [];
        let localDraft = [];
        if (storageKey) {
          try {
            const raw = localStorage.getItem(storageKey);
            if (raw) localDraft = JSON.parse(raw);
          } catch {
            localDraft = [];
          }
        }

        const mergedMap = new Map();
        serverDraft.forEach((d) => {
          if (d?.questionId) mergedMap.set(d.questionId, d.answer);
        });
        localDraft.forEach((d) => {
          if (d?.questionId) mergedMap.set(d.questionId, d.answer);
        });

        const merged = Array.from(mergedMap.entries()).map(([questionId, answer]) => ({
          questionId,
          answer,
        }));
        setUserAnswers(merged);
        latestAnswersRef.current = merged;

        const remainingSec =
          data.attempt?.remainingSeconds ?? (Number(data.quiz?.duration) || 30) * 60;
        deadlineMsRef.current = Date.now() + remainingSec * 1000;
        setTimeLeft(remainingSec);
        setLoading(false);
      } catch (error) {
        toast.error(error.response?.data?.message || 'Failed to start quiz');
        navigate('/quizzes', { replace: true });
      }
    };
    startOrResume();
  }, [quizId, navigate, student, storageKey]);

  // Server-anchored wall-clock countdown timer (immune to mobile tab throttling)
  useEffect(() => {
    if (loading || submitting || isOffline || !deadlineMsRef.current) return;

    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.round((deadlineMsRef.current - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
        submitQuiz(latestAnswersRef.current);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [loading, submitting, isOffline, submitQuiz]);

  // Periodic autosave to backend every 6 seconds when dirty
  useEffect(() => {
    if (loading || submitting || !student) return;

    const interval = setInterval(() => {
      if (!dirtyRef.current) return;
      saveProgressNow();
    }, 6000);

    return () => clearInterval(interval);
  }, [loading, submitting, student, saveProgressNow]);

  // Anti-cheat & accidental navigation protection
  const warningsRef = useRef(0);
  const submitQuizRef = useRef(submitQuiz);
  const stateRef = useRef({ submitting, timeLeft });

  useEffect(() => {
    submitQuizRef.current = submitQuiz;
    stateRef.current = { submitting, timeLeft };
  }, [submitQuiz, submitting, timeLeft]);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    const handleVisibilityChange = () => {
      const { submitting: isSub, timeLeft: left } = stateRef.current;
      if (document.hidden && !isSub && left > 0) {
        warningsRef.current += 1;
        if (warningsRef.current === 1) {
          toast.error('Warning: Do not switch tabs during an active quiz attempt.', { duration: 5000 });
        } else if (warningsRef.current >= 3) {
          toast.error('Multiple tab switches detected. Submitting quiz...', { duration: 4000 });
          if (submitQuizRef.current) submitQuizRef.current();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleAnswerSelect = (answer) => {
    const currentQ = questions[currentIdx];
    if (!currentQ) return;

    const updated = [...latestAnswersRef.current];
    const idx = updated.findIndex((ua) => ua.questionId === currentQ._id);
    if (idx > -1) {
      updated[idx] = { questionId: currentQ._id, answer };
    } else {
      updated.push({ questionId: currentQ._id, answer });
    }
    // Keep the ref in sync immediately so Save buttons / navigation never send stale answers
    latestAnswersRef.current = updated;
    setUserAnswers(updated);
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {
        // ignore quota errors
      }
    }
    dirtyRef.current = true;
  };

  // Auto-populate starter code for coding questions if empty
  useEffect(() => {
    const currentQ = questions[currentIdx];
    if (currentQ?.type === 'code' && currentQ.starterCode) {
      const existing = userAnswers.find((ua) => ua.questionId === currentQ._id);
      if (!existing || existing.answer === undefined || existing.answer === '') {
        handleAnswerSelect(currentQ.starterCode);
      }
    }
  }, [currentIdx, questions]);

  const getFormatTime = (seconds) => {
    if (!seconds || seconds < 0) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  if (loading) {
    return (
      <div className="student-portal min-h-screen flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-2xl space-y-4">
          <div className="h-16 rounded-md bg-[var(--bg-surface)] border border-[var(--border)] animate-pulse" />
          <div className="h-80 rounded-md bg-[var(--bg-surface)] border border-[var(--border)] animate-pulse" />
        </div>
      </div>
    );
  }

  const currentQuestion = questions[currentIdx];
  const selectedAnswer =
    userAnswers.find((ua) => ua.questionId === currentQuestion?._id)?.answer || '';
  const answeredCount = userAnswers.filter((ua) => String(ua.answer || '').trim() !== '').length;
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const isCodeQuestion = currentQuestion?.type === 'code';
  const isShortQuestion = currentQuestion?.type === 'short';
  const isWorkspaceQuestion = isCodeQuestion || isShortQuestion;
  const hasNextQuestion = currentIdx < questions.length - 1;

  const goToQuestion = (idx) => {
    if (idx < 0 || idx >= questions.length || idx === currentIdx) return;
    if (dirtyRef.current) saveProgressNow();
    setCurrentIdx(idx);
  };
  const goToNextQuestion = () => {
    if (hasNextQuestion) goToQuestion(currentIdx + 1);
    else setShowSubmitConfirm(true);
  };
  const goToPrevQuestion = () => {
    if (currentIdx > 0) goToQuestion(currentIdx - 1);
  };

  const submitConfirmModal = showSubmitConfirm ? (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="card max-w-md w-full p-6 shadow-2xl border border-[var(--border)] bg-[var(--bg-surface)] relative">
        <button
          onClick={() => !submitting && setShowSubmitConfirm(false)}
          className="absolute top-4 right-4 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          disabled={submitting}
        >
          <X size={18} />
        </button>

        <div className="flex items-start gap-3.5 mb-4">
          <div className="w-10 h-10 rounded-xl bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
            <FileQuestion size={22} />
          </div>
          <div>
            <h3 className="text-lg font-bold text-[var(--text-primary)]">
              Submit Quiz Confirmation
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Are you ready to submit your answers?
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] mb-4 text-xs space-y-2">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Total Questions:</span>
            <span className="font-semibold text-[var(--text-primary)]">{questions.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Answered:</span>
            <span className="font-bold text-emerald-600">{answeredCount}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Unanswered:</span>
            <span className={`font-bold ${unansweredCount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
              {unansweredCount}
            </span>
          </div>
        </div>

        {unansweredCount > 0 && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300 mb-5 leading-relaxed">
            <strong>Notice:</strong> You still have <strong>{unansweredCount}</strong> unanswered question(s). Unanswered questions will receive 0 marks.
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => setShowSubmitConfirm(false)}
            disabled={submitting}
            className="btn-secondary py-2 px-4 text-xs font-semibold"
          >
            Keep Answering
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSubmitConfirm(false);
              submitQuiz();
            }}
            disabled={submitting}
            className="btn-primary py-2 px-5 text-xs font-semibold flex items-center gap-1.5"
          >
            <CheckCircle2 size={14} />
            <span>{submitting ? 'Submitting...' : 'Yes, Submit Quiz'}</span>
          </button>
        </div>
      </div>
    </div>
  ) : null;

  // --- Fullscreen workspace for Practical/Code and Short-answer questions ---
  if (isWorkspaceQuestion) {
    const workspaceTypeLabel = isCodeQuestion
      ? `Coding Task (${currentQuestion?.codeLanguage === 'react' ? 'React' : currentQuestion?.codeLanguage === 'javascript' ? 'JavaScript' : 'HTML/CSS'})`
      : 'Short Answer';
    const saveLabel = isCodeQuestion ? 'Save Code' : 'Save Answer';
    const handleManualSave = () =>
      saveProgressNow({ toastMessage: isCodeQuestion ? 'Code saved' : 'Answer saved' });

    return (
      <div
        className="student-portal fixed inset-0 z-40 flex flex-col bg-[var(--bg-primary)] overflow-hidden"
        style={{ height: '100dvh' }}
      >
        {isOffline && (
          <div className="academic-badge-warning border-b px-4 py-2 text-xs font-semibold flex items-center justify-center gap-2 shrink-0">
            <WifiOff size={15} />
            <span>Internet disconnected. Your quiz timer is paused and answers are saved locally. Reconnect to resume.</span>
          </div>
        )}

        {/* Fullscreen Header */}
        <header className="bg-[var(--bg-sidebar)] text-[var(--sidebar-text)] px-4 sm:px-6 py-2.5 flex flex-wrap justify-between items-center gap-2 border-b border-[var(--sidebar-border)] shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white truncate max-w-[55vw] sm:max-w-md">
              {quiz?.title}
            </h2>
            <p className="text-[11px] text-[var(--sidebar-muted)]">
              Question {currentIdx + 1} of {questions.length} · Answered {answeredCount}/{questions.length}
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[var(--sidebar-muted)]">
              <Cloud size={14} />
              {syncState === 'saving'
                ? 'Saving...'
                : syncState === 'offline'
                ? 'Saved locally'
                : 'Progress saved'}
            </span>
            <div
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md font-mono text-sm sm:text-base font-bold border ${
                isOffline
                  ? 'academic-badge-warning'
                  : timeLeft < 60
                  ? 'academic-badge-danger animate-pulse'
                  : 'bg-[var(--sidebar-hover)] border-[var(--sidebar-border)] text-white'
              }`}
            >
              <Clock size={16} />
              <span>{isOffline ? 'PAUSED' : getFormatTime(timeLeft)}</span>
            </div>
          </div>
        </header>

        {/* Main workspace + right-side action rail (always side-by-side) */}
        <div className="flex-1 flex flex-row min-h-0 overflow-hidden">
          {/* Main Workspace */}
          <main className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
            {/* Question Prompt */}
            <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--border)] bg-[var(--bg-surface)] shrink-0 max-h-[18vh] overflow-y-auto">
              <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                <span className="academic-badge academic-badge-info">{workspaceTypeLabel}</span>
                <span className="text-xs text-[var(--text-secondary)] font-medium">
                  · {currentQuestion?.marks} {currentQuestion?.marks === 1 ? 'Mark' : 'Marks'}
                </span>
                <span className="text-[11px] text-[var(--text-muted)] ml-auto">
                  Changes auto-save while you work
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-bold leading-relaxed text-[var(--text-primary)]">
                {currentQuestion?.questionText}
              </h3>
            </div>

            {isCodeQuestion ? (
              <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                {/* Editor / Preview Toolbar */}
                <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-muted)] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { key: 'split', label: 'Side View' },
                      { key: 'editor', label: 'Code Full' },
                      { key: 'preview', label: 'Preview Full' },
                    ].map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCodeViewMode(key)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                          codeViewMode === key
                            ? 'bg-[var(--accent)] text-[var(--btn-primary-text)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {key === 'editor' ? <Code2 size={13} /> : key === 'preview' ? <Eye size={13} /> : <Play size={13} />}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {currentQuestion.starterCode && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm('Reset code back to the starter template?')) {
                            handleAnswerSelect(currentQuestion.starterCode);
                          }
                        }}
                        className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 px-2 py-1.5"
                      >
                        <RotateCcw size={12} />
                        <span className="hidden sm:inline">Reset Code</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleManualSave}
                      disabled={syncState === 'saving'}
                      className="btn-primary py-1.5 px-3 text-xs flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Save size={14} />
                      <span>{syncState === 'saving' ? 'Saving...' : saveLabel}</span>
                    </button>
                  </div>
                </div>

                {/* Editor & Live Preview Panes */}
                <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
                  {(codeViewMode === 'split' || codeViewMode === 'editor') && (
                    <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
                      <React.Suspense
                        fallback={
                          <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)] bg-[var(--bg-muted)]">
                            <div className="w-7 h-7 rounded-full border-2 border-[var(--border)] border-t-[var(--accent)] animate-spin" />
                            <span className="text-xs font-medium">Loading code editor...</span>
                          </div>
                        }
                      >
                        <QuizCodeEditor
                          value={selectedAnswer}
                          onChange={(nextVal) => handleAnswerSelect(nextVal)}
                          language={currentQuestion.codeLanguage}
                          questionId={currentQuestion._id}
                          fillHeight
                        />
                      </React.Suspense>
                    </div>
                  )}

                  {(codeViewMode === 'split' || codeViewMode === 'preview') && (
                    <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden border-t sm:border-t-0 sm:border-l border-[var(--border)] bg-[var(--bg-surface)]">
                      <div className="px-3 py-2 border-b border-[var(--border)] bg-[var(--bg-muted)] flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-2">
                          <div className="flex gap-1">
                            <div className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
                            <div className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                            <div className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                          </div>
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            Live Output Preview
                          </span>
                        </div>
                        <span className="text-[10px] text-[var(--text-muted)]">Sandboxed Runtime</span>
                      </div>
                      <iframe
                        title="Live Preview"
                        srcDoc={buildPreviewDocument(selectedAnswer, currentQuestion.codeLanguage)}
                        sandbox="allow-scripts"
                        className="flex-1 w-full min-h-0 border-0 bg-white"
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Short Answer Fullscreen Workspace */
              <div className="flex-1 flex flex-col min-h-0 p-4 sm:p-6 overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
                  <label className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                    Your Answer:
                  </label>
                  <span className="text-xs text-[var(--text-muted)] font-mono">
                    {selectedAnswer.length} characters
                  </span>
                </div>
                <textarea
                  autoFocus
                  placeholder="Type your concise answer..."
                  className="input-field flex-1 w-full min-h-0 resize-none text-base leading-relaxed p-4"
                  value={selectedAnswer}
                  onChange={(e) => handleAnswerSelect(e.target.value)}
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Your answer is saved automatically. Use <strong>Save Answer</strong> to sync now.
                  </p>
                  <button
                    type="button"
                    onClick={handleManualSave}
                    disabled={syncState === 'saving'}
                    className="btn-secondary py-2 px-4 text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Save size={14} /> {syncState === 'saving' ? 'Saving...' : saveLabel}
                  </button>
                </div>
              </div>
            )}
          </main>

          {/* Right Side Action Rail (always on the side) */}
          <aside className="w-20 sm:w-56 lg:w-72 shrink-0 border-l border-[var(--border)] bg-[var(--bg-surface)] flex flex-col min-h-0 overflow-hidden">
            <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-4 space-y-3">
              <div className="hidden sm:block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Question Navigator
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-1.5">
                {questions.map((q, idx) => {
                  const isAnswered = userAnswers.some(
                    (ua) => ua.questionId === q._id && String(ua.answer || '').trim() !== ''
                  );
                  const isCurrent = idx === currentIdx;
                  return (
                    <button
                      key={q._id}
                      type="button"
                      onClick={() => goToQuestion(idx)}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-md text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                        isCurrent
                          ? 'btn-primary p-0'
                          : isAnswered
                          ? 'academic-badge-success border justify-center'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:bg-[var(--bg-hover)]'
                      }`}
                      title={`Question ${idx + 1} (${q.type === 'code' ? 'Practical' : q.type === 'short' ? 'Short' : q.type === 'long' ? 'Long' : 'MCQ'})`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
              <p className="hidden sm:block text-[11px] text-[var(--text-muted)] leading-relaxed">
                {isCodeQuestion
                  ? 'Use Side View to code and preview together, or switch to Code Full / Preview Full. Use Reset Code to restore the starter template.'
                  : 'Write your answer here. Use Next Question to continue; your response is saved automatically.'}
              </p>
            </div>

            <div className="p-2 sm:p-4 sm:pt-3 border-t border-[var(--border)] space-y-1.5 sm:space-y-2 shrink-0 bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={handleManualSave}
                disabled={syncState === 'saving'}
                title={isCodeQuestion ? 'Save Code' : 'Save Answer'}
                className="btn-secondary w-full py-2 px-1 text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Save size={14} />
                <span className="hidden sm:inline">{syncState === 'saving' ? 'Saving...' : saveLabel}</span>
                <span className="sm:hidden">{syncState === 'saving' ? '...' : 'Save'}</span>
              </button>
              {hasNextQuestion ? (
                <button
                  type="button"
                  onClick={goToNextQuestion}
                  title="Next Question"
                  className="btn-primary w-full py-2.5 px-1 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5"
                >
                  <span className="hidden sm:inline">Next Question</span>
                  <span className="sm:hidden">Next</span>
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSubmitConfirm(true)}
                  disabled={submitting}
                  title="Submit Quiz"
                  className="btn-primary w-full py-2.5 px-1 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5"
                >
                  <CheckCircle2 size={16} />
                  <span className="hidden sm:inline">{submitting ? 'Submitting...' : 'Submit Quiz'}</span>
                  <span className="sm:hidden">Submit</span>
                </button>
              )}
              <button
                type="button"
                onClick={goToPrevQuestion}
                disabled={currentIdx === 0}
                title="Previous Question"
                className="btn-secondary w-full py-2 px-1 text-xs flex items-center justify-center gap-1 sm:gap-1.5 disabled:opacity-40"
              >
                <ChevronLeft size={15} />
                <span className="hidden sm:inline">Previous Question</span>
                <span className="sm:hidden">Prev</span>
              </button>
            </div>
          </aside>
        </div>

        {submitConfirmModal}
      </div>
    );
  }

  return (
    <div className="student-portal min-h-screen flex flex-col">
      {/* Offline Alert Banner */}
      {isOffline && (
        <div className="academic-badge-warning border-b px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 sticky top-0 z-[60]">
          <WifiOff size={16} />
          <span>Internet disconnected. Your quiz timer is paused and answers are saved locally. Reconnect to resume.</span>
        </div>
      )}

      <header className="bg-[var(--bg-sidebar)] text-[var(--sidebar-text)] px-4 sm:px-8 py-3 sticky top-0 z-50 flex flex-wrap justify-between items-center gap-3 border-b border-[var(--sidebar-border)]">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-white truncate max-w-xs sm:max-w-md">
            {quiz?.title}
          </h2>
          <p className="text-xs text-[var(--sidebar-muted)]">
            Question {currentIdx + 1} of {questions.length} · Answered {answeredCount}/{questions.length}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[var(--sidebar-muted)]">
            <Cloud size={14} />
            {syncState === 'saving'
              ? 'Saving...'
              : syncState === 'offline'
              ? 'Saved locally'
              : 'Progress saved'}
          </span>

          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-md font-mono text-sm sm:text-base font-bold border ${
              isOffline
                ? 'academic-badge-warning'
                : timeLeft < 60
                ? 'academic-badge-danger animate-pulse'
                : 'bg-[var(--sidebar-hover)] border-[var(--sidebar-border)] text-white'
            }`}
          >
            <Clock size={16} />
            <span>{isOffline ? 'PAUSED' : getFormatTime(timeLeft)}</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {/* Question Quick Navigator */}
        <div className="flex flex-wrap gap-1.5 mb-5">
          {questions.map((q, idx) => {
            const isAnswered = userAnswers.some(
              (ua) => ua.questionId === q._id && String(ua.answer || '').trim() !== ''
            );
            const isCurrent = idx === currentIdx;
            return (
              <button
                key={q._id}
                type="button"
                onClick={() => goToQuestion(idx)}
                className={`w-8 h-8 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  isCurrent
                    ? 'btn-primary p-0'
                    : isAnswered
                    ? 'academic-badge-success border justify-center'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>

        <div className="card p-6 sm:p-7">
          <div className="mb-6">
            <div className="flex items-center gap-2 mb-3">
              <span className="academic-badge academic-badge-info">
                {currentQuestion?.type === 'code'
                  ? `Coding Task (${currentQuestion?.codeLanguage === 'react' ? 'React' : currentQuestion?.codeLanguage === 'javascript' ? 'JavaScript' : 'HTML/CSS'})`
                  : currentQuestion?.type === 'long'
                  ? 'Long Answer'
                  : currentQuestion?.type === 'short'
                  ? 'Short Answer'
                  : 'Multiple Choice'}
              </span>
              <span className="text-xs text-[var(--text-secondary)] font-medium">
                · {currentQuestion?.marks} {currentQuestion?.marks === 1 ? 'Mark' : 'Marks'}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-bold leading-relaxed text-[var(--text-primary)]">
              {currentQuestion?.questionText}
            </h3>
          </div>

          {/* MCQ Question Rendering */}
          {currentQuestion?.type === 'mcq' && (
            <div className="space-y-2.5">
              {(currentQuestion.options || []).map((opt, i) => {
                const isSelected = selectedAnswer === opt;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleAnswerSelect(opt)}
                    className={`w-full text-left p-3.5 rounded-md border transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold'
                        : 'border-[var(--border)] bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="text-sm">{opt}</span>
                    <div
                      className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--btn-primary-text)]'
                          : 'border-[var(--border)]'
                      }`}
                    >
                      {isSelected && <CheckCircle2 size={12} />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Short Answer Rendering */}
          {currentQuestion?.type === 'short' && (
            <div>
              <label className="block text-xs font-semibold uppercase text-[var(--text-secondary)] mb-2">
                Your Answer:
              </label>
              <input
                type="text"
                placeholder="Type your concise answer..."
                className="input-field py-3.5 text-base"
                value={selectedAnswer}
                onChange={(e) => handleAnswerSelect(e.target.value)}
              />
            </div>
          )}

          {/* Long Question / Detailed Theory Rendering */}
          {currentQuestion?.type === 'long' && (
            <div>
              <div className="flex justify-between items-center mb-2">
                <label className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Your Detailed Answer:
                </label>
                <span className="text-xs text-[var(--text-muted)] font-mono">
                  {selectedAnswer.length} characters
                </span>
              </div>
              <textarea
                placeholder="Write your comprehensive answer, explanation, or code breakdown here..."
                className="input-field min-h-[160px] text-sm leading-relaxed"
                value={selectedAnswer}
                onChange={(e) => handleAnswerSelect(e.target.value)}
              />
            </div>
          )}

          {/* Live Code Question with Interactive Sandbox Preview */}
          {currentQuestion?.type === 'code' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCodeTab('code')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      codeTab === 'code'
                        ? 'bg-[var(--accent)] text-[var(--btn-primary-text)]'
                        : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Code2 size={14} />
                    <span>Code Editor</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeTab('preview')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      codeTab === 'preview'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Play size={14} />
                    <span>Live Preview</span>
                  </button>
                </div>

                {currentQuestion.starterCode && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Reset code back to the starter template?')) {
                        handleAnswerSelect(currentQuestion.starterCode);
                      }
                    }}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-secondary)] flex items-center gap-1"
                  >
                    <RotateCcw size={12} />
                    <span>Reset Code</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Type <code className="font-mono px-1 py-0.5 rounded bg-[var(--bg-muted)]">&lt;div</code>, <code className="font-mono px-1 py-0.5 rounded bg-[var(--bg-muted)]">button</code> ya <code className="font-mono px-1 py-0.5 rounded bg-[var(--bg-muted)]">rafce</code> likh kar suggestions dekhein — <span className="font-semibold">Tab/Enter</span> se insert karein.
              </p>

              {codeTab === 'code' ? (
                <React.Suspense
                  fallback={
                    <div className="h-[340px] sm:h-[380px] rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] flex flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
                      <div className="w-7 h-7 rounded-full border-2 border-[var(--border)] border-t-[var(--accent)] animate-spin" />
                      <span className="text-xs font-medium">Loading code editor...</span>
                    </div>
                  }
                >
                  <QuizCodeEditor
                    value={selectedAnswer}
                    onChange={(nextVal) => handleAnswerSelect(nextVal)}
                    language={currentQuestion.codeLanguage}
                    questionId={currentQuestion._id}
                  />
                </React.Suspense>
              ) : (
                <div className="rounded-xl border border-[var(--border)] overflow-hidden shadow-sm bg-[var(--bg-surface)]">
                  <div className="px-3 py-2 bg-[var(--bg-muted)] border-b border-[var(--border)] text-[11px] text-[var(--text-secondary)] font-medium flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex gap-1">
                        <div className="w-2.5 h-2.5 rounded-full bg-rose-400/80" />
                        <div className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
                      </div>
                      <span className="text-[var(--text-primary)] font-semibold">Live Output Preview</span>
                    </div>
                    <span className="text-[10px]">Sandboxed Runtime</span>
                  </div>
                  <iframe
                    title="Live Preview"
                    srcDoc={buildPreviewDocument(selectedAnswer, currentQuestion.codeLanguage)}
                    sandbox="allow-scripts"
                    className="w-full h-[340px] sm:h-[380px] border-0 bg-white"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-between items-center gap-4">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={goToPrevQuestion}
            className="btn-secondary py-2.5 px-5 text-xs sm:text-sm disabled:opacity-40"
          >
            Previous
          </button>

          {currentIdx === questions.length - 1 ? (
            <button
              type="button"
              onClick={() => setShowSubmitConfirm(true)}
              disabled={submitting}
              className="btn-primary py-2.5 px-6 text-xs sm:text-sm"
            >
              {submitting ? 'Submitting...' : 'Submit Quiz'}
            </button>
          ) : (
            <button
              type="button"
              onClick={goToNextQuestion}
              className="btn-primary py-2.5 px-6 text-xs sm:text-sm"
            >
              Next Question
            </button>
          )}
        </div>
      </main>

      {submitConfirmModal}

      <footer className="p-4 text-center">
        <div className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <AlertCircle size={13} /> Answers are automatically saved locally and synced to the server.
        </div>
      </footer>
    </div>
  );
};

export default QuizAttemptPage;
