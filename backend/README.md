# Krikbuzz Live backend

The backend is a Node.js/Express API with MongoDB persistence and a native WebSocket endpoint. It runs independently of the frontend.

## Run locally

1. Use Node.js 18 or newer.
2. From the repository root, run `npm --prefix backend install`.
3. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` and a strong, private `JWT_SECRET`.
4. Set `GROQ_API_KEY` or `GEMINI_API_KEY` to enable AI chat moderation. `AI_FALLBACK_PROVIDER` enables the other provider when its key is configured. Without an available moderation provider, chat fails closed with HTTP 503; the match simulator continues.
5. Run `npm --prefix backend run dev`.

The API listens on port 5000 by default. `GET /api/health` does not require MongoDB; match and account routes do. The `demo` T20 match is created after MongoDB connects, and its simulator stores a ball every three seconds. Delivery outcomes are weighted, extras do not count as legal balls or wickets, and an innings ends at 20 overs or ten wickets. The first innings sets a target; the second ends on a successful chase, ten wickets, or 20 overs, and records the result before a new cycle starts on the next simulator tick. Ball history and global sequence numbers are preserved. Startup migrates legacy demo data, repairs counters and invalid innings above two, and archives malformed deliveries without deleting them.

Never put real keys or database credentials in source control or browser code. Credentials pasted into chats or committed to a repository should be revoked and replaced.

## Tests

- `npm --prefix backend test` runs fast mocked API, AI, prediction, commentary, and WebSocket tests.
- `npm --prefix backend run test:integration` runs database-backed API tests using an isolated in-memory MongoDB, including target/chase results, cycle rollover, invalid-innings recovery, migration, and active-cycle scoping. The first run downloads a MongoDB server binary; it never reads `backend/.env` or connects to a configured database.

## Admin access

Public signup always creates a `fan`. To grant the admin role to a trusted account, update that user's `role` field to `admin` directly in MongoDB. The `POST /api/matches/:id/simulate` endpoint checks that role on every request.

## Backend modules

- `server.js` and `src/start.js`: process entry point and startup.
- `src/app.js`: Express app and API mounting.
- `src/models/`: one Mongoose model per file.
- `src/routes/`: auth, match, prediction, leaderboard, chat, Ask, and admin endpoints.
- `src/realtime/websocket.js`: WebSocket fan-out and sequence replay.
- `src/services/`: ball simulation/scoring, AI, and live commentary broadcasting.

AI calls are made only from the backend. Provider requests time out after 10 seconds. Automatic commentary and user-triggered moderation/Ask requests share a bounded queue with deduplication and provider cooldowns. Provider cooldowns and circuit state are stored in MongoDB so restarts do not clear retry windows. When a circuit-open period expires, guarded retries resume; repeated failures or rate limits reopen the circuit. Ask-the-match statistics are computed from stored deliveries; unsupported questions receive an explicit refusal.
