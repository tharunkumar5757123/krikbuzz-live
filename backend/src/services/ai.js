const timeoutSignal = () => AbortSignal.timeout(5000);
const providerCooldowns = { groq: 0, gemini: 0 };

function getRetryDelay(response) {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(1000, seconds * 1000);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.max(1000, date - Date.now());
  }

  for (const header of ["x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"]) {
    const reset = response.headers.get(header);
    if (!reset) continue;
    const durationParts = [...reset.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/gi)];
    if (durationParts.length) {
      const multiplier = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
      const delay = durationParts.reduce(
        (total, part) => total + Number(part[1]) * multiplier[part[2].toLowerCase()],
        0
      );
      return Math.max(1000, delay);
    }
  }
  return 60_000;
}

function pauseProvider(provider, response) {
  const delay = getRetryDelay(response);
  providerCooldowns[provider] = Math.max(providerCooldowns[provider], Date.now() + delay);
  console.warn(`${provider} rate limit reached; pausing AI requests for ${Math.ceil(delay / 1000)} seconds`);
}

async function requestGroq(messages, maxTokens = 80) {
  if (!process.env.GROQ_API_KEY) return null;
  if (Date.now() < providerCooldowns.groq) return null;
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || "llama-3.1-8b-instant",
      messages,
      temperature: 0.2,
      max_tokens: maxTokens
    }),
    signal: timeoutSignal()
  });
  if (response.status === 429) {
    pauseProvider("groq", response);
    return null;
  }
  if (!response.ok) throw new Error(`Groq request failed with status ${response.status}`);
  const result = await response.json();
  return result.choices?.[0]?.message?.content?.trim() || null;
}

async function requestGemini(prompt) {
  if (!process.env.GEMINI_API_KEY) return null;
  if (Date.now() < providerCooldowns.gemini) return null;
  const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 80 }
      }),
      signal: timeoutSignal()
    }
  );
  if (response.status === 429) {
    pauseProvider("gemini", response);
    return null;
  }
  if (!response.ok) throw new Error(`Gemini request failed with status ${response.status}`);
  const result = await response.json();
  return result.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

async function askModel(prompt) {
  if (process.env.AI_PROVIDER === "gemini") {
    return requestGemini(
      `Classify this fan-chat message for targeted abuse, threats, hate, or slurs. Reply with exactly ALLOW or BLOCK.\nMessage: ${prompt}`
    );
  }
  return requestGroq([
    {
      role: "system",
      content: "You moderate fan chat. Reply with only ALLOW or BLOCK. Block threats, slurs, hate, sexual harassment, and targeted abuse."
    },
    { role: "user", content: prompt }
  ], 8);
}

async function generateCommentary(ball) {
  const details = {
    innings: ball.innings,
    over: ball.over,
    batterRuns: ball.batterRuns,
    totalRuns: ball.runs,
    extraType: ball.extraType,
    wicket: ball.wicket
  };
  const prompt = `Write one short cricket commentary line using only this delivery data. Do not add player names, predictions, or match statistics. Data: ${JSON.stringify(details)}`;
  try {
    const answer =
      process.env.AI_PROVIDER === "gemini"
        ? await requestGemini(prompt)
        : await requestGroq([{ role: "user", content: prompt }], 50);
    return answer || fallbackCommentary(ball);
  } catch (error) {
    console.error("AI commentary provider failed:", error.message);
    return fallbackCommentary(ball);
  }
}

function fallbackCommentary(ball) {
  if (ball.wicket) return "Wicket! The batter is out.";
  if (ball.extraType) return `${ball.extraType} ball; ${ball.runs} run${ball.runs === 1 ? "" : "s"} added.`;
  if (ball.batterRuns === 0) return "A dot ball, with no runs added.";
  return `${ball.batterRuns} run${ball.batterRuns === 1 ? "" : "s"} from the delivery.`;
}

async function moderateChat(text) {
  const blockedTerms = (process.env.CHAT_BLOCKED_TERMS || "fuck,shit,bitch,asshole").split(",").map((term) => term.trim().toLowerCase()).filter(Boolean);
  const normalized = text.toLowerCase();
  if (blockedTerms.some((term) => term && normalized.includes(term))) return false;
  const provider = process.env.AI_PROVIDER === "gemini" ? "gemini" : "groq";
  const configured = provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.GROQ_API_KEY;
  if (!configured) return true;

  const verdict = await askModel(text);
  if (verdict === null) {
    const error = new Error("AI moderation is temporarily unavailable");
    error.statusCode = 503;
    throw error;
  }
  return /^ALLOW\b/i.test(verdict || "");
}

module.exports = { generateCommentary, moderateChat };
