import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import API from '../api';
import Navbar from '../components/AdminNavbar';
import {
  Plus,
  Trash2,
  ArrowLeft,
  HelpCircle,
  CheckCircle2,
  Upload,
  FileSpreadsheet,
  Edit,
  X,
  AlertCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';

const QUESTION_TYPE_ALIASES = {
  mcq: ['mcq', 'multiple choice', 'multiple-choice', 'multiple choice question', 'objective'],
  short: ['short', 'short question', 'short q&a', 'short qna', 'qna', 'short answer', 'saq'],
  long: ['long', 'long question', 'long theory', 'theory', 'long answer', 'descriptive', 'essay'],
  code: ['code', 'practical', 'coding', 'programming', 'live code', 'code challenge', 'lab', 'practical task'],
};

const QUESTION_TYPE_LABELS = {
  mcq: 'MCQ',
  short: 'Short Q&A',
  long: 'Long Theory',
  code: 'Practical / Code',
};

const CODE_LANGUAGE_LABELS = {
  html_css: 'HTML & CSS',
  react: 'React',
  javascript: 'JavaScript',
};

const QUIZ_TYPE_MARK_KEYS = {
  mcq: 'mcqMarks',
  short: 'shortMarks',
  long: 'longMarks',
  code: 'codeMarks',
};

const TEMPLATE_HEADERS = [
  'Type',
  'Question',
  'Option A',
  'Option B',
  'Option C',
  'Option D',
  'Option E',
  'Correct Answer / Model Answer',
  'Marks',
  'Explanation',
  'Language',
  'Starter Code',
];

function normalizeQuestionType(rawType) {
  const t = String(rawType || '').trim().toLowerCase();
  if (!t) return '';
  const match = Object.entries(QUESTION_TYPE_ALIASES).find(([, aliases]) => aliases.includes(t));
  return match ? match[0] : '';
}

function normalizeCodeLanguage(rawLang) {
  const l = String(rawLang || '').trim().toLowerCase();
  if (['react', 'jsx', 'react jsx'].includes(l)) return 'react';
  if (['javascript', 'js', 'node', 'nodejs', 'vanilla'].includes(l)) return 'javascript';
  return 'html_css';
}

const QUESTION_COLUMN_ALIASES = {
  type: ['type', 'question type', 'questiontype', 'category'],
  questionText: ['question', 'question text', 'questiontext', 'prompt', 'q'],
  optionA: ['option a', 'a', 'option 1', 'opt a', 'choice a'],
  optionB: ['option b', 'b', 'option 2', 'opt b', 'choice b'],
  optionC: ['option c', 'c', 'option 3', 'opt c', 'choice c'],
  optionD: ['option d', 'd', 'option 4', 'opt d', 'choice d'],
  optionE: ['option e', 'e', 'option 5', 'opt e', 'choice e'],
  correctOption: [
    'correct answer / model answer',
    'correct option',
    'correct answer',
    'correct',
    'answer',
    'key',
    'model answer',
    'modelanswer',
    'rubric',
  ],
  marks: ['marks', 'mark', 'points', 'score', 'weight'],
  explanation: ['explanation', 'rationale', 'note', 'feedback'],
  language: ['language', 'code language', 'codelanguage', 'lang', 'stack', 'environment'],
  starterCode: ['starter code', 'startercode', 'starter_code', 'boilerplate', 'template', 'starter template'],
};

function autoMapQuestionColumns(headers) {
  const map = {};
  Object.keys(QUESTION_COLUMN_ALIASES).forEach((key) => {
    map[key] = '';
  });

  headers.forEach((h) => {
    const clean = String(h || '').replace(/^\uFEFF/, '').trim().toLowerCase();
    for (const [key, aliases] of Object.entries(QUESTION_COLUMN_ALIASES)) {
      if (!map[key] && aliases.includes(clean)) {
        map[key] = h;
      }
    }
  });

  return map;
}

function resolveCorrectAnswerText(rawCorrect, options) {
  const clean = String(rawCorrect ?? '').trim();
  if (!clean) return '';

  const letterMatch = clean.match(/^(?:option\s*)?([a-eA-E])$/i);
  if (letterMatch) {
    const idx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
    return options[idx] || '';
  }

  const exactOrCaseMatch = options.find((o) => o.toLowerCase() === clean.toLowerCase());
  return exactOrCaseMatch || '';
}

const DEFAULT_CODE_STARTERS = {
  html_css: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>My Page</title>
  <style>
    body {
      font-family: system-ui, sans-serif;
      padding: 24px;
    }
  </style>
</head>
<body>
  <!-- Write your HTML here -->
  <h1>Hello World</h1>
</body>
</html>`,
  react: `function App() {
  const [count, setCount] = React.useState(0);

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-3">Hello React</h1>
      <button
        className="px-4 py-2 rounded bg-indigo-600 text-white"
        onClick={() => setCount(count + 1)}
      >
        Count: {count}
      </button>
    </div>
  );
}`,
  javascript: `// Write your JavaScript solution below
function solution() {
  // Example
  console.log("Hello, World!");
}

solution();`,
};

const ManageQuestionsPage = () => {
  const { quizId } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState(null);

  const [newQuestion, setNewQuestion] = useState({
    questionText: '',
    type: 'mcq',
    codeLanguage: 'html_css',
    starterCode: '',
    options: ['', '', '', '', ''],
    correctAnswer: '',
    marks: 1,
    explanation: '',
  });

  // Bulk upload modal state (MCQ + Short/Long Q&A + Practical/Code)
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [rawRows, setRawRows] = useState([]);
  const [colMap, setColMap] = useState(autoMapQuestionColumns([]));
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [qRes, qsRes] = await Promise.all([
          API.get(`/quizzes/${quizId}`),
          API.get(`/quizzes/${quizId}/questions`),
        ]);
        setQuiz(qRes.data);
        setQuestions(qsRes.data);
      } catch {
        toast.error('Failed to load quiz questions');
      }
    };
    fetchData();
  }, [quizId]);

  const handleAddQuestion = async (e) => {
    e.preventDefault();
    const trimmedOptions = newQuestion.options.map((o) => o.trim()).filter(Boolean);
    if (newQuestion.type === 'mcq') {
      if (trimmedOptions.length < 2) {
        return toast.error('Please enter at least 2 options');
      }
      if (!newQuestion.correctAnswer || !trimmedOptions.includes(newQuestion.correctAnswer.trim())) {
        return toast.error('Please select one of the non-empty options as the correct answer');
      }
    }

    try {
      const payload = {
        ...newQuestion,
        options: newQuestion.type === 'mcq' ? trimmedOptions : [],
        correctAnswer: (newQuestion.correctAnswer || '').trim(),
      };
      const { data } = await API.post(`/quizzes/${quizId}/questions`, payload);
      setQuestions([...questions, data]);
      setShowAdd(false);
      setNewQuestion({
        questionText: '',
        type: 'mcq',
        codeLanguage: 'html_css',
        starterCode: '',
        options: ['', '', '', '', ''],
        correctAnswer: '',
        marks: 1,
        explanation: '',
      });
      toast.success('Question added');
    } catch {
      toast.error('Failed to add question');
    }
  };

  const handleSaveEditQuestion = async (e) => {
    e.preventDefault();
    if (!editingQuestion) return;
    const trimmedOptions = (editingQuestion.options || []).map((o) => o.trim()).filter(Boolean);
    if (editingQuestion.type === 'mcq') {
      if (trimmedOptions.length < 2) {
        return toast.error('Please enter at least 2 options');
      }
      if (!trimmedOptions.includes(editingQuestion.correctAnswer?.trim())) {
        return toast.error('Please select a valid correct option');
      }
    }
    try {
      const { data } = await API.put(`/quizzes/questions/${editingQuestion._id}`, {
        ...editingQuestion,
        options: editingQuestion.type === 'mcq' ? trimmedOptions : [],
        correctAnswer: (editingQuestion.correctAnswer || '').trim(),
      });
      setQuestions(questions.map((q) => (q._id === data._id ? data : q)));
      setEditingQuestion(null);
      toast.success('Question updated');
    } catch {
      toast.error('Failed to update question');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this question?')) return;
    try {
      await API.delete(`/quizzes/questions/${id}`);
      setQuestions(questions.filter((q) => q._id !== id));
      toast.success('Question removed');
    } catch {
      toast.error('Delete failed');
    }
  };

  const handleDownloadTemplate = () => {
    const sample = [
      {
        Type: 'mcq',
        Question: 'Which hook is used to manage state in a functional React component?',
        'Option A': 'useEffect',
        'Option B': 'useState',
        'Option C': 'useContext',
        'Option D': 'useMemo',
        'Option E': '',
        'Correct Answer / Model Answer': 'B',
        Marks: 2,
        Explanation: 'useState returns a stateful value and a function to update it.',
        Language: '',
        'Starter Code': '',
      },
      {
        Type: 'mcq',
        Question: 'Which CSS property enables Flexbox layout?',
        'Option A': 'display: block',
        'Option B': 'display: grid',
        'Option C': 'display: flex',
        'Option D': 'position: absolute',
        'Option E': '',
        'Correct Answer / Model Answer': 'C',
        Marks: 1,
        Explanation: 'display: flex turns an element into a flex container.',
        Language: '',
        'Starter Code': '',
      },
      {
        Type: 'short',
        Question: 'What is the difference between == and === in JavaScript?',
        'Option A': '',
        'Option B': '',
        'Option C': '',
        'Option D': '',
        'Option E': '',
        'Correct Answer / Model Answer':
          '== compares values after type coercion, while === compares both value and type without coercion.',
        Marks: 2,
        Explanation: '',
        Language: '',
        'Starter Code': '',
      },
      {
        Type: 'long',
        Question: 'Explain the React component lifecycle and how hooks map to its phases.',
        'Option A': '',
        'Option B': '',
        'Option C': '',
        'Option D': '',
        'Option E': '',
        'Correct Answer / Model Answer':
          'Key points: mount, update and unmount phases; useEffect handles side effects; cleanup functions run before unmount or re-run.',
        Marks: 5,
        Explanation: '',
        Language: '',
        'Starter Code': '',
      },
      {
        Type: 'code',
        Question: 'Build a responsive pricing card in HTML & CSS with a title, price and CTA button.',
        'Option A': '',
        'Option B': '',
        'Option C': '',
        'Option D': '',
        'Option E': '',
        'Correct Answer / Model Answer':
          'Card should be responsive, centered, with clear typography and a hover state on the CTA button.',
        Marks: 10,
        Explanation: '',
        Language: 'html_css',
        'Starter Code':
          '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>Pricing Card</title>\n</head>\n<body>\n  <!-- Build your pricing card here -->\n</body>\n</html>',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(sample, { header: TEMPLATE_HEADERS });
    ws['!cols'] = [
      { wch: 10 },
      { wch: 45 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 12 },
      { wch: 42 },
      { wch: 8 },
      { wch: 35 },
      { wch: 14 },
      { wch: 50 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Questions');

    const requiredMix = [
      ['MCQs', quiz?.mcqCount, quiz?.mcqMarks],
      ['Short Q&A', quiz?.shortCount, quiz?.shortMarks],
      ['Long Theory', quiz?.longCount, quiz?.longMarks],
      ['Practical / Code', quiz?.codeCount, quiz?.codeMarks],
    ]
      .filter(([, count]) => Number(count) > 0)
      .map(([label, count, marks]) =>
        Number(marks) > 0 ? `${count} ${label} (${marks} marks each)` : `${count} ${label} (own marks)`
      );

    const instructionRows = [
      ['How to fill this quiz question template'],
      ['1. Fill the "Questions" sheet — one question per row. Do not change the column headers.'],
      ['2. Type column accepts: mcq, short, long, code (the word "practical" is also accepted for code).'],
      ['3. MCQ rows: fill Option A–E (E is optional) and put the correct option letter (A–E) or exact option text in "Correct Answer / Model Answer".'],
      ['4. Short / Long rows: leave options blank; write the model answer or grading rubric in "Correct Answer / Model Answer" (optional).'],
      ['5. Practical / Code rows: set Language to html_css, react or javascript and paste boilerplate in "Starter Code" (optional).'],
      ['6. Sample rows are examples — overwrite them or delete them before uploading.'],
      ['7. Blank rows are ignored automatically.'],
      ['8. Marks follow the quiz setting "Marks Each" per question type. The Marks column below is used only when that quiz setting is 0 (Auto).'],
      [],
      requiredMix.length > 0
        ? [`Required mix per attempt for this quiz: ${requiredMix.join(', ')}. You may upload more questions than required — each student gets a random shuffled subset of exactly these counts (types set to 0 are excluded).`]
        : ['No fixed counts are set for this quiz (all counts are 0) — use Edit Quiz to set how many MCQs / Short / Long / Practical questions each student should receive.'],
    ];
    const instructions = XLSX.utils.aoa_to_sheet(instructionRows);
    instructions['!cols'] = [{ wch: 120 }];
    XLSX.utils.book_append_sheet(wb, instructions, 'Instructions');

    XLSX.writeFile(wb, 'quiz_questions_template.xlsx');
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bytes = new Uint8Array(evt.target.result);
        const wb = XLSX.read(bytes, { type: 'array' });
        const ws = wb.Sheets['Questions'] || wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json(ws, { defval: '' });
        if (!json.length) {
          toast.error('Uploaded file is empty');
          return;
        }
        const cols = Object.keys(json[0]);
        setRawRows(json);
        setColMap(autoMapQuestionColumns(cols));
      } catch {
        toast.error('Invalid Excel/CSV file');
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const previewQuestions = useMemo(() => {
    if (!rawRows.length) return [];
    const existingSet = new Set(questions.map((q) => q.questionText.trim().toLowerCase()));
    const seenInFile = new Set();
    const rows = [];

    rawRows.forEach((row, idx) => {
      const questionText = String(row[colMap.questionText] ?? '').trim();
      const optA = String(row[colMap.optionA] ?? '').trim();
      const optB = String(row[colMap.optionB] ?? '').trim();
      const optC = String(row[colMap.optionC] ?? '').trim();
      const optD = String(row[colMap.optionD] ?? '').trim();
      const optE = colMap.optionE ? String(row[colMap.optionE] ?? '').trim() : '';
      const options = [optA, optB, optC, optD, optE].filter(Boolean);

      const typeRaw = colMap.type ? String(row[colMap.type] ?? '').trim() : '';
      const rawCorrect = colMap.correctOption ? String(row[colMap.correctOption] ?? '').trim() : '';
      const marksRaw = colMap.marks ? row[colMap.marks] : '';
      const explanation = colMap.explanation ? String(row[colMap.explanation] ?? '').trim() : '';
      const languageRaw = colMap.language ? String(row[colMap.language] ?? '').trim() : '';
      const starterCode = colMap.starterCode ? String(row[colMap.starterCode] ?? '') : '';

      // Skip completely blank spacer rows in the template
      if (
        !questionText &&
        options.length === 0 &&
        !rawCorrect &&
        !typeRaw &&
        !languageRaw &&
        !starterCode.trim()
      ) {
        return;
      }

      const issues = [];
      let type = normalizeQuestionType(typeRaw);

      if (typeRaw) {
        if (!type) issues.push(`Unknown type "${typeRaw}"`);
      } else {
        // Backward compatibility with old MCQ-only template (no Type column)
        if (options.length > 0 || /^(?:option\s*)?[a-eA-E]$/i.test(rawCorrect)) type = 'mcq';
        else if (languageRaw || starterCode.trim()) type = 'code';
        else type = 'short';
      }

      if (!questionText) issues.push('Missing question text');

      // Configured quiz marks per type override the template Marks column
      const marksField = QUIZ_TYPE_MARK_KEYS[type];
      const configuredMark = marksField ? Number(quiz?.[marksField]) || 0 : 0;
      const marks = configuredMark > 0 ? configuredMark : Math.max(0.5, Number(marksRaw) || 1);

      let resolvedCorrect = '';
      let codeLanguage = 'html_css';

      if (type === 'mcq') {
        if (options.length < 2) issues.push('MCQ needs at least 2 options');
        if (!rawCorrect) {
          issues.push('Missing correct option');
        } else {
          resolvedCorrect = resolveCorrectAnswerText(rawCorrect, options);
          if (!resolvedCorrect) issues.push(`Correct option "${rawCorrect}" not in A–E`);
        }
      } else if (type === 'code') {
        codeLanguage = normalizeCodeLanguage(languageRaw);
        resolvedCorrect = rawCorrect;
      } else if (type) {
        resolvedCorrect = rawCorrect;
      }

      const qLower = questionText.toLowerCase();
      if (questionText) {
        if (existingSet.has(qLower)) issues.push('Duplicate (already in quiz)');
        else if (seenInFile.has(qLower)) issues.push('Duplicate (repeated in file)');
        seenInFile.add(qLower);
      }

      rows.push({
        rowNumber: idx + 1,
        type,
        questionText,
        options: type === 'mcq' ? options : [],
        rawCorrect,
        correctAnswer: resolvedCorrect,
        codeLanguage,
        starterCode: type === 'code' ? starterCode : '',
        marks,
        explanation,
        issues,
        isValid: issues.length === 0,
      });
    });

    return rows;
  }, [rawRows, colMap, questions, quiz]);

  const validPreviewQuestions = useMemo(
    () => previewQuestions.filter((q) => q.isValid),
    [previewQuestions]
  );

  const handleConfirmBulkUpload = async () => {
    if (validPreviewQuestions.length === 0) return toast.error('No valid questions to import');
    setImporting(true);
    try {
      const { data } = await API.post(`/quizzes/${quizId}/questions/bulk`, {
        questions: validPreviewQuestions.map((q) => ({
          type: q.type,
          questionText: q.questionText,
          options: q.type === 'mcq' ? q.options : [],
          correctAnswer: q.correctAnswer,
          marks: q.marks,
          explanation: q.explanation,
          codeLanguage: q.type === 'code' ? q.codeLanguage : undefined,
          starterCode: q.type === 'code' ? q.starterCode : '',
        })),
      });
      setQuestions((prev) => [...prev, ...(data.questions || [])]);
      setShowBulkModal(false);
      setRawRows([]);
      toast.success(`Imported ${data.insertedCount} questions`);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Bulk upload failed');
    } finally {
      setImporting(false);
    }
  };

  const totalMarksSum = useMemo(
    () => questions.reduce((sum, q) => sum + (Number(q.marks) || 1), 0),
    [questions]
  );

  const typeCounts = useMemo(
    () =>
      questions.reduce((acc, q) => {
        const t = QUESTION_TYPE_LABELS[q.type] ? q.type : 'mcq';
        acc[t] = (acc[t] || 0) + 1;
        return acc;
      }, {}),
    [questions]
  );

  const requiredMix = useMemo(() => {
    if (!quiz) return [];
    return [
      { type: 'mcq', label: 'MCQ', count: Number(quiz.mcqCount) || 0, marks: Number(quiz.mcqMarks) || 0 },
      { type: 'short', label: 'Short', count: Number(quiz.shortCount) || 0, marks: Number(quiz.shortMarks) || 0 },
      { type: 'long', label: 'Long', count: Number(quiz.longCount) || 0, marks: Number(quiz.longMarks) || 0 },
      { type: 'code', label: 'Practical', count: Number(quiz.codeCount) || 0, marks: Number(quiz.codeMarks) || 0 },
    ].filter((item) => item.count > 0);
  }, [quiz]);

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      <Navbar />
      <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8">
        <button
          onClick={() => navigate('/admin/dashboard')}
          className="flex items-center gap-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-4"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </button>

        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Question Bank
            </span>
            <h1 className="text-2xl sm:text-3xl font-bold mt-0.5">{quiz?.title || 'Quiz Questions'}</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {questions.length} Questions • {totalMarksSum} Total Marks
              {Object.keys(typeCounts).length > 0 && (
                <span>
                  {' '}
                  •{' '}
                  {Object.entries(typeCounts)
                    .map(([t, count]) => `${count} ${QUESTION_TYPE_LABELS[t] || t}`)
                    .join(' • ')}
                </span>
              )}
            </p>
            {requiredMix.length > 0 && (
              <p className="text-xs text-[var(--accent)] mt-1.5 font-medium">
                Serving per attempt:{' '}
                {requiredMix
                  .map(({ type, label, count, marks }) => {
                    const available = typeCounts[type] || 0;
                    const marksNote = marks > 0 ? ` × ${marks} mark${marks === 1 ? '' : 's'} each` : '';
                    return available < count
                      ? `${count} ${label}${marksNote} (only ${available} in bank)`
                      : `${count} ${label}${marksNote}`;
                  })
                  .join(', ')}{' '}
                — randomly picked &amp; shuffled from the bank
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button onClick={handleDownloadTemplate} className="btn-secondary text-xs sm:text-sm flex items-center gap-2">
              <FileSpreadsheet size={16} /> Download Template
            </button>
            <button
              onClick={() => setShowBulkModal(true)}
              className="btn-secondary text-xs sm:text-sm flex items-center gap-2"
            >
              <Upload size={16} /> Bulk Upload Questions
            </button>
            <button
              onClick={() => setShowAdd(!showAdd)}
              className="btn-primary text-xs sm:text-sm flex items-center gap-2"
            >
              <Plus size={16} /> {showAdd ? 'Close Form' : 'Add Question'}
            </button>
          </div>
        </header>

        {/* Manual Question Form */}
        {showAdd && (
          <form onSubmit={handleAddQuestion} className="card p-6 mb-6 space-y-5">
            <h2 className="text-base font-bold">Add Single Question</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold uppercase mb-1">Question Text *</label>
                <textarea
                  className="input-field min-h-[80px]"
                  value={newQuestion.questionText}
                  onChange={(e) => setNewQuestion({ ...newQuestion, questionText: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Type</label>
                <select
                  className="input-field"
                  value={newQuestion.type}
                  onChange={(e) =>
                    setNewQuestion({
                      ...newQuestion,
                      type: e.target.value,
                      correctAnswer: '',
                      codeLanguage: e.target.value === 'code' ? 'html_css' : newQuestion.codeLanguage,
                    })
                  }
                >
                  <option value="mcq">Multiple Choice (MCQ)</option>
                  <option value="short">Short Question / Answer</option>
                  <option value="long">Long Question / Detailed Theory</option>
                  <option value="code">Live Coding Challenge</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Marks</label>
                <input
                  type="number"
                  min={0.5}
                  step="0.5"
                  className="input-field"
                  value={newQuestion.marks}
                  onChange={(e) => setNewQuestion({ ...newQuestion, marks: Number(e.target.value) })}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Explanation (Optional)</label>
                <input
                  type="text"
                  placeholder="Shown when results are released"
                  className="input-field"
                  value={newQuestion.explanation}
                  onChange={(e) => setNewQuestion({ ...newQuestion, explanation: e.target.value })}
                />
              </div>

              {newQuestion.type === 'code' && (
                <>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold uppercase mb-1">Coding Language Environment</label>
                    <select
                      className="input-field"
                      value={newQuestion.codeLanguage}
                      onChange={(e) => setNewQuestion({ ...newQuestion, codeLanguage: e.target.value })}
                    >
                      <option value="html_css">HTML5 & CSS3 (Web Interface)</option>
                      <option value="react">React (JSX Components & State)</option>
                      <option value="javascript">JavaScript (Logic & Functions)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-semibold uppercase">
                        Starter Code / Boilerplate (Optional)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setNewQuestion({
                            ...newQuestion,
                            starterCode: DEFAULT_CODE_STARTERS[newQuestion.codeLanguage] || '',
                          })
                        }
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                      >
                        Insert Default Template
                      </button>
                    </div>
                    <textarea
                      placeholder="// Starter template for students to build upon...&#10;function solution() {&#10;&#10;}"
                      className="input-field font-mono text-xs min-h-[110px]"
                      value={newQuestion.starterCode}
                      onChange={(e) => setNewQuestion({ ...newQuestion, starterCode: e.target.value })}
                    />
                  </div>
                </>
              )}
            </div>

            {newQuestion.type === 'mcq' ? (
              <div className="space-y-3">
                <label className="block text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Options (Select radio button next to the correct option; Option E is optional)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {newQuestion.options.map((opt, i) => (
                    <div key={i} className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="correctAnswer"
                        checked={newQuestion.correctAnswer === opt && opt.trim() !== ''}
                        onChange={() => setNewQuestion({ ...newQuestion, correctAnswer: opt })}
                      />
                      <input
                        type="text"
                        placeholder={`Option ${String.fromCharCode(65 + i)}${i === 4 ? ' (Optional)' : ''}`}
                        className="input-field"
                        value={opt}
                        onChange={(e) => {
                          const updated = [...newQuestion.options];
                          const wasCorrect = newQuestion.correctAnswer === updated[i];
                          updated[i] = e.target.value;
                          setNewQuestion({
                            ...newQuestion,
                            options: updated,
                            correctAnswer: wasCorrect ? e.target.value : newQuestion.correctAnswer,
                          });
                        }}
                        required={i < 2}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : newQuestion.type === 'code' ? (
              <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-700 dark:text-blue-300">
                <strong>Live Code Evaluation:</strong> Students will get an embedded VS Code-style editor (Monaco) with HTML/JSX tag auto-close, ES7+ snippets, Ctrl+Space suggestions and a Live Preview panel during the quiz. You can inspect their code and live result in the Grading Studio.
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">
                  Model Answer / Rubric (Optional - for teacher grading reference)
                </label>
                <textarea
                  className="input-field min-h-[70px]"
                  placeholder="Key concepts or expected answer to help you evaluate student submissions..."
                  value={newQuestion.correctAnswer}
                  onChange={(e) => setNewQuestion({ ...newQuestion, correctAnswer: e.target.value })}
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAdd(false)} className="btn-secondary text-sm">
                Cancel
              </button>
              <button type="submit" className="btn-primary text-sm">
                Save Question
              </button>
            </div>
          </form>
        )}

        {/* Questions List */}
        <div className="space-y-4">
          {questions.map((q, idx) => (
            <div key={q._id} className="card p-5 relative">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent)] font-bold text-sm flex items-center justify-center shrink-0">
                    {idx + 1}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-[11px] font-semibold uppercase px-2 py-0.5 rounded ${
                        q.type === 'code'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : q.type === 'long'
                          ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400'
                          : q.type === 'short'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      }`}>
                        {q.type === 'code'
                          ? `Code (${q.codeLanguage === 'react' ? 'React' : q.codeLanguage === 'javascript' ? 'JS' : 'HTML/CSS'})`
                          : q.type === 'long'
                          ? 'Long Theory'
                          : q.type === 'short'
                          ? 'Short Q&A'
                          : 'MCQ'}
                      </span>
                      <span className="text-xs text-[var(--text-secondary)]">{q.marks} Marks</span>
                    </div>
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">{q.questionText}</h3>

                    {q.type === 'mcq' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3">
                        {(q.options || []).map((opt, i) => {
                          const isCorrect = q.correctAnswer === opt;
                          return (
                            <div
                              key={i}
                              className={`flex items-center gap-2 text-xs p-2.5 rounded-lg border ${
                                isCorrect
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : 'border-[var(--border)] text-[var(--text-secondary)]'
                              }`}
                            >
                              <span className="font-mono font-bold">
                                {String.fromCharCode(65 + i)}.
                              </span>
                              <span className="flex-1">{opt}</span>
                              {isCorrect && <CheckCircle2 size={14} className="shrink-0" />}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'code' && (
                      <div className="mt-3 p-3 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] text-xs font-mono">
                        <div className="text-[10px] uppercase font-bold text-[var(--text-secondary)] mb-1">
                          Environment: {q.codeLanguage === 'react' ? 'React JSX' : q.codeLanguage === 'javascript' ? 'JavaScript' : 'HTML5 & CSS3'}
                        </div>
                        {q.starterCode ? (
                          <pre className="whitespace-pre-wrap text-[var(--text-secondary)] overflow-x-auto max-h-24">
                            {q.starterCode}
                          </pre>
                        ) : (
                          <span className="text-[var(--text-muted)] italic">No starter template provided</span>
                        )}
                      </div>
                    )}

                    {(q.type === 'short' || q.type === 'long') && q.correctAnswer && (
                      <div className="mt-3 p-2.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] text-xs text-[var(--text-secondary)]">
                        <strong>Grading Rubric / Model Key:</strong> {q.correctAnswer}
                      </div>
                    )}

                    {q.explanation && (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        Explanation: {q.explanation}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      const padded = [...(q.options || [])];
                      while (padded.length < 5) padded.push('');
                      setEditingQuestion({ ...q, options: padded });
                    }}
                    className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--accent)] rounded-lg"
                    title="Edit Question"
                  >
                    <Edit size={16} />
                  </button>
                  <button
                    onClick={() => handleDelete(q._id)}
                    className="p-1.5 text-[var(--text-secondary)] hover:text-rose-600 rounded-lg"
                    title="Delete Question"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </div>
          ))}

          {questions.length === 0 && !showAdd && (
            <div className="card p-14 text-center">
              <HelpCircle size={40} className="mx-auto text-[var(--text-muted)] mb-3" />
              <p className="font-semibold text-base">No questions in this quiz yet</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Add questions manually or download the template and use Bulk Upload Questions (.xlsx / .csv) for MCQs, Q&amp;A and Practical tasks.
              </p>
            </div>
          )}
        </div>

        {/* Edit Question Modal */}
        {editingQuestion && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <form onSubmit={handleSaveEditQuestion} className="card max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center">
                <h3 className="text-lg font-bold">Edit Question</h3>
                <button type="button" onClick={() => setEditingQuestion(null)}>
                  <X size={18} />
                </button>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase mb-1">Question Text</label>
                <textarea
                  className="input-field min-h-[80px]"
                  value={editingQuestion.questionText}
                  onChange={(e) =>
                    setEditingQuestion({ ...editingQuestion, questionText: e.target.value })
                  }
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase mb-1">Type</label>
                  <select
                    className="input-field"
                    value={editingQuestion.type}
                    onChange={(e) =>
                      setEditingQuestion({
                        ...editingQuestion,
                        type: e.target.value,
                        codeLanguage: e.target.value === 'code' ? (editingQuestion.codeLanguage || 'html_css') : editingQuestion.codeLanguage,
                      })
                    }
                  >
                    <option value="mcq">Multiple Choice (MCQ)</option>
                    <option value="short">Short Question / Answer</option>
                    <option value="long">Long Question / Detailed Theory</option>
                    <option value="code">Live Coding Challenge</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase mb-1">Marks</label>
                  <input
                    type="number"
                    min={0.5}
                    step="0.5"
                    className="input-field"
                    value={editingQuestion.marks}
                    onChange={(e) =>
                      setEditingQuestion({ ...editingQuestion, marks: Number(e.target.value) })
                    }
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase mb-1">Explanation</label>
                  <input
                    type="text"
                    className="input-field"
                    value={editingQuestion.explanation || ''}
                    onChange={(e) =>
                      setEditingQuestion({ ...editingQuestion, explanation: e.target.value })
                    }
                  />
                </div>
              </div>

              {editingQuestion.type === 'code' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase mb-1">Coding Language Environment</label>
                    <select
                      className="input-field"
                      value={editingQuestion.codeLanguage || 'html_css'}
                      onChange={(e) => setEditingQuestion({ ...editingQuestion, codeLanguage: e.target.value })}
                    >
                      <option value="html_css">HTML5 & CSS3 (Web Interface)</option>
                      <option value="react">React (JSX Components & State)</option>
                      <option value="javascript">JavaScript (Logic & Functions)</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-semibold uppercase">
                        Starter Code / Boilerplate (Optional)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingQuestion({
                            ...editingQuestion,
                            starterCode:
                              DEFAULT_CODE_STARTERS[editingQuestion.codeLanguage || 'html_css'] || '',
                          })
                        }
                        className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                      >
                        Insert Default Template
                      </button>
                    </div>
                    <textarea
                      className="input-field font-mono text-xs min-h-[110px]"
                      value={editingQuestion.starterCode || ''}
                      onChange={(e) => setEditingQuestion({ ...editingQuestion, starterCode: e.target.value })}
                    />
                  </div>
                </div>
              )}

              {editingQuestion.type === 'mcq' && (
                <div className="space-y-2.5">
                  <label className="block text-xs font-semibold uppercase">Options (Select Correct)</label>
                  {editingQuestion.options.map((opt, i) => (
                    <div key={i} className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="editCorrectAnswer"
                        checked={editingQuestion.correctAnswer === opt && opt.trim() !== ''}
                        onChange={() => setEditingQuestion({ ...editingQuestion, correctAnswer: opt })}
                      />
                      <input
                        type="text"
                        className="input-field"
                        placeholder={`Option ${String.fromCharCode(65 + i)}`}
                        value={opt}
                        onChange={(e) => {
                          const opts = [...editingQuestion.options];
                          const wasCorrect = editingQuestion.correctAnswer === opts[i];
                          opts[i] = e.target.value;
                          setEditingQuestion({
                            ...editingQuestion,
                            options: opts,
                            correctAnswer: wasCorrect ? e.target.value : editingQuestion.correctAnswer,
                          });
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {(editingQuestion.type === 'short' || editingQuestion.type === 'long') && (
                <div>
                  <label className="block text-xs font-semibold uppercase mb-1">
                    Model Answer / Rubric (Optional - for grading reference)
                  </label>
                  <textarea
                    className="input-field min-h-[70px]"
                    value={editingQuestion.correctAnswer || ''}
                    onChange={(e) => setEditingQuestion({ ...editingQuestion, correctAnswer: e.target.value })}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingQuestion(null)} className="btn-secondary text-xs">
                  Cancel
                </button>
                <button type="submit" className="btn-primary text-xs">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Bulk Upload Modal (MCQ + Short/Long Q&A + Practical/Code) */}
        {showBulkModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="card max-w-5xl w-full p-6 space-y-4 max-h-[90vh] flex flex-col">
              <div className="flex justify-between items-center">
                <div>
                  <h3 className="text-lg font-bold">Bulk Upload Questions (.xlsx / .csv)</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Mix MCQs, Short Q&amp;A, Long Theory and Practical/Code in one file. Columns: Type, Question, Option A–E, Correct Answer / Model Answer, Marks, Explanation, Language, Starter Code
                  </p>
                </div>
                <button
                  onClick={() => {
                    setShowBulkModal(false);
                    setRawRows([]);
                  }}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)]">
                <label className="btn-primary text-xs cursor-pointer flex items-center gap-2">
                  <Upload size={14} /> Choose Excel / CSV
                  <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} className="hidden" />
                </label>
                <button onClick={handleDownloadTemplate} className="btn-secondary text-xs flex items-center gap-1.5">
                  <FileSpreadsheet size={14} /> Download Template
                </button>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Type: mcq, short, long, code (practical). Legacy MCQ-only sheets are still supported.
                </span>
              </div>

              {rawRows.length > 0 && (
                <>
                  <div className="flex items-center gap-4 text-xs font-semibold">
                    <span className="px-2.5 py-1 rounded bg-[var(--bg-muted)]">
                      Total Rows: {previewQuestions.length}
                    </span>
                    <span className="px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-600 flex items-center gap-1">
                      <CheckCircle2 size={14} /> Valid: {validPreviewQuestions.length}
                    </span>
                    <span className="px-2.5 py-1 rounded bg-rose-500/10 text-rose-600 flex items-center gap-1">
                      <AlertCircle size={14} /> Invalid: {previewQuestions.length - validPreviewQuestions.length}
                    </span>
                  </div>

                  <div className="flex-1 overflow-y-auto border border-[var(--border)] rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[var(--bg-muted)] text-[var(--text-secondary)] uppercase sticky top-0">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Type</th>
                          <th className="px-3 py-2">Question</th>
                          <th className="px-3 py-2">Options / Details</th>
                          <th className="px-3 py-2">Answer / Model Answer</th>
                          <th className="px-3 py-2">Marks</th>
                          <th className="px-3 py-2">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {previewQuestions.map((row) => (
                          <tr key={row.rowNumber} className={row.isValid ? '' : 'bg-rose-500/5'}>
                            <td className="px-3 py-2">{row.rowNumber}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {row.type ? QUESTION_TYPE_LABELS[row.type] : '—'}
                            </td>
                            <td className="px-3 py-2 max-w-xs truncate" title={row.questionText}>
                              {row.questionText || '—'}
                            </td>
                            <td className="px-3 py-2 text-[var(--text-secondary)] max-w-xs">
                              {row.type === 'mcq' ? (
                                <span className="line-clamp-2" title={row.options.join(' | ')}>
                                  {row.options.join(' | ')}
                                </span>
                              ) : row.type === 'code' ? (
                                <span>
                                  {CODE_LANGUAGE_LABELS[row.codeLanguage] || 'HTML & CSS'}
                                  {row.starterCode?.trim() ? ' • Starter code' : ''}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-3 py-2 font-semibold text-emerald-600 max-w-xs">
                              <span className="line-clamp-2" title={row.correctAnswer || row.rawCorrect}>
                                {row.correctAnswer || row.rawCorrect || '—'}
                              </span>
                            </td>
                            <td className="px-3 py-2">{row.marks}</td>
                            <td className="px-3 py-2">
                              {row.isValid ? (
                                <span className="text-emerald-600 font-medium">Ready</span>
                              ) : (
                                <span className="text-rose-600 font-semibold">{row.issues.join(', ')}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                <button
                  onClick={() => {
                    setShowBulkModal(false);
                    setRawRows([]);
                  }}
                  className="btn-secondary text-xs"
                >
                  Cancel
                </button>
                <button
                  disabled={validPreviewQuestions.length === 0 || importing}
                  onClick={handleConfirmBulkUpload}
                  className="btn-primary text-xs disabled:opacity-40"
                >
                  {importing ? 'Uploading...' : `Confirm & Add ${validPreviewQuestions.length} Question(s)`}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default ManageQuestionsPage;
