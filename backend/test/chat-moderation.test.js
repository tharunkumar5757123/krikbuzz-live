const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const test = require("node:test");
const Ball = require("../src/models/ball");
const ChatMessage = require("../src/models/chat-message");
const Match = require("../src/models/match");
const User = require("../src/models/user");
const { createApp } = require("../src/app");

test("chat moderation blocks abuse, fails closed during outages, and recovers with provider fallback", async () => {
  const envKeys = [
    "JWT_SECRET",
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "AI_PROVIDER",
    "AI_FALLBACK_PROVIDER",
    "AI_MIN_INTERVAL_MS",
    "AI_FAILURE_BASE_MS",
    "AI_MAX_FAILURES",
    "AI_MAX_RATE_LIMITS"
  ];
  const previousEnv = envKeys.map((key) => [key, process.env[key]]);
  const originalFetch = global.fetch;
  const originalTimeout = AbortSignal.timeout;
  const originalWarn = console.warn;
  const originalError = console.error;
  const originalMethods = [
    [User, "findById"],
    [ChatMessage, "create"],
    [Match, "findOneAndUpdate"],
    [Ball, "create"]
  ].map(([model, method]) => [model, method, model[method]]);
  const providerRequests = [];
  const timeouts = [];
  const messages = [];
  const simulatedBalls = [];
  let providerMode = "allow";
  let server;

  process.env.JWT_SECRET = "chat-moderation-test-secret";
  process.env.GROQ_API_KEY = "groq-test-key";
  process.env.GEMINI_API_KEY = "gemini-test-key";
  process.env.AI_PROVIDER = "groq";
  process.env.AI_FALLBACK_PROVIDER = "gemini";
  process.env.AI_MIN_INTERVAL_MS = "0";
  process.env.AI_FAILURE_BASE_MS = "0";
  process.env.AI_MAX_FAILURES = "5";
  process.env.AI_MAX_RATE_LIMITS = "3";

  const fan = { id: "fan-1", name: "Test Fan", role: "fan" };
  const secondFan = { id: "fan-2", name: "Second Fan", role: "fan" };
  const admin = { id: "admin-1", name: "Test Admin", role: "admin" };
  const tokens = {
    fan: jwt.sign({ sub: fan.id, role: fan.role }, process.env.JWT_SECRET),
    secondFan: jwt.sign({ sub: secondFan.id, role: secondFan.role }, process.env.JWT_SECRET),
    admin: jwt.sign({ sub: admin.id, role: admin.role }, process.env.JWT_SECRET)
  };
  const match = {
    matchId: "demo",
    name: "Demo Match",
    teams: ["India", "Australia"],
    status: "live",
    format: "T20",
    oversPerInnings: 20,
    cycle: 1,
    innings: 1,
    nextSeq: 1,
    inningsRuns: 0,
    legalBalls: 0,
    wickets: 0
  };

  AbortSignal.timeout = (milliseconds) => {
    timeouts.push(milliseconds);
    return originalTimeout(milliseconds);
  };
  console.warn = () => {};
  console.error = () => {};
  global.fetch = async (url, options) => {
    const target = String(url);
    if (!target.includes("groq.com") && !target.includes("googleapis.com")) {
      return originalFetch(url, options);
    }

    const provider = target.includes("groq.com") ? "groq" : "gemini";
    providerRequests.push(provider);
    if (providerMode === "unavailable" || (providerMode === "fallback" && provider === "groq")) {
      return new Response("", { status: 503 });
    }
    const answer = providerMode === "block"
      ? "BLOCK"
      : providerMode === "invalid" ? "ALLOW but uncertain" : "ALLOW";
    const body = provider === "groq"
      ? { choices: [{ message: { content: answer } }] }
      : { candidates: [{ content: { parts: [{ text: answer }] } }] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  User.findById = (id) => ({
    select: async () => [fan, secondFan, admin].find((user) => user.id === id) || null
  });
  ChatMessage.create = async (attributes) => {
    const saved = { _id: `chat-${messages.length + 1}`, ...attributes, createdAt: new Date().toISOString() };
    messages.push(saved);
    return { ...saved, toObject: () => saved };
  };
  Match.findOneAndUpdate = async () => ({ ...match });
  Ball.create = async (attributes) => {
    const saved = { ...attributes, _id: "ball-1" };
    return { ...saved, toObject: () => saved };
  };

  try {
    const app = createApp();
    app.set("onBall", (ball) => simulatedBalls.push(ball));
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    async function request(path, token, body) {
      const response = await originalFetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });
      return { response, body: await response.json() };
    }

    const accepted = await request("/matches/demo/chat", tokens.fan, { text: "Great shot!" });
    assert.equal(accepted.response.status, 201);

    providerMode = "block";
    const blocked = await request("/matches/demo/chat", tokens.fan, { text: "This message is abusive" });
    assert.equal(blocked.response.status, 422);
    assert.equal(messages.length, 1);

    providerMode = "invalid";
    const invalidVerdict = await request(
      "/matches/demo/chat",
      tokens.secondFan,
      { text: "This message has an uncertain AI verdict" },
    );
    assert.equal(invalidVerdict.response.status, 422);
    assert.equal(messages.length, 1);

    providerMode = "unavailable";
    const unavailable = await request("/matches/demo/chat", tokens.fan, { text: "Another harmless message" });
    assert.equal(unavailable.response.status, 503);
    assert.deepEqual(unavailable.body, { error: "AI moderation is temporarily unavailable" });
    assert.equal(messages.length, 1);

    const simulation = await request("/matches/demo/simulate", tokens.admin, {});
    assert.equal(simulation.response.status, 201);
    assert.equal(simulatedBalls.length, 1);
    assert.equal(simulatedBalls[0].seq, 1);

    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const noKeys = await request("/matches/demo/chat", tokens.secondFan, { text: "No provider keys configured" });
    assert.equal(noKeys.response.status, 503);
    assert.equal(noKeys.body.error, "AI moderation is temporarily unavailable");
    assert.equal(messages.length, 1);

    providerMode = "allow";
    process.env.GROQ_API_KEY = "groq-test-key";
    process.env.GEMINI_API_KEY = "gemini-test-key";
    const recovered = await request("/matches/demo/chat", tokens.fan, { text: "Moderation is back" });
    assert.equal(recovered.response.status, 201);

    providerMode = "fallback";
    const fallback = await request("/matches/demo/chat", tokens.secondFan, { text: "Gemini fallback accepts this" });
    assert.equal(fallback.response.status, 201);
    assert.ok(providerRequests.includes("gemini"));
    assert.ok(timeouts.length > 0);
    assert.ok(timeouts.every((timeout) => timeout === 10_000));
    assert.equal(messages.length, 3);
  } finally {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    for (const [model, method, original] of originalMethods) model[method] = original;
    global.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
    console.warn = originalWarn;
    console.error = originalError;
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
