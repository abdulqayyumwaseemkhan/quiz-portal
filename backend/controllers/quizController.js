const asyncHandler = require('express-async-handler');
const Quiz = require('../models/Quiz');
const Question = require('../models/Question');
const Result = require('../models/Result');
const cache = require('../utils/cache');
const { getAdminScope } = require('../middleware/auth');

const sanitizeQuestionCount = (value) => Math.max(0, Math.floor(Number(value) || 0));
const sanitizeTypeMarks = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0.5, n);
};

const TYPE_COUNT_FIELDS = { mcq: 'mcqCount', short: 'shortCount', long: 'longCount', code: 'codeCount' };
const TYPE_MARK_FIELDS = { mcq: 'mcqMarks', short: 'shortMarks', long: 'longMarks', code: 'codeMarks' };
const QUESTION_TYPE_LIST = ['mcq', 'short', 'long', 'code'];

const readQuizField = (quiz, field) =>
  typeof quiz?.get === 'function' ? quiz.get(field) : quiz?.[field];

const getQuizTypeMark = (quiz, type) => {
  const field = TYPE_MARK_FIELDS[type];
  if (!field) return 0;
  const configured = Number(readQuizField(quiz, field)) || 0;
  return configured > 0 ? configured : 0;
};

const normalizeQuestionType = (rawType, hasOptions, hasCodeMeta) => {
  const t = String(rawType || '').trim().toLowerCase();
  if (!t) {
    if (hasOptions) return 'mcq';
    if (hasCodeMeta) return 'code';
    return 'short';
  }
  if (['mcq', 'multiple choice', 'multiple-choice', 'multiple choice question', 'objective'].includes(t)) return 'mcq';
  if (['short', 'short question', 'short q&a', 'short qna', 'qna', 'short answer', 'saq'].includes(t)) return 'short';
  if (['long', 'long question', 'long theory', 'theory', 'long answer', 'descriptive', 'essay'].includes(t)) return 'long';
  if (['code', 'practical', 'coding', 'programming', 'live code', 'code challenge', 'lab', 'practical task'].includes(t)) return 'code';
  return null;
};

const normalizeCodeLanguage = (rawLang) => {
  const l = String(rawLang || '').trim().toLowerCase();
  if (['react', 'jsx', 'react jsx'].includes(l)) return 'react';
  if (['javascript', 'js', 'node', 'nodejs', 'vanilla'].includes(l)) return 'javascript';
  return 'html_css';
};

async function syncQuizTotalMarks(quizId) {
  const quiz = await Quiz.findById(quizId)
    .select('questionMixEnabled mcqCount shortCount longCount codeCount mcqMarks shortMarks longMarks codeMarks')
    .lean();
  const questions = await Question.find({ quizId }).select('type marks').lean();
  if (!quiz) return;

  const questionsWithType = questions.map((q) => ({
    type: q.type && TYPE_COUNT_FIELDS[q.type] ? q.type : 'mcq',
    marks: Number(q.marks) || 1,
  }));

  let total = 0;
  if (quiz.questionMixEnabled) {
    QUESTION_TYPE_LIST.forEach((type) => {
      const requested = Math.max(0, Math.floor(Number(quiz[TYPE_COUNT_FIELDS[type]]) || 0));
      if (requested <= 0) return; // 0 = no questions of this type served
      const pool = questionsWithType.filter((q) => q.type === type).map((q) => q.marks);
      if (pool.length === 0) return;
      const configuredMark = getQuizTypeMark(quiz, type);
      const served = Math.min(requested, pool.length);
      if (configuredMark > 0) {
        total += served * configuredMark;
      } else if (pool.length <= requested) {
        total += pool.reduce((a, b) => a + b, 0);
      } else {
        const sum = pool.reduce((a, b) => a + b, 0);
        total += (sum / pool.length) * requested;
      }
    });
    total = Number(total.toFixed(2));
  } else {
    total = questionsWithType.reduce((sum, q) => {
      const configuredMark = getQuizTypeMark(quiz, q.type);
      return sum + (configuredMark > 0 ? configuredMark : q.marks);
    }, 0);
  }

  await Quiz.updateOne({ _id: quizId }, { $set: { totalMarks: total } });
  cache.invalidate(`quiz:${quizId}`);
}

