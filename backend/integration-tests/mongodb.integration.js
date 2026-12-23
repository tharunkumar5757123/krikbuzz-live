const assert = require("node:assert/strict");
const http = require("node:http");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const test = require("node:test");
const Ball = require("../src/models/ball");
const ChatMessage = require("../src/models/chat-message");
const Match = require("../src/models/match");
const Prediction = require("../src/models/prediction");
const User = require("../src/models/user");
const { createApp } = require("../src/app");
const {
  createBallNow,
  getScorecard,
  migrateLegacyDemoCycle,
  migratePredictionCycleIndex,
  scorePredictions
} = require("../src/services/match");

test("MongoDB-backed API flows: auth, predictions, scoring, chat, Ask, and admin simulation", async () => {
  const envKeys = [
    "JWT_SECRET",
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "AI_PROVIDER",
    "AI_MIN_INTERVAL_MS",
    "CHAT_BLOCKED_TERMS"
  ];
  const previousEnv = envKeys.map((key) => [key, process.env[key]]);
  const originalFetch = global.fetch;
  let mongoServer;
  let server;

  try {
    process.env.JWT_SECRET = "mongodb-integration-test-secret";
    process.env.GROQ_API_KEY = "integration-test-key";
    delete process.env.GEMINI_API_KEY;
    process.env.AI_PROVIDER = "groq";
    process.env.AI_MIN_INTERVAL_MS = "0";
    process.env.CHAT_BLOCKED_TERMS = "";
    global.fetch = async (url, options) => {
      if (String(url).includes("groq.com")) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "ALLOW" } }] }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return originalFetch(url, options);
    };

    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      User.init(),
      Match.init(),
      Ball.init(),
      Prediction.init(),
      ChatMessage.init()
    ]);

    await Match.create({
      matchId: "demo",
      name: "Integration Demo",
      teams: ["India", "Australia"],
      status: "live",
      innings: 1,
      nextSeq: 1
    });
    await Match.create({
      matchId: "ask-test",
      name: "Ask Test",
      teams: ["India", "Australia"],
      innings: 1,
      nextSeq: 1
    });
    await Match.create({
      matchId: "ask-cycle-test",
      name: "Ask Cycle Test",
      teams: ["India", "Australia"],
      cycle: 2,
      innings: 1,
      nextSeq: 3
    });
    await Match.create({
      matchId: "cycle-prediction-test",
      name: "Cycle Prediction Test",
      teams: ["India", "Australia"],
      cycle: 1,
      innings: 1,
      nextSeq: 1
    });
    await Match.create({
      matchId: "score-test",
      name: "Scoring Test",
      teams: ["India", "Australia"],
      innings: 1,
      nextSeq: 7
    });
    await Match.create({
      matchId: "empty-test",
      name: "Empty Test",
      teams: ["India", "Australia"],
      innings: 1,
      nextSeq: 1
    });
    await Match.create({
      matchId: "rules-test",
      name: "Simulator Rules Test",
      teams: ["India", "Australia"],
      status: "live",
      innings: 1,
      nextSeq: 55,
      legalBalls: 54,
      wickets: 9
    });
    await Match.create({
      matchId: "overs-test",
      name: "T20 Overs Test",
      teams: ["India", "Australia"],
      status: "live",
      format: "T20",
      oversPerInnings: 20,
      innings: 1,
      nextSeq: 115,
      legalBalls: 114,
      wickets: 3
    });
    await Ball.create([
      {
        matchId: "ask-test",
        seq: 1,
        innings: 1,
        over: 1,
        battingTeam: "India",
        batsman: "Batter Alpha",
        bowler: "Bowler One",
        runs: 1,
        batterRuns: 1,
        wicket: false,
        legalBall: true
      },
      {
        matchId: "ask-cycle-test",
        cycle: 1,
        seq: 1,
        innings: 1,
        over: 1,
        battingTeam: "India",
        batsman: "Old Cycle Batter",
        bowler: "Bowler One",
        runs: 99,
        batterRuns: 99,
        wicket: false,
        legalBall: true
      },
      {
        matchId: "ask-cycle-test",
        cycle: 2,
        seq: 2,
        innings: 1,
        over: 1,
        battingTeam: "India",
        batsman: "Active Cycle Batter",
        bowler: "Bowler One",
        runs: 4,
        batterRuns: 4,
        wicket: false,
        legalBall: true
      },
      {
        matchId: "ask-test",
        seq: 2,
        innings: 1,
        over: 1,
        battingTeam: "India",
        batsman: "Batter Beta",
        bowler: "Bowler One",
        runs: 5,
        batterRuns: 5,
        wicket: false,
        legalBall: true
      },
      ...[2, 2, 2, 2, 2, 1].map((runs, index) => ({
        matchId: "score-test",
        seq: index + 1,
        innings: 1,
        over: 1,
        battingTeam: "India",
        batsman: `Scoring Batter ${index + 1}`,
        bowler: "Bowler One",
        runs,
        batterRuns: runs,
        wicket: false,
        legalBall: true
      })),
      ...Array.from({ length: 54 }, (_, index) => ({
        matchId: "rules-test",
        seq: index + 1,
        innings: 1,
        over: Math.floor(index / 6) + 1,
        battingTeam: "India",
        batsman: `Rules Batter ${Math.min(index + 1, 10)}`,
        bowler: "Rules Bowler",
        runs: 0,
        batterRuns: 0,
        wicket: index < 9,
        legalBall: true
      })),
      ...Array.from({ length: 114 }, (_, index) => ({
        matchId: "overs-test",
        seq: index + 1,
        innings: 1,
        over: Math.floor(index / 6) + 1,
        battingTeam: "India",
        batsman: `T20 Batter ${Math.min(index + 1, 11)}`,
        bowler: "T20 Bowler",
        runs: 0,
        batterRuns: 0,
        wicket: index < 3,
        legalBall: true
      }))
    ]);

    const app = createApp();
    const broadcasts = [];
    app.set("publish", (_matchId, event) => broadcasts.push(event));
    app.set("onBall", (ball) => broadcasts.push({ type: "ball", ...ball }));
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    async function request(path, options = {}) {
      const response = await fetch(`${baseUrl}${path}`, options);
      return { response, body: await response.json() };
    }
    const jsonHeaders = { "Content-Type": "application/json" };

    const health = await request("/health");
    assert.deepEqual(health.body, { status: "ok" });

    const signup = await request("/auth/signup", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ email: "fan@example.com", password: "test-password", name: "Fan One" })
    });
    assert.equal(signup.response.status, 201);
    assert.equal(signup.body.user.role, "fan");
    const fanToken = signup.body.token;
    const fanHeaders = { ...jsonHeaders, Authorization: `Bearer ${fanToken}` };
    const login = await request("/auth/login", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ email: "fan@example.com", password: "test-password" })
    });
    assert.equal(login.response.status, 200);
    const invalidLogin = await request("/auth/login", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ email: "fan@example.com", password: "wrong-password" })
    });
    assert.equal(invalidLogin.response.status, 401);

    const firstPrediction = await request("/matches/demo/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" })
    });
    assert.equal(firstPrediction.response.status, 201);
    const duplicatePrediction = await request("/matches/demo/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" })
    });
    assert.equal(duplicatePrediction.response.status, 409);
    const predictionIndexes = await Prediction.collection.indexes();
    const cycleIndex = predictionIndexes.find(({ key }) => key.cycle === 1);
    if (cycleIndex) await Prediction.collection.dropIndex(cycleIndex.name);
    await Prediction.collection.createIndex(
      { matchId: 1, userId: 1, innings: 1, over: 1 },
      { unique: true }
    );
    await migratePredictionCycleIndex();
    const migratedIndexes = await Prediction.collection.indexes();
    assert.ok(migratedIndexes.some(({ key, unique }) => key.cycle === 1 && unique));
    assert.ok(!migratedIndexes.some(({ key, unique }) => (
      unique && key.matchId === 1 && key.userId === 1 && key.innings === 1 &&
      key.over === 1 && !Object.hasOwn(key, "cycle")
    )));

    const cyclePrediction = await request("/matches/cycle-prediction-test/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" })
    });
    assert.equal(cyclePrediction.response.status, 201);
    await Prediction.updateOne(
      { matchId: "cycle-prediction-test", cycle: 1 },
      { $set: { points: 10, scored: true } }
    );
    await Match.updateOne({ matchId: "cycle-prediction-test" }, { $set: { cycle: 2 } });
    const nextCyclePrediction = await request("/matches/cycle-prediction-test/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" })
    });
    assert.equal(nextCyclePrediction.response.status, 201);
    const cycleLeaderboard = await request("/matches/cycle-prediction-test/leaderboard");
    assert.deepEqual(
      cycleLeaderboard.body.leaderboard.map(({ points, predictions }) => [points, predictions]),
      [[0, 1]]
    );

    await Match.collection.insertOne({
      matchId: "legacy-migration-test",
      name: "Legacy Match",
      teams: ["India", "Australia"],
      status: "live",
      innings: 4,
      legalBalls: 600,
      wickets: 86,
      nextSeq: 4
    });
    await Ball.collection.insertOne({
      matchId: "legacy-migration-test",
      seq: 18,
      innings: 3,
      over: 101,
      battingTeam: "India",
      batsman: "Legacy Batter",
      bowler: "Legacy Bowler",
      runs: 1,
      batterRuns: 1,
      wicket: false,
      legalBall: true
    });
    await Prediction.collection.insertOne({
      matchId: "legacy-migration-test",
      userId: new mongoose.Types.ObjectId(signup.body.user.id),
      innings: 3,
      over: 101,
      bucket: "0-5",
      points: 10,
      scored: true
    });
    const legacyMigration = await migrateLegacyDemoCycle("legacy-migration-test");
    assert.deepEqual(legacyMigration, { migrated: true, cycle: 1, nextSeq: 19 });
    const migratedMatch = await Match.findOne({ matchId: "legacy-migration-test" }).lean();
    assert.deepEqual(
      {
        cycle: migratedMatch.cycle,
        innings: migratedMatch.innings,
        legalBalls: migratedMatch.legalBalls,
        wickets: migratedMatch.wickets,
        nextSeq: migratedMatch.nextSeq
      },
      { cycle: 1, innings: 1, legalBalls: 0, wickets: 0, nextSeq: 19 }
    );
    assert.equal((await Ball.findOne({ matchId: "legacy-migration-test" }).lean()).cycle, 0);
    assert.equal(
      (await Prediction.findOne({ matchId: "legacy-migration-test" }).lean()).cycle,
      0
    );
    await Match.create({
      matchId: "invalid-cycle-test",
      name: "Invalid Cycle Test",
      teams: ["India", "Australia"],
      status: "live",
      cycle: 1,
      innings: 6,
      legalBalls: 35,
      wickets: 0,
      nextSeq: 504
    });
    await Ball.create([1, 2, 5, 6].map((innings, index) => ({
      matchId: "invalid-cycle-test",
      cycle: 1,
      seq: 500 + index,
      innings,
      over: innings > 4 ? 6 : 20,
      battingTeam: innings % 2 ? "India" : "Australia",
      batsman: `Repair Batter ${innings}`,
      bowler: "Repair Bowler",
      runs: 1,
      batterRuns: 1,
      wicket: false,
      legalBall: true
    })));
    await Prediction.create({
      matchId: "invalid-cycle-test",
      cycle: 1,
      userId: signup.body.user.id,
      innings: 6,
      over: 6,
      bucket: "0-5"
    });
    const invalidCycleRepair = await migrateLegacyDemoCycle("invalid-cycle-test");
    assert.equal(invalidCycleRepair.repaired, true);
    assert.equal(invalidCycleRepair.cycle, 2);
    assert.equal(invalidCycleRepair.repairedInnings, 6);
    const repairedInvalidMatch = await Match.findOne({ matchId: "invalid-cycle-test" }).lean();
    assert.deepEqual(
      {
        cycle: repairedInvalidMatch.cycle,
        innings: repairedInvalidMatch.innings,
        legalBalls: repairedInvalidMatch.legalBalls,
        wickets: repairedInvalidMatch.wickets,
        nextSeq: repairedInvalidMatch.nextSeq
      },
      { cycle: 2, innings: 1, legalBalls: 0, wickets: 0, nextSeq: 504 }
    );
    const repairedHistory = await Ball.find({ matchId: "invalid-cycle-test" })
      .sort({ seq: 1 })
      .lean();
    assert.deepEqual(
      repairedHistory.map(({ cycle, innings }) => [cycle, innings]),
      [[1, 1], [1, 2], [0, 5], [0, 6]]
    );
    assert.equal(
      (await Prediction.findOne({ matchId: "invalid-cycle-test" }).lean()).cycle,
      0
    );

    await Match.create({
      matchId: "invalid-live-cycle-test",
      name: "Invalid Live Cycle Test",
      teams: ["India", "Australia"],
      status: "live",
      cycle: 1,
      innings: 6,
      legalBalls: 35,
      wickets: 0,
      nextSeq: 602
    });
    await Ball.create({
      matchId: "invalid-live-cycle-test",
      cycle: 1,
      seq: 601,
      innings: 6,
      over: 6,
      battingTeam: "Australia",
      batsman: "Invalid Live Batter",
      bowler: "Repair Bowler",
      runs: 1,
      batterRuns: 1,
      wicket: false,
      legalBall: true
    });
    const selfHealedBall = await createBallNow("invalid-live-cycle-test", () => 0.5);
    assert.deepEqual(
      { seq: selfHealedBall.seq, cycle: selfHealedBall.cycle, innings: selfHealedBall.innings },
      { seq: 602, cycle: 2, innings: 1 }
    );
    assert.equal(
      (await Ball.findOne({ matchId: "invalid-live-cycle-test", seq: 601 }).lean()).cycle,
      0
    );

    const deniedSimulation = await request("/matches/demo/simulate", {
      method: "POST",
      headers: fanHeaders,
      body: "{}"
    });
    assert.equal(deniedSimulation.response.status, 403);

    const admin = await User.create({
      name: "Admin User",
      email: "admin@example.com",
      passwordHash: await bcrypt.hash("admin-password", 4),
      role: "admin"
    });
    const adminToken = jwt.sign(
      { sub: admin.id, role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const simulated = await request("/matches/demo/simulate", {
      method: "POST",
      headers: { ...jsonHeaders, Authorization: `Bearer ${adminToken}` },
      body: "{}"
    });
    assert.equal(simulated.response.status, 201);
    assert.equal(await Ball.countDocuments({ matchId: "demo" }), 1);

    const lockedPrediction = await request("/matches/demo/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" })
    });
    assert.equal(lockedPrediction.response.status, 409);
    const nextOverPrediction = await request("/matches/demo/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 2, bucket: "11+" })
    });
    assert.equal(nextOverPrediction.response.status, 201);

    const scoringUsers = await Promise.all(["a", "b", "c"].map((suffix) => (
      User.create({
        name: `Scoring Fan ${suffix}`,
        email: `scoring-${suffix}@example.com`,
        passwordHash: "unused-test-hash",
        role: "fan"
      })
    )));
    await Prediction.create([
      { matchId: "score-test", userId: scoringUsers[0]._id, innings: 1, over: 1, bucket: "0-5" },
      { matchId: "score-test", userId: scoringUsers[1]._id, innings: 1, over: 1, bucket: "6-10" },
      { matchId: "score-test", userId: scoringUsers[2]._id, innings: 1, over: 1, bucket: "11+" }
    ]);
    await scorePredictions("score-test", 1, 1, 1, 5, { legalBall: true });
    const scored = await Prediction.find({ matchId: "score-test" }).sort({ bucket: 1 }).lean();
    assert.deepEqual(
      scored.map(({ bucket, points }) => [bucket, points]),
      [["0-5", 0], ["11+", 10], ["6-10", 3]]
    );
    const cycleScoringUser = scoringUsers[0];
    await Match.create({
      matchId: "cycle-score-test",
      name: "Cycle Scoring Test",
      teams: ["India", "Australia"],
      cycle: 2,
      innings: 1,
      nextSeq: 7
    });
    await Prediction.create([
      {
        matchId: "cycle-score-test",
        cycle: 1,
        userId: cycleScoringUser._id,
        innings: 1,
        over: 1,
        bucket: "11+"
      },
      {
        matchId: "cycle-score-test",
        cycle: 2,
        userId: cycleScoringUser._id,
        innings: 1,
        over: 1,
        bucket: "0-5"
      }
    ]);
    await Ball.create(Array.from({ length: 6 }, (_, index) => ({
      matchId: "cycle-score-test",
      cycle: 2,
      seq: index + 1,
      innings: 1,
      over: 1,
      battingTeam: "India",
      batsman: "Active Cycle Batter",
      bowler: "Cycle Bowler",
      runs: 0,
      batterRuns: 0,
      wicket: false,
      legalBall: true
    })));
    await scorePredictions("cycle-score-test", 2, 1, 1, 5, { legalBall: true });
    const cycleScoredPredictions = await Prediction.find({ matchId: "cycle-score-test" })
      .sort({ cycle: 1 })
      .lean();
    assert.deepEqual(
      cycleScoredPredictions.map(({ cycle, points, scored }) => [cycle, points, scored]),
      [[1, 0, false], [2, 10, true]]
    );

    const fan = await User.findOne({ email: "fan@example.com" });
    await Prediction.create({
      matchId: "rules-test",
      userId: fan._id,
      innings: 1,
      over: 10,
      bucket: "0-5"
    });
    const randomValues = [0.5, 0.99];
    const finalWicket = await createBallNow("rules-test", () => randomValues.shift());
    assert.equal(finalWicket.innings, 1);
    assert.equal(finalWicket.batsman, "Batter 10");
    assert.equal(finalWicket.wicket, true);
    const completedInnings = await Match.findOne({ matchId: "rules-test" }).lean();
    assert.equal(completedInnings.innings, 2);
    assert.equal(completedInnings.legalBalls, 0);
    assert.equal(completedInnings.wickets, 0);
    const scorecards = await request("/matches");
    const rulesScorecard = scorecards.body.find((match) => match.matchId === "rules-test");
    assert.equal(rulesScorecard.inningsScores.at(-1).innings, 2);
    assert.equal(rulesScorecard.inningsScores.at(-1).overs, "0.0");
    const nextInningsPrediction = await request("/matches/rules-test/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 2, over: 1, bucket: "6-10" })
    });
    assert.equal(nextInningsPrediction.response.status, 201);
    const endedOverPrediction = await Prediction.findOne({
      matchId: "rules-test",
      innings: 1,
      over: 10
    }).lean();
    assert.equal(endedOverPrediction.points, 10);
    assert.equal(endedOverPrediction.scored, true);

    const t20Prediction = await request("/matches/overs-test/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 1, over: 20, bucket: "0-5" })
    });
    assert.equal(t20Prediction.response.status, 201);
    let lastT20Ball;
    for (let delivery = 0; delivery < 6; delivery += 1) {
      const randomValues = [0.5, 0];
      lastT20Ball = await createBallNow("overs-test", () => randomValues.shift());
      if (delivery === 0) {
        const beyondLimit = await request("/matches/overs-test/predictions", {
          method: "POST",
          headers: fanHeaders,
          body: JSON.stringify({ innings: 1, over: 21, bucket: "6-10" })
        });
        assert.equal(beyondLimit.response.status, 409);
      }
    }
    assert.equal(lastT20Ball.over, 20);
    assert.equal(lastT20Ball.inningsEnded, true);
    assert.equal(lastT20Ball.wicket, false);
    const completedT20 = await Match.findOne({ matchId: "overs-test" }).lean();
    assert.equal(completedT20.innings, 2);
    assert.equal(completedT20.legalBalls, 0);
    const lastOverPrediction = await Prediction.findOne({
      matchId: "overs-test",
      innings: 1,
      over: 20
    }).lean();
    assert.equal(lastOverPrediction.points, 10);
    assert.equal(lastOverPrediction.scored, true);
    const nextT20Prediction = await request("/matches/overs-test/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 2, over: 1, bucket: "6-10" })
    });
    assert.equal(nextT20Prediction.response.status, 201);

    await Match.create({
      matchId: "cycle-rollover-test",
      name: "Cycle Rollover Test",
      teams: ["India", "Australia"],
      status: "live",
      format: "T20",
      oversPerInnings: 20,
      cycle: 4,
      innings: 1,
      nextSeq: 100,
      inningsRuns: 2,
      legalBalls: 119,
      wickets: 0
    });
    await Ball.create([
      {
        matchId: "cycle-rollover-test",
        cycle: 3,
        seq: 98,
        innings: 1,
        over: 1,
        battingTeam: "India",
        batsman: "Prior Cycle Batter",
        bowler: "India Bowler",
        runs: 4,
        batterRuns: 4,
        wicket: false,
        legalBall: true
      },
      {
        matchId: "cycle-rollover-test",
        cycle: 4,
        seq: 99,
        innings: 1,
        over: 20,
        battingTeam: "India",
        batsman: "Current Cycle Batter",
        bowler: "India Bowler",
        runs: 2,
        batterRuns: 2,
        wicket: false,
        legalBall: true
      }
    ]);
    await Prediction.create({
      matchId: "cycle-rollover-test",
      cycle: 4,
      userId: signup.body.user.id,
      innings: 1,
      over: 20,
      bucket: "0-5"
    });
    const firstInningsFinalBall = await createBallNow("cycle-rollover-test", () => 0.5);
    assert.deepEqual(
      {
        seq: firstInningsFinalBall.seq,
        cycle: firstInningsFinalBall.cycle,
        innings: firstInningsFinalBall.innings,
        over: firstInningsFinalBall.over,
        inningsEnded: firstInningsFinalBall.inningsEnded,
        matchEnded: firstInningsFinalBall.matchEnded
      },
      { seq: 100, cycle: 4, innings: 1, over: 20, inningsEnded: true, matchEnded: false }
    );
    let cycleMatch = await Match.findOne({ matchId: "cycle-rollover-test" }).lean();
    assert.deepEqual(
      {
        cycle: cycleMatch.cycle,
        innings: cycleMatch.innings,
        legalBalls: cycleMatch.legalBalls,
        wickets: cycleMatch.wickets,
        nextSeq: cycleMatch.nextSeq
      },
      { cycle: 4, innings: 2, legalBalls: 0, wickets: 0, nextSeq: 101 }
    );
    const firstInningsPrediction = await Prediction.findOne({
      matchId: "cycle-rollover-test",
      cycle: 4,
      innings: 1
    }).lean();
    assert.equal(firstInningsPrediction.scored, true);
    assert.equal(firstInningsPrediction.points, 10);
    await Match.updateOne(
      { matchId: "cycle-rollover-test" },
      {
        $set: {
          inningsRuns: 2,
          firstInningsScore: 10,
          target: 11,
          legalBalls: 119,
          nextSeq: 102
        }
      }
    );
    await Ball.create({
      matchId: "cycle-rollover-test",
      cycle: 4,
      seq: 101,
      innings: 2,
      over: 20,
      battingTeam: "Australia",
      batsman: "Second Innings Batter",
      bowler: "India Bowler",
      runs: 2,
      batterRuns: 2,
      wicket: false,
      legalBall: true
    });
    await Prediction.create({
      matchId: "cycle-rollover-test",
      cycle: 4,
      userId: signup.body.user.id,
      innings: 2,
      over: 20,
      bucket: "0-5"
    });
    const finalCycleBall = await createBallNow("cycle-rollover-test", () => 0.5);
    assert.deepEqual(
      {
        seq: finalCycleBall.seq,
        cycle: finalCycleBall.cycle,
        innings: finalCycleBall.innings,
        over: finalCycleBall.over,
        inningsEnded: finalCycleBall.inningsEnded,
        matchEnded: finalCycleBall.matchEnded
      },
      { seq: 102, cycle: 4, innings: 2, over: 20, inningsEnded: true, matchEnded: true }
    );
    cycleMatch = await Match.findOne({ matchId: "cycle-rollover-test" }).lean();
    assert.deepEqual(
      {
        cycle: cycleMatch.cycle,
        innings: cycleMatch.innings,
        status: cycleMatch.status,
        inningsRuns: cycleMatch.inningsRuns,
        legalBalls: cycleMatch.legalBalls,
        wickets: cycleMatch.wickets,
        nextSeq: cycleMatch.nextSeq,
        winner: cycleMatch.winner,
        result: cycleMatch.result
      },
      {
        cycle: 4,
        innings: 2,
        status: "complete",
        inningsRuns: 3,
        legalBalls: 120,
        wickets: 0,
        nextSeq: 103,
        winner: "India",
        result: "India won by 7 runs"
      }
    );
    const completedCyclePrediction = await Prediction.findOne({
      matchId: "cycle-rollover-test",
      cycle: 4,
      innings: 2
    }).lean();
    assert.equal(completedCyclePrediction.scored, true);
    assert.equal(completedCyclePrediction.points, 10);
    const completedCycleScorecard = await getScorecard("cycle-rollover-test");
    assert.equal(completedCycleScorecard.cycle, 4);
    assert.deepEqual(completedCycleScorecard.inningsScores.map(({ innings }) => innings), [1, 2]);
    assert.equal(await Ball.countDocuments({ matchId: "cycle-rollover-test" }), 5);
    const globalReplay = await request("/matches/cycle-rollover-test/balls?since=99");
    assert.deepEqual(globalReplay.body.balls.map(({ seq }) => seq), [100, 101, 102]);
    const firstNewCycleBall = await createBallNow("cycle-rollover-test", () => 0.5);
    assert.deepEqual(
      {
        seq: firstNewCycleBall.seq,
        cycle: firstNewCycleBall.cycle,
        innings: firstNewCycleBall.innings,
        lastResult: firstNewCycleBall.lastResult
      },
      { seq: 103, cycle: 5, innings: 1, lastResult: "India won by 7 runs" }
    );

    await Match.create({
      matchId: "target-setup-test",
      name: "Target Setup Test",
      teams: ["India", "Australia"],
      status: "live",
      cycle: 1,
      innings: 1,
      nextSeq: 120,
      inningsRuns: 159,
      legalBalls: 119,
      wickets: 0
    });
    await Ball.create(Array.from({ length: 119 }, (_, index) => {
      const runs = index < 40 ? 2 : 1;
      return {
        matchId: "target-setup-test",
        cycle: 1,
        seq: index + 1,
        innings: 1,
        over: Math.floor(index / 6) + 1,
        battingTeam: "India",
        batsman: `Target Batter ${index + 1}`,
        bowler: "Australia Bowler",
        runs,
        batterRuns: runs,
        wicket: false,
        legalBall: true
      };
    }));
    const firstInningsEnd = await createBallNow("target-setup-test", () => 0.5);
    assert.deepEqual(
      {
        innings: firstInningsEnd.innings,
        inningsEnded: firstInningsEnd.inningsEnded,
        matchEnded: firstInningsEnd.matchEnded,
        firstInningsScore: firstInningsEnd.firstInningsScore,
        target: firstInningsEnd.target
      },
      { innings: 1, inningsEnded: true, matchEnded: false, firstInningsScore: 160, target: 161 }
    );
    const targetMatch = await Match.findOne({ matchId: "target-setup-test" }).lean();
    assert.deepEqual(
      {
        innings: targetMatch.innings,
        inningsRuns: targetMatch.inningsRuns,
        firstInningsScore: targetMatch.firstInningsScore,
        target: targetMatch.target
      },
      { innings: 2, inningsRuns: 0, firstInningsScore: 160, target: 161 }
    );

    const chaseCases = [
      {
        matchId: "chase-win-test",
        firstInningsScore: 160,
        target: 161,
        inningsRuns: 160,
        legalBalls: 10,
        wickets: 0,
        randomValues: [0.5, 0.5],
        expected: { winner: "Australia", result: "Australia won by 10 wickets" }
      },
      {
        matchId: "chase-defend-test",
        firstInningsScore: 160,
        target: 161,
        inningsRuns: 150,
        legalBalls: 119,
        wickets: 8,
        randomValues: [0.5, 0.1],
        expected: { winner: "India", result: "India won by 10 runs" }
      },
      {
        matchId: "chase-tie-test",
        firstInningsScore: 160,
        target: 161,
        inningsRuns: 160,
        legalBalls: 119,
        wickets: 8,
        randomValues: [0.5, 0.1],
        expected: { winner: null, result: "Match tied" }
      },
      {
        matchId: "chase-all-out-test",
        firstInningsScore: 160,
        target: 161,
        inningsRuns: 150,
        legalBalls: 30,
        wickets: 9,
        randomValues: [0.5, 0.99],
        expected: { winner: "India", result: "India won by 10 runs" }
      }
    ];
    for (const chaseCase of chaseCases) {
      await Match.create({
        matchId: chaseCase.matchId,
        name: chaseCase.matchId,
        teams: ["India", "Australia"],
        status: "live",
        cycle: 1,
        innings: 2,
        nextSeq: 1,
        inningsRuns: chaseCase.inningsRuns,
        firstInningsScore: chaseCase.firstInningsScore,
        target: chaseCase.target,
        legalBalls: chaseCase.legalBalls,
        wickets: chaseCase.wickets
      });
      const resultBall = await createBallNow(chaseCase.matchId, () => chaseCase.randomValues.shift());
      assert.equal(resultBall.matchEnded, true, `${chaseCase.matchId} should end the match`);
      assert.deepEqual(
        { winner: resultBall.winner, result: resultBall.result },
        chaseCase.expected
      );
      const completedMatch = await Match.findOne({ matchId: chaseCase.matchId }).lean();
      assert.equal(completedMatch.status, "complete");
      assert.equal(completedMatch.result, chaseCase.expected.result);
    }
    const completedPrediction = await request("/matches/chase-win-test/predictions", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ innings: 2, over: 3, bucket: "0-5" })
    });
    assert.equal(completedPrediction.response.status, 409);
    const nextCycleAfterResult = await createBallNow("chase-win-test", () => 0.5);
    assert.deepEqual(
      {
        seq: nextCycleAfterResult.seq,
        cycle: nextCycleAfterResult.cycle,
        innings: nextCycleAfterResult.innings,
        lastResultCycle: nextCycleAfterResult.lastResultCycle,
        lastWinner: nextCycleAfterResult.lastWinner,
        lastResult: nextCycleAfterResult.lastResult
      },
      {
        seq: 2,
        cycle: 2,
        innings: 1,
        lastResultCycle: 1,
        lastWinner: "Australia",
        lastResult: "Australia won by 10 wickets"
      }
    );

    const blockedChat = await request("/matches/demo/chat", {
      method: "POST",
      headers: fanHeaders,
      body: JSON.stringify({ text: "You are an asshole" })
    });
    assert.equal(blockedChat.response.status, 422);
    const rateLimitedFan = await User.create({
      name: "Rate Limit Fan",
      email: "rate-limit@example.com",
      passwordHash: "unused-test-hash",
      role: "fan"
    });
    const rateLimitedHeaders = {
      ...jsonHeaders,
      Authorization: `Bearer ${jwt.sign(
        { sub: rateLimitedFan.id, role: "fan" },
        process.env.JWT_SECRET,
        { expiresIn: "1h" }
      )}`
    };
    for (let index = 0; index < 5; index += 1) {
      const chat = await request("/matches/demo/chat", {
        method: "POST",
        headers: rateLimitedHeaders,
        body: JSON.stringify({ text: `A good over ${index}` })
      });
      assert.equal(chat.response.status, 201);
    }
    const rateLimitedChat = await request("/matches/demo/chat", {
      method: "POST",
      headers: rateLimitedHeaders,
      body: JSON.stringify({ text: "One extra message" })
    });
    assert.equal(rateLimitedChat.response.status, 429);
    assert.equal(await ChatMessage.countDocuments({ matchId: "demo" }), 5);
    assert.equal(broadcasts.filter((event) => event.type === "chat").length, 5);

    const topScorer = await request("/matches/ask-test/ask", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ question: "Who is the top scorer?" })
    });
    assert.equal(topScorer.body.answer, "Batter Beta is the top scorer with 5 runs in the stored ball data.");
    const activeCycleAnswer = await request("/matches/ask-cycle-test/ask", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ question: "Who is the top scorer?" })
    });
    assert.equal(
      activeCycleAnswer.body.answer,
      "Active Cycle Batter is the top scorer with 4 runs in the stored ball data."
    );
    const scoreAnswer = await request("/matches/ask-test/ask", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ question: "What is the current score?" })
    });
    assert.match(scoreAnswer.body.answer, /6\/0 in 0\.2 overs/);
    const unsupported = await request("/matches/ask-test/ask", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ question: "What will happen tomorrow?" })
    });
    assert.equal(unsupported.body.answer, "I can't answer that from the match data currently stored.");
    const emptyAnswer = await request("/matches/empty-test/ask", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ question: "What is the score?" })
    });
    assert.equal(emptyAnswer.body.answer, "I don't have match data to answer that yet.");

    const matchList = await request("/matches");
    assert.ok(matchList.body.some((match) => match.matchId === "demo"));
    const ballReplay = await request("/matches/demo/balls?since=0");
    assert.equal(ballReplay.body.balls.length, 1);
    const leaderboard = await request("/matches/demo/leaderboard");
    assert.ok(leaderboard.body.leaderboard.some((entry) => entry.points === 0));
  } finally {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    global.fetch = originalFetch;
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
