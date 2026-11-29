import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { fileURLToPath } from 'node:url';

try { process.loadEnvFile(); } catch { /* no .env file: fine */ }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.join(__dirname, 'data', 'complaints.json');

// ---------- departments ----------
const DEPARTMENTS = {
  water: 'Water Supply Department',
  electricity: 'Electricity Department',
  roads: 'Public Works Department (Roads)',
  sanitation: 'Sanitation Department',
  streetlight: 'Street Lighting Department',
};

// ---------- understanding speech (rule-based: no API key needed) ----------
const CATEGORIES = {
  streetlight: ['streetlight', 'street light', 'batti', 'बत्ती', 'स्ट्रीटलाइट', 'स्ट्रीट लाइट', 'light kharab', 'lamp post'],
  water: ['paani', 'pani', 'water', 'पानी', 'nal ', 'tap', 'नल', 'pipeline', 'पाइप'],
  electricity: ['bijli', 'बिजली', 'electricity', 'power cut', 'current', 'करंट', 'transformer', 'ट्रांसफार्मर'],
  roads: ['sadak', 'सड़क', 'road', 'gaddha', 'गड्ढा', 'गड्ढे', 'pothole', 'gadda', 'रोड'],
  sanitation: ['kachra', 'कचरा', 'कूड़ा', 'garbage', 'safai', 'सफाई', 'सफ़ाई', 'gandagi', 'गंदगी', 'nali', 'नाली', 'drain', 'sewer', 'सीवर'],
};
const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const ascii = (s) => String(s).replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS.indexOf(d));
const DIGIT_WORDS = {
  zero: 0, oh: 0, shunya: 0, jero: 0, siphar: 0, शून्य: 0, ज़ीरो: 0, जीरो: 0, जिरो: 0, सिफर: 0,
  ek: 1, one: 1, एक: 1, इक: 1, वन: 1, do: 2, two: 2, दो: 2, टू: 2, teen: 3, three: 3, तीन: 3, तिन: 3, थ्री: 3,
  char: 4, chaar: 4, four: 4, चार: 4, फोर: 4, paanch: 5, panch: 5, pach: 5, five: 5, पांच: 5, पाँच: 5, पाच: 5, फाइव: 5,
  chhe: 6, chhah: 6, chah: 6, chhe: 6, six: 6, छह: 6, छः: 6, छे: 6, छै: 6, छ: 6, सिक्स: 6, saat: 7, seven: 7, सात: 7, सेवन: 7,
  aath: 8, eight: 8, आठ: 8, एट: 8, nau: 9, nine: 9, नौ: 9, नो: 9, नाइन: 9,
};
const DOUBLE = new Set(['double', 'डबल', 'दबल']);
const TRIPLE = new Set(['triple', 'ट्रिपल', 'त्रिपल']);
const STOP = new Set(['kharab', 'kharaab', 'खराब', 'mein', 'me', 'raha', 'rahi', 'rahe', 'hai', 'hain', 'nahi', 'aa', 'ka', 'ki', 'ke', 'se', 'din', 'ho', 'hamare', 'humare', 'mere', 'hamari', 'the', 'at', 'in', 'is', 'my', 'near', 'में', 'है', 'हैं', 'नहीं', 'रहा', 'रही', 'रहे', 'आ', 'का', 'की', 'के', 'से', 'दिन', 'हमारे', 'मेरे', 'हमारी', 'पानी', 'बिजली', 'सड़क', 'कचरा', 'water', 'power', 'garbage', 'road']);

function digitRuns(text) {
  const tokens = ascii(text.toLowerCase()).split(/[^a-z0-9\u0900-\u097f]+/).filter(Boolean);
  const runs = [];
  let cur = '';
  let repeat = 1;
  for (const t of tokens) {
    if (DOUBLE.has(t)) { repeat = 2; continue; }
    if (TRIPLE.has(t)) { repeat = 3; continue; }
    let d = null;
    if (/^\d+$/.test(t)) d = t;
    else if (Object.hasOwn(DIGIT_WORDS, t)) d = String(DIGIT_WORDS[t]);
    if (d !== null) { cur += d.length === 1 ? d.repeat(repeat) : d; repeat = 1; }
    else { if (cur) runs.push(cur); cur = ''; repeat = 1; }
  }
  if (cur) runs.push(cur);
  return runs;
}

