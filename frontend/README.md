# Krikbuzz Live frontend

The React/Vite client provides a responsive match centre connected to the backend REST API and native WebSocket endpoint. Tailwind CSS 4 provides the utility styling; component styles and reduced-motion animations live in `src/App.css`.

## Run locally

1. Start the backend on port 5000.
2. Optionally copy `.env.example` to `.env` and set `VITE_API_URL` if the backend uses a different URL.
3. From the repository root, install and start the frontend:

   ```powershell
   npm --prefix frontend install
   npm --prefix frontend run dev
   ```

## Available scripts

- `npm --prefix frontend run dev` — start the Vite development server.
- `npm --prefix frontend run build` — build the production assets.
- `npm --prefix frontend run lint` — run ESLint.

The client loads the `demo` match, reconnects using its latest ball sequence, and provides sign-in/sign-up, over predictions, leaderboard, chat, and grounded Ask-the-match controls.
