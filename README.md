# Krikbuzz Live

A real-time cricket match centre project. **Current status: backend foundation is implemented; the frontend is still the Vite starter screen.** Do not treat the project as a finished, deployed match centre yet.

## Stack

- Backend: Node.js 18+, Express 5, Mongoose, MongoDB
- Auth: bcryptjs password hashing and JWT bearer tokens
- Realtime: native WebSockets using `ws`
- AI: optional server-side Groq or Gemini calls
- Frontend: React and Vite starter, not yet connected to the backend

## Run locally

### Backend

1. Install dependencies from the repository root:

   ```powershell
   npm --prefix backend install
   ```

2. Copy the environment template and edit it locally:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

3. Set a MongoDB connection URI and a strong, private `JWT_SECRET` in `backend\.env`. To enable AI commentary and moderation, configure `AI_PROVIDER` and the corresponding provider API key.
4. Start the API:

   ```powershell
   npm --prefix backend run dev
   ```

The API defaults to `http://localhost:5000`. `GET /api/health` works without MongoDB; account and match routes require a working database connection. Once MongoDB is available, the server creates the `demo` match and stores a simulated delivery every three seconds.

### Frontend

The frontend is not yet a Krikbuzz UI and does not call the API. To run the Vite starter:

```powershell
npm --prefix frontend install
npm --prefix frontend run dev
```

## API contract implemented

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` with `{ "email", "password", "name" }`
- `POST /api/auth/login` with `{ "email", "password" }`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` → balls ordered by ascending sequence
- `WS /ws?matchId=<id>&since=<seq>` → replay messages followed by live ball messages
- `POST /api/matches/:id/predictions` with `{ "innings", "over", "bucket" }`
- `GET /api/matches/:id/leaderboard`
- `GET /api/matches/:id/chat` and `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask` with `{ "question" }`
- `POST /api/matches/:id/simulate` (admin role required)

Authenticated endpoints use `Authorization: Bearer <token>`. Signup always creates a fan. Promote a trusted user to `admin` directly in MongoDB; never accept a client-supplied role.

## Feature status

| Area | Status |
| --- | --- |
| Auth, password hashing, bearer tokens, fan/admin enforcement | Implemented; database-backed flow still needs integration testing |
| Demo ball simulator and persistent sequence numbers | Implemented; requires MongoDB |
| Scorecard aggregation and legal-ball over counting | Implemented |
| WebSocket delivery and reconnect replay | Implemented for a single server process; live deployment/load testing remains |
| Predictions, over locking, scoring, leaderboard | Implemented; database-backed edge cases need testing |
| Chat persistence, rate limit, moderation hook | Implemented; configure and test a provider for AI moderation |
| AI commentary | Optional Groq/Gemini call; deterministic fallback if AI is not configured or fails |
| Ask the match | Deterministic answers for stored top-scorer and score questions; unsupported questions are refused |
| Redis scaling, innings summary, push notifications, offline PWA | Not implemented |
| React match-centre UI | Not implemented |

## Test log

- `node --check` passed for backend JavaScript files.
- `npm --prefix backend test` covers Groq 429 cooldown and commentary fallback.
- `git diff --check` passed.
- HTTP smoke checks passed for `GET /api/health` and invalid signup/JSON validation.
- MongoDB persistence, authenticated flows, simulator, AI provider calls, and WebSocket replay have **not** been integration-tested in this environment because no private `.env` credentials were configured.

## AI usage log

- Copilot SDK was used as a coding assistant during implementation.
- At runtime, AI calls are optional and are made by the backend only. Groq or Gemini can generate ball commentary and moderate chat when configured.
- Ask-the-match statistics are calculated from stored delivery records rather than delegated to a model; unsupported questions receive a refusal.
- No API keys or test-user passwords belong in this repository. Revoke and replace any credentials that have been pasted into chats or committed.

## Project structure

- `backend/`: API, models, auth middleware, WebSocket hub, simulator, AI helpers, and backend setup notes.
- `frontend/`: unmodified Vite starter application.
- [ARCHITECTURE.md](./ARCHITECTURE.md): data flow, model, reconnect behavior, and current trade-offs.
