const express = require('express'), mongoose = require('mongoose'), path = require('path');
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const ADMIN = process.env.ADMIN_PASS || 'admin123'; // change this!
const Session = mongoose.model('Session', {
  subject: String, topic: String, minutes: Number, notes: String,
  date: String, createdAt: { type: Date, default: Date.now }
});
const Subject = mongoose.model('Subject', { name: String, topics: [String] });
const Note = mongoose.model('Note', { type: String, text: String, subject: String, topic: String, done: { type: Boolean, default: false }, date: String });

const Test = mongoose.model('Test', { subject: String, topic: String, total: Number, correct: Number, date: String });
const Setting = mongoose.model('Setting', { key: String, value: Number });
const admin = (q, r, n) => q.headers['x-admin'] === ADMIN ? n() : r.status(401).json({ error: 'Wrong admin password' });
const w = f => (q, r) => f(q, r).catch(e => r.status(500).json({ error: e.message }));

app.get('/api/subjects', w(async (q, r) => r.json(await Subject.find())));
app.post('/api/subjects', admin, w(async (q, r) => r.json(await Subject.create({ name: q.body.name, topics: [] }))));
app.post('/api/subjects/:id/topics', admin, w(async (q, r) =>
  r.json(await Subject.findByIdAndUpdate(q.params.id, { $push: { topics: q.body.topic } }, { new: true }))));
app.delete('/api/subjects/:id', admin, w(async (q, r) => { await Subject.findByIdAndDelete(q.params.id); r.json({ ok: 1 }); }));

app.get('/api/sessions', w(async (q, r) => r.json(await Session.find().sort({ date: -1, createdAt: -1 }).limit(1000))));
app.post('/api/sessions', w(async (q, r) => r.json(await Session.create(q.body))));
app.delete('/api/sessions/:id', admin, w(async (q, r) => { await Session.findByIdAndDelete(q.params.id); r.json({ ok: 1 }); }));
app.get('/api/notes', w(async (q, r) => r.json(await Note.find().sort({ _id: -1 }).limit(500))));
app.post('/api/notes', w(async (q, r) => r.json(await Note.create(q.body))));
app.patch('/api/notes/:id', w(async (q, r) => { const n = await Note.findById(q.params.id); n.done = !n.done; await n.save(); r.json(n); }));
app.delete('/api/notes/:id', w(async (q, r) => { await Note.findByIdAndDelete(q.params.id); r.json({ ok: 1 }); }));
app.get('/api/tests', w(async (q, r) => r.json(await Test.find().sort({ _id: -1 }).limit(500))));
app.post('/api/tests', w(async (q, r) => r.json(await Test.create(q.body))));
app.get('/api/settings', w(async (q, r) => { const s = { dailyGoal: 120, totalGoalHours: 200 }; (await Setting.find()).forEach(x => s[x.key] = x.value); r.json(s); }));
app.put('/api/settings', admin, w(async (q, r) => { for (const [k, v] of Object.entries(q.body)) await Setting.findOneAndUpdate({ key: k }, { value: +v }, { upsert: true }); r.json({ ok: 1 }); }));
app.post('/api/reset/:what', admin, w(async (q, r) => {
  const m = { sessions: Session, notes: Note, tests: Test }, t = q.params.what;
  if (t == 'all') for (const x of Object.values(m)) await x.deleteMany({}); else if (m[t]) await m[t].deleteMany({});
  r.json({ ok: 1 });
}));
// Free AI (Groq by default). Set AI_KEY. For local Ollama set AI_URL=http://localhost:11434/v1/chat/completions and AI_MODEL=llama3.2
app.post('/api/generate', w(async (q, r) => {
  const { subject, topic, difficulty = 'medium' } = q.body, count = Math.min(+q.body.count || 5, 10);
  if (!process.env.AI_KEY && !process.env.AI_URL) return r.status(400).json({ error: 'AI is not set up yet. Add a free AI_KEY (see steps).' });
  const res = await fetch(process.env.AI_URL || 'https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (process.env.AI_KEY || 'none') },
    body: JSON.stringify({
      model: process.env.AI_MODEL || 'llama-3.3-70b-versatile', temperature: 0.7, response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are a strict exam question setter. Reply ONLY with JSON: {"questions":[{"question":"...","answer":"...","solution":"short steps"}]}. Use plain-text math (sin^2 x, x^2, sqrt(x), lim x->0). Never use LaTeX.' },
        { role: 'user', content: `Create ${count} ${difficulty} practice questions for ${subject}, topic: ${topic}. Level: class 11-12 / entrance exam. Each must have one clear final answer.` }
      ]
    })
  });
  const d = await res.json();
  if (!res.ok) return r.status(500).json({ error: (d.error && d.error.message) || 'AI request failed' });
  let t = d.choices[0].message.content; t = t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  r.json({ questions: JSON.parse(t).questions });
}));
app.get('/api/admin/check', admin, (q, r) => r.json({ ok: 1 }));

mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/studyflow').then(async () => {
  if (!await Subject.countDocuments())
    await Subject.create({ name: 'Mathematics', topics: ['Trigonometry', 'Sets & Functions', 'Limits', 'Dimensions', 'Derivatives'] });
  app.listen(process.env.PORT || 3000, () => console.log('Running: http://localhost:3000'));
}).catch(e => console.error('DB error:', e.message));
