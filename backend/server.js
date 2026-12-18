require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const connectDB = require('./config/db');
const { errorHandler } = require('./middleware/error');

const adminRoutes = require('./routes/adminRoutes');
const quizRoutes = require('./routes/quizRoutes');
const studentRoutes = require('./routes/studentRoutes');
const assignmentRoutes = require('./routes/assignmentRoutes');
const noteRoutes = require('./routes/noteRoutes');
const lectureRoutes = require('./routes/lectureRoutes');
const attendanceRoutes = require('./routes/attendanceRoutes');

const app = express();

// Trust Vercel's proxy so client IPs are read correctly by rate limiting
app.set('trust proxy', 1);

// Connect to Database
connectDB();

// Security & Performance Middlewares
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());

const allowedOrigins = [
  process.env.FRONTEND_URL,
  'https://bql.createxcore.com',
  'https://banoqabil-quiz-portal.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://localhost:5000'
].filter(Boolean).map(url => url.replace(/\/$/, "").toLowerCase());

function isOriginAllowed(origin) {
  if (!origin) return true;
  const norm = origin.replace(/\/$/, "").toLowerCase();
  if (allowedOrigins.includes(norm)) return true;
  if (norm.endsWith('.createxcore.com') || norm.endsWith('.vercel.app')) return true;
  return false;
}

// Global preflight and CORS header injector
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (isOriginAllowed(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Api-Version');
  }
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

app.use(cors({
  origin: function (origin, callback) {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true
}));

app.use(express.json({ limit: '4mb' }));

// Rate limiters tuned for concurrent students on shared campus IPs.
// Students share one public IP on campus Wi-Fi, and each page polls for updates,
// so the general API budget must comfortably cover hundreds of students.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: Number(process.env.API_RATE_LIMIT_MAX) || 4000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === 'OPTIONS',
  message: { message: 'Too many requests from this IP, please try again shortly.' },
});

// Tighter protection for login endpoints against brute-force attempts.
const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 400,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { message: 'Too many failed login attempts. Please wait a few minutes and try again.' },
});

app.use('/api', apiLimiter);
app.use('/api/admin/login', authLimiter);
app.use('/api/student/login', authLimiter);

// Ensure MongoDB connection is established before handling any API route on Vercel serverless cold starts
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    next(error);
  }
});

// Routes
app.use('/api/admin', adminRoutes);
app.use('/api/quizzes', quizRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/assignments', assignmentRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/lectures', lectureRoutes);
app.use('/api/attendance', attendanceRoutes);

// Base route
app.get('/', (req, res) => {
  res.send('Quiz Portal API is running...');
});

// Error Handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
  });
}

module.exports = app;