const LOC = /((?:[A-Za-z\u0900-\u097F]+\s+){0,1}(?:nagar|colony|sector\s*\d+|gali|chowk|vihar|puri|ganj|market|marg|lane|नगर|कॉलोनी|कालोनी|सेक्टर\s*\d*|गली|चौक|विहार|पुरी|गंज|मार्केट|मार्ग)(?![A-Za-z\u0900-\u097F])(?:\s*\d+)?(?:\s*,?\s*(?:meerut|delhi|noida|ghaziabad|lucknow|patna|मेरठ|दिल्ली|नोएडा|गाज़ियाबाद|लखनऊ|पटना))?)/i;

// ---------- area -> ward and pincode (sample data in areas.json; replace with real city data) ----------
let AREAS = [];
try { AREAS = JSON.parse(fs.readFileSync(path.join(__dirname, 'areas.json'), 'utf8')).areas || []; } catch { /* no table: fields stay empty */ }
const OTHER_CITIES = ['delhi', 'noida', 'ghaziabad', 'lucknow', 'patna', 'mumbai', 'दिल्ली', 'नोएडा', 'गाज़ियाबाद', 'लखनऊ', 'पटना'];
function matchArea(text) {
  const lower = ' ' + ascii(text).toLowerCase() + ' ';
  let best = null, bestLen = 0;
  for (const a of AREAS) {
    if (OTHER_CITIES.some((c) => lower.includes(c) && !a.city.toLowerCase().includes(c))) continue;
    for (const n of a.names) if (lower.includes(n.toLowerCase()) && n.length > bestLen) { best = a; bestLen = n.length; }
  }
  return best;
}

function parseComplaint(raw = '', extra = false) {
  const text = ascii(String(raw).trim());
  const lower = ' ' + text.toLowerCase() + ' ';
  let category = null;
  for (const [cat, words] of Object.entries(CATEGORIES)) {
    if (words.some((w) => lower.includes(w))) { category = cat; break; }
  }
  const runs = digitRuns(text);
  const mobile = runs.map((r) => r.replace(/^(91|0)(?=\d{10}$)/, '')).find((r) => /^[6-9]\d{9}$/.test(r)) || null;
  let pincode = runs.find((r) => /^[1-9]\d{5}$/.test(r)) || null;
  let ward = (text.match(/(?:ward|वार्ड)\s*(?:no\.?|number|नंबर|नं\.?|संख्या)?\s*(\d{1,3})/i) || [])[1] || null;
  if (extra && !ward) ward = runs.find((r) => /^\d{1,3}$/.test(r)) || null;
  let address = null;
  const m = text.match(LOC);
  if (m) {
    const words = m[1].trim().split(/\s+/);
    while (words.length > 1 && STOP.has(words[0].toLowerCase())) words.shift();
    address = words.join(' ');
  }
  const area = matchArea(text);
  if (area) { address = address || area.label; ward = ward || area.ward; pincode = pincode || area.pincode; }
  const longest = runs.reduce((a, b) => (b.length > a.length ? b : a), '');
  return { category, ward, address, pincode, mobile, digits: longest.length >= 3 ? longest : '', areaMatched: Boolean(area) };
}

// ---------- storage (JSON file) ----------
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const SEED = [
  { id: 'NIV-1001', category: 'water', ward: '14', address: 'Gandhi Nagar, Meerut', pincode: '250001', mobile: '9000000001', description: 'Gandhi Nagar mein teen din se paani nahi aa raha', status: 'review', createdAt: hoursAgo(3) },
  { id: 'NIV-1002', category: 'streetlight', ward: '9', address: 'Sector 12, Meerut', pincode: '250002', mobile: '9000000002', description: 'Sector 12 mein streetlight kharab hai', status: 'submitted', createdAt: hoursAgo(2) },
  { id: 'NIV-1003', category: 'sanitation', ward: '21', address: 'Rajendra Nagar', pincode: '250003', mobile: '9000000003', description: 'Rajendra Nagar mein kachra nahi utha', status: 'resolved', createdAt: hoursAgo(1) },
].map((c) => ({ ...c, department: DEPARTMENTS[c.category], emailStatus: 'sample' }));

