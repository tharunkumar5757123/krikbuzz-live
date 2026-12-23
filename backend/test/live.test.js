const assert = require("node:assert/strict");
const test = require("node:test");
const Ball = require("../src/models/ball");
const { createBallPublisher } = require("../src/services/live");

test("a persisted ball is broadcast before delayed AI commentary", async () => {
  const originalFetch = global.fetch;
  const originalFindOneAndUpdate = Ball.findOneAndUpdate;
  const envKeys = ["GROQ_API_KEY", "GEMINI_API_KEY", "AI_PROVIDER", "AI_MIN_INTERVAL_MS"];
  const previousEnv = envKeys.map((key) => [key, process.env[key]]);
  const events = [];
  const ball = {
    matchId: "live-test",
    seq: 1,
    innings: 1,
    over: 1,
    batterRuns: 4,
    runs: 4,
    extraType: null,
    wicket: false
  };
  let releaseProvider;
  let signalProviderCalled;
  const providerResponse = new Promise((resolve) => {
    releaseProvider = resolve;
  });
  const providerCalled = new Promise((resolve) => {
    signalProviderCalled = resolve;
  });

  process.env.GROQ_API_KEY = "live-test-key";
  delete process.env.GEMINI_API_KEY;
  process.env.AI_PROVIDER = "groq";
  process.env.AI_MIN_INTERVAL_MS = "0";
  global.fetch = async () => {
    signalProviderCalled();
    return providerResponse;
  };
  Ball.findOneAndUpdate = () => ({
    lean: async () => ({ ...ball, commentary: "The batter scores four runs with a boundary." })
  });

  try {
    const publish = createBallPublisher((_matchId, event) => events.push(event));
    const onBallResult = publish(ball);
    assert.equal(onBallResult, undefined);
    assert.deepEqual(events, [{ type: "ball", ...ball }]);
    await providerCalled;

    releaseProvider(new Response(
      JSON.stringify({ choices: [{ message: { content: "The batter scores four runs with a boundary." } }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    ));
    for (let attempt = 0; attempt < 20 && events.length < 2; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.deepEqual(events[1], {
      type: "commentary",
      seq: ball.seq,
      commentary: "The batter scores four runs with a boundary."
    });
  } finally {
    releaseProvider(new Response("", { status: 503 }));
    global.fetch = originalFetch;
    Ball.findOneAndUpdate = originalFindOneAndUpdate;
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
