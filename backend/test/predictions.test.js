const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const test = require("node:test");
const Ball = require("../src/models/ball");
const Match = require("../src/models/match");
const Prediction = require("../src/models/prediction");
const User = require("../src/models/user");
const { createApp } = require("../src/app");
const { withMatchLock } = require("../src/services/match");

test("prediction insertion is serialized with a ball starting its over", async () => {
  const originalSecret = process.env.JWT_SECRET;
  const originals = [
    [User, "findById"],
    [Match, "findOne"],
    [Ball, "exists"],
    [Prediction, "create"]
  ].map(([model, method]) => [model, method, model[method]]);
  let legalBalls = 0;
  let overStarted = false;
  let matchCycle = 1;
  let matchInnings = 1;
  let matchStatus = "live";
  let releasePrediction;
  let signalPredictionCreated;
  const predictions = new Set();
  const predictionGate = new Promise((resolve) => {
    releasePrediction = resolve;
  });
  const predictionCreated = new Promise((resolve) => {
    signalPredictionCreated = resolve;
  });
  const server = http.createServer(createApp());

  process.env.JWT_SECRET = "prediction-test-secret";
  User.findById = () => ({
    select: async () => ({ id: "fan-test-id", name: "Test Fan", role: "fan" })
  });
  Match.findOne = () => ({
    select: () => ({
      lean: async () => ({
        cycle: matchCycle,
        innings: matchInnings,
        legalBalls,
        oversPerInnings: 20,
        status: matchStatus
      })
    })
  });
  Ball.exists = async ({ cycle, innings, over }) => (
    cycle === 1 && innings === 1 && over === 1 && overStarted
  );
  Prediction.create = async (prediction) => {
    if (!predictions.size) {
      signalPredictionCreated();
      await predictionGate;
    }
    const key = `${prediction.matchId}:${prediction.cycle}:${prediction.userId}:${prediction.innings}:${prediction.over}`;
    if (predictions.has(key)) {
      const error = new Error("Duplicate prediction");
      error.code = 11000;
      throw error;
    }
    predictions.add(key);
    return { _id: "prediction-test-id", ...prediction };
  };

  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const token = jwt.sign({ sub: "fan-test-id", role: "fan" }, process.env.JWT_SECRET);
    const responsePromise = fetch(
      `http://127.0.0.1:${server.address().port}/api/matches/demo/predictions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" })
      }
    );

    await Promise.race([
      predictionCreated,
      responsePromise.then(() => {
        throw new Error("Prediction request finished without reaching persistence");
      })
    ]);

    let ballCreationStarted = false;
    const ballStart = withMatchLock("demo", async () => {
      ballCreationStarted = true;
      overStarted = true;
      legalBalls = 1;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(ballCreationStarted, false, "ball creation must wait for the prediction write");

    releasePrediction();
    const response = await responsePromise;
    await ballStart;
    assert.equal(response.status, 201);
    assert.equal(ballCreationStarted, true);

    const lockedResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/api/matches/demo/predictions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" })
      }
    );
    assert.equal(lockedResponse.status, 409);

    legalBalls = 6;
    const nextOverBody = JSON.stringify({ innings: 1, over: 2, bucket: "6-10" });
    const nextOver = await fetch(
      `http://127.0.0.1:${server.address().port}/api/matches/demo/predictions`,
      { method: "POST", headers: fanHeaders(token), body: nextOverBody }
    );
    assert.equal(nextOver.status, 201);
    const duplicate = await fetch(
      `http://127.0.0.1:${server.address().port}/api/matches/demo/predictions`,
      { method: "POST", headers: fanHeaders(token), body: nextOverBody }
    );
    assert.equal(duplicate.status, 409);

    matchStatus = "complete";
    matchInnings = 2;
    legalBalls = 120;
    overStarted = false;
    const nextMatchPrediction = await fetch(
      `http://127.0.0.1:${server.address().port}/api/matches/demo/predictions`,
      {
        method: "POST",
        headers: fanHeaders(token),
        body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" })
      }
    );
    assert.equal(nextMatchPrediction.status, 201);
    assert.equal((await nextMatchPrediction.json()).prediction.cycle, matchCycle + 1);
  } finally {
    releasePrediction();
    await new Promise((resolve) => server.close(resolve));
    for (const [model, method, original] of originals) model[method] = original;
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

function fanHeaders(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}
