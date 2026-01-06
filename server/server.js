import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';
import { GoogleGenerativeAI } from '@google/generative-ai';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-1.5-flash';

app.use(cors());
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
    ];
    if (allowed.includes(file.mimetype)) {
      return cb(null, true);
    }
    cb(new Error('Unsupported file type. Use PDF or DOC/DOCX.'));
  },
});

async function extractTextFromFile(file) {
  if (!file) {
    throw new Error('CV file is required');
  }

  const { mimetype, buffer, originalname } = file;

  if (mimetype === 'application/pdf') {
    const data = await pdfParse(buffer);
    return data.text || '';
  }

  if (
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mimetype === 'application/msword'
  ) {
    // mammoth works best with DOCX; for DOC we still attempt extraction.
    const { value } = await mammoth.extractRawText({ buffer });
    return value || '';
  }

  throw new Error(`Unsupported file type for ${originalname || 'file'}`);
}

function truncate(text, max = 12000) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}\n...[truncated]` : text;
}

async function callGemini({ cvText, jobText }) {
  if (!GEMINI_API_KEY) {
    // Stubbed response for local development without an API key.
    const stub = {
      eligible: true,
      reason: 'Stub response: GEMINI_API_KEY not set. Assuming eligible for testing.',
      missingSkills: [],
      confidence: 0.42,
    };
    return {
      llmText: JSON.stringify(stub, null, 2),
      parsed: stub,
    };
  }

  const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({ model: GEMINI_MODEL });

  const prompt = [
    'You are a recruiter assistant. Evaluate if the candidate is eligible for the job.',
    'Return ONLY JSON with shape: {"eligible": boolean, "reason": string, "missingSkills": string[], "confidence": number}.',
    'Be concise in reason (<= 3 sentences). Confidence is 0-1.',
    'Job Description:',
    jobText,
    'CV:',
    cvText,
  ].join('\n\n');

  const result = await model.generateContent(prompt);
  const llmText = result.response.text();

  let parsed;
  try {
    const jsonMatch = llmText.match(/\{[\s\S]*\}/);
    parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(llmText);
  } catch (err) {
    parsed = null;
  }

  return {
    llmText,
    parsed: parsed || {},
  };
}

// Simple auth guard using JWT bearer tokens
function authenticate(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Missing or invalid Authorization header' });
  }

  const token = header.replace('Bearer ', '');
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid token' });
  }
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.post('/api/evaluate', upload.single('cv'), async (req, res, next) => {
  try {
    const jobText = (req.body?.job || '').toString().trim();
    if (!jobText) {
      return res.status(400).json({ message: 'Job description is required' });
    }

    const cvText = await extractTextFromFile(req.file);
    const { parsed, llmText } = await callGemini({
      cvText: truncate(cvText),
      jobText: truncate(jobText),
    });

    const eligible = Boolean(parsed?.eligible);
    const reason =
      parsed?.reason ||
      (parsed?.missingSkills?.length
        ? `Missing skills: ${parsed.missingSkills.join(', ')}`
        : 'No reason provided by model.');
    const scores = parsed?.confidence ? { confidence: parsed.confidence } : undefined;

    return res.json({
      eligible,
      reason,
      scores,
      rawLlM: llmText,
    });
  } catch (err) {
    if (err.message?.includes('Unsupported file type')) {
      return res.status(400).json({ message: err.message });
    }
    if (err.message?.includes('GEMINI_API_KEY')) {
      return res.status(500).json({ message: 'Server not configured with Gemini API key' });
    }
    console.error('Error in /api/evaluate', err);
    return res.status(500).json({ message: 'Failed to evaluate candidate' });
  }
});

app.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  // Replace this with real user lookup + password verification
  const token = jwt.sign({ email }, JWT_SECRET, { expiresIn: '1h' });
  return res.json({ token });
});

app.get('/auth/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

app.use((err, req, res, next) => {
  console.error('Unhandled error', err);
  res.status(500).json({ message: 'Internal server error' });
});

async function start() {
  try {
    if (MONGO_URI) {
      await mongoose.connect(MONGO_URI);
      console.log('Connected to MongoDB');
    } else {
      console.warn('MONGO_URI not set, skipping MongoDB connection');
    }
  } catch (err) {
    console.error('MongoDB connection failed', err);
  }

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

start();

export default app;

