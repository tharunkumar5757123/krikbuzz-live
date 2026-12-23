# Krikbuzz Live

A real-time cricket match centre project. **Current status: backend foundation and a connected responsive frontend are implemented; deployment and full end-to-end validation remain.**

## Stack

- Backend: Node.js 18+, Express 5, Mongoose, MongoDB
- Auth: bcryptjs password hashing and JWT bearer tokens
- Realtime: native WebSockets using `ws`
- AI: optional server-side Groq or Gemini calls
- Frontend: React, Vite, and Tailwind CSS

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

3. Set a MongoDB connection URI and a strong, private `JWT_SECRET` in `backend\.env`. To enable AI, configure `AI_PROVIDER` and its API key; `AI_FALLBACK_PROVIDER=gemini` optionally enables Gemini fallback when its key is set.
4. Start the API:

   ```powershell
   npm --prefix backend run dev
   ```

The API defaults to `http://localhost:5000`. `GET /api/health` works without MongoDB; account and match routes require a working database connection. Once MongoDB is available, the server creates the `demo` T20 match and stores a simulated delivery every three seconds. Each cycle has two innings, ending at 20 overs or ten wickets, whichever comes first. The first innings sets a target one run above its total; the chase can end by reaching the target, running out of wickets, or reaching 20 overs. The backend records the winner or a tie, displays the result, then starts the next cycle on the following simulator tick without resetting the global delivery sequence or deleting history. Startup repairs invalid innings above two, archives their deliveries as legacy history, and starts the next clean cycle. Scorecards, predictions, leaderboards, and Ask use only the active cycle, while ball replay remains global and ordered.

### Frontend

Copy `frontend\.env.example` to `frontend\.env` if your backend is not on the local default URL, then install and run the client:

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
| Auth, password hashing, bearer tokens, fan/admin enforcement | Implemented; covered by isolated MongoDB integration test |
| T20 demo simulator, target-based chase, win/tie results, legal-ball counting, and two-innings cycles | Implemented; requires MongoDB |
| Scorecard aggregation and legal-ball over counting | Implemented |
| WebSocket delivery and reconnect replay | Implemented for a single server process; live deployment/load testing remains |
| Predictions, over locking, scoring, leaderboard | Covered by isolated MongoDB integration tests; multi-instance locking remains out of scope |
| Chat persistence, rate limit, moderation hook | Covered by isolated MongoDB and mocked-provider tests; production provider config remains unverified |
| AI commentary | Queued Groq/Gemini calls with deduplication, retry cooldowns, outcome validation, and grammatical deterministic fallback |
| Ask the match | AI classifies the intent; answers are calculated from stored data, and unsupported questions are refused |
| Redis scaling, innings summary, push notifications, offline PWA | Not implemented |
| React match-centre UI | Responsive target-aware scoreboard and result display, ball feed, auth, predictions, leaderboard, fan chat, and Ask UI implemented |

## Test log

- `node --check` passed for backend JavaScript files.
- `npm --prefix backend test` covers mocked HTTP API flows, AI retry/fallback/circuit behavior, grounded commentary validation, prediction scoring and prediction-vs-ball serialization, T20/ten-wicket transitions, nonblocking commentary, and ordered replay/fan-out to 50 local WebSocket clients.
- `npm --prefix backend run test:integration` passed against an isolated in-memory MongoDB, covering auth, roles, target setup, successful/defended/tied/all-out chases, result persistence and next-cycle rollover, invalid-innings recovery, legacy cycle/sequence migration, cross-cycle prediction locking/scoring and leaderboard scoping, chat moderation and the five-message limit, active-cycle Ask, and admin simulation. The first run downloads a MongoDB binary; it does not use `backend/.env`.
- The 50-client check is local and is not a production load test. Live Gemini/Groq behavior and the deployed database remain unverified.
- `git diff --check` passed.
- HTTP smoke checks passed for `GET /api/health` and invalid signup/JSON validation.
- A prior local MongoDB-backed demo-match and WebSocket smoke check passed. Mocked browser data showed no horizontal overflow at 320–1024px; keyboard focus, wrapping, Escape, and focus restoration were also checked.
- `npm --prefix frontend run build` and `npm --prefix frontend run lint` passed after the match-centre UI changes.
- The sign-in dialog was checked in-browser for initial focus, keyboard focus wrapping, Escape-to-close, and focus restoration. Mobile widths from 320px through 1024px were checked with mocked API data.

## AI usage log

- Copilot SDK was used as a coding assistant during implementation.
- At runtime, AI calls are optional and are made by the backend only. New balls trigger commentary automatically; chat submission triggers moderation; Ask triggers question classification. Groq and optional Gemini fallback calls share a bounded priority queue.
- Ask-the-match statistics are calculated from stored delivery records rather than generated by a model; unsupported questions receive a refusal.
- No API keys or test-user passwords belong in this repository. Revoke and replace any credentials that have been pasted into chats or committed.

## Project structure

- `backend/`: API, models, auth middleware, WebSocket hub, simulator, AI helpers, and backend setup notes.
- `frontend/`: Tailwind-styled React match-centre client.
- [ARCHITECTURE.md](./ARCHITECTURE.md): data flow, model, reconnect behavior, and current trade-offs.
