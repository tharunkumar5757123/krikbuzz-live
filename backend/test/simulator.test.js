const assert = require("node:assert/strict");
const test = require("node:test");
const Ball = require("../src/models/ball");
const Match = require("../src/models/match");
const Prediction = require("../src/models/prediction");
const { createBallNow, reconcileMatchState } = require("../src/services/match");

test("the tenth wicket ends an innings and the next ball starts a fresh innings", async () => {
  const originals = [
    [Ball, "create"],
    [Ball, "find"],
    [Match, "findOneAndUpdate"],
    [Match, "updateOne"],
    [Prediction, "find"]
  ].map(([model, method]) => [model, method, model[method]]);
  const storedBalls = [];
  const state = {
    matchId: "demo",
    teams: ["India", "Australia"],
    status: "live",
    innings: 1,
    nextSeq: 109,
    inningsRuns: 0,
    legalBalls: 58,
    wickets: 9
  };
  let transitionCount = 0;
  Ball.create = async (attributes) => {
    const saved = { ...attributes };
    storedBalls.push(saved);
    return { ...saved, toObject: () => ({ ...saved }) };
  };
  Ball.find = () => ({
    select() { return this; },
    lean: async () => storedBalls.map(({ runs }) => ({ runs }))
  });
  Match.findOneAndUpdate = async (_filter, update) => {
    const before = { ...state };
    for (const [field, amount] of Object.entries(update.$inc)) state[field] += amount;
    return before;
  };
  Match.updateOne = async (_filter, update) => {
    Object.assign(state, update.$set);
    transitionCount += 1;
    return { matchedCount: 1 };
  };
  Prediction.find = async () => [];

  try {
    const randomValues = [0.5, 0.99, 0.5, 0.1];
    const random = () => randomValues.shift();
    const lastBall = await createBallNow("demo", random);
    assert.equal(lastBall.innings, 1);
    assert.equal(lastBall.over, 10);
    assert.equal(lastBall.batsman, "Batter 10");
    assert.equal(lastBall.wicket, true);
    assert.equal(lastBall.legalBall, true);
    assert.equal(state.innings, 2);
    assert.equal(state.legalBalls, 0);
    assert.equal(state.wickets, 0);
    assert.equal(transitionCount, 1);

    const nextBall = await createBallNow("demo", random);
    assert.equal(nextBall.innings, 2);
    assert.equal(nextBall.over, 1);
    assert.equal(nextBall.battingTeam, "Australia");
    assert.equal(nextBall.batsman, "Batter 1");
    assert.equal(nextBall.seq, lastBall.seq + 1);
    assert.equal(transitionCount, 1);
  } finally {
    for (const [model, method, original] of originals) model[method] = original;
  }
});

test("extras add one run without a wicket or legal ball", async () => {
  const originals = [
    [Ball, "create"],
    [Match, "findOneAndUpdate"]
  ].map(([model, method]) => [model, method, model[method]]);
  let createdBall;
  Ball.create = async (attributes) => {
    createdBall = { ...attributes };
    return { ...createdBall, toObject: () => ({ ...createdBall }) };
  };
  Match.findOneAndUpdate = async () => ({
    matchId: "demo",
    teams: ["India", "Australia"],
    innings: 1,
    nextSeq: 1,
    legalBalls: 0,
    wickets: 0
  });

  try {
    const randomValues = [0.01, 0.1];
    const ball = await createBallNow("demo", () => randomValues.shift());
    assert.equal(ball.extraType, "wide");
    assert.equal(ball.runs, 1);
    assert.equal(ball.batterRuns, 0);
    assert.equal(ball.wicket, false);
    assert.equal(ball.legalBall, false);
    assert.deepEqual(createdBall, ball);
  } finally {
    for (const [model, method, original] of originals) model[method] = original;
  }
});

test("startup recovery advances past a legacy innings with more than ten wickets", async () => {
  const originals = [
    [Ball, "find"],
    [Match, "findOne"],
    [Match, "updateOne"]
  ].map(([model, method]) => [model, method, model[method]]);
  let update;
  Match.findOne = () => ({
    lean: async () => ({
      matchId: "demo",
      status: "live",
      innings: 1,
      inningsRuns: 0,
      legalBalls: 637,
      wickets: 86
    })
  });
  Ball.find = () => ({
    select() { return this; },
    lean: async () => Array.from({ length: 637 }, (_, index) => ({
      runs: 0,
      wicket: index < 86,
      legalBall: true
    }))
  });
  Match.updateOne = async (_filter, nextUpdate) => {
    update = nextUpdate;
    return { matchedCount: 1 };
  };

  try {
    const recovered = await reconcileMatchState("demo");
    assert.equal(recovered.innings, 2);
    assert.equal(recovered.inningsAdvanced, true);
    assert.deepEqual(update, {
      $set: {
        cycle: 1,
        innings: 2,
        inningsRuns: 0,
        firstInningsScore: 0,
        target: 1,
        legalBalls: 0,
        wickets: 0,
        format: "T20",
        oversPerInnings: 20,
        winner: null,
        result: null
      }
    });
  } finally {
    for (const [model, method, original] of originals) model[method] = original;
  }
});
