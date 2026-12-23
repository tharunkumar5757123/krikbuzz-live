const { createHash } = require("node:crypto");
const mongoose = require("mongoose");
const AIProviderState = require("../models/ai-provider-state");

const requestQueue = [];
const pendingRequests = new Map();
const completedRequests = new Map();
const providerCooldowns = { groq: 0, gemini: 0 };
const providerFailures = { groq: 0, gemini: 0 };
const providerRateLimits = { groq: 0, gemini: 0 };
const providerNextRequestAt = { groq: 0, gemini: 0 };
const providerDisabledUntil = { groq: 0, gemini: 0 };
const loadedProviderStates = new Set();
const providerTimeoutMs = 10_000;
const defaultRequestIntervalMs = 6500;
const defaultQueueLimit = 50;
const defaultFailureLimit = 5;
const defaultRateLimitLimit = 3;
const defaultCircuitOpenMs = 30 * 60_000;
const completedRequestTtlMs = 5 * 60_000;
const completedRequestLimit = 1000;
let queueRunning = false;

function readNonNegativeSetting(name, fallback) {
  const configuredValue = process.env[name]?.trim();
  if (!configuredValue) return fallback;
  const value = Number(configuredValue);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function hash(value) {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

function readCompletedRequest(key) {
  const cached = completedRequests.get(key);
  if (!cached) return undefined;
  if (cached.expiresAt <= Date.now()) {
    completedRequests.delete(key);
    return undefined;
  }
  return cached.value;
}

function cacheCompletedRequest(key, value) {
  if (value === null) return;
  for (const [cachedKey, cached] of completedRequests) {
    if (cached.expiresAt <= Date.now()) completedRequests.delete(cachedKey);
  }
  if (completedRequests.size >= completedRequestLimit) {
    completedRequests.delete(completedRequests.keys().next().value);
  }
  completedRequests.set(key, { value, expiresAt: Date.now() + completedRequestTtlMs });
}

async function loadProviderState(provider) {
  if (loadedProviderStates.has(provider) || mongoose.connection.readyState !== 1) return;
  try {
    const savedState = await AIProviderState.findOne({ provider }).lean();
    if (savedState) {
      providerCooldowns[provider] = savedState.cooldownUntil?.getTime() || 0;
      providerDisabledUntil[provider] = savedState.disabledUntil?.getTime() || 0;
      providerFailures[provider] = savedState.failureCount || 0;
      providerRateLimits[provider] = savedState.rateLimitCount || 0;
    }
    loadedProviderStates.add(provider);
  } catch (error) {
    loadedProviderStates.add(provider);
    console.error(`Could not load ${provider} circuit state:`, error.message);
  }
}

async function persistProviderState(provider) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    await AIProviderState.updateOne(
      { provider },
      {
        $set: {
          cooldownUntil: providerCooldowns[provider] ? new Date(providerCooldowns[provider]) : null,
          disabledUntil: providerDisabledUntil[provider] ? new Date(providerDisabledUntil[provider]) : null,
          failureCount: providerFailures[provider],
          rateLimitCount: providerRateLimits[provider]
        }
      },
      { upsert: true }
    );
  } catch (error) {
    console.error(`Could not persist ${provider} circuit state:`, error.message);
  }
}

