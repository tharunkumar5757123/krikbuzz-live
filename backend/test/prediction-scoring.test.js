const assert = require("node:assert/strict");
const test = require("node:test");
const Ball = require("../src/models/ball");
const Prediction = require("../src/models/prediction");
const { scorePredictions } = require("../src/services/match");

test("predictions score exact, adjacent, and non-adjacent over buckets", async () => {
  const originalBallFind = Ball.find;
  const originalPredictionFind = Prediction.find;
  let predictionQueryCount = 0;
  const scoredPredictions = [
    { bucket: "0-5", points: 0, scored: false, async save() {} },
    { bucket: "6-10", points: 0, scored: false, async save() {} },
    { bucket: "11+", points: 0, scored: false, async save() {} }
  ];
  Ball.find = () => ({
    select() { return this; },
    lean: async () => [{ runs: 11 }]
  });
  Prediction.find = async () => {
    predictionQueryCount += 1;
    return scoredPredictions;
  };

  try {
    await scorePredictions("demo", 1, 1, 1, 5, { legalBall: false });
    assert.equal(predictionQueryCount, 0, "an extra must not finish an over");
    await scorePredictions("demo", 1, 1, 1, 5, { legalBall: true });
    assert.deepEqual(
      scoredPredictions.map(({ points, scored }) => ({ points, scored })),
      [{ points: 0, scored: true }, { points: 3, scored: true }, { points: 10, scored: true }]
    );
  } finally {
    Ball.find = originalBallFind;
    Prediction.find = originalPredictionFind;
  }
});

test("predictions for a final incomplete over are scored when the innings ends", async () => {
  const originalBallFind = Ball.find;
  const originalPredictionFind = Prediction.find;
  const prediction = { bucket: "0-5", points: 0, scored: false, async save() {} };
  Ball.find = () => ({
    select() { return this; },
    lean: async () => [{ runs: 4 }]
  });
  Prediction.find = async () => [prediction];

  try {
    await scorePredictions("demo", 1, 1, 4, 3, 5, { legalBall: true, wicket: true }, true);
    assert.deepEqual(
      { points: prediction.points, scored: prediction.scored },
      { points: 10, scored: true }
    );
  } finally {
    Ball.find = originalBallFind;
    Prediction.find = originalPredictionFind;
  }
});
