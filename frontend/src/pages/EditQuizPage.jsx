import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import API from '../api';
import Navbar from '../components/AdminNavbar';
import { Save, ArrowLeft, Calendar } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  splitIsoToLocalDateAndTime,
  combineLocalDateAndTimeToIso,
  formatDateTimeDisplay,
} from '../utils/dateTimeUtils';

const EditQuizPage = () => {
  const { quizId } = useParams();
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    quizType: 'quiz',
    format: 'hybrid',
    duration: 30,
    totalMarks: 10,
    startDatePart: '',
    startTimePart: '09:00',
    endDatePart: '',
    endTimePart: '23:59',
    campus: '',
    batch: '',
    attemptsAllowed: 1,
    shuffleQuestions: true,
    shuffleOptions: true,
    isPublished: true,
    resultsReleased: false,
    mcqCount: 0,
    shortCount: 0,
    longCount: 0,
    codeCount: 0,
    mcqMarks: 0,
    shortMarks: 0,
    longMarks: 0,
    codeMarks: 0,
  });
  const [meta, setMeta] = useState({ campuses: [], batches: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAll = async () => {
      try {
        const [quizRes, metaRes, questionsRes] = await Promise.all([
          API.get(`/quizzes/${quizId}`),
          API.get('/admin/students/meta'),
          API.get(`/quizzes/${quizId}/questions`),
        ]);
        const data = quizRes.data;
        const bankQuestions = questionsRes.data || [];
        const bankCounts = bankQuestions.reduce(
          (acc, q) => {
            const t = ['mcq', 'short', 'long', 'code'].includes(q.type) ? q.type : 'mcq';
            acc[t] = (acc[t] || 0) + 1;
            return acc;
          },
          { mcq: 0, short: 0, long: 0, code: 0 }
        );
        const mixEnabled = Boolean(data.questionMixEnabled);
        const startSplit = splitIsoToLocalDateAndTime(data.startDate, '09:00');
        const endSplit = splitIsoToLocalDateAndTime(data.endDate, '23:59');
        setFormData({
          title: data.title || '',
          description: data.description || '',
          quizType: data.quizType || 'quiz',
          format: data.format || 'hybrid',
          duration: data.duration || 30,
          totalMarks: data.totalMarks || 10,
          startDatePart: startSplit.date,
          startTimePart: startSplit.time,
          endDatePart: endSplit.date,
          endTimePart: endSplit.time,
          campus: data.campus || '',
          batch: data.batch || '',
          attemptsAllowed: data.attemptsAllowed || 1,
          shuffleQuestions: data.shuffleQuestions !== false,
          shuffleOptions: data.shuffleOptions !== false,
          isPublished: data.isPublished !== false,
          resultsReleased: Boolean(data.resultsReleased),
          // Legacy quizzes without an enforced mix keep serving their whole bank on first edit
          mcqCount: mixEnabled ? data.mcqCount || 0 : bankCounts.mcq,
          shortCount: mixEnabled ? data.shortCount || 0 : bankCounts.short,
          longCount: mixEnabled ? data.longCount || 0 : bankCounts.long,
          codeCount: mixEnabled ? data.codeCount || 0 : bankCounts.code,
          mcqMarks: data.mcqMarks || 0,
          shortMarks: data.shortMarks || 0,
          longMarks: data.longMarks || 0,
          codeMarks: data.codeMarks || 0,
        });
        setMeta({
          campuses: metaRes.data.campuses || [],
          batches: metaRes.data.batches || [],
        });
      } catch {
        toast.error('Failed to load quiz details');
      } finally {
        setLoading(false);
      }
    };
    fetchAll();
  }, [quizId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const startIso = formData.startDatePart
      ? combineLocalDateAndTimeToIso(formData.startDatePart, formData.startTimePart || '09:00')
      : null;
    const endIso = formData.endDatePart
      ? combineLocalDateAndTimeToIso(formData.endDatePart, formData.endTimePart || '23:59')
      : null;

    if (startIso && endIso && new Date(endIso) <= new Date(startIso)) {
      toast.error('End date & time must be after Start date & time');
      return;
    }

    try {
      const payload = {
        ...formData,
        startDate: startIso,
        endDate: endIso,
      };
      await API.put(`/quizzes/${quizId}`, payload);
      toast.success('Quiz updated');
      navigate('/admin/dashboard');
    } catch {
      toast.error('Failed to update quiz');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex">
        <Navbar />
        <main className="flex-1 lg:ml-64 p-8">
          <div className="h-64 rounded-2xl bg-[var(--bg-muted)] animate-pulse" />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      <Navbar />
      <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8 max-w-5xl">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-4"
        >
          <ArrowLeft size={16} /> Back
        </button>

        <header className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Edit Quiz</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Update settings for {formData.title}
          </p>
        </header>

        <form onSubmit={handleSubmit} className="card p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Quiz Title *
              </label>
              <input
                type="text"
                className="input-field"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Description *
              </label>
              <textarea
                className="input-field min-h-[90px]"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Assessment Type *
              </label>
              <select
                className="input-field"
                value={formData.quizType}
                onChange={(e) => setFormData({ ...formData, quizType: e.target.value })}
              >
                <option value="quiz">Regular Quiz</option>
                <option value="class_test">Class Test</option>
                <option value="mid_term">Mid Term Examination</option>
                <option value="final_term">Final Term Examination</option>
                <option value="assessment">Practical / Assessment</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Quiz Format Scope *
              </label>
              <select
                className="input-field"
                value={formData.format}
                onChange={(e) => setFormData({ ...formData, format: e.target.value })}
              >
                <option value="hybrid">Hybrid (MCQs + Q&A Theory + Live Code)</option>
                <option value="mcq_only">Only MCQs</option>
                <option value="qna_only">Only Q&A Theory & Code</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Target Campus
              </label>
              <select
                className="input-field"
                value={formData.campus}
                onChange={(e) => setFormData({ ...formData, campus: e.target.value })}
              >
                <option value="">All Campuses</option>
                {meta.campuses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Target Batch
              </label>
              <select
                className="input-field"
                value={formData.batch}
                onChange={(e) => setFormData({ ...formData, batch: e.target.value })}
              >
                <option value="">All Batches</option>
                {meta.batches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Duration (Minutes) *
              </label>
              <input
                type="number"
                min={1}
                className="input-field"
                value={formData.duration}
                onChange={(e) => setFormData({ ...formData, duration: Number(e.target.value) })}
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1.5">
                Attempts Allowed *
              </label>
              <input
                type="number"
                min={1}
                max={10}
                className="input-field"
                value={formData.attemptsAllowed}
                onChange={(e) => setFormData({ ...formData, attemptsAllowed: Number(e.target.value) })}
                required
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] space-y-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Question Mix &amp; Marks Per Attempt
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                Set exactly how many questions of each type each student gets — 0 means that type will not appear in the quiz. Example: 10 MCQs, 2 Short, 1 Practical. If you upload more questions than required, a random shuffled subset is served to each student. Marks per question: 0 uses the marks entered with each question (template/manual), or set a fixed mark for every question of that type.
              </p>
            </div>
            <div className="space-y-2.5">
              <div className="hidden sm:grid sm:grid-cols-[1fr_180px_200px] gap-3 text-[11px] font-semibold uppercase text-[var(--text-secondary)] px-1">
                <span>Question Type</span>
                <span>Questions per Attempt</span>
                <span>Marks Each (0 = Auto)</span>
              </div>
              {[
                { countKey: 'mcqCount', marksKey: 'mcqMarks', label: 'MCQ' },
                { countKey: 'shortCount', marksKey: 'shortMarks', label: 'Short Q&A' },
                { countKey: 'longCount', marksKey: 'longMarks', label: 'Long Theory' },
                { countKey: 'codeCount', marksKey: 'codeMarks', label: 'Practical / Code' },
              ].map(({ countKey, marksKey, label }) => (
                <div key={countKey} className="grid grid-cols-2 sm:grid-cols-[1fr_180px_200px] gap-2 sm:gap-3 items-center p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border)]">
                  <span className="text-sm font-medium text-[var(--text-primary)] col-span-2 sm:col-span-1">{label}</span>
                  <div>
                    <label className="block sm:hidden text-[10px] font-semibold uppercase text-[var(--text-secondary)] mb-1">
                      Questions
                    </label>
                    <input
                      type="number"
                      min={0}
                      className="input-field py-2"
                      title="0 = no questions of this type"
                      value={formData[countKey]}
                      onChange={(e) =>
                        setFormData({ ...formData, [countKey]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
                      }
                    />
                  </div>
                  <div>
                    <label className="block sm:hidden text-[10px] font-semibold uppercase text-[var(--text-secondary)] mb-1">
                      Marks each
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      className="input-field py-2"
                      title="0 = use each question's own marks"
                      value={formData[marksKey]}
                      onChange={(e) =>
                        setFormData({ ...formData, [marksKey]: Math.max(0, Number(e.target.value) || 0) })
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <Calendar size={15} /> Schedule Window (Optional)
              </div>
              {(formData.startDatePart || formData.endDatePart) && (
                <button
                  type="button"
                  onClick={() =>
                    setFormData({
                      ...formData,
                      startDatePart: '',
                      startTimePart: '09:00',
                      endDatePart: '',
                      endTimePart: '23:59',
                    })
                  }
                  className="text-xs font-semibold text-rose-500 hover:underline cursor-pointer"
                >
                  Clear Schedule
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Start Date &amp; Time
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    className="input-field"
                    value={formData.startDatePart}
                    onChange={(e) => setFormData({ ...formData, startDatePart: e.target.value })}
                  />
                  <input
                    type="time"
                    className="input-field"
                    value={formData.startTimePart}
                    disabled={!formData.startDatePart}
                    onChange={(e) => setFormData({ ...formData, startTimePart: e.target.value })}
                  />
                </div>
                {formData.startDatePart && (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Opens:{' '}
                    <strong>
                      {formatDateTimeDisplay(
                        combineLocalDateAndTimeToIso(formData.startDatePart, formData.startTimePart)
                      )}
                    </strong>
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  End Date &amp; Time
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    className="input-field"
                    value={formData.endDatePart}
                    onChange={(e) => setFormData({ ...formData, endDatePart: e.target.value })}
                  />
                  <input
                    type="time"
                    className="input-field"
                    value={formData.endTimePart}
                    disabled={!formData.endDatePart}
                    onChange={(e) => setFormData({ ...formData, endTimePart: e.target.value })}
                  />
                </div>
                {formData.endDatePart && (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Closes:{' '}
                    <strong>
                      {formatDateTimeDisplay(
                        combineLocalDateAndTimeToIso(formData.endDatePart, formData.endTimePart)
                      )}
                    </strong>
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border)] cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={formData.shuffleQuestions}
                onChange={(e) => setFormData({ ...formData, shuffleQuestions: e.target.checked })}
              />
              <span>Shuffle Questions</span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border)] cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={formData.shuffleOptions}
                onChange={(e) => setFormData({ ...formData, shuffleOptions: e.target.checked })}
              />
              <span>Shuffle Options</span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border)] cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={formData.isPublished}
                onChange={(e) => setFormData({ ...formData, isPublished: e.target.checked })}
              />
              <span>Published</span>
            </label>
            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[var(--border)] cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={formData.resultsReleased}
                onChange={(e) => setFormData({ ...formData, resultsReleased: e.target.checked })}
              />
              <span>Release Results</span>
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <button type="submit" className="btn-primary py-3 px-6 text-sm flex items-center gap-2">
              <Save size={18} /> Save Changes
            </button>
          </div>
        </form>
      </main>
    </div>
  );
};

export default EditQuizPage;
