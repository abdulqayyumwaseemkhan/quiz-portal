const mongoose = require('mongoose');

const quizSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: {
    type: String,
    required: true,
  },
  duration: {
    type: Number,
    required: true, // in minutes
  },
  startDate: {
    type: Date,
    default: null,
  },
  endDate: {
    type: Date,
    default: null,
  },
  totalMarks: {
    type: Number,
    required: true,
    default: 0,
  },
  campus: {
    type: String,
    trim: true,
    default: '', // empty string = visible to all campuses of this admin
  },
  batch: {
    type: String,
    trim: true,
    default: '', // empty string = visible to all batches
  },
  shuffleQuestions: {
    type: Boolean,
    default: true,
  },
  shuffleOptions: {
    type: Boolean,
    default: true,
  },
  attemptsAllowed: {
    type: Number,
    default: 1,
    min: 1,
  },
  isPublished: {
    type: Boolean,
    default: true,
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
  },
  resultsReleased: {
    type: Boolean,
    default: false,
  },
  quizType: {
    type: String,
    enum: ['quiz', 'class_test', 'mid_term', 'final_term', 'assessment'],
    default: 'quiz',
  },
  format: {
    type: String,
    enum: ['mcq_only', 'qna_only', 'hybrid'],
    default: 'hybrid',
  },
  // When true, the counts below are enforced (0 = no questions of that type served).
  // Legacy quizzes without this flag keep serving their whole question bank.
  questionMixEnabled: {
    type: Boolean,
    default: false,
  },
  // Number of questions of each type served per attempt (0 = none)
  mcqCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  shortCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  longCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  codeCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  // Fixed marks per question of each type (0 = use each question's own marks)
  mcqMarks: {
    type: Number,
    default: 0,
    min: 0,
  },
  shortMarks: {
    type: Number,
    default: 0,
    min: 0,
  },
  longMarks: {
    type: Number,
    default: 0,
    min: 0,
  },
  codeMarks: {
    type: Number,
    default: 0,
    min: 0,
  },
}, { timestamps: true });

quizSchema.index({ createdBy: 1, isPublished: 1, campus: 1, batch: 1 });
quizSchema.index({ createdBy: 1, createdAt: -1 });

module.exports = mongoose.model('Quiz', quizSchema);
