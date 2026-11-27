import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.join(__dirname, 'data', 'complaints.json');
const UPLOADS_DIR = path.join(__dirname, 'data', 'uploads');
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const AI_ENABLED = !!GEMINI_KEY;

// Ensure data directories exist
fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ── Optional: Gemini AI Setup ──────────────────────────────────────────────
let aiModel = null;
if (AI_ENABLED) {
  try {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(GEMINI_KEY);
    aiModel = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    console.log('✅ Gemini AI enabled (gemini-1.5-flash)');
  } catch (e) {
    console.warn('⚠️  Gemini init failed, using rule-based parser:', e.message);
  }
}

// ── Categories ─────────────────────────────────────────────────────────────
const CATEGORIES = {
  water:       { label: 'Paani',          emoji: '💧', department: 'Jal Board',          keywords: ['paani','pani','water','पानी','nal ','tap','नल','pipeline','bore','boring','supply'] },
  electricity: { label: 'Bijli',           emoji: '⚡', department: 'Electricity Board',  keywords: ['bijli','बिजली','electricity','power cut','current','transformer','wire','pole','lineman'] },
  roads:       { label: 'Sadak',           emoji: '🛣️', department: 'PWD',                keywords: ['sadak','सड़क','road','gaddha','गड्ढा','pothole','footpath','pavement','bridge','nala'] },
  sanitation:  { label: 'Safai',           emoji: '🗑️', department: 'Municipal Corp',     keywords: ['kachra','कचरा','garbage','safai','सफाई','gandagi','गंदगी','nali','नाली','drain','sewer','nali'] },
  streetlight: { label: 'Streetlight',     emoji: '💡', department: 'Electricity Board',  keywords: ['streetlight','street light','batti','बत्ती','lamp','light kharab','andhere'] },
  parks:       { label: 'Park / Bagicha',  emoji: '🌳', department: 'Horticulture Dept',  keywords: ['park','garden','bagicha','पार्क','grass','ped','tree','swing','playground'] },
  traffic:     { label: 'Traffic',         emoji: '🚦', department: 'Traffic Police',     keywords: ['traffic','signal','jam','ट्रैफिक','zebra','speed breaker','divider'] },
  noise:       { label: 'Shor / Pradushan',emoji: '🔊', department: 'Police',             keywords: ['shor','noise','awaaz','आवाज़','pollution','loudspeaker','party','dhol','DJ'] },
  stray:       { label: 'Awara Janwar',    emoji: '🐕', department: 'Animal Control',     keywords: ['kutta','dog','कुत्ता','awara','janwar','gaay','cow','billi','cat','suar'] },
  building:    { label: 'Aavaidh Nirman',  emoji: '🏚️', department: 'Town Planning',      keywords: ['building','construction','illegal','encroachment','property','naksha','demolition'] },
};

// ── NLP helpers ────────────────────────────────────────────────────────────
const NUM_WORDS = { ek:1,one:1,एक:1,do:2,two:2,दो:2,teen:3,three:3,तीन:3,chaar:4,char:4,four:4,चार:4,paanch:5,five:5,पांच:5,chhe:6,six:6,saat:7,seven:7,aath:8,eight:8,das:10,ten:10 };
const UNIT_MAP  = { din:'din',dino:'din',day:'din',days:'din',दिन:'din',hafta:'hafte',hafte:'hafte',week:'hafte',weeks:'hafte',हफ्ते:'hafte',ghanta:'ghante',ghante:'ghante',hour:'ghante',hours:'ghante',घंटे:'ghante',mahina:'mahine',mahine:'mahine',month:'mahine',महीने:'mahine' };

function ruleParse(raw = '') {
  const text = String(raw).trim();
  const lower = ' ' + text.toLowerCase() + ' ';

  // Category detection
  let category = null;
  for (const [cat, { keywords }] of Object.entries(CATEGORIES)) {
    if (keywords.some(w => lower.includes(w))) { category = cat; break; }
  }

  // Duration detection
  let duration = null;
  const dm = lower.match(/(\d+|[a-z\u0900-\u097f]+)\s*(din|dino|days?|दिन|mahine?|month|महीने?|hafta|hafte|weeks?|हफ्ते|ghante?|ghanta|hours?|घंटे)/i);
  if (dm) {
    const n = /^\d+$/.test(dm[1]) ? Number(dm[1]) : NUM_WORDS[dm[1]];
    if (n) duration = `${n} ${UNIT_MAP[dm[2]] || dm[2]}`;
  }

  // Location detection (locality/colony/sector patterns)
  let location = null;
  const lm = text.match(/((?:[A-Za-z\u0900-\u097F]+\s+){0,2}(?:nagar|colony|sector\s*\d+|ward\s*\d+|gali|chowk|vihar|puri|ganj|market|mohalla|नगर|कॉलोनी|सेक्टर\s*\d*|वार्ड\s*\d*|गली|चौक|विहार|पुरी|गंज|मार्केट|मोहल्ला)(?:\s*\d+)?(?:\s*,?\s*(?:meerut|delhi|noida|ghaziabad|lucknow|patna|mumbai|मेरठ|दिल्ली|नोएडा|गाज़ियाबाद|लखनऊ|पटना))?)/i);
  if (lm) location = lm[1].replace(/^(hamare|humare|mere|hamari|हमारे|मेरे)\s+/i, '').trim();

  return { category, location, duration, summary: null };
}