function enqueueRequest(key, priority, work) {
  if (pendingRequests.has(key)) return pendingRequests.get(key);
  const cached = readCompletedRequest(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const queueLimit = readNonNegativeSetting("AI_QUEUE_MAX", defaultQueueLimit);
  if (requestQueue.length >= queueLimit) {
    const commentaryIndex = requestQueue.findIndex((request) => request.priority === 0);
    if (priority > 0 && commentaryIndex !== -1) {
      const [evicted] = requestQueue.splice(commentaryIndex, 1);
      pendingRequests.delete(evicted.key);
      evicted.resolve(null);
    } else {
      return Promise.resolve(null);
    }
  }

  let resolveRequest;
  let rejectRequest;
  const result = new Promise((resolve, reject) => {
    resolveRequest = resolve;
    rejectRequest = reject;
  });
  pendingRequests.set(key, result);
  requestQueue.push({ key, priority, work, resolve: resolveRequest, reject: rejectRequest });
  drainQueue();
  return result;
}

function drainQueue() {
  if (queueRunning) return;
  queueRunning = true;

  void (async () => {
    while (requestQueue.length) {
      requestQueue.sort((a, b) => b.priority - a.priority);
      const request = requestQueue.shift();
      try {
        const result = await request.work();
        cacheCompletedRequest(request.key, result);
        request.resolve(result);
      } catch (error) {
        request.reject(error);
      } finally {
        pendingRequests.delete(request.key);
      }
    }
    queueRunning = false;
    if (requestQueue.length) drainQueue();
  })();
}

function getRetryDelay(response, fallback = 60_000) {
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
  return fallback;
}

async function pauseProvider(provider, delay, reason) {
  providerCooldowns[provider] = Math.max(providerCooldowns[provider], Date.now() + delay);
  console.warn(`${provider} ${reason}; pausing AI requests for ${Math.ceil(delay / 1000)} seconds`);
  await persistProviderState(provider);
}

async function disableProvider(provider, reason, retryDelay = 0) {
  const circuitOpenMs = readNonNegativeSetting("AI_CIRCUIT_OPEN_MS", defaultCircuitOpenMs);
  providerDisabledUntil[provider] = Math.max(
    Date.now() + circuitOpenMs,
    Date.now() + retryDelay,
    providerCooldowns[provider]
  );
  console.error(`${provider} circuit opened until ${new Date(providerDisabledUntil[provider]).toISOString()}: ${reason}`);
  await persistProviderState(provider);
}

async function pauseAfterFailure(provider, error) {
  providerFailures[provider] += 1;
  const failureLimit = readNonNegativeSetting("AI_MAX_FAILURES", defaultFailureLimit);
  const description = error.statusCode ? `HTTP ${error.statusCode}` : error.message;
  if ([400, 401, 403].includes(error.statusCode)) {
    await disableProvider(provider, description);
    return;
  }
  if (providerFailures[provider] >= failureLimit) {
    await disableProvider(provider, `${description}; consecutive failure limit reached`);
    return;
  }
  if (error.statusCode === 503 && error.retryDelayMs) {
    await pauseProvider(provider, error.retryDelayMs, `service unavailable (${description})`);
    return;
  }
  const baseDelay = readNonNegativeSetting("AI_FAILURE_BASE_MS", 15_000);
  const delay = Math.min(300_000, baseDelay * 2 ** (providerFailures[provider] - 1));
  await pauseProvider(provider, delay, `request failed (${description})`);
}

async function pauseAfterRateLimit(provider, response) {
  providerRateLimits[provider] += 1;
  const delay = getRetryDelay(response);
  providerCooldowns[provider] = Math.max(providerCooldowns[provider], Date.now() + delay);
  if (providerRateLimits[provider] >= readNonNegativeSetting("AI_MAX_RATE_LIMITS", defaultRateLimitLimit)) {
    await disableProvider(provider, "repeated rate limits", delay);
    return;
  }
  console.warn(`AI provider ${provider} rate limit reached; pausing requests for ${Math.ceil(delay / 1000)} seconds`);
  await persistProviderState(provider);
}

function configuredProviders() {
  const primary = process.env.AI_PROVIDER === "gemini" ? "gemini" : "groq";
  const defaultFallback = primary === "gemini" ? "groq" : "gemini";
  const configuredFallback = process.env.AI_FALLBACK_PROVIDER;
  const fallback = configuredFallback && configuredFallback !== primary
    ? configuredFallback
    : defaultFallback;
  return [...new Set([primary, fallback])].filter((provider) => {
    if (provider === "groq") return Boolean(process.env.GROQ_API_KEY);
    if (provider === "gemini") return Boolean(process.env.GEMINI_API_KEY);
    return false;
  });
}

async function waitForProvider(provider) {
  await loadProviderState(provider);
  if (providerDisabledUntil[provider] > Date.now()) return false;
  if (providerDisabledUntil[provider]) {
    providerDisabledUntil[provider] = 0;
    providerFailures[provider] = 0;
    providerRateLimits[provider] = 0;
    await persistProviderState(provider);
  }
  const cooldownWait = providerCooldowns[provider] - Date.now();
  if (cooldownWait > 0) return false;

  const intervalWait = providerNextRequestAt[provider] - Date.now();
  if (intervalWait > 0) await new Promise((resolve) => setTimeout(resolve, intervalWait));
  if (Date.now() < providerCooldowns[provider]) return false;

  providerNextRequestAt[provider] =
    Date.now() + readNonNegativeSetting("AI_MIN_INTERVAL_MS", defaultRequestIntervalMs);
  return true;
}

async function requestGroq(messages, maxTokens) {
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
    signal: AbortSignal.timeout(providerTimeoutMs)
  });
  if (response.status === 429) {
    await pauseAfterRateLimit("groq", response);
    return null;
  }
  if (!response.ok) {
    const error = new Error(`Groq request failed with status ${response.status}`);
    error.statusCode = response.status;
    if (response.status === 503 && response.headers.get("retry-after")) {
      error.retryDelayMs = getRetryDelay(response, 15_000);
    }
    throw error;
  }
  const result = await response.json();
  providerRateLimits.groq = 0;
  return result.choices?.[0]?.message?.content?.trim() || null;
}

