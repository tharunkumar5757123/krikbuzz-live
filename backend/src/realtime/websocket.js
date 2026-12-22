const { WebSocketServer, WebSocket } = require("ws");
const Ball = require("../models/ball");

function attachWebSocketHub(server) {
  const websocketServer = new WebSocketServer({ noServer: true });
  const clientsByMatch = new Map();

  server.on("upgrade", (request, socket, head) => {
    const requestUrl = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    if (requestUrl.pathname !== "/ws") {
      socket.destroy();
      return;
    }
    websocketServer.handleUpgrade(request, socket, head, (websocket) => {
      websocketServer.emit("connection", websocket, requestUrl);
    });
  });

  function publish(matchId, message) {
    const clients = clientsByMatch.get(matchId);
    if (!clients) return;
    const payload = JSON.stringify(message);
    for (const client of clients) {
      if (client.websocket.readyState !== WebSocket.OPEN) continue;
      if (client.replaying) client.pending.push(message);
      else client.websocket.send(payload);
    }
  }

  websocketServer.on("connection", async (websocket, requestUrl) => {
    const matchId = requestUrl.searchParams.get("matchId") || "demo";
    const since = Number(requestUrl.searchParams.get("since") || 0);
    if (!Number.isSafeInteger(since) || since < 0) {
      websocket.close(1008, "since must be a non-negative integer");
      return;
    }

    const client = { websocket, replaying: true, pending: [] };
    if (!clientsByMatch.has(matchId)) clientsByMatch.set(matchId, new Set());
    clientsByMatch.get(matchId).add(client);
    websocket.on("close", () => {
      const clients = clientsByMatch.get(matchId);
      if (!clients) return;
      clients.delete(client);
      if (clients.size === 0) clientsByMatch.delete(matchId);
    });

    try {
      const missedBalls = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();
      for (const ball of missedBalls) {
        if (websocket.readyState !== WebSocket.OPEN) return;
        websocket.send(JSON.stringify({ type: "ball", ...ball }));
      }

      client.replaying = false;
      client.pending.sort((a, b) => (a.seq || 0) - (b.seq || 0));
      const replayedThrough = missedBalls.at(-1)?.seq || since;
      for (const message of client.pending) {
        if (message.type !== "ball" || message.seq > replayedThrough) {
          if (websocket.readyState === WebSocket.OPEN) websocket.send(JSON.stringify(message));
        }
      }
      client.pending = [];
    } catch (error) {
      console.error("WebSocket replay failed:", error.message);
      websocket.close(1011, "Could not load match history");
    }
  });

  return publish;
}

module.exports = { attachWebSocketHub };