async function smartParse(text) {
  if (!aiModel) return { ...ruleParse(text), ai: false };
  try {
    const prompt = `You are a civic complaint parser for Indian cities. Extract structured data from this Hindi/English/Hinglish complaint text:
"${text}"

Return ONLY valid JSON (no markdown fences, no explanation):
{
  "category": one of [water,electricity,roads,sanitation,streetlight,parks,traffic,noise,stray,building] or null,
  "location": locality/area/mohalla name or null,
  "duration": how long the problem exists e.g. "3 din", "1 hafte", "2 mahine" or null,
  "summary": 1-line English summary of the complaint or null
}`;
    const result = await aiModel.generateContent(prompt);
    const raw = result.response.text().trim().replace(/^```json\n?|^```\n?|\n?```$/g, '');
    const parsed = JSON.parse(raw);
    const fallback = ruleParse(text);
    return {
      category: CATEGORIES[parsed.category] ? parsed.category : fallback.category,
      location: parsed.location || fallback.location,
      duration: parsed.duration || fallback.duration,
      summary:  parsed.summary  || null,
      ai: true,
    };
  } catch (e) {
    console.error('AI parse error, using fallback:', e.message);
    return { ...ruleParse(text), ai: false };
  }
}

// ── Utilities ──────────────────────────────────────────────────────────────
function formalText(c) {
  const dept = CATEGORIES[c.category]?.department || 'concerned department';
  return `To the ${dept}: I wish to report a ${c.category} issue at ${c.location}` +
    `${c.duration ? `, ongoing for ${c.duration}` : ''}. ` +
    `Please address this at the earliest. Citizen's statement: "${c.text}"`;
}

function makeId(list) {
  let id;
  do { id = `NIV-${1000 + Math.floor(Math.random() * 9000)}`; }
  while (list.some(c => c.id === id));
  return id;
}

// ── Seed data ──────────────────────────────────────────────────────────────
const SEED = [
  { id:'NIV-1001', category:'water',       location:'Gandhi Nagar, Meerut',  duration:'3 din',    text:'Gandhi Nagar mein teen din se paani nahi aa raha',               status:'review',    votes:12 },
  { id:'NIV-1002', category:'streetlight', location:'Sector 12, Meerut',    duration:'4 din',    text:'Sector 12 mein streetlight kharab hai',                          status:'submitted', votes:5  },
  { id:'NIV-1003', category:'sanitation',  location:'Rajendra Nagar',       duration:'1 hafte',  text:'Rajendra Nagar mein kachra nahi utha raha',                      status:'resolved',  votes:8  },
  { id:'NIV-1004', category:'roads',       location:'Civil Lines',           duration:'2 hafte',  text:'Civil Lines mein bade bade gadhe hain sadak mein',               status:'submitted', votes:23 },
  { id:'NIV-1005', category:'electricity', location:'Shastri Nagar',        duration:'2 din',    text:'Shastri Nagar mein baar baar bijli jaati hai',                   status:'review',    votes:15 },
  { id:'NIV-1006', category:'roads',       location:'Lal Kurti',            duration:'1 mahine', text:'Lal Kurti ke paas sadak ek mahine se tooti hui hai',             status:'submitted', votes:31 },
].map((c, i) => ({
  ...c,
  formal: formalText(c),
  createdAt: new Date(Date.now() - (i + 1) * 7200e3).toISOString(),
  photo: null,
  votedBy: [],
}));

let complaints = [];
try {
  complaints = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  console.log(`📂 Loaded ${complaints.length} complaints from disk`);
} catch {
  complaints = SEED;
  save();
  console.log('📂 No existing data, seeded with demo complaints');
}

function save() {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(complaints, null, 2)); }
  catch (e) { console.error('❌ Save failed:', e.message); }
}