// Apply configured per-type marks to all existing questions of that type
async function syncQuizTypeMarks(quizId, quiz) {
  for (const type of QUESTION_TYPE_LIST) {
    const mark = getQuizTypeMark(quiz, type);
    if (mark > 0) {
      await Question.updateMany({ quizId, type }, { $set: { marks: mark } });
    }
  }
}

// --- Quiz Controllers ---

const createQuiz = asyncHandler(async (req, res) => {
  const {
    title,
    description,
    duration,
    totalMarks,
    startDate,
    endDate,
    campus,
    batch,
    shuffleQuestions,
    shuffleOptions,
    attemptsAllowed,
    isPublished,
    resultsReleased,
    quizType,
    format,
    mcqCount,
    shortCount,
    longCount,
    codeCount,
    mcqMarks,
    shortMarks,
    longMarks,
    codeMarks,
  } = req.body;

  const quiz = await Quiz.create({
    title,
    description,
    duration: Number(duration) || 30,
    totalMarks: Number(totalMarks) || 10,
    startDate: startDate || null,
    endDate: endDate || null,
    campus: (campus || '').trim(),
    batch: (batch || '').trim(),
    shuffleQuestions: shuffleQuestions !== undefined ? Boolean(shuffleQuestions) : true,
    shuffleOptions: shuffleOptions !== undefined ? Boolean(shuffleOptions) : true,
    attemptsAllowed: Math.max(1, Number(attemptsAllowed) || 1),
    isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
    resultsReleased: Boolean(resultsReleased),
    quizType: quizType || 'quiz',
    format: format || 'hybrid',
    questionMixEnabled: true,
    mcqCount: sanitizeQuestionCount(mcqCount),
    shortCount: sanitizeQuestionCount(shortCount),
    longCount: sanitizeQuestionCount(longCount),
    codeCount: sanitizeQuestionCount(codeCount),
    mcqMarks: sanitizeTypeMarks(mcqMarks),
    shortMarks: sanitizeTypeMarks(shortMarks),
    longMarks: sanitizeTypeMarks(longMarks),
    codeMarks: sanitizeTypeMarks(codeMarks),
    createdBy: req.admin._id,
  });

  res.status(201).json(quiz);
});

const getQuizzes = asyncHandler(async (req, res) => {
  const query = getAdminScope(req, 'createdBy');
  const quizzes = await Quiz.find(query).sort({ createdAt: -1 }).lean();

  if (quizzes.length === 0) {
    return res.json([]);
  }

  const quizIds = quizzes.map((q) => q._id);

  // Aggregate question counts & submitted attempt counts in single batch queries (no N+1)
  const [questionCounts, attemptCounts] = await Promise.all([
    Question.aggregate([
      { $match: { quizId: { $in: quizIds } } },
      { $group: { _id: '$quizId', count: { $sum: 1 }, marksSum: { $sum: '$marks' } } },
    ]),
    Result.aggregate([
      { $match: { quizId: { $in: quizIds }, status: { $ne: 'in_progress' } } },
      { $group: { _id: '$quizId', count: { $sum: 1 } } },
    ]),
  ]);

  const qCountMap = new Map(questionCounts.map((i) => [i._id.toString(), i]));
  const aCountMap = new Map(attemptCounts.map((i) => [i._id.toString(), i.count]));

  const enriched = quizzes.map((q) => {
    const qMeta = qCountMap.get(q._id.toString());
    return {
      ...q,
      questionCount: qMeta?.count || 0,
      attemptCount: aCountMap.get(q._id.toString()) || 0,
    };
  });

  res.json(enriched);
});

