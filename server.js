// NoorZest Quiz — Islamic quiz generator + REST API. Node 18+, zero dependencies.
const http = require('http');
const { randomUUID } = require('crypto');
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.API_KEY || '';                 // protects /api/* (optional)
const AI_KEY = process.env.ANTHROPIC_API_KEY || '';        // enables AI-written questions (optional)
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sample = (a, n) => shuffle(a).slice(0, n);
const getJSON = async (u, o) => { const r = await fetch(u, { ...o, signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(u + ' -> ' + r.status); return r.json(); };
const mk = (question, correct, wrong, explanation, category, difficulty) => {
  const options = shuffle([correct, ...wrong]);
  return { id: randomUUID(), category, difficulty, question, options, answer: options.indexOf(correct), explanation };
};

// ---------- Source 1: Quran (api.alquran.cloud) ----------
let surahs = null;
const getSurahs = async () => surahs || (surahs = (await getJSON('https://api.alquran.cloud/v1/surah')).data);
const nearNums = (c, r = 10, max = 1e9) => { const s = new Set(); while (s.size < 3) { const x = c + rnd(2 * r + 1) - r; if (x > 0 && x <= max && x !== c) s.add(x); } return [...s]; };
const LEVELS = ['easy', 'medium', 'hard'];

async function quranQ(diff) {
  const S = await getSurahs(), s = S[rnd(S.length)], others = n => sample(S.filter(x => x !== s), n);
  const T = { easy: ['num', 'meaning', 'order'], medium: ['count', 'rev', 'next'], hard: ['verse', 'tight'] }[diff];
  switch (T[rnd(T.length)]) {
    case 'num': return mk(`Which surah is number ${s.number} in the Quran?`, s.englishName, others(3).map(x => x.englishName), `Surah ${s.number} is ${s.englishName} (${s.name}).`, 'quran', 'easy');
    case 'meaning': return mk(`What does the name of Surah ${s.englishName} mean?`, s.englishNameTranslation, others(3).map(x => x.englishNameTranslation), `${s.englishName} means “${s.englishNameTranslation}”.`, 'quran', 'easy');
    case 'order': return mk(`What is the number of Surah ${s.englishName} in the Quran?`, String(s.number), nearNums(s.number, 15, 114).map(String), `Surah ${s.englishName} is number ${s.number} of 114.`, 'quran', 'easy');
    case 'count': return mk(`How many verses (ayahs) does Surah ${s.englishName} have?`, String(s.numberOfAyahs), nearNums(s.numberOfAyahs).map(String), `Surah ${s.englishName} has ${s.numberOfAyahs} verses.`, 'quran', 'medium');
    case 'rev': return mk(`Surah ${s.englishName} was revealed in…`, s.revelationType === 'Meccan' ? 'Makkah (Meccan)' : 'Madinah (Medinan)', [s.revelationType === 'Meccan' ? 'Madinah (Medinan)' : 'Makkah (Meccan)'], `Surah ${s.englishName} is ${s.revelationType}.`, 'quran', 'medium');
    case 'next': { const t = S[rnd(113)], nx = S[t.number]; return mk(`Which surah comes right after Surah ${t.englishName}?`, nx.englishName, sample(S.filter(x => x !== nx && x !== t), 3).map(x => x.englishName), `After Surah ${t.englishName} (${t.number}) comes ${nx.englishName} (${nx.number}).`, 'quran', 'medium'); }
    case 'tight': return mk(`How many verses (ayahs) does Surah ${s.englishName} have?`, String(s.numberOfAyahs), nearNums(s.numberOfAyahs, 3).map(String), `Surah ${s.englishName} has ${s.numberOfAyahs} verses.`, 'quran', 'hard');
    default: {
      const d = (await getJSON(`https://api.alquran.cloud/v1/ayah/${1 + rnd(6236)}/en.sahih`)).data, sur = S.find(x => x.number === d.surah.number);
      return mk(`Which surah contains this verse?\n“${d.text}”`, sur.englishName, sample(S.filter(x => x !== sur && x.revelationType === sur.revelationType), 3).map(x => x.englishName),
        `This is verse ${d.numberInSurah} of Surah ${sur.englishName} (surah ${sur.number}).`, 'quran', 'hard');
    }
  }
}

// ---------- Source 2: Wikipedia summaries (+ optional Claude to write questions) ----------
const TOPICS = ['Five Pillars of Islam', 'Hajj', 'Ramadan', 'Muhammad', 'Kaaba', 'Zakat', 'Salah', 'Eid al-Fitr', 'Eid al-Adha', 'Hijra (Islam)',
  'Battle of Badr', 'Battle of Uhud', 'Mecca', 'Medina', 'Abu Bakr', 'Umar', 'Uthman', 'Ali', 'Khadija bint Khuwaylid', 'Aisha',
  'Isra and Mi\'raj', 'Sunnah', 'Hadith', 'Sahih al-Bukhari', 'Sahih Muslim', 'Al-Masjid an-Nabawi', 'Al-Aqsa Mosque', 'Dome of the Rock',
  'Zamzam Well', 'Laylat al-Qadr', 'Tawhid', 'Shahada', 'Sawm', 'Jannah', 'Ibrahim', 'Musa', 'Isa', 'Yusuf', 'Nuh', 'Sulayman',
  'Salah al-Din', 'Ibn Battuta', 'Al-Khwarizmi', 'Ibn Sina', 'Al-Andalus', 'Umayyad Caliphate', 'Abbasid Caliphate', 'Ottoman Empire',
  'Treaty of Hudaybiyyah', 'Conquest of Mecca', 'Jumu\'ah', 'Mawlid', 'Ashura', 'Hijri calendar', 'Qibla', 'Adhan', 'Wudu', 'Tarawih'];
const clean = t => t.replace(/\s*\(.*\)/, '');

async function aiQs(pages, n, diff) {
  const facts = pages.map(p => `# ${p.title}\n${p.extract}`).join('\n\n');
  const lvl = diff === 'any' ? 'a mix of easy, medium and hard' : diff;
  const r = await getJSON('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 2000, messages: [{ role: 'user', content:
      `Using ONLY the facts below, write ${n} varied multiple-choice quiz questions about Islam at ${lvl} difficulty (easy = well-known basics, hard = specific details). Each has exactly 4 options and one correct answer. ` +
      `Return ONLY a JSON array: [{"question":"","options":["","","",""],"answerIndex":0,"explanation":"","difficulty":"easy|medium|hard"}]\n\n${facts}` }] })
  });
  const txt = r.content.filter(c => c.type === 'text').map(c => c.text).join('').replace(/```json|```/g, '').trim();
  return JSON.parse(txt).filter(q => q.options?.length === 4 && q.options[q.answerIndex]).slice(0, n)
    .map(q => mk(q.question, q.options[q.answerIndex], q.options.filter((_, i) => i !== q.answerIndex), q.explanation || '', 'general', LEVELS.includes(q.difficulty) ? q.difficulty : (diff === 'any' ? 'medium' : diff)));
}

