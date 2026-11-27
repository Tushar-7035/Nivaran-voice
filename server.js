import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.join(__dirname, 'data', 'complaints.json');

// ---------- storage (JSON file, no database needed) ----------
const SEED = [
  { id: 'NIV-1001', category: 'water', location: 'Gandhi Nagar, Meerut', duration: '3 din', text: 'Gandhi Nagar mein teen din se paani nahi aa raha', status: 'review' },
  { id: 'NIV-1002', category: 'streetlight', location: 'Sector 12, Meerut', duration: '4 din', text: 'Sector 12 mein streetlight kharab hai', status: 'submitted' },
  { id: 'NIV-1003', category: 'sanitation', location: 'Rajendra Nagar', duration: '1 hafta', text: 'Rajendra Nagar mein kachra nahi utha', status: 'resolved' },
].map((c, i) => ({ ...c, formal: formalText(c), createdAt: new Date(Date.now() - (i + 1) * 3600e3).toISOString() }));

let complaints = [];
try { complaints = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { complaints = SEED; }
const save = () => { try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); fs.writeFileSync(DATA_FILE, JSON.stringify(complaints, null, 2)); } catch {} };

// ---------- understanding speech (rule-based: works with no API key) ----------
const CATEGORIES = {
  streetlight: ['streetlight', 'street light', 'batti', 'बत्ती', 'lamp', 'स्ट्रीटलाइट', 'light kharab'],
  water: ['paani', 'pani', 'water', 'पानी', 'nal ', 'tap', 'नल', 'pipeline'],
  electricity: ['bijli', 'बिजली', 'electricity', 'power cut', 'current', 'transformer'],
  roads: ['sadak', 'सड़क', 'road', 'gaddha', 'गड्ढा', 'pothole', 'gadda'],
  sanitation: ['kachra', 'कचरा', 'garbage', 'safai', 'सफाई', 'gandagi', 'गंदगी', 'nali', 'नाली', 'drain', 'sewer'],
};
const NUM = { ek: 1, one: 1, एक: 1, do: 2, two: 2, दो: 2, teen: 3, three: 3, तीन: 3, chaar: 4, char: 4, four: 4, चार: 4, paanch: 5, panch: 5, five: 5, पांच: 5, पाँच: 5, chhe: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, das: 10, ten: 10 };
const UNIT = { din: 'din', dino: 'din', day: 'din', days: 'din', दिन: 'din', hafte: 'hafte', hafta: 'hafte', week: 'hafte', weeks: 'hafte', हफ्ते: 'hafte', ghante: 'ghante', ghanta: 'ghante', hour: 'ghante', hours: 'ghante', घंटे: 'ghante' };

function parseComplaint(raw = '') {
  const text = String(raw).trim();
  const lower = ' ' + text.toLowerCase() + ' ';
  let category = null;
  for (const [cat, words] of Object.entries(CATEGORIES)) {
    if (words.some((w) => lower.includes(w))) { category = cat; break; }
  }
  let duration = null;
  const d = lower.match(/(\d+|[a-z\u0900-\u097f]+)\s*(din|dino|days?|दिन|hafta|hafte|weeks?|हफ्ते|ghante|ghanta|hours?|घंटे)/i);
  if (d) {
    const n = /^\d+$/.test(d[1]) ? Number(d[1]) : NUM[d[1]];
    if (n) duration = `${n} ${UNIT[d[2]] || d[2]}`;
  }
  let location = null;
  const loc = text.match(/((?:[A-Za-z\u0900-\u097F]+\s+){0,2}(?:nagar|colony|sector\s*\d+|ward\s*\d+|gali|chowk|vihar|puri|ganj|market|mohalla|नगर|कॉलोनी|सेक्टर\s*\d*|वार्ड\s*\d*|गली|चौक|विहार|पुरी|गंज|मार्केट|मोहल्ला)(?:\s*\d+)?(?:\s*,?\s*(?:meerut|delhi|noida|ghaziabad|lucknow|patna|mumbai|मेरठ|दिल्ली|नोएडा|गाज़ियाबाद|लखनऊ|पटना))?)/i);
  if (loc) location = loc[1].replace(/^(hamare|humare|mere|hamari|हमारे|मेरे)\s+/i, '').trim();
  return { category, location, duration };
}

function formalText(c) {
  return `To the concerned department: I wish to report a ${c.category} problem at ${c.location}` +
    `${c.duration ? `, which has been ongoing for ${c.duration}` : ''}. Kindly look into it at the earliest. ` +
    `Original statement from the citizen: "${c.text}".`;
}

// ---------- API ----------
const app = express();
app.use(express.json({ limit: '100kb' }));

app.post('/api/parse', (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim()) return res.status(400).json({ error: 'text is required' });
  res.json(parseComplaint(text));
});

app.post('/api/complaints', (req, res) => {
  const { category, location, duration, text } = req.body || {};
  if (!category || !CATEGORIES[category]) return res.status(400).json({ error: 'valid category is required' });
  if (!location || typeof location !== 'string') return res.status(400).json({ error: 'location is required' });
  let id;
  do { id = `NIV-${1000 + Math.floor(Math.random() * 9000)}`; } while (complaints.some((c) => c.id === id));
  const c = { id, category, location: location.trim(), duration: duration || null, text: String(text || '').slice(0, 500), status: 'submitted', createdAt: new Date().toISOString() };
  c.formal = formalText(c);
  complaints.unshift(c);
  save();
  res.status(201).json(c);
});

app.get('/api/complaints', (_req, res) => res.json(complaints));

app.get('/api/complaints/:id', (req, res) => {
  const c = complaints.find((x) => x.id === req.params.id);
  c ? res.json(c) : res.status(404).json({ error: 'not found' });
});

// demo helper: move a complaint to its next status
const FLOW = ['submitted', 'review', 'resolved'];
app.post('/api/complaints/:id/advance', (req, res) => {
  const c = complaints.find((x) => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  c.status = FLOW[Math.min(FLOW.indexOf(c.status) + 1, FLOW.length - 1)];
  save();
  res.json(c);
});

app.use(express.static(path.join(__dirname, 'public')));
app.listen(PORT, '0.0.0.0', () => console.log(`Nivaran running on http://0.0.0.0:${PORT}`));