const getQuizById = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: req.params.id, ...scope }).lean();
  if (quiz) {
    res.json(quiz);
  } else {
    res.status(404);
    throw new Error('Quiz not found');
  }
});

const updateQuiz = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: req.params.id, ...scope });
  if (!quiz) {
    res.status(404);
    throw new Error('Quiz not found');
  }

  if (req.body.title !== undefined) quiz.title = req.body.title.trim();
  if (req.body.description !== undefined) quiz.description = req.body.description;
  if (req.body.duration !== undefined) quiz.duration = Number(req.body.duration);
  if (req.body.totalMarks !== undefined) quiz.totalMarks = Number(req.body.totalMarks);
  if (req.body.hasOwnProperty('startDate')) quiz.startDate = req.body.startDate || null;
  if (req.body.hasOwnProperty('endDate')) quiz.endDate = req.body.endDate || null;
  if (req.body.hasOwnProperty('campus')) quiz.campus = (req.body.campus || '').trim();
  if (req.body.hasOwnProperty('batch')) quiz.batch = (req.body.batch || '').trim();
  if (req.body.hasOwnProperty('shuffleQuestions')) quiz.shuffleQuestions = Boolean(req.body.shuffleQuestions);
  if (req.body.hasOwnProperty('shuffleOptions')) quiz.shuffleOptions = Boolean(req.body.shuffleOptions);
  if (req.body.hasOwnProperty('attemptsAllowed')) {
    quiz.attemptsAllowed = Math.max(1, Number(req.body.attemptsAllowed) || 1);
  }
  if (req.body.hasOwnProperty('isPublished')) quiz.isPublished = Boolean(req.body.isPublished);
  if (req.body.hasOwnProperty('resultsReleased')) quiz.resultsReleased = Boolean(req.body.resultsReleased);
  if (req.body.quizType !== undefined) quiz.quizType = req.body.quizType;
  if (req.body.format !== undefined) quiz.format = req.body.format;
  let countsChanged = false;
  let marksChanged = false;
  if (req.body.hasOwnProperty('mcqCount')) {
    quiz.mcqCount = sanitizeQuestionCount(req.body.mcqCount);
    countsChanged = true;
  }
  if (req.body.hasOwnProperty('shortCount')) {
    quiz.shortCount = sanitizeQuestionCount(req.body.shortCount);
    countsChanged = true;
  }
  if (req.body.hasOwnProperty('longCount')) {
    quiz.longCount = sanitizeQuestionCount(req.body.longCount);
    countsChanged = true;
  }
  if (req.body.hasOwnProperty('codeCount')) {
    quiz.codeCount = sanitizeQuestionCount(req.body.codeCount);
    countsChanged = true;
  }
  if (req.body.hasOwnProperty('mcqMarks')) {
    quiz.mcqMarks = sanitizeTypeMarks(req.body.mcqMarks);
    marksChanged = true;
  }
  if (req.body.hasOwnProperty('shortMarks')) {
    quiz.shortMarks = sanitizeTypeMarks(req.body.shortMarks);
    marksChanged = true;
  }
  if (req.body.hasOwnProperty('longMarks')) {
    quiz.longMarks = sanitizeTypeMarks(req.body.longMarks);
    marksChanged = true;
  }
  if (req.body.hasOwnProperty('codeMarks')) {
    quiz.codeMarks = sanitizeTypeMarks(req.body.codeMarks);
    marksChanged = true;
  }
  if (countsChanged || marksChanged) {
    quiz.questionMixEnabled = true;
  }

  let updatedQuiz = await quiz.save();
  cache.invalidate(`quiz:${quiz._id}`);
  if (countsChanged || marksChanged) {
    if (marksChanged) await syncQuizTypeMarks(quiz._id, quiz);
    await syncQuizTotalMarks(quiz._id);
    updatedQuiz = await Quiz.findById(quiz._id);
  }
  res.json(updatedQuiz);
});