async function generalQs(n, diff) {
  const pages = (await Promise.all(sample(TOPICS, Math.max(n + 3, 6)).map(t =>
    getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t)).catch(() => null)))).filter(p => p && p.extract);
  if (AI_KEY && pages.length) { try { return await aiQs(pages.slice(0, Math.max(n, 3)), n, diff); } catch (e) { console.error('AI fallback:', e.message); } }
  const out = [];
  for (const p of pages) {
    const d = diff === 'any' ? LEVELS[rnd(3)] : diff, word = clean(p.title), sents = p.extract.split(/(?<=\.)\s/);
    const clue = (d === 'easy' ? sents.slice(0, 2).join(' ') : d === 'hard' && sents[1] ? sents[1] : sents[0]).slice(0, 450);
    const masked = clue.replace(new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '_____');
    out.push(mk(`Which topic is described here?\n“${masked}”`, word, sample(pages.filter(x => x !== p), 3).map(x => clean(x.title)), p.extract.slice(0, 280), 'general', d));
    if (out.length >= n) break;
  }
  return out;
}

async function buildQuiz(count, category, diff) {
  const nq = category === 'quran' ? count : category === 'general' ? 0 : Math.ceil(count / 2), ng = count - nq;
  const lv = () => diff === 'any' ? LEVELS[rnd(3)] : diff;
  const jobs = [...Array.from({ length: nq }, () => quranQ(lv())), ng ? generalQs(ng, diff) : Promise.resolve([])];
  const res = (await Promise.allSettled(jobs)).flatMap(r => r.status === 'fulfilled' ? r.value : (console.error(r.reason?.message), []));
  return shuffle(res);
}

// ---------- HTTP ----------
const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
const limited = ip => { const n = (hits.get(ip) || 0) + 1; hits.set(ip, n); return n > 60; };
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'x-api-key,content-type' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), ip = req.socket.remoteAddress;
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (u.pathname === '/') return send(res, 200, PAGE, 'text/html');
  if (u.pathname === '/docs') return send(res, 200, DOCS, 'text/html');
  if (u.pathname === '/api/health') return send(res, 200, { ok: true, ai: !!AI_KEY });
  const isApi = u.pathname === '/api/quiz', isWeb = u.pathname === '/web/quiz';
  if (!isApi && !isWeb) return send(res, 404, { error: 'Not found' });
  if (isApi && API_KEY && (req.headers['x-api-key'] || u.searchParams.get('key')) !== API_KEY) return send(res, 401, { error: 'Invalid API key' });
  if (limited(ip)) return send(res, 429, { error: 'Too many requests' });
  const count = Math.min(20, Math.max(1, parseInt(u.searchParams.get('count')) || 5));
  const cat = ['quran', 'general', 'mixed'].includes(u.searchParams.get('category')) ? u.searchParams.get('category') : 'mixed';
  const diff = ['easy', 'medium', 'hard'].includes(u.searchParams.get('difficulty')) ? u.searchParams.get('difficulty') : 'any';
  try {
    const questions = await buildQuiz(count, cat, diff);
    if (!questions.length) return send(res, 502, { error: 'Could not fetch source data, try again' });
    send(res, 200, { generatedAt: new Date().toISOString(), category: cat, difficulty: diff, count: questions.length, questions });
  } catch (e) { send(res, 500, { error: e.message }); }
}).listen(PORT, () => console.log('NoorZest Quiz on http://localhost:' + PORT));

