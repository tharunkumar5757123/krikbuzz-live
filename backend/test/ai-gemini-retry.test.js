const assert = require("node:assert/strict");
const test = require("node:test");
const { classifyMatchQuestion } = require("../src/services/ai");

test("Gemini Retry-After is honored while Groq handles interactive requests", async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const originalError = console.error;
  const environment = [
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "AI_PROVIDER",
    "AI_FALLBACK_PROVIDER",
    "AI_MIN_INTERVAL_MS"
  ].map((key) => [key, process.env[key]]);
  let geminiRequests = 0;
  let groqRequests = 0;
  global.fetch = async (url) => {
    if (String(url).includes("googleapis.com")) {
      geminiRequests += 1;
      return new Response("", { status: 503, headers: { "retry-after": "60" } });
    }
    groqRequests += 1;
    const label = groqRequests === 1 ? "TOP_SCORER" : "SCORE";
    return new Response(
      JSON.stringify({ choices: [{ message: { content: label } }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  console.warn = () => {};
  console.error = () => {};
  process.env.GROQ_API_KEY = "test-key";
  process.env.GEMINI_API_KEY = "test-key";
  process.env.AI_PROVIDER = "gemini";
  process.env.AI_FALLBACK_PROVIDER = "groq";
  process.env.AI_MIN_INTERVAL_MS = "0";

  try {
    assert.equal(await classifyMatchQuestion("Who is the top scorer?"), "TOP_SCORER");
    assert.equal(await classifyMatchQuestion("What is the current score?"), "SCORE");
    assert.equal(geminiRequests, 1);
    assert.equal(groqRequests, 2);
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