const duplicateQuiz = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const original = await Quiz.findOne({ _id: req.params.id, ...scope }).lean();
  if (!original) {
    res.status(404);
    throw new Error('Original quiz not found');
  }

  const { title, campus, batch, startDate, endDate, isPublished } = req.body || {};

  const duplicatedQuiz = await Quiz.create({
    title: title ? title.trim() : `${original.title} (Copy)`,
    description: original.description,
    duration: original.duration,
    totalMarks: original.totalMarks,
    startDate: startDate !== undefined ? startDate : original.startDate,
    endDate: endDate !== undefined ? endDate : original.endDate,
    campus: campus !== undefined ? campus.trim() : original.campus || '',
    batch: batch !== undefined ? batch.trim() : original.batch || '',
    shuffleQuestions: original.shuffleQuestions !== false,
    shuffleOptions: original.shuffleOptions !== false,
    attemptsAllowed: original.attemptsAllowed || 1,
    isPublished: isPublished !== undefined ? Boolean(isPublished) : false,
    resultsReleased: false,
    quizType: original.quizType || 'quiz',
    format: original.format || 'hybrid',
    questionMixEnabled: Boolean(original.questionMixEnabled),
    mcqCount: original.mcqCount || 0,
    shortCount: original.shortCount || 0,
    longCount: original.longCount || 0,
    codeCount: original.codeCount || 0,
    mcqMarks: original.mcqMarks || 0,
    shortMarks: original.shortMarks || 0,
    longMarks: original.longMarks || 0,
    codeMarks: original.codeMarks || 0,
    createdBy: req.admin._id,
  });

  const originalQuestions = await Question.find({ quizId: original._id }).lean();
  if (originalQuestions.length > 0) {
    const clonedQuestions = originalQuestions.map((q) => ({
      quizId: duplicatedQuiz._id,
      questionText: q.questionText,
      type: q.type || 'mcq',
      codeLanguage: q.codeLanguage || 'html_css',
      starterCode: q.starterCode || '',
      options: q.options || [],
      correctAnswer: q.correctAnswer || '',
      marks: q.marks || 1,
      explanation: q.explanation || '',
    }));
    await Question.insertMany(clonedQuestions);
  }

  res.status(201).json({
    ...duplicatedQuiz.toObject(),
    questionCount: originalQuestions.length,
    attemptCount: 0,
  });
});

const deleteQuiz = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: req.params.id, ...scope });
  if (quiz) {
    await Question.deleteMany({ quizId: quiz._id });
    await Quiz.deleteOne({ _id: quiz._id });
    cache.invalidate(`quiz:${quiz._id}`);
    res.json({ message: 'Quiz and its questions removed' });
  } else {
    res.status(404);
    throw new Error('Quiz not found');
  }
});

// --- Question Controllers ---

const addQuestion = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: req.params.quizId, ...scope }).lean();
  if (!quiz) {
    res.status(404);
    throw new Error('Quiz not found');
  }

  const {
    questionText,
    type = 'mcq',
    codeLanguage = 'html_css',
    starterCode = '',
    options = [],
    correctAnswer = '',
    marks = 1,
    explanation = '',
  } = req.body;
  const cleanOptions = Array.isArray(options) ? options.map((o) => String(o || '').trim()).filter(Boolean) : [];
  const configuredTypeMark = getQuizTypeMark(quiz, type);
  const finalMarks = configuredTypeMark > 0 ? configuredTypeMark : Math.max(0.5, Number(marks) || 1);

  const question = await Question.create({
    quizId: req.params.quizId,
    questionText: String(questionText || '').trim(),
    type,
    codeLanguage: codeLanguage || 'html_css',
    starterCode: String(starterCode || ''),
    options: type === 'mcq' ? cleanOptions : [],
    correctAnswer: String(correctAnswer || '').trim(),
    marks: finalMarks,
    explanation: String(explanation || '').trim(),
  });

  await syncQuizTotalMarks(req.params.quizId);
  res.status(201).json(question);
});