// ---------- Website ----------
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>NoorZest Quiz</title><style>
:root{--bg:#f6f3ea;--card:#fff;--ink:#1d2b24;--g:#0f6b4f;--gold:#c9962b;--ok:#2e9e6b;--bad:#c9473d;--line:#e2dccb}
@media(prefers-color-scheme:dark){:root{--bg:#0f1a15;--card:#17261f;--ink:#eef2ee;--line:#2a3d33;--g:#3fbf8f}}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:var(--bg);color:var(--ink)}
.w{max-width:640px;margin:0 auto;padding:24px 16px}h1{margin:0;color:var(--g);font-size:30px}h1 span{color:var(--gold)}
.sub{opacity:.7;margin:4px 0 20px}.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:20px}
select,button{font:inherit;padding:10px 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink)}
button.p{background:var(--g);color:#fff;border:0;cursor:pointer}.row{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px}
.q{font-size:18px;white-space:pre-wrap;margin:0 0 14px}.o{display:block;width:100%;text-align:left;margin:8px 0;cursor:pointer}
.o.ok{background:var(--ok);color:#fff}.o.bad{background:var(--bad);color:#fff}.ex{margin-top:12px;font-size:14px;opacity:.85}
.bar{height:6px;background:var(--line);border-radius:3px;margin-bottom:14px}.bar i{display:block;height:100%;background:var(--gold);border-radius:3px}
</style></head><body><div class="w"><h1>Noor<span>Zest</span> Quiz</h1><p class="sub">Fresh Islamic questions, generated live every time. <a href="/docs" style="color:var(--g)">For developers</a></p>
<div class="card" id="c"><div class="row"><select id="cat"><option value="mixed">Mixed</option><option value="quran">Quran</option><option value="general">General knowledge</option></select>
<select id="diff"><option value="any">Any level</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>
<select id="n"><option>5</option><option>10</option><option>15</option></select><button class="p" onclick="start()">Start quiz</button></div></div></div>
<script>
let Q=[],i=0,s=0;const c=document.getElementById('c');
function esc(t){const d=document.createElement('div');d.textContent=t;return d.innerHTML}
async function start(){const cat=document.getElementById('cat').value,n=document.getElementById('n').value,df=document.getElementById('diff').value;
c.innerHTML='<p>Gathering fresh questions…</p>';
try{const r=await fetch('/web/quiz?count='+n+'&category='+cat+'&difficulty='+df);const d=await r.json();if(!r.ok)throw new Error(d.error);Q=d.questions;i=0;s=0;show()}
catch(e){c.innerHTML='<p>Error: '+esc(e.message)+'</p><button class="p" onclick="location.reload()">Retry</button>'}}
function show(){if(i>=Q.length){c.innerHTML='<h2>Score: '+s+' / '+Q.length+'</h2><p>JazakAllahu khayran!</p><button class="p" onclick="location.reload()">New quiz</button>';return}
const q=Q[i];c.innerHTML='<div class="bar"><i style="width:'+(i/Q.length*100)+'%"></i></div><p class="q">'+esc(q.question)+'</p>'+
q.options.map((o,k)=>'<button class="o" onclick="pick('+k+')">'+esc(o)+'</button>').join('')+'<div id="ex"></div>'}
function pick(k){const q=Q[i],b=c.querySelectorAll('.o');b.forEach((x,j)=>{x.disabled=true;if(j===q.answer)x.classList.add('ok')});
if(k===q.answer)s++;else b[k].classList.add('bad');
document.getElementById('ex').innerHTML='<div class="ex">'+esc(q.explanation)+'</div><p><button class="p" onclick="i++;show()">'+(i+1<Q.length?'Next':'Finish')+'</button></p>'}
const P=new URLSearchParams(location.search);[['cat','category'],['diff','difficulty'],['n','count']].forEach(([a,b])=>{if(P.get(b))document.getElementById(a).value=P.get(b)});if(P.get('start')==='1')start();
</script></body></html>`;

const DOCS = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NoorZest Quiz API</title>
<body style="font-family:system-ui;max-width:680px;margin:30px auto;padding:0 16px;line-height:1.5"><h1>NoorZest Quiz API</h1>
<p><code>GET /api/quiz?count=10&amp;category=mixed&amp;difficulty=any</code> (header <code>x-api-key</code> if enabled)</p>
<ul><li><b>count</b>: 1–20</li><li><b>category</b>: mixed | quran | general</li><li><b>difficulty</b>: any | easy | medium | hard</li></ul>
<p>Each question: <code>question, options[], answer (index), explanation, category, difficulty</code>.</p>
<h3>Public quiz links</h3><p>Share a ready-to-play quiz: <code>/?start=1&amp;category=quran&amp;difficulty=hard&amp;count=10</code></p></body>`;
