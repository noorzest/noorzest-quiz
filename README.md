# NoorZest Quiz

Live-generated Islamic quizzes + REST API. Node 18+, no dependencies.

## Run
    npm start            # http://localhost:3000

Optional env vars:
- `API_KEY` – require this key (header `x-api-key`) on `/api/quiz`
- `ANTHROPIC_API_KEY` – let Claude write richer questions from live Wikipedia facts (otherwise built-in templates are used)
- `PORT`, `CLAUDE_MODEL`

## API
`GET /api/quiz?count=10&category=mixed|quran|general&difficulty=any|easy|medium|hard`  (count 1–20)

    {
      "generatedAt": "...",
      "count": 10,
      "questions": [{
        "id": "uuid", "category": "quran", "difficulty": "medium",
        "question": "How many verses does Surah Al-Kahf have?",
        "options": ["110","105","112","98"],
        "answer": 0,
        "explanation": "Surah Al-Kahf has 110 verses."
      }]
    }

`GET /api/health` – status check.

Example: `curl -H "x-api-key: YOUR_KEY" "https://your-domain.com/api/quiz?count=5"`

## Sources
Quran data: api.alquran.cloud · General knowledge: Wikipedia REST API · Optional: Claude API.
Review AI-generated religious content before relying on it for teaching.

## Deploy
Any Node host works (Render, Railway, Fly.io, VPS). Start command: `npm start`.

## Public website (for everyone, no key needed)
The site at `/` is open to the public and works on its own, with category, level and question-count pickers.
Shareable quiz links: `/?start=1&category=quran&difficulty=hard&count=10`
Developer docs page: `/docs`