async function requestGemini(prompt, maxTokens) {
  const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens }
      }),
      signal: AbortSignal.timeout(providerTimeoutMs)
    }
  );
  if (response.status === 429) {
    await pauseAfterRateLimit("gemini", response);
    return null;
  }
  if (!response.ok) {
    const error = new Error(`Gemini request failed with status ${response.status}`);
    error.statusCode = response.status;
    if (response.status === 503 && response.headers.get("retry-after")) {
      error.retryDelayMs = getRetryDelay(response, 15_000);
    }
    throw error;
  }
  const result = await response.json();
  providerRateLimits.gemini = 0;
  return result.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

async function requestFromProvider(provider, request) {
  try {
    if (!(await waitForProvider(provider))) return null;
    const answer = provider === "groq"
      ? await requestGroq(request.groqMessages, request.maxTokens)
      : await requestGemini(request.geminiPrompt, request.maxTokens);
    if (answer) {
      const hadPreviousFailure = providerCooldowns[provider] ||
        providerFailures[provider] ||
        providerRateLimits[provider] ||
        providerDisabledUntil[provider];
      providerCooldowns[provider] = 0;
      providerFailures[provider] = 0;
      providerRateLimits[provider] = 0;
      if (hadPreviousFailure) await persistProviderState(provider);
    }
    return answer;
  } catch (error) {
    await pauseAfterFailure(provider, error);
    return null;
  }
}

async function runWithFallback(request) {
  for (const provider of configuredProviders()) {
    const answer = await requestFromProvider(provider, request);
    if (answer) return answer;
  }
  return null;
}

function commentaryOptions(ball) {
  const numberWords = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const runs = ball.extraType ? ball.runs : ball.batterRuns;
  const runsPhrase = runs === 0
    ? "no runs"
    : `${numberWords[runs] || runs} ${runs === 1 ? "run" : "runs"}`;

  if (ball.wicket) {
    const wicketLine = runs === 0
      ? "A wicket falls, and no runs are added."
      : `A wicket falls, and ${runsPhrase} ${runs === 1 ? "is" : "are"} added.`;
    return [wicketLine];
  }
  if (ball.extraType) {
    const extra = ball.extraType === "no-ball" ? "A no-ball" : "A wide";
    return [`${extra} adds ${runsPhrase} and does not count as a legal delivery.`];
  }
  if (runs === 0) return ["No runs were added on the dot ball."];
  if (runs === 1) return ["A single adds one run from the bat.", "The batter adds one run."];
  if (runs === 4) return ["The batter scores four runs with a boundary.", "Four runs are scored from the delivery."];
  if (runs === 6) return ["The batter scores six runs.", "Six runs are scored from the delivery."];
  return [`The batter adds ${runsPhrase}.`, `${runsPhrase[0].toUpperCase()}${runsPhrase.slice(1)} are scored from the delivery.`];
}

