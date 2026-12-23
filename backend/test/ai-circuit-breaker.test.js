const assert = require("node:assert/strict");
const test = require("node:test");
const { generateCommentary } = require("../src/services/ai");

test("AI provider stops after the consecutive failure limit", async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const originalError = console.error;
  const environment = [
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "AI_PROVIDER",
    "AI_FALLBACK_PROVIDER",
    "AI_MIN_INTERVAL_MS",
    "AI_FAILURE_BASE_MS",
    "AI_MAX_FAILURES"
  ].map((key) => [key, process.env[key]]);
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    return new Response("", { status: 503 });
  };
  console.warn = () => {};
  console.error = () => {};
  process.env.GROQ_API_KEY = "test-key";
  delete process.env.GEMINI_API_KEY;
  process.env.AI_PROVIDER = "groq";
  process.env.AI_FALLBACK_PROVIDER = "gemini";
  process.env.AI_MIN_INTERVAL_MS = "0";
  process.env.AI_FAILURE_BASE_MS = "0";
  process.env.AI_MAX_FAILURES = "3";

  try {
    const results = [];
    for (let over = 1; over <= 4; over += 1) {
      results.push(await generateCommentary({
        matchId: "circuit-test",
        seq: over,
        innings: 1,
        over,
        batterRuns: 1,
        runs: 1,
        extraType: null,
        wicket: false
      }));
    }
    assert.equal(requestCount, 3);
    assert.equal(results.length, 4);
    assert.ok(results.every((result) => result === "A single adds one run from the bat."));
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    console.error = originalError;
    for (const [key, value] of environment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
