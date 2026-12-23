# Krikbuzz Live architecture

## Current scope

The project contains a backend foundation and a responsive React/Tailwind match centre connected to its API. Deployment, multi-instance scaling, and full end-to-end verification are not complete.

## Component diagram

```mermaid
flowchart LR
    Browser[React and Tailwind match centre] -->|HTTP /api| Express[Express API]
    Browser <-->|WebSocket /ws| Hub[Native WebSocket hub]
    Express --> Auth[JWT auth and role middleware]
    Express --> Services[Match, prediction, chat, Ask services]
    Simulator[Demo ball simulator - 3s] --> MatchService[Match service]
    MatchService --> Mongo[(MongoDB)]
    Express --> Mongo
    Hub --> Mongo
    MatchService --> Hub
    MatchService -. async commentary .-> AI[Groq or Gemini]
    ChatService[Chat moderation] -. optional .-> AI
```

The running backend is composed in `backend/src/start.js`; `backend/server.js` is the process entry point. Express routes, Mongoose models, WebSocket handling, and match/AI services live in separate modules under `backend/src/`.

## Delivery and reconnect flow

1. After MongoDB connects, the server creates the `demo` match if it does not exist.
2. A timer asks the match service to generate one demo delivery every three seconds. Delivery creation is serialized within the process.
3. The match service reserves a per-match sequence number, persists the delivery, and calculates innings, over, runs, wickets, and legal-ball state.
4. The live publisher broadcasts `{ "type": "ball", "seq": 1, ... }` immediately after persistence. Commentary generation runs asynchronously and is broadcast as a separate commentary message, so an AI call does not delay the ball.
5. A reconnecting client connects to `/ws?matchId=demo&since=N`. The hub registers it in replay mode, loads stored deliveries with `seq > N` in ascending order, sends those first, then flushes any live messages queued during replay.
6. `GET /api/matches/:id/balls?since=N` provides the same persisted history over HTTP.

The WebSocket hub is in-process and intended for a single backend instance. Multiple instances would need shared pub/sub (for example Redis) and coordinated delivery generation.

## Data model

| Collection | Main fields | Purpose |
| --- | --- | --- |
| `users` | `name`, `email`, `passwordHash`, `role` | Accounts; roles are `fan` or `admin`; password hashes are excluded from normal queries |
| `matches` | `matchId`, `teams`, `status`, `innings`, `nextSeq`, `legalBalls` | Match metadata and simulator sequence/legal-ball counters |
| `balls` | `matchId`, `seq`, `innings`, `over`, `runs`, `batterRuns`, extras, wicket, `legalBall`, commentary | Persistent, replayable delivery history; unique index on `(matchId, seq)` |
| `predictions` | `matchId`, `userId`, `innings`, `over`, `bucket`, points, scored | One prediction per user and over, enforced by a compound unique index |
| `chatmessages` | `matchId`, `userId`, display name, text, timestamp | Persisted fan chat |

Scorecards are derived from delivery history. Overs count legal deliveries only; run rate uses total runs divided by legal overs. Prediction buckets are scored after the sixth legal ball of an over: 10 points for the same bucket, 3 for an adjacent bucket, and 0 otherwise.

## Auth, roles, and moderation

- Passwords are hashed with bcrypt before persistence.
- Signup assigns `fan` on the server. Protected requests verify the bearer JWT and reload the user role from MongoDB.
- The simulator endpoint requires `admin`. Admin promotion is an explicit database operation; there is no public role-escalation route.
- Chat is limited to five messages per user per ten seconds. A local blocked-term check runs first; when configured, Groq or Gemini supplies an additional moderation verdict. AI provider failures are surfaced instead of silently permitting a message.

## AI grounding and failure behavior

- Commentary prompts contain only the persisted delivery fields. The ball is broadcast before the AI request; provider failure results in deterministic fallback commentary.
- Provider HTTP 429 responses trigger a cooldown using the provider's retry/reset headers (60 seconds if none are supplied). Ball commentary falls back during cooldown; chat moderation returns HTTP 503 when its configured AI provider is unavailable.
- A bounded priority queue serializes provider calls. Identical pending and recently completed commentary, moderation, and Ask requests are coalesced; repeated commentary contexts reuse cached output. User-triggered requests outrank automatic commentary. Requests are paced, retry/reset headers are honored, and provider cooldown/circuit state is persisted in MongoDB across restarts. When the circuit-open period expires, guarded retries resume; repeated failures or rate limits reopen the circuit.
- Gemini can be enabled as an optional fallback provider. Ask uses AI only to classify intent; the server computes supported statistics from stored balls (top scorer and current innings score) and refuses unsupported questions.
- AI keys are read only from backend environment variables. No key is committed or sent to the browser.

## Trade-offs and next steps

- **Single process:** WebSocket client lists, chat rate limits, and the simulator are process-local. Redis pub/sub and coordinated jobs are needed before horizontal scaling.
- **Scorecard queries:** current scorecards are calculated from stored ball history; aggregation/caching and indexes should be revisited for a large match history.
- **Prediction lock race:** current request validation checks the match counter and whether a ball exists for the over. A production multi-instance implementation should make over locking and prediction insertion transactional/atomic.
- **AI quotas:** scoreboard delivery does not wait for AI. A provider outage can reduce generated commentary or block chat submissions while moderation cannot reach its provider. Queue overflow uses commentary fallback or returns an explicit moderation-unavailable response.
- **Next implementation work:** build the responsive React match centre, test MongoDB-backed auth and prediction edge cases, add automated contract tests, then load-test replay/fan-out before deployment.