const bulkAddQuestions = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: req.params.quizId, ...scope }).lean();
  if (!quiz) {
    res.status(404);
    throw new Error('Quiz not found');
  }

  const { questions } = req.body;
  if (!Array.isArray(questions) || questions.length === 0) {
    res.status(400);
    throw new Error('No questions provided for bulk import');
  }

  const docsToInsert = [];
  const errors = [];

  questions.forEach((raw, idx) => {
    const questionText = String(raw.questionText || raw.question || '').trim();
    const rawOptions = Array.isArray(raw.options)
      ? raw.options.map((o) => String(o ?? '').trim()).filter(Boolean)
      : [raw.optionA, raw.optionB, raw.optionC, raw.optionD, raw.optionE]
          .map((o) => String(o ?? '').trim())
          .filter(Boolean);

    const starterCode = String(raw.starterCode ?? raw.starter_code ?? '');
    const hasCodeMeta = Boolean(starterCode.trim() || String(raw.codeLanguage ?? raw.language ?? '').trim());
    const type = normalizeQuestionType(raw.type, rawOptions.length > 0, hasCodeMeta);
    const configuredTypeMark = type ? getQuizTypeMark(quiz, type) : 0;
    const marks = configuredTypeMark > 0 ? configuredTypeMark : Math.max(0.5, Number(raw.marks) || 1);
    const explanation = String(raw.explanation || '').trim();

    if (!questionText) {
      errors.push({ row: idx + 1, message: 'Missing question text' });
      return;
    }
    if (!type) {
      errors.push({ row: idx + 1, message: `Unknown question type "${raw.type}"` });
      return;
    }

    if (type === 'mcq') {
      let correct = String(raw.correctAnswer ?? raw.correctOption ?? raw.correct ?? raw.answer ?? '').trim();

      if (rawOptions.length < 2) {
        errors.push({ row: idx + 1, message: 'At least 2 options are required' });
        return;
      }

      // Map letter answers like "A", "Option B", "1" to actual option string
      const letterMatch = correct.match(/^(?:option\s*)?([a-eA-E])$/i);
      if (letterMatch) {
        const letterIdx = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
        if (rawOptions[letterIdx]) {
          correct = rawOptions[letterIdx];
        }
      } else {
        // Case-insensitive match against option values
        const matchedOpt = rawOptions.find((o) => o.toLowerCase() === correct.toLowerCase());
        if (matchedOpt) correct = matchedOpt;
      }

      if (!correct || !rawOptions.includes(correct)) {
        errors.push({
          row: idx + 1,
          message: `Correct option "${correct || '(empty)'}" does not match any provided option`,
        });
        return;
      }

      docsToInsert.push({
        quizId: quiz._id,
        questionText,
        type: 'mcq',
        options: rawOptions,
        correctAnswer: correct,
        marks,
        explanation,
      });
      return;
    }

    // Short / Long theory questions (model answer is optional grading rubric)
    // and Practical / Code questions (language + starter code, model answer optional)
    const modelAnswer = String(
      raw.correctAnswer ?? raw.modelAnswer ?? raw.model_answer ?? raw.answer ?? raw.correctOption ?? ''
    ).trim();

    if (type === 'code') {
      docsToInsert.push({
        quizId: quiz._id,
        questionText,
        type: 'code',
        codeLanguage: normalizeCodeLanguage(raw.codeLanguage ?? raw.language),
        starterCode,
        options: [],
        correctAnswer: modelAnswer,
        marks,
        explanation,
      });
      return;
    }

    docsToInsert.push({
      quizId: quiz._id,
      questionText,
      type,
      options: [],
      correctAnswer: modelAnswer,
      marks,
      explanation,
    });
  });

  if (docsToInsert.length === 0) {
    res.status(400);
    throw new Error(errors[0]?.message || 'No valid questions to insert');
  }

  const inserted = await Question.insertMany(docsToInsert, { ordered: false });
  await syncQuizTotalMarks(quiz._id);

  res.status(201).json({
    insertedCount: inserted.length,
    errorCount: errors.length,
    questions: inserted,
    errors,
  });
});

