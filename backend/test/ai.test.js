const assert = require("node:assert/strict");
const test = require("node:test");
const { generateCommentary } = require("../src/services/ai");

test("Groq 429 falls back to local commentary and pauses further requests", async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const originalApiKey = process.env.GROQ_API_KEY;
  const originalProvider = process.env.AI_PROVIDER;
  let requestCount = 0;
  global.fetch = async () => {
    requestCount += 1;
    return new Response("", { status: 429, headers: { "retry-after": "60" } });
  };
  console.warn = () => {};
  process.env.GROQ_API_KEY = "test-key";
  process.env.AI_PROVIDER = "groq";

  try {
    const ball = { innings: 1, over: 1, batterRuns: 1, runs: 1, extraType: null, wicket: false };
    assert.equal(await generateCommentary(ball), "1 run from the delivery.");
    assert.equal(await generateCommentary(ball), "1 run from the delivery.");
    assert.equal(requestCount, 1);
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    if (originalApiKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalApiKey;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = originalProvider;
  }
});
