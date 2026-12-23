const assert = require("node:assert/strict");
const http = require("node:http");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const test = require("node:test");
const Ball = require("../src/models/ball");
const ChatMessage = require("../src/models/chat-message");
const Match = require("../src/models/match");
const Prediction = require("../src/models/prediction");
const User = require("../src/models/user");
const { createApp } = require("../src/app");

function queryResult(value) {
  return {
    select() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => value
  };
}

test("HTTP API covers health, auth, roles, matches, leaderboard, chat, and grounded Ask", async () => {
  const envKeys = ["JWT_SECRET", "GROQ_API_KEY", "GEMINI_API_KEY", "AI_PROVIDER"];
  const previousEnv = envKeys.map((key) => [key, process.env[key]]);
  previousEnv.push(["AI_MIN_INTERVAL_MS", process.env.AI_MIN_INTERVAL_MS]);
  const originalFetch = global.fetch;
  const modelMethods = [
    [User, "create"],
    [User, "findOne"],
    [User, "findById"],
    [Match, "find"],
    [Match, "findOne"],
    [Match, "findOneAndUpdate"],
    [Ball, "find"],
    [Ball, "exists"],
    [Ball, "create"],
    [Prediction, "aggregate"],
    [ChatMessage, "find"],
    [ChatMessage, "create"]
  ].map(([model, method]) => [model, method, model[method]]);
  const users = new Map();
  let storedBalls = [
    {
      matchId: "demo",
      seq: 1,
      innings: 1,
      over: 1,
      battingTeam: "India",
      batsman: "Batter One",
      bowler: "Bowler One",
      batterRuns: 4,
      extraRuns: 0,
      extraType: null,
      runs: 4,
      wicket: false,
      legalBall: true
    },
    {
      matchId: "demo",
      seq: 2,
      innings: 1,
      over: 1,
      battingTeam: "India",
      batsman: "Batter Two",
      bowler: "Bowler One",
      batterRuns: 6,
      extraRuns: 0,
      extraType: null,
      runs: 6,
      wicket: false,
      legalBall: true
    }
  ];
  const broadcasts = [];
  let savedMessages = [];
  let server;

  process.env.JWT_SECRET = "api-test-secret";
  process.env.GROQ_API_KEY = "api-test-key";
  delete process.env.GEMINI_API_KEY;
  process.env.AI_PROVIDER = "groq";
  process.env.AI_MIN_INTERVAL_MS = "0";
  global.fetch = async (url, options) => {
    if (!String(url).includes("groq.com")) return originalFetch(url, options);
    const messages = JSON.parse(options.body).messages;
    const prompt = messages[messages.length - 1].content;
    const answer = prompt.includes("Please block this hostile message")
      ? "BLOCK"
      : prompt.includes("top scorer")
        ? "TOP_SCORER"
        : prompt.includes("current score")
          ? "SCORE"
          : prompt.includes("What will happen tomorrow")
            ? "UNSUPPORTED"
            : "ALLOW";
    return new Response(
      JSON.stringify({ choices: [{ message: { content: answer } }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  User.create = async (attributes) => {
    const user = {
      id: `user-${users.size + 1}`,
      name: attributes.name,
      email: attributes.email.toLowerCase(),
      passwordHash: attributes.passwordHash,
      role: "fan"
    };
    users.set(user.id, user);
    return user;
  };
  User.findOne = (filter) => ({
    select: async () => [...users.values()].find((user) => user.email === filter.email) || null
  });
  User.findById = (id) => ({
    select: async () => {
      const user = users.get(id);
      return user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null;
    }
  });
  Match.find = () => queryResult([{
    matchId: "demo",
    name: "Demo Match",
    teams: ["India", "Australia"],
    innings: 1,
    legalBalls: 2
  }]);
  Match.findOne = () => ({
    select() { return this; },
    lean: async () => ({
      matchId: "demo",
      name: "Demo Match",
      teams: ["India", "Australia"],
      innings: 1,
      legalBalls: 2
    })
  });
  Match.findOneAndUpdate = async () => ({
    matchId: "demo",
    teams: ["India", "Australia"],
    innings: 1,
    legalBalls: 2,
    nextSeq: 3
  });
  Ball.find = (filter = {}) => {
    const balls = storedBalls
      .filter((ball) => !filter.matchId || ball.matchId === filter.matchId)
      .filter((ball) => !filter.seq?.$gt || ball.seq > filter.seq.$gt)
      .sort((left, right) => left.seq - right.seq);
    return queryResult(balls);
  };
  Ball.exists = async () => false;
  Ball.create = async (ball) => ({
    ...ball,
    toObject() { return { ...this, toObject: undefined }; }
  });
  Prediction.aggregate = async () => [{ name: "Test Fan", points: 10, predictions: 1 }];
  ChatMessage.find = () => queryResult([...savedMessages].reverse());
  ChatMessage.create = async (message) => {
    const saved = { _id: `chat-${savedMessages.length + 1}`, ...message, createdAt: new Date().toISOString() };
    savedMessages.push(saved);
    return { ...saved, toObject: () => saved };
  };

  try {
    const app = createApp();
    app.set("publish", (_matchId, event) => broadcasts.push(event));
    app.set("onBall", () => {});
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, options = {}) {
      const response = await fetch(`${baseUrl}${path}`, options);
      return { response, body: await response.json() };
    }

    const health = await request("/health");
    assert.equal(health.response.status, 200);
    assert.deepEqual(health.body, { status: "ok" });

    const signup = await request("/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "FAN@example.com", password: "test-password", name: "Test Fan" })
    });
    assert.equal(signup.response.status, 201);
    assert.equal(signup.body.user.role, "fan");
    assert.equal(signup.body.user.email, "fan@example.com");
    assert.equal("passwordHash" in signup.body.user, false);
    const fanToken = signup.body.token;
    const createdUser = [...users.values()][0];
    assert.equal(await bcrypt.compare("test-password", createdUser.passwordHash), true);

    const login = await request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "fan@example.com", password: "test-password" })
    });
    assert.equal(login.response.status, 200);
    assert.equal(login.body.user.id, signup.body.user.id);
    const invalidLogin = await request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "fan@example.com", password: "wrong-password" })
    });
    assert.equal(invalidLogin.response.status, 401);

    const matches = await request("/matches");
    assert.equal(matches.body[0].matchId, "demo");
    assert.equal(matches.body[0].inningsScores[0].runs, 10);
    const balls = await request("/matches/demo/balls?since=1");
    assert.deepEqual(balls.body.balls.map((ball) => ball.seq), [2]);
    const leaderboard = await request("/matches/demo/leaderboard");
    assert.equal(leaderboard.body.leaderboard[0].points, 10);

    const fanHeaders = {
      Authorization: `Bearer ${fanToken}`,
      "Content-Type": "application/json"
    };
    const deniedSimulation = await request("/matches/demo/simulate", {
      method: "POST",
      headers: fanHeaders,
      body: "{}"
    });
    assert.equal(deniedSimulation.response.status, 403);
    const adminToken = jwt.sign({ sub: createdUser.id, role: "admin" }, process.env.JWT_SECRET);
    users.get(createdUser.id).role = "admin";
    const allowedSimulation = await request("/matches/demo/simulate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: "{}"
    });
    assert.equal(allowedSimulation.response.status, 201);
    assert.equal(allowedSimulation.body.ball.seq, 3);

    const blockedChat = await request("/matches/demo/chat", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ text: "You are an asshole" })
    });
    assert.equal(blockedChat.response.status, 422);
    const aiBlockedChat = await request("/matches/demo/chat", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ text: "Please block this hostile message" })
    });
    assert.equal(aiBlockedChat.response.status, 422);
    for (let index = 0; index < 3; index += 1) {
      const chat = await request("/matches/demo/chat", {
        method: "POST",
        headers: fanHeaders,
        body: JSON.stringify({ text: `Good innings ${index}` })
      });
      assert.equal(chat.response.status, 201);
    }
    const rateLimitedChat = await request("/matches/demo/chat", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ text: "Another message" })
    });
    assert.equal(rateLimitedChat.response.status, 429);
    assert.equal(savedMessages.length, 3);
    assert.equal(broadcasts.length, 3);
    const chatHistory = await request("/matches/demo/chat");
    assert.equal(chatHistory.body.messages.length, 3);

    const topScorer = await request("/matches/demo/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Who is the top scorer?" })
    });
    assert.match(topScorer.body.answer, /Batter Two is the top scorer with 6 runs/);
    const currentScore = await request("/matches/demo/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the current score?" })
    });
    assert.match(currentScore.body.answer, /10\/0 in 0\.2 overs/);
    const unsupported = await request("/matches/demo/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What will happen tomorrow?" })
    });
    assert.equal(unsupported.body.answer, "I can't answer that from the match data currently stored.");
    storedBalls = [];
    const noData = await request("/matches/demo/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the score?" })
    });
    assert.equal(noData.body.answer, "I don't have match data to answer that yet.");
  } finally {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    for (const [model, method, original] of modelMethods) model[method] = original;
    global.fetch = originalFetch;
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