function fallbackCommentary(ball) {
  return commentaryOptions(ball)[0];
}

function validateCommentary(answer, options) {
  if (typeof answer !== "string") return null;
  const text = answer.trim().replace(/^["']|["']$/g, "");
  return options.find((option) => option.toLowerCase() === text.toLowerCase()) || null;
}

function generateCommentary(ball) {
  const details = {
    innings: ball.innings,
    over: ball.over,
    batterRuns: ball.batterRuns,
    totalRuns: ball.runs,
    extraType: ball.extraType,
    wicket: ball.wicket
  };
  const options = commentaryOptions(ball);
  const groundedPrompt = `Choose exactly one line from this list and return it verbatim. Do not add any words or facts. Lines: ${JSON.stringify(options)} Delivery data: ${JSON.stringify(details)}`;
  const key = `commentary:${ball.matchId}:${hash(JSON.stringify(details))}`;
  return enqueueRequest(key, 0, async () => (
    validateCommentary(await runWithFallback({
      geminiPrompt: groundedPrompt,
      groqMessages: [{ role: "user", content: groundedPrompt }],
      maxTokens: 50
    }), options) || fallbackCommentary(ball)
  )).then((answer) => answer || fallbackCommentary(ball));
}

function moderationRequest(text) {
  const prompt = `Classify this fan-chat message for targeted abuse, threats, hate, or slurs. Reply with exactly ALLOW or BLOCK. Message: ${JSON.stringify(text)}`;
  return {
    geminiPrompt: prompt,
    groqMessages: [
      {
        role: "system",
        content: "Classify fan chat for targeted abuse, threats, hate, or slurs. Reply with only ALLOW or BLOCK. Block abuse."
      },
      { role: "user", content: text }
    ],
    maxTokens: 8
  };
}

function moderationUnavailableError() {
  const error = new Error("AI moderation is temporarily unavailable");
  error.code = "AI_MODERATION_UNAVAILABLE";
  error.statusCode = 503;
  return error;
}

async function moderateChat(text) {
  const blockedTerms = (process.env.CHAT_BLOCKED_TERMS || "fuck,shit,bitch,asshole")
    .split(",")
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean);
  const normalized = text.toLowerCase();
  if (blockedTerms.some((term) => normalized.includes(term))) return false;
  if (!configuredProviders().length) throw moderationUnavailableError();

  const verdict = await enqueueRequest(
    `moderation:${hash(text)}`,
    1,
    () => runWithFallback(moderationRequest(text))
  );
  if (verdict === null) throw moderationUnavailableError();
  return /^ALLOW$/i.test(verdict.trim());
}

function localQuestionIntent(question) {
  const normalized = question.toLowerCase();
  if (/(top scorer|most runs|highest scorer)/.test(normalized)) return "TOP_SCORER";
  if (/\b(score|runs|wickets|overs|run rate)\b/.test(normalized)) return "SCORE";
  return "UNSUPPORTED";
}

async function classifyMatchQuestion(question) {
  if (!configuredProviders().length) return localQuestionIntent(question);
  const prompt = `Classify the question using only one label: TOP_SCORER, SCORE, or UNSUPPORTED. TOP_SCORER means the user asks who scored the most runs. SCORE means the user asks for current runs, wickets, overs, or run rate. All other questions are UNSUPPORTED. Reply with the label only. Question: ${JSON.stringify(question)}`;
  const answer = await enqueueRequest(
    `ask:${hash(question)}`,
    1,
    () => runWithFallback({
      geminiPrompt: prompt,
      groqMessages: [
        {
          role: "system",
          content: "Classify the question with exactly one of: TOP_SCORER, SCORE, UNSUPPORTED. Do not answer the question."
        },
        { role: "user", content: question }
      ],
      maxTokens: 8
    })
  );
  const intent = answer?.trim().toUpperCase();
  return ["TOP_SCORER", "SCORE", "UNSUPPORTED"].includes(intent)
    ? intent
    : localQuestionIntent(question);
}

module.exports = { generateCommentary, moderateChat, classifyMatchQuestion };