let complaints;
try { complaints = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { complaints = SEED; }
const persist = () => { try { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); fs.writeFileSync(DATA_FILE, JSON.stringify(complaints, null, 2)); } catch { /* read-only disk: keep in memory */ } };
const pub = (c) => ({ ...c, mobile: 'XXXXXX' + String(c.mobile).slice(-4) }); // never expose full numbers via the API

// ---------- email (optional, configured with environment variables) ----------
const transport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
    })
  : null;

async function sendMail(c) {
  const to = process.env[`MAIL_${c.category.toUpperCase()}`] || process.env.MAIL_TO;
  if (!transport || !to) return 'not_configured';
  const when = new Date(c.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
  const text = [
    `To: ${c.department}`, '',
    `A citizen has reported a ${c.category} problem through Nivaran (voice-first complaint assistant).`, '',
    `Ticket number : ${c.id}`, `Problem       : ${c.category}`, `Address       : ${c.address}`,
    `Ward          : ${c.ward || 'not given'}`, `Pincode       : ${c.pincode || 'not given'}`,
    `Mobile        : ${c.mobile}`, `Reported at   : ${when} IST`, '',
    'Complaint as described by the citizen:', `"${c.description}"`, '',
    'Kindly look into this at the earliest and reply with the ticket number above.',
  ].join('\n');
  try {
    await transport.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER || 'nivaran@localhost',
      to, subject: `[Nivaran ${c.id}] ${c.department}: ${c.category} complaint at ${c.address}`, text,
    });
    return 'sent';
  } catch (err) {
    console.error('Email failed:', err.message);
    return 'failed';
  }
}

// ---------- API ----------
const app = express();
app.use(express.json({ limit: '100kb' }));

app.post('/api/parse', (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim()) return res.status(400).json({ error: 'text is required' });
  res.json(parseComplaint(text, req.body?.extra === true));
});

app.post('/api/complaints', async (req, res) => {
  const b = req.body || {};
  const clean = (v, n) => String(v ?? '').trim().slice(0, n);
  const c = {
    category: clean(b.category, 20), ward: clean(b.ward, 10), address: clean(b.address, 200),
    pincode: clean(b.pincode, 6), mobile: clean(b.mobile, 10), description: clean(b.description, 600),
  };
  if (!DEPARTMENTS[c.category]) return res.status(400).json({ error: 'Choose the problem type.' });
  if (c.address.length < 3) return res.status(400).json({ error: 'Address is required.' });
  if (!/^[6-9]\d{9}$/.test(c.mobile)) return res.status(400).json({ error: 'Enter a valid 10-digit mobile number.' });
  if (c.pincode && !/^[1-9]\d{5}$/.test(c.pincode)) return res.status(400).json({ error: 'Pincode must be 6 digits.' });
  if (c.description.length < 3) return res.status(400).json({ error: 'Describe the problem.' });
  let id;
  do { id = `NIV-${1000 + Math.floor(Math.random() * 9000)}`; } while (complaints.some((x) => x.id === id));
  const rec = { id, ...c, department: DEPARTMENTS[c.category], status: 'submitted', createdAt: new Date().toISOString() };
  rec.emailStatus = await sendMail(rec);
  complaints.unshift(rec);
  persist();
  res.status(201).json(pub(rec));
});

app.get('/api/complaints', (_req, res) => res.json(complaints.map(pub)));

app.get('/api/complaints/:id', (req, res) => {
  const c = complaints.find((x) => x.id === req.params.id);
  c ? res.json(pub(c)) : res.status(404).json({ error: 'not found' });
});

// demo helper: in production the department's reply would move the status
const FLOW = ['submitted', 'review', 'resolved'];
app.post('/api/complaints/:id/advance', (req, res) => {
  const c = complaints.find((x) => x.id === req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  c.status = FLOW[Math.min(FLOW.indexOf(c.status) + 1, FLOW.length - 1)];
  persist();
  res.json(pub(c));
});

app.use(express.static(path.join(__dirname, 'public')));
app.listen(PORT, '0.0.0.0', () => console.log(`Nivaran running on http://0.0.0.0:${PORT}`));
