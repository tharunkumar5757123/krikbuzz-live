# Krikbuzz Live backend

The backend is a Node.js/Express API with MongoDB persistence and a native WebSocket endpoint. It runs independently of the frontend.

## Run locally

1. Use Node.js 18 or newer.
2. From the repository root, run `npm --prefix backend install`.
3. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` and a strong, private `JWT_SECRET`.
4. Optionally set `GROQ_API_KEY` or `GEMINI_API_KEY` for AI commentary, chat moderation, and Ask intent classification. `AI_FALLBACK_PROVIDER` enables the other provider when its key is configured.
5. Run `npm --prefix backend run dev`.

The API listens on port 5000 by default. `GET /api/health` does not require MongoDB; match and account routes do. The `demo` match is created after MongoDB connects, and its simulator stores a ball every three seconds.

Never put real keys or database credentials in source control or browser code. Credentials pasted into chats or committed to a repository should be revoked and replaced.

## Admin access

Public signup always creates a `fan`. To grant the admin role to a trusted account, update that user's `role` field to `admin` directly in MongoDB. The `POST /api/matches/:id/simulate` endpoint checks that role on every request.

## Backend modules

- `server.js` and `src/start.js`: process entry point and startup.
- `src/app.js`: Express app and API mounting.
- `src/models/`: one Mongoose model per file.
- `src/routes/`: auth, match, prediction, leaderboard, chat, Ask, and admin endpoints.
- `src/realtime/websocket.js`: WebSocket fan-out and sequence replay.
- `src/services/`: ball simulation/scoring, AI, and live commentary broadcasting.

AI calls are made only from the backend. Automatic commentary and user-triggered moderation/Ask requests share a bounded queue with deduplication and provider cooldowns. Provider cooldowns and circuit state are stored in MongoDB so restarts do not clear retry windows. When a circuit-open period expires, guarded retries resume; repeated failures or rate limits reopen the circuit. Ask-the-match statistics are computed from stored deliveries; unsupported questions receive an explicit refusal.
