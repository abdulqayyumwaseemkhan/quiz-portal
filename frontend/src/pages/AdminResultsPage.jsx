import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import API from '../api';
import Navbar from '../components/AdminNavbar';
import {
  Search,
  Filter,
  Download,
  Users,
  Trash2,
  AlertTriangle,
  X,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck,
  Code2,
  Play,
  RotateCcw,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Award,
  MessageSquare,
  Check,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { broadcastLiveUpdate, useLiveRefresh } from '../utils/liveSync';
import { clientCache } from '../utils/clientCache';

function buildPreviewDocument(code, lang) {
  if (lang === 'react') {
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
        ${code || ''}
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

function questionTypeLabel(q) {
  if (q?.type === 'code') {
    return `Code Challenge (${q.codeLanguage === 'react' ? 'React' : q.codeLanguage === 'javascript' ? 'JS' : 'HTML/CSS'})`;
  }
  if (q?.type === 'long') return 'Long Theory';
  if (q?.type === 'short') return 'Short Q&A';
  return 'MCQ';
}

const AdminResultsPage = () => {
  const cached = clientCache.get('admin_results_page');
  const [results, setResults] = useState(cached?.results || []);
  const [quizzes, setQuizzes] = useState(cached?.quizzes || []);
  const [filter, setFilter] = useState({ quizId: '', studentId: '', campus: '', batch: '' });
  const [meta, setMeta] = useState(cached?.meta || { campuses: [], batches: [] });
  const [loading, setLoading] = useState(!cached);
  const [deletingResult, setDeletingResult] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Manual Grading Studio states
  const [gradingResult, setGradingResult] = useState(null);
  const [gradingLoading, setGradingLoading] = useState(false);
  const [savingGrades, setSavingGrades] = useState(false);
  const [gradeAnswers, setGradeAnswers] = useState({});
  const [codeTabs, setCodeTabs] = useState({});
  const [overallRemarks, setOverallRemarks] = useState('');
  const gradingLoadSeq = useRef(0);

  const fetchData = async (silent = false) => {
    const hasCache = clientCache.has('admin_results_page');
    if (!silent && !hasCache) setLoading(true);
    try {
      const [rRes, qRes, mRes] = await Promise.all([
        API.get('/admin/results'),
        API.get('/quizzes'),
        API.get('/admin/students/meta'),
      ]);
      setResults(rRes.data);
      setQuizzes(qRes.data);
      setMeta(mRes.data);
      clientCache.set('admin_results_page', {
        results: rRes.data,
        quizzes: qRes.data,
        meta: mRes.data,
      });
    } catch {
      if (!silent) toast.error('Failed to load results');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData(clientCache.has('admin_results_page') ? true : false);
  }, []);

  useLiveRefresh(() => fetchData(true), 30000, ['QUIZ_RESULT_DELETED', 'QUIZ_SUBMITTED', 'QUIZ_RESULT_GRADED']);

  const handleFilter = async () => {
    setLoading(true);
    try {
      const { data } = await API.get('/admin/results', { params: filter });
      setResults(data);
    } catch {
      toast.error('Search failed');
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = () => {
    if (results.length === 0) {
      toast.error('No results to export');
      return;
    }
    const rows = results.map((r) => ({
      'Student Name': r.studentName,
      'Student ID': r.studentId,
      Campus: r.campus || '',
      Batch: r.batch || '',
      'Quiz Title': r.quizId?.title || 'Deleted Quiz',
      'Attempt #': r.attemptNo || 1,
      Score: r.score,
      'Total Marks': r.totalPossibleMarks,
      'Percentage (%)': r.percentage,
      Status: r.gradingStatus === 'pending_manual_grading' ? 'Pending Review' : 'Graded',
      'Submitted At': r.submittedAt ? new Date(r.submittedAt).toLocaleString() : '',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Quiz Results');
    XLSX.writeFile(wb, `quiz_results_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const closeGradingStudio = () => {
    gradingLoadSeq.current += 1;
    setGradingLoading(false);
    setGradingResult(null);
    setSavingGrades(false);
  };

  const handleOpenGrading = async (res) => {
    if (!res?._id) return;
    const seq = ++gradingLoadSeq.current;
    setGradingLoading(true);
    setGradingResult(null);
    try {
      const { data } = await API.get(`/admin/results/${res._id}`);
      if (seq !== gradingLoadSeq.current) return;
      setGradingResult(data);
      const initialMap = {};
      const initialTabs = {};
      (data.answers || []).forEach((a) => {
        const qId = a.questionId?._id || a.questionId;
        // MCQs are auto-graded against the stored correct option — no manual marks needed
        if ((a.questionId?.type || 'mcq') === 'mcq') return;
        const maxMarks = Number(a.maxMarks) || Number(a.questionId?.marks) || 1;
        initialMap[qId] = {
          marksObtained: a.marksObtained ?? (a.isCorrect ? maxMarks : 0),
          teacherRemarks: a.teacherRemarks || '',
        };
        initialTabs[qId] = 'code';
      });
      setGradeAnswers(initialMap);
      setCodeTabs(initialTabs);
      setOverallRemarks(data.overallRemarks || '');
    } catch {
      if (seq === gradingLoadSeq.current) {
        toast.error('Failed to load quiz attempt details');
      }
    } finally {
      if (seq === gradingLoadSeq.current) setGradingLoading(false);
    }
  };

  const handleSaveGrades = async (shouldGoNext = false) => {
    if (!gradingResult || savingGrades) return;
    const currentResult = gradingResult;
    setSavingGrades(true);
    try {
      const payload = Object.entries(gradeAnswers).map(([qId, val]) => ({
        questionId: qId,
        marksObtained: Number(val.marksObtained) || 0,
        teacherRemarks: val.teacherRemarks || '',
      }));

      const { data } = await API.put(`/admin/results/${currentResult._id}/grade`, {
        gradedAnswers: payload,
        overallRemarks,
      });

      setResults((prev) =>
        prev.map((r) =>
          r._id === currentResult._id
            ? {
                ...r,
                score: data.result.score,
                percentage: data.result.percentage,
                gradingStatus: 'graded',
              }
            : r
        )
      );

      toast.success(`Grades saved for ${currentResult.studentName}`);
      broadcastLiveUpdate('QUIZ_RESULT_GRADED', {
        resultId: currentResult._id,
        score: data.result.score,
        percentage: data.result.percentage,
      });

      if (shouldGoNext) {
        const currentIdx = results.findIndex((r) => r._id === currentResult._id);
        const nextResult = currentIdx >= 0 ? results[currentIdx + 1] : null;
        if (nextResult) {
          await handleOpenGrading(nextResult);
        } else {
          toast.success('All students reviewed!');
          setGradingResult(null);
        }
      } else {
        setGradingResult(data.result);
        setOverallRemarks(data.result?.overallRemarks || overallRemarks);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save grades');
    } finally {
      setSavingGrades(false);
    }
  };

  const handleDeleteQuizResult = async () => {
    if (!deletingResult) return;
    setDeleting(true);
    try {
      await API.delete(`/admin/results/${deletingResult._id}`);
      setResults((prev) => prev.filter((r) => r._id !== deletingResult._id));
      toast.success(
        `Deleted attempt for ${deletingResult.studentName}. Student can now re-attempt the quiz.`
      );
      broadcastLiveUpdate('QUIZ_RESULT_DELETED', {
        resultId: deletingResult._id,
        studentId: deletingResult.studentId,
        quizId: deletingResult.quizId?._id || deletingResult.quizId,
      });
      setDeletingResult(null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete quiz result');
    } finally {
      setDeleting(false);
    }
  };

  const calculatedGradeSummary = useMemo(() => {
    if (!gradingResult || !gradingResult.answers) return { score: 0, percentage: 0 };
    let score = 0;
    gradingResult.answers.forEach((ans) => {
      const qId = ans.questionId?._id || ans.questionId;
      const g = gradeAnswers[qId];
      if (g) {
        score += Number(g.marksObtained) || 0;
      } else {
        score += ans.marksObtained || 0;
      }
    });
    const totalPossibleMarks = gradingResult.totalPossibleMarks || 1;
    const percentage = Number(((score / totalPossibleMarks) * 100).toFixed(2));
    return { score: Number(score.toFixed(2)), percentage };
  }, [gradingResult, gradeAnswers]);

  // --- Fullscreen Assignment-style Grading Studio ---
  // Left: student's test & answers | Right: marks, notes/remarks, Save & Next Student
  if (gradingResult || gradingLoading) {
    const currentStudentIdx = gradingResult
      ? results.findIndex((r) => r._id === gradingResult._id)
      : -1;
    const hasPrevStudent = currentStudentIdx > 0;
    const hasNextStudent = currentStudentIdx >= 0 && currentStudentIdx < results.length - 1;
    const goToStudent = (idx) => {
      if (idx >= 0 && idx < results.length) handleOpenGrading(results[idx]);
    };

    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-primary)] overflow-hidden">
        {/* Top Control Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[var(--bg-surface)] border-b border-[var(--border)] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={closeGradingStudio}
              className="text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg hover:bg-[var(--bg-muted)]"
            >
              <ArrowLeft size={16} /> Back
            </button>
            <div className="h-4 w-px bg-[var(--border)] hidden sm:block" />
            <div className="min-w-0">
              {gradingResult ? (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-bold truncate">{gradingResult.studentName}</h2>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-[var(--bg-muted)] text-[var(--text-secondary)]">
                      {gradingResult.studentId}
                    </span>
                    {(gradingResult.campus || gradingResult.batch) && (
                      <span className="text-xs text-[var(--text-muted)] hidden md:inline">
                        • {gradingResult.campus || '—'} ({gradingResult.batch || '—'})
                      </span>
                    )}
                    {gradingResult.submittedAt && (
                      <span className="text-[11px] text-[var(--text-secondary)] hidden xl:inline">
                        • Submitted {new Date(gradingResult.submittedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                    {gradingResult.quizId?.title || 'Quiz'} • Attempt #{gradingResult.attemptNo || 1}
                  </p>
                </>
              ) : (
                <p className="text-sm font-semibold text-[var(--text-secondary)]">Loading student attempt...</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 pl-1 border-l border-[var(--border)]">
              <button
                type="button"
                disabled={!hasPrevStudent || gradingLoading}
                onClick={() => goToStudent(currentStudentIdx - 1)}
                className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--bg-muted)] disabled:opacity-30 disabled:pointer-events-none"
                title="Previous Student"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-xs font-mono text-[var(--text-muted)] px-1">
                {currentStudentIdx >= 0 ? `${currentStudentIdx + 1}/${results.length}` : '—'}
              </span>
              <button
                type="button"
                disabled={!hasNextStudent || gradingLoading}
                onClick={() => goToStudent(currentStudentIdx + 1)}
                className="p-1.5 rounded-lg border border-[var(--border)] hover:bg-[var(--bg-muted)] disabled:opacity-30 disabled:pointer-events-none"
                title="Next Student"
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <button
              onClick={closeGradingStudio}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)]"
              title="Close Grading Studio"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {/* Split Workspace */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
          {/* Left Pane: Student Test */}
          <section className="flex-1 overflow-y-auto bg-[var(--bg-primary)] border-b lg:border-b-0 lg:border-r border-[var(--border)] p-4 sm:p-6">
            {gradingLoading && !gradingResult ? (
              <div className="py-24 text-center text-sm text-[var(--text-secondary)]">
                <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                Loading student answers...
              </div>
            ) : gradingResult ? (
              <div className="space-y-4 max-w-4xl mx-auto">
                {/* Summary strip */}
                <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold">{gradingResult.quizId?.title || 'Quiz Evaluation'}</h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {gradingResult.answers?.length || 0} Questions • Attempt #{gradingResult.attemptNo || 1}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        gradingResult.gradingStatus === 'pending_manual_grading'
                          ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
                          : 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                      }`}
                    >
                      {gradingResult.gradingStatus === 'pending_manual_grading' ? (
                        <>
                          <Clock size={12} /> Needs Grading
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={12} /> Graded
                        </>
                      )}
                    </span>
                    <div className="text-right">
                      <div className="text-[11px] text-[var(--text-secondary)]">Live Score</div>
                      <div className="text-base font-mono font-bold text-blue-600 dark:text-blue-400">
                        {calculatedGradeSummary.score} / {gradingResult.totalPossibleMarks || 0}{' '}
                        <span className="text-xs font-normal text-[var(--text-secondary)]">
                          ({calculatedGradeSummary.percentage}%)
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {(gradingResult.answers || []).map((ans, idx) => {
                  const q = ans.questionId || {};
                  const qId = q._id || ans.questionId;
                  const maxMarks = Number(ans.maxMarks) || Number(q.marks) || 1;
                  const currentTab = codeTabs[qId] || 'code';
                  const studentMarks = gradeAnswers[qId]?.marksObtained ?? ans.marksObtained ?? 0;
                  const remark = gradeAnswers[qId]?.teacherRemarks ?? ans.teacherRemarks ?? '';

                  return (
                    <div key={idx} className="card p-4 sm:p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <span className="w-7 h-7 rounded-lg bg-[var(--bg-muted)] font-bold text-xs flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                                  q.type === 'code'
                                    ? 'bg-emerald-500/15 text-emerald-600'
                                    : q.type === 'long'
                                    ? 'bg-purple-500/15 text-purple-600'
                                    : q.type === 'short'
                                    ? 'bg-amber-500/15 text-amber-600'
                                    : 'bg-blue-500/15 text-blue-600'
                                }`}
                              >
                                {questionTypeLabel(q)}
                              </span>
                              <span className="text-xs text-[var(--text-secondary)]">
                                Max: {maxMarks} {maxMarks === 1 ? 'Mark' : 'Marks'}
                              </span>
                            </div>
                            <h4 className="text-sm sm:text-base font-semibold text-[var(--text-primary)]">
                              {q.questionText}
                            </h4>
                          </div>
                        </div>
                        <span className="shrink-0 text-xs font-mono font-bold px-2 py-1 rounded bg-[var(--accent-subtle)] text-[var(--accent)]">
                          {studentMarks} / {maxMarks}
                        </span>
                      </div>

                      {/* MCQ Response */}
                      {q.type === 'mcq' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div className="p-3 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)]">
                            <span className="text-[var(--text-secondary)] font-semibold block mb-0.5 uppercase">
                              Student Answer
                            </span>
                            <span className={ans.isCorrect ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}>
                              {ans.answer || '(No answer provided)'}
                            </span>
                          </div>
                          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                            <span className="font-semibold block mb-0.5 uppercase">Correct Option</span>
                            <span className="font-bold">{q.correctAnswer}</span>
                          </div>
                        </div>
                      )}

                      {/* Short / Long Written Response */}
                      {(q.type === 'short' || q.type === 'long') && (
                        <div className="space-y-3">
                          {q.correctAnswer && (
                            <div className="p-2.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] text-xs text-[var(--text-secondary)]">
                              <strong className="text-[var(--text-primary)]">Grading Rubric / Model Answer:</strong>{' '}
                              {q.correctAnswer}
                            </div>
                          )}
                          <div className="p-3.5 rounded-xl bg-[var(--bg-muted)]/60 border border-[var(--border)]">
                            <span className="text-[11px] font-semibold uppercase text-[var(--text-secondary)] block mb-1">
                              Student's Written Response:
                            </span>
                            <div className="text-xs sm:text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                              {ans.answer ? (
                                ans.answer
                              ) : (
                                <em className="text-[var(--text-muted)]">No response submitted by student.</em>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Code Response with Live Preview */}
                      {q.type === 'code' && (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setCodeTabs((prev) => ({ ...prev, [qId]: 'code' }))}
                                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                                  currentTab === 'code'
                                    ? 'bg-[var(--accent)] text-white'
                                    : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <Code2 size={13} />
                                <span>Submitted Code</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCodeTabs((prev) => ({ ...prev, [qId]: 'preview' }))}
                                className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                                  currentTab === 'preview'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                }`}
                              >
                                <Play size={13} />
                                <span>Live Output Preview</span>
                              </button>
                            </div>
                            <span className="text-[11px] text-[var(--text-muted)] font-mono">
                              {q.codeLanguage === 'react'
                                ? 'React JSX'
                                : q.codeLanguage === 'javascript'
                                ? 'JavaScript'
                                : 'HTML5 & CSS3'}
                            </span>
                          </div>

                          {currentTab === 'code' ? (
                            <div className="rounded-xl border border-[var(--border)] bg-[#0b1220] p-3 overflow-x-auto max-h-72">
                              <pre className="font-mono text-xs text-slate-100 whitespace-pre-wrap leading-relaxed">
                                {ans.answer || '// Student did not submit any code.'}
                              </pre>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-[var(--border)] bg-white overflow-hidden shadow-inner">
                              <div className="p-1.5 bg-slate-100 border-b text-[10px] text-slate-500 font-mono flex items-center gap-2">
                                <div className="flex gap-1">
                                  <div className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                                  <div className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                                </div>
                                <span>Live Evaluator Preview (Isolated Sandbox)</span>
                              </div>
                              <iframe
                                title={`Preview-${idx}`}
                                srcDoc={buildPreviewDocument(ans.answer, q.codeLanguage)}
                                sandbox="allow-scripts"
                                className="w-full h-64 border-0"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {remark && (
                        <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-xs text-blue-700 dark:text-blue-300">
                          <strong>Remarks:</strong> {remark}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>

          {/* Right Pane: Grading Sidebar */}
          <aside className="w-full lg:w-[380px] bg-[var(--bg-surface)] flex flex-col shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--border)] overflow-y-auto">
            {gradingResult ? (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
                    <Award size={14} className="text-[var(--accent)]" /> Grading &amp; Evaluation
                  </span>
                  {gradingResult.gradingStatus !== 'pending_manual_grading' && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 flex items-center gap-1">
                      <CheckCircle2 size={12} /> Graded
                    </span>
                  )}
                </div>

                {/* Student Info */}
                <div className="p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)] space-y-1.5 text-xs">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--text-muted)]">Student</span>
                    <span className="font-semibold text-right">{gradingResult.studentName}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--text-muted)]">Roll No / ID</span>
                    <span className="font-mono">{gradingResult.studentId}</span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--text-muted)]">Campus / Batch</span>
                    <span className="text-right">
                      {gradingResult.campus || '—'} · {gradingResult.batch || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-[var(--text-muted)]">Submitted On</span>
                    <span className="text-right">
                      {gradingResult.submittedAt ? new Date(gradingResult.submittedAt).toLocaleString() : '—'}
                    </span>
                  </div>
                </div>

                {/* Live Score Card */}
                <div className="p-3.5 rounded-xl bg-[var(--bg-primary)] border border-[var(--border)]">
                  <div className="flex justify-between items-center text-xs text-[var(--text-secondary)] mb-1">
                    <span>Calculated Score</span>
                    <span>{gradingResult.quizId?.resultsReleased ? 'Results Released' : 'Results Pending Release'}</span>
                  </div>
                  <div className="flex items-end justify-between">
                    <span className="text-2xl font-mono font-bold text-blue-600 dark:text-blue-400">
                      {calculatedGradeSummary.score}
                      <span className="text-sm text-[var(--text-secondary)] font-normal">
                        {' '}
                        / {gradingResult.totalPossibleMarks || 0}
                      </span>
                    </span>
                    <span className="text-sm font-bold px-2 py-0.5 rounded-full bg-[var(--accent-subtle)] text-[var(--accent)]">
                      {calculatedGradeSummary.percentage}%
                    </span>
                  </div>
                </div>

                {/* Overall Remarks */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5 flex items-center gap-1.5">
                    <MessageSquare size={13} /> Overall Remarks / Notes
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Overall feedback / notes for this student..."
                    className="input-field text-xs leading-relaxed"
                    value={overallRemarks}
                    onChange={(e) => setOverallRemarks(e.target.value)}
                  />
                </div>

                {/* Per-question Marks & Remarks (MCQs auto-graded, manual only for subjective/practical) */}
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Per-Question Marks &amp; Remarks
                  </div>
                  {(gradingResult.answers || []).some((a) => (a.questionId?.type || 'mcq') !== 'mcq') ? (
                    <>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        MCQs are auto-graded using the stored correct option — no manual checking needed. Enter marks &amp;
                        remarks only for Short, Long and Practical answers below.
                      </p>
                      {(gradingResult.answers || []).map((ans, idx) => {
                        const q = ans.questionId || {};
                        if ((q.type || 'mcq') === 'mcq') return null;
                        const qId = q._id || ans.questionId;
                        const maxMarks = Number(ans.maxMarks) || Number(q.marks) || 1;
                        const gradeVal = gradeAnswers[qId] || { marksObtained: 0, teacherRemarks: '' };
                        return (
                          <div
                            key={qId}
                            className="p-3 rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[var(--text-primary)]">
                                Q{idx + 1} ·{' '}
                                {q.type === 'code'
                                  ? 'Practical / Code'
                                  : q.type === 'long'
                                  ? 'Long Theory'
                                  : 'Short Q&A'}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 font-semibold">
                                Manual
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2" title={q.questionText}>
                              {q.questionText}
                            </div>
                            <div className="flex items-center gap-2">
                              <label className="text-[10px] font-semibold uppercase text-[var(--text-secondary)] shrink-0">
                                Marks
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={maxMarks}
                                step="0.5"
                                value={gradeVal.marksObtained}
                                onChange={(e) => {
                                  const val = Math.min(maxMarks, Math.max(0, Number(e.target.value) || 0));
                                  setGradeAnswers((prev) => ({
                                    ...prev,
                                    [qId]: { ...gradeVal, marksObtained: val },
                                  }));
                                }}
                                className="input-field py-1.5 text-sm font-bold font-mono w-24"
                              />
                              <span className="text-[11px] text-[var(--text-muted)]">/ {maxMarks}</span>
                            </div>
                            <input
                              type="text"
                              placeholder="Remarks / notes for this answer..."
                              value={gradeVal.teacherRemarks}
                              onChange={(e) => {
                                setGradeAnswers((prev) => ({
                                  ...prev,
                                  [qId]: { ...gradeVal, teacherRemarks: e.target.value },
                                }));
                              }}
                              className="input-field py-1.5 text-xs"
                            />
                          </div>
                        );
                      })}
                    </>
                  ) : (
                    <div className="p-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed">
                      <strong>All questions in this quiz are MCQs.</strong> They are auto-graded using the stored correct
                      option — no manual checking needed. You can still add overall remarks and save.
                    </div>
                  )}
                </div>

                {/* Save Actions */}
                <div className="space-y-2 pt-2 sticky bottom-0 bg-[var(--bg-surface)] pb-1">
                  <button
                    type="button"
                    disabled={savingGrades || gradingLoading}
                    onClick={() => handleSaveGrades(true)}
                    className="btn-primary w-full py-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Check size={14} />
                    {savingGrades
                      ? 'Saving...'
                      : hasNextStudent
                      ? 'Save & Next Student →'
                      : 'Save Grades & Finish'}
                  </button>
                  <button
                    type="button"
                    disabled={savingGrades || gradingLoading}
                    onClick={() => handleSaveGrades(false)}
                    className="btn-secondary w-full py-2 text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    Save Grades Only
                  </button>
                  <button
                    type="button"
                    disabled={savingGrades || gradingLoading}
                    onClick={closeGradingStudio}
                    className="w-full py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-[var(--text-secondary)]">
                <div className="w-7 h-7 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                Loading grading panel...
              </div>
            )}
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      <Navbar />
      <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8">
        <header className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Quiz Results</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Filter and export student quiz performance across campuses and batches
            </p>
          </div>
          <button
            onClick={handleExportExcel}
            className="btn-secondary flex items-center gap-2 text-sm py-2.5 px-4"
          >
            <Download size={16} /> Export Excel (.xlsx)
          </button>
        </header>

        <div className="card p-5 mb-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold uppercase mb-1 text-[var(--text-secondary)]">
              Student ID
            </label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={16} />
              <input
                className="input-field pl-9 py-2 text-sm"
                placeholder="e.g. BQ-WD-001"
                value={filter.studentId}
                onChange={(e) => setFilter({ ...filter, studentId: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase mb-1 text-[var(--text-secondary)]">
              Quiz
            </label>
            <div className="relative">
              <Filter className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={16} />
              <select
                className="input-field pl-9 py-2 text-sm"
                value={filter.quizId}
                onChange={(e) => setFilter({ ...filter, quizId: e.target.value })}
              >
                <option value="">All Quizzes</option>
                {quizzes.map((q) => (
                  <option key={q._id} value={q._id}>
                    {q.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase mb-1 text-[var(--text-secondary)]">
              Campus
            </label>
            <select
              className="input-field py-2 text-sm"
              value={filter.campus}
              onChange={(e) => setFilter({ ...filter, campus: e.target.value })}
            >
              <option value="">All Campuses</option>
              {meta.campuses?.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase mb-1 text-[var(--text-secondary)]">
              Batch
            </label>
            <select
              className="input-field py-2 text-sm"
              value={filter.batch}
              onChange={(e) => setFilter({ ...filter, batch: e.target.value })}
            >
              <option value="">All Batches</option>
              {meta.batches?.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <button onClick={handleFilter} className="btn-primary py-2.5 text-sm">
            Apply Filters
          </button>
        </div>

        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[var(--bg-muted)] text-[var(--text-secondary)] text-xs font-semibold uppercase tracking-wider border-b border-[var(--border)]">
                <tr>
                  <th className="px-5 py-3.5">Student</th>
                  <th className="px-5 py-3.5">Campus / Batch</th>
                  <th className="px-5 py-3.5">Quiz</th>
                  <th className="px-5 py-3.5">Attempt</th>
                  <th className="px-5 py-3.5">Score</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5">Submitted</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {results.map((res) => (
                  <tr key={res._id} className="hover:bg-[var(--bg-muted)]/40 transition-colors">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold">{res.studentName}</p>
                      <p className="text-xs font-mono text-[var(--text-secondary)]">{res.studentId}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <p className="font-medium">{res.campus || '—'}</p>
                      <p className="text-[var(--text-secondary)]">{res.batch || '—'}</p>
                    </td>
                    <td className="px-5 py-3.5 font-medium">
                      {res.quizId?.title || 'Deleted Quiz'}
                    </td>
                    <td className="px-5 py-3.5 text-xs font-mono">
                      #{res.attemptNo || 1}
                    </td>
                    <td className="px-5 py-3.5 font-mono font-semibold">
                      <span className={res.percentage >= 50 ? 'text-emerald-600' : 'text-rose-600'}>
                        {res.score} / {res.totalPossibleMarks}
                      </span>
                      <span className="block text-[11px] font-normal text-[var(--text-muted)]">
                        {res.percentage}%
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      {res.gradingStatus === 'pending_manual_grading' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-600 border border-amber-500/30">
                          <Clock size={12} /> Needs Grading
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-600 border border-emerald-500/30">
                          <CheckCircle2 size={12} /> Graded
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[var(--text-secondary)]">
                      {res.submittedAt ? new Date(res.submittedAt).toLocaleString() : '—'}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenGrading(res)}
                          className="py-1 px-2.5 rounded-lg text-blue-600 hover:bg-blue-500/10 transition-colors inline-flex items-center gap-1 text-xs font-semibold"
                          title="Review & Grade Student Answers"
                        >
                          <FileCheck size={14} />
                          <span>Review & Grade</span>
                        </button>
                        <button
                          onClick={() => setDeletingResult(res)}
                          className="py-1 px-2 rounded-lg text-rose-500 hover:bg-rose-500/10 hover:text-rose-600 transition-colors inline-flex items-center gap-1 text-xs font-semibold"
                          title="Delete Quiz Attempt"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {results.length === 0 && !loading && (
            <div className="p-14 text-center">
              <Users className="mx-auto text-[var(--text-muted)] mb-3" size={40} />
              <p className="text-sm text-[var(--text-secondary)]">No quiz results match the selected criteria.</p>
            </div>
          )}
        </div>

        {/* Delete Confirmation Modal with Safety Checks */}
        {deletingResult && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
            <div className="card max-w-md w-full p-6 shadow-2xl border border-[var(--border)] bg-[var(--bg-surface)] relative">
              <button
                onClick={() => !deleting && setDeletingResult(null)}
                className="absolute top-4 right-4 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                disabled={deleting}
              >
                <X size={18} />
              </button>

              <div className="flex items-start gap-3.5 mb-4">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[var(--text-primary)]">
                    Delete Quiz Attempt?
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Permanent database deletion action
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] mb-4 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Student:</span>
                  <span className="font-semibold text-[var(--text-primary)]">
                    {deletingResult.studentName} ({deletingResult.studentId})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Quiz:</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {deletingResult.quizId?.title || 'Quiz'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Attempt #:</span>
                  <span className="font-mono">{deletingResult.attemptNo || 1}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Current Score:</span>
                  <span className="font-bold text-rose-600">
                    {deletingResult.score} / {deletingResult.totalPossibleMarks} ({deletingResult.percentage}%)
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-300 mb-5 leading-relaxed">
                <strong>Extra Check & Effect:</strong> Deleting this attempt removes it completely from MongoDB. The student will immediately be able to take this quiz again from their portal.
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeletingResult(null)}
                  disabled={deleting}
                  className="btn-secondary py-2 px-4 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteQuizResult}
                  disabled={deleting}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-semibold py-2 px-4 rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                >
                  <Trash2 size={14} />
                  <span>{deleting ? 'Deleting from DB...' : 'Yes, Delete & Allow Re-attempt'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
};

export default AdminResultsPage;
