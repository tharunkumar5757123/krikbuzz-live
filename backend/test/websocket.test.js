const assert = require("node:assert/strict");
const http = require("node:http");
const { performance } = require("node:perf_hooks");
const test = require("node:test");
const WebSocket = require("ws");
const Ball = require("../src/models/ball");
const { attachWebSocketHub } = require("../src/realtime/websocket");

test("50 WebSocket clients receive ordered replay and fan-out under one second", async () => {
  const originalFind = Ball.find;
  const clientCount = 50;
  const replayBalls = [
    { matchId: "demo", seq: 1, runs: 1 },
    { matchId: "demo", seq: 2, runs: 4 }
  ];
  const clients = [];
  const trackers = [];
  let releaseReplay;
  let signalQueriesReady;
  let replayQueryCount = 0;
  const replayGate = new Promise((resolve) => {
    releaseReplay = () => resolve(replayBalls);
  });
  const queriesReady = new Promise((resolve) => {
    signalQueriesReady = resolve;
  });
  const server = http.createServer();

  Ball.find = () => ({
    sort: () => ({
      lean: () => {
        replayQueryCount += 1;
        if (replayQueryCount === clientCount) signalQueriesReady();
        return replayGate;
      }
    })
  });

  try {
    const publish = attachWebSocketHub(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `ws://127.0.0.1:${server.address().port}/ws?matchId=demo&since=0`;

    for (let index = 0; index < clientCount; index += 1) {
      const client = new WebSocket(url);
      const received = [];
      const waiters = [];
      client.on("message", (data) => {
        received.push(JSON.parse(data.toString()));
        for (let waiterIndex = waiters.length - 1; waiterIndex >= 0; waiterIndex -= 1) {
          const waiter = waiters[waiterIndex];
          if (received.length >= waiter.count) {
            waiters.splice(waiterIndex, 1);
            waiter.resolve(received.slice(0, waiter.count));
          }
        }
      });
      clients.push(client);
      trackers.push({
        waitForCount(count) {
          if (received.length >= count) return Promise.resolve(received.slice(0, count));
          return new Promise((resolve) => waiters.push({ count, resolve }));
        }
      });
    }

    await Promise.all(clients.map((client) => new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    })));
    await queriesReady;
    publish("demo", { type: "ball", matchId: "demo", seq: 3, runs: 2 });
    releaseReplay();

    const replay = await Promise.all(trackers.map((tracker) => tracker.waitForCount(3)));
    assert.ok(replay.every((messages) => (
      messages.map((message) => message.seq).join(",") === "1,2,3"
    )));

    const fanout = Promise.all(trackers.map((tracker) => tracker.waitForCount(4)));
    const startedAt = performance.now();
    publish("demo", { type: "ball", matchId: "demo", seq: 4, runs: 6 });
    const liveMessages = await fanout;
    const elapsedMs = performance.now() - startedAt;
    assert.ok(liveMessages.every((messages) => messages[3].seq === 4));
    assert.ok(elapsedMs < 1000, `50-client fan-out took ${elapsedMs.toFixed(1)}ms`);
  } finally {
    releaseReplay();
    for (const client of clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
    Ball.find = originalFind;
  }
});
