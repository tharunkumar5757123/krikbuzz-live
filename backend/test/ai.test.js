const assert = require("node:assert/strict");
const test = require("node:test");
const { classifyMatchQuestion, generateCommentary, moderateChat } = require("../src/services/ai");

test("AI queue deduplicates commentary and falls back from Groq during its retry window", async () => {
  const originalFetch = global.fetch;
  const originalWarn = console.warn;
  const environment = [
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "AI_PROVIDER",
    "AI_FALLBACK_PROVIDER",
    "AI_MIN_INTERVAL_MS",
    "AI_QUEUE_MAX",
    "AI_FAILURE_BASE_MS",
    "AI_MAX_FAILURES",
    "AI_MAX_RATE_LIMITS"
  ].map((key) => [key, process.env[key]]);
  const requestUrls = [];
  global.fetch = async (url, options) => {
    requestUrls.push(String(url));
    if (String(url).includes("groq.com")) {
      return new Response("", { status: 429, headers: { "retry-after": "60" } });
    }
    const prompt = JSON.parse(options.body).contents[0].parts[0].text;
    const reply = prompt.includes("Classify the question")
      ? "TOP_SCORER"
      : prompt.includes("Classify this fan-chat")
        ? "ALLOW"
        : prompt.includes('"wicket":true')
          ? "A single adds one run from the bat."
        : prompt.includes('"batterRuns":4')
          ? "A wicket falls after one run."
          : prompt.includes('"extraType":"wide"')
            ? "One run from the delivery."
            : "A single adds one run from the bat.";
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: reply }] } }] }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  console.warn = () => {};
  process.env.GROQ_API_KEY = "test-key";
  process.env.GEMINI_API_KEY = "test-key";
  process.env.AI_PROVIDER = "groq";
  process.env.AI_FALLBACK_PROVIDER = "gemini";
  process.env.AI_MIN_INTERVAL_MS = "0";
  process.env.AI_QUEUE_MAX = "50";
  process.env.AI_FAILURE_BASE_MS = "0";
  process.env.AI_MAX_FAILURES = "5";
  process.env.AI_MAX_RATE_LIMITS = "3";

  try {
    const ball = { matchId: "demo", seq: 1, innings: 1, over: 1, batterRuns: 1, runs: 1, extraType: null, wicket: false };
    const duplicateResults = await Promise.all([
      generateCommentary(ball),
      generateCommentary(ball)
    ]);
    assert.deepEqual(duplicateResults, [
      "A single adds one run from the bat.",
      "A single adds one run from the bat."
    ]);
    assert.equal(await generateCommentary(ball), "A single adds one run from the bat.");

    const nextBall = await generateCommentary({ ...ball, seq: 2 });
    assert.equal(nextBall, "A single adds one run from the bat.");
    assert.equal(
      await generateCommentary({ ...ball, seq: 3, batterRuns: 4, runs: 4 }),
      "The batter scores four runs with a boundary."
    );
    assert.equal(
      await generateCommentary({
        ...ball,
        seq: 4,
        batterRuns: 0,
        runs: 1,
        extraRuns: 1,
        extraType: "wide",
        legalBall: false
      }),
      "A wide adds one run and does not count as a legal delivery."
    );
    assert.equal(
      await generateCommentary({
        ...ball,
        seq: 5,
        batterRuns: 0,
        runs: 0,
        wicket: true
      }),
      "A wicket falls, and no runs are added."
    );
    const [firstIntent, duplicateIntent] = await Promise.all([
      classifyMatchQuestion("Who is the top scorer?"),
      classifyMatchQuestion("Who is the top scorer?")
    ]);
    assert.equal(firstIntent, "TOP_SCORER");
    assert.equal(duplicateIntent, "TOP_SCORER");
    assert.equal(await classifyMatchQuestion("Who is the top scorer?"), "TOP_SCORER");
    const moderationResults = await Promise.all([
      moderateChat("Great shot!"),
      moderateChat("Great shot!")
    ]);
    assert.deepEqual(moderationResults, [true, true]);
    assert.equal(requestUrls.filter((url) => url.includes("groq.com")).length, 1);
    assert.equal(requestUrls.filter((url) => url.includes("googleapis.com")).length, 6);
  } finally {
    global.fetch = originalFetch;
    console.warn = originalWarn;
    for (const [key, value] of environment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