const getQuestionsByQuiz = asyncHandler(async (req, res) => {
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: req.params.quizId, ...scope }).select('_id').lean();
  if (!quiz) {
    res.status(404);
    throw new Error('Quiz not found');
  }
  const questions = await Question.find({ quizId: req.params.quizId }).sort({ createdAt: 1 }).lean();
  res.json(questions);
});

const updateQuestion = asyncHandler(async (req, res) => {
  const question = await Question.findById(req.params.id);
  if (!question) {
    res.status(404);
    throw new Error('Question not found');
  }

  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: question.quizId, ...scope }).lean();
  if (!quiz) {
    res.status(403);
    throw new Error('Not authorized to edit this question');
  }

  if (req.body.questionText !== undefined) question.questionText = String(req.body.questionText).trim();
  if (req.body.type !== undefined) question.type = req.body.type;
  if (req.body.codeLanguage !== undefined) question.codeLanguage = req.body.codeLanguage;
  if (req.body.starterCode !== undefined) question.starterCode = String(req.body.starterCode);
  if (Array.isArray(req.body.options)) {
    question.options = req.body.options.map((o) => String(o || '').trim()).filter(Boolean);
  }
  if (req.body.correctAnswer !== undefined) question.correctAnswer = String(req.body.correctAnswer).trim();
  if (req.body.marks !== undefined) question.marks = Math.max(0.5, Number(req.body.marks) || 1);
  if (req.body.explanation !== undefined) question.explanation = String(req.body.explanation).trim();

  const updated = await question.save();
  await syncQuizTotalMarks(question.quizId);
  res.json(updated);
});

const deleteQuestion = asyncHandler(async (req, res) => {
  const question = await Question.findById(req.params.id);
  if (!question) {
    res.status(404);
    throw new Error('Question not found');
  }

  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: question.quizId, ...scope }).select('_id').lean();
  if (!quiz) {
    res.status(403);
    throw new Error('Not authorized to delete this question');
  }

  const quizId = question.quizId;
  await Question.deleteOne({ _id: question._id });
  await syncQuizTotalMarks(quizId);
  res.json({ message: 'Question removed' });
});

// --- Results Controllers (Admin) ---

const getAllResults = asyncHandler(async (req, res) => {
  const { quizId, studentId, campus, batch } = req.query;
  const scope = getAdminScope(req, 'createdBy');

  const adminQuizzes = await Quiz.find(scope).select('_id title').lean();
  const quizMap = new Map(adminQuizzes.map((q) => [q._id.toString(), q]));
  const allowedQuizIds = adminQuizzes.map((q) => q._id);

  if (allowedQuizIds.length === 0) {
    return res.json([]);
  }

  const matchQuery = {
    quizId: { $in: allowedQuizIds },
    status: { $ne: 'in_progress' },
  };

  if (quizId) {
    if (!quizMap.has(quizId)) {
      return res.json([]);
    }
    matchQuery.quizId = quizId;
  }
  if (studentId) {
    matchQuery.studentId = { $regex: String(studentId).trim(), $options: 'i' };
  }
  if (campus) matchQuery.campus = campus;
  if (batch) matchQuery.batch = batch;

  const results = await Result.find(matchQuery)
    .select('-answers -draftAnswers')
    .populate('quizId', 'title campus batch quizType format')
    .sort({ submittedAt: -1 })
    .lean();

  res.json(results);
});

const getResultDetails = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const result = await Result.findById(id)
    .populate('quizId', 'title description duration totalMarks quizType format resultsReleased')
    .populate('answers.questionId', 'questionText type codeLanguage starterCode options correctAnswer marks explanation')
    .lean();

  if (!result) {
    res.status(404);
    throw new Error('Result not found');
  }

  // Check admin authorization
  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: result.quizId._id, ...scope }).lean();
  if (!quiz && req.admin.role !== 'superadmin') {
    res.status(403);
    throw new Error('Not authorized to view this result');
  }

  res.json(result);
});