// ── File upload (multer) ───────────────────────────────────────────────────
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (_, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname)}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (_, file, cb) =>
    file.mimetype.startsWith('image/') ? cb(null, true) : cb(new Error('Only image files are allowed')),
});

// ── Express app ────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: '100kb' }));

// Server status & feature flags
app.get('/api/status', (_, res) => res.json({
  ai: AI_ENABLED,
  aiModel: AI_ENABLED ? 'gemini-1.5-flash' : null,
  aiKeyHint: AI_ENABLED ? null : 'Set GEMINI_API_KEY in .env to enable AI parsing',
  categories: Object.entries(CATEGORIES).map(([id, v]) => ({
    id, label: v.label, emoji: v.emoji, department: v.department,
  })),
  version: '2.0',
}));

// Parse complaint text → structured data
app.post('/api/parse', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim()) return res.status(400).json({ error: 'text is required' });
  res.json(await smartParse(text));
});

// File a new complaint (supports optional photo upload)
app.post('/api/complaints', upload.single('photo'), async (req, res) => {
  try {
    const { category, location, duration, text, summary } = req.body || {};
    if (!category || !CATEGORIES[category])
      return res.status(400).json({ error: 'valid category is required' });
    if (!location?.trim())
      return res.status(400).json({ error: 'location is required' });

    const id = makeId(complaints);
    const c = {
      id, category,
      location: location.trim(),
      duration: duration || null,
      text: String(text || '').slice(0, 500),
      summary: summary || null,
      status: 'submitted',
      createdAt: new Date().toISOString(),
      updatedAt: null,
      photo: req.file ? `/uploads/${req.file.filename}` : null,
      votes: 0,
      votedBy: [],
    };
    c.formal = formalText(c);
    complaints.unshift(c);
    save();
    res.status(201).json(c);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// List complaints (filterable, sortable)
app.get('/api/complaints', (req, res) => {
  let list = [...complaints];
  if (req.query.category) list = list.filter(c => c.category === req.query.category);
  if (req.query.status)   list = list.filter(c => c.status   === req.query.status);
  if (req.query.sort === 'votes') list.sort((a, b) => (b.votes || 0) - (a.votes || 0));
  // Don't send voter lists to the client
  res.json(list.map(({ votedBy, formal, ...rest }) => rest));
});

// Get single complaint
app.get('/api/complaints/:id', (req, res) => {
  const c = complaints.find(x => x.id === req.params.id);
  c ? res.json(c) : res.status(404).json({ error: 'not found' });
});

// Upvote a complaint (one vote per unique voterId)
app.post('/api/complaints/:id/vote', (req, res) => {
  const c = complaints.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  const voter = String(req.body?.voterId || Math.random().toString(36));
  if (!Array.isArray(c.votedBy)) c.votedBy = [];
  if (c.votedBy.includes(voter)) return res.status(409).json({ error: 'already voted' });
  c.votes = (c.votes || 0) + 1;
  c.votedBy.push(voter);
  save();
  res.json({ votes: c.votes });
});

// Advance status (demo helper: submitted → review → resolved)
const STATUS_FLOW = ['submitted', 'review', 'resolved'];
app.post('/api/complaints/:id/advance', (req, res) => {
  const c = complaints.find(x => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  const idx = STATUS_FLOW.indexOf(c.status);
  if (idx < STATUS_FLOW.length - 1) {
    c.status = STATUS_FLOW[idx + 1];
    c.updatedAt = new Date().toISOString();
    save();
  }
  res.json(c);
});

// Analytics endpoint
app.get('/api/analytics', (_, res) => {
  const byCategory = {}, byStatus = { submitted: 0, review: 0, resolved: 0 }, byArea = {};
  for (const c of complaints) {
    byCategory[c.category] = (byCategory[c.category] || 0) + 1;
    if (c.status in byStatus) byStatus[c.status]++;
    const area = (c.location || '').split(',')[0].trim();
    if (area) byArea[area] = (byArea[area] || 0) + 1;
  }
  const topAreas = Object.entries(byArea).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const totalVotes = complaints.reduce((s, c) => s + (c.votes || 0), 0);
  const resolutionRate = complaints.length
    ? Math.round((byStatus.resolved / complaints.length) * 100) : 0;
  res.json({ byCategory, byStatus, topAreas, total: complaints.length, totalVotes, resolutionRate });
});

// Static files
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🏛️  Nivaran v2.0  →  http://localhost:${PORT}`);
  console.log(`🤖 AI mode      :  ${AI_ENABLED ? 'Gemini 1.5 Flash ✓' : 'Rule-based  (set GEMINI_API_KEY to enable AI)'}`);
  console.log(`📦 Data file    :  ${DATA_FILE}\n`);
});