const gradeResultAnswers = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { gradedAnswers, overallRemarks } = req.body; // gradedAnswers: array of { questionId, marksObtained, teacherRemarks }

  const result = await Result.findById(id).populate('answers.questionId');
  if (!result) {
    res.status(404);
    throw new Error('Result not found');
  }

  const scope = getAdminScope(req, 'createdBy');
  const quiz = await Quiz.findOne({ _id: result.quizId, ...scope });
  if (!quiz && req.admin.role !== 'superadmin') {
    res.status(403);
    throw new Error('Not authorized to grade this result');
  }

  const gradeMap = new Map();
  if (Array.isArray(gradedAnswers)) {
    gradedAnswers.forEach((ga) => {
      gradeMap.set(String(ga.questionId), {
        marksObtained: Number(ga.marksObtained) || 0,
        teacherRemarks: String(ga.teacherRemarks || '').trim(),
      });
    });
  }

  let totalScore = 0;
  result.answers.forEach((ans) => {
    const qDoc = ans.questionId;
    const qId = qDoc?._id?.toString() || ans.questionId?.toString();
    const maxMarks = Number(ans.maxMarks) || Number(qDoc?.marks) || 1;
    if (!ans.maxMarks) ans.maxMarks = maxMarks;

    if (gradeMap.has(qId)) {
      const g = gradeMap.get(qId);
      const marks = Math.min(maxMarks, Math.max(0, g.marksObtained));
      ans.marksObtained = marks;
      ans.teacherRemarks = g.teacherRemarks;
      ans.manuallyGraded = true;
      ans.isCorrect = marks === maxMarks;
    }
    totalScore += ans.marksObtained || 0;
  });

  if (overallRemarks !== undefined) {
    result.overallRemarks = String(overallRemarks || '').trim();
  }

  result.score = Number(totalScore.toFixed(2));
  result.percentage = result.totalPossibleMarks > 0
    ? Number(((result.score / result.totalPossibleMarks) * 100).toFixed(2))
    : 0;
  result.gradingStatus = 'graded';
  await result.save();

  const populated = await Result.findById(id)
    .populate('quizId', 'title description duration totalMarks quizType format resultsReleased')
    .populate('answers.questionId', 'questionText type codeLanguage starterCode options correctAnswer marks explanation')
    .lean();

  res.json({
    message: 'Result graded successfully',
    result: populated,
  });
});

const deleteQuizResult = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const result = await Result.findById(id);
  if (!result) {
    res.status(404);
    throw new Error('Quiz result not found');
  }

  // Extra Security Check: Ensure admin is authorized (superadmin or creator of this quiz)
  const quiz = await Quiz.findById(result.quizId);
  if (quiz && req.admin.role !== 'superadmin') {
    if (quiz.createdBy && quiz.createdBy.toString() !== req.admin._id.toString()) {
      res.status(403);
      throw new Error('Not authorized to delete results for quizzes created by another admin');
    }
  }

  // Also clean up any lingering in_progress attempts for this student on this quiz
  // so the student can cleanly attempt again
  await Result.deleteMany({
    studentId: result.studentId,
    quizId: result.quizId,
    status: 'in_progress',
  });

  // Permanently delete this result record from database
  await Result.deleteOne({ _id: result._id });

  res.json({
    message: 'Quiz attempt successfully deleted from database. Student can now re-attempt the quiz.',
  });
});

module.exports = {
  createQuiz,
  getQuizzes,
  getQuizById,
  updateQuiz,
  duplicateQuiz,
  deleteQuiz,
  addQuestion,
  bulkAddQuestions,
  getQuestionsByQuiz,
  updateQuestion,
  deleteQuestion,
  getAllResults,
  getResultDetails,
  gradeResultAnswers,
  deleteQuizResult,
};
