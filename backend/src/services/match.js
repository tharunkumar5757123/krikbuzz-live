const Match = require("../models/match");
const Ball = require("../models/ball");
const Prediction = require("../models/prediction");

const DEFAULT_OVERS_PER_INNINGS = 20;
const LEGAL_BALLS_PER_OVER = 6;
const MAX_WICKETS_PER_INNINGS = 10;

const legalBallOutcomes = [
  { batterRuns: 0, wicket: false, weight: 0.4 },
  { batterRuns: 1, wicket: false, weight: 0.35 },
  { batterRuns: 2, wicket: false, weight: 0.12 },
  { batterRuns: 3, wicket: false, weight: 0.01 },
  { batterRuns: 4, wicket: false, weight: 0.08 },
  { batterRuns: 6, wicket: false, weight: 0.02 },
  { batterRuns: 0, wicket: true, weight: 0.02 }
];

function chooseLegalOutcome(random) {
  const roll = random();
  let cumulativeWeight = 0;
  for (const outcome of legalBallOutcomes) {
    cumulativeWeight += outcome.weight;
    if (roll < cumulativeWeight) return outcome;
  }
  return legalBallOutcomes[legalBallOutcomes.length - 1];
}

async function createBallNow(matchId = "demo", random = Math.random, retries = 0) {
  const extra = random() < 0.07;
  const extraType = extra ? (random() < 0.5 ? "wide" : "no-ball") : null;
  const outcome = extra
    ? { batterRuns: 0, wicket: false }
    : chooseLegalOutcome(random);
  const legalBall = !extra;
  const match = await Match.findOneAndUpdate(
    {
      matchId,
      status: "live",
      innings: { $in: [1, 2] },
      $or: [
        { innings: 1 },
        { innings: 2, target: { $type: "number" } }
      ],
      wickets: { $lt: MAX_WICKETS_PER_INNINGS },
      $expr: {
        $lt: [
          "$legalBalls",
          { $multiply: ["$oversPerInnings", LEGAL_BALLS_PER_OVER] }
        ]
      }
    },
    {
      $inc: {
        nextSeq: 1,
        inningsRuns: (outcome.batterRuns + (extra ? 1 : 0)),
        legalBalls: legalBall ? 1 : 0,
        wickets: outcome.wicket ? 1 : 0
      }
    },
    { returnDocument: "before" }
  );
  if (!match) {
    if (retries >= 1) throw new Error(`Live match "${matchId}" does not exist or could not be recovered`);
    const state = await reconcileMatchState(matchId);
    if (state?.status === "complete") {
      await startNextCycle(matchId, state.cycle);
    } else if (state?.status !== "live") {
      throw new Error(`Live match "${matchId}" does not exist`);
    }
    return createBallNow(matchId, random, retries + 1);
  }

  const innings = match.innings;
  const cycle = match.cycle || 1;
  const legalCount = match.legalBalls;
  const over = Math.floor(legalCount / LEGAL_BALLS_PER_OVER) + 1;
  const oversPerInnings = match.oversPerInnings || DEFAULT_OVERS_PER_INNINGS;
  const legalBallsAfterDelivery = legalCount + (legalBall ? 1 : 0);
  const runsAfterDelivery = (match.inningsRuns || 0) + outcome.batterRuns + (extra ? 1 : 0);
  const wicketsAfterDelivery = (match.wickets || 0) + (outcome.wicket ? 1 : 0);
  const chasedTarget = innings === 2 && match.target != null && runsAfterDelivery >= match.target;
  const inningsEnded = (
    chasedTarget ||
    wicketsAfterDelivery >= MAX_WICKETS_PER_INNINGS ||
    legalBallsAfterDelivery >= oversPerInnings * LEGAL_BALLS_PER_OVER
  );
  const matchEnded = inningsEnded && innings === 2;
  const firstInningsScore = innings === 1 && inningsEnded
    ? runsAfterDelivery
    : match.firstInningsScore ?? null;
  const target = innings === 1 && inningsEnded
    ? runsAfterDelivery + 1
    : match.target ?? null;
  const matchResult = matchEnded
    ? chaseResult(match, runsAfterDelivery, wicketsAfterDelivery)
    : { winner: null, result: null };
  const ball = await Ball.create({
    matchId,
    cycle,
    seq: match.nextSeq,
    innings,
    over,
    battingTeam: match.teams[(innings - 1) % match.teams.length],
    batsman: `Batter ${Math.min((match.wickets || 0) + 1, 11)}`,
    bowler: `Bowler ${((over - 1) % 5) + 1}`,
    batterRuns: outcome.batterRuns,
    extraRuns: extra ? 1 : 0,
    extraType,
    runs: outcome.batterRuns + (extra ? 1 : 0),
    wicket: outcome.wicket,
    legalBall,
    inningsEnded,
    matchEnded,
    firstInningsScore,
    target,
    winner: matchResult.winner,
    result: matchResult.result,
    lastResultCycle: match.lastResultCycle ?? null,
    lastWinner: match.lastWinner ?? null,
    lastResult: match.lastResult ?? null
  });
  if (inningsEnded && innings === 1) {
    const transition = await Match.updateOne(
      { matchId, cycle, innings, status: "live" },
      {
        $set: {
          innings: 2,
          inningsRuns: 0,
          firstInningsScore,
          target,
          legalBalls: 0,
          wickets: 0,
          winner: null,
          result: null
        }
      }
    );
    if (!transition.matchedCount) throw new Error(`Could not advance completed innings for match "${matchId}"`);
  } else if (matchEnded) {
    const transition = await Match.updateOne(
      { matchId, cycle, innings: 2, status: "live" },
      { $set: { status: "complete", winner: matchResult.winner, result: matchResult.result } }
    );
    if (!transition.matchedCount) throw new Error(`Could not complete match "${matchId}"`);
  }
  await scorePredictions(matchId, cycle, innings, over, legalCount, ball, inningsEnded);
  return ball.toObject();
}

const matchQueues = new Map();

function withMatchLock(matchId, operation) {
  const previous = matchQueues.get(matchId) || Promise.resolve();
  const current = previous.then(operation);
  const settled = current.then(() => undefined, () => undefined);
  matchQueues.set(matchId, settled);

  return current.finally(() => {
    if (matchQueues.get(matchId) === settled) matchQueues.delete(matchId);
  });
}

function createBall(matchId = "demo") {
  return withMatchLock(matchId, () => createBallNow(matchId));
}

function chaseResult(match, runs, wickets) {
  const [firstTeam = "India", chasingTeam = "Australia"] = match.teams || [];
  const firstInningsScore = match.firstInningsScore ?? match.target - 1;
  if (runs >= match.target) {
    const wicketsRemaining = MAX_WICKETS_PER_INNINGS - wickets;
    return {
      winner: chasingTeam,
      result: `${chasingTeam} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? "" : "s"}`
    };
  }
  if (runs === firstInningsScore) return { winner: null, result: "Match tied" };
  const runMargin = firstInningsScore - runs;
  return {
    winner: firstTeam,
    result: `${firstTeam} won by ${runMargin} run${runMargin === 1 ? "" : "s"}`
  };
}

async function scorePredictions(matchId, cycle, innings, over, legalCount, latestBall, inningsEnded = false) {
  if (!inningsEnded && (!latestBall.legalBall || legalCount % LEGAL_BALLS_PER_OVER !== LEGAL_BALLS_PER_OVER - 1)) return;
  const overBalls = await Ball.find({ matchId, cycle, innings, over }).select("runs").lean();
  const overRuns = overBalls.reduce((sum, ball) => sum + ball.runs, 0);
  const actualBucket = overRuns <= 5 ? "0-5" : overRuns <= 10 ? "6-10" : "11+";
  const bucketOrder = ["0-5", "6-10", "11+"];
  const predictions = await Prediction.find({ matchId, cycle, innings, over, scored: false });
  for (const prediction of predictions) {
    const distance = Math.abs(bucketOrder.indexOf(prediction.bucket) - bucketOrder.indexOf(actualBucket));
    prediction.points = distance === 0 ? 10 : distance === 1 ? 3 : 0;
    prediction.scored = true;
    await prediction.save();
  }
}

async function reconcileMatchState(matchId) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) return null;
  if (match.status !== "live") {
    return {
      status: match.status,
      cycle: match.cycle || 1,
      innings: match.innings,
      winner: match.winner,
      result: match.result
    };
  }

  const cycle = match.cycle || 1;
  if (match.innings > 2) return repairInvalidInnings(match, cycle);

  const balls = await Ball.find({ matchId, cycle, innings: match.innings })
    .select("runs wicket legalBall")
    .lean();
  const inningsRuns = balls.reduce((sum, ball) => sum + ball.runs, 0);
  const wickets = balls.filter((ball) => ball.wicket).length;
  const legalBalls = balls.filter((ball) => ball.legalBall !== false).length;
  const oversPerInnings = match.oversPerInnings || DEFAULT_OVERS_PER_INNINGS;
  let firstInningsScore = match.firstInningsScore ?? null;
  let target = match.target ?? null;
  if (match.innings === 2 && (target == null || firstInningsScore == null)) {
    const firstInningsBalls = await Ball.find({ matchId, cycle, innings: 1 })
      .select("runs")
      .lean();
    firstInningsScore = firstInningsBalls.reduce((sum, ball) => sum + ball.runs, 0);
    target = target ?? firstInningsScore + 1;
  }
  const chasedTarget = match.innings === 2 && target != null && inningsRuns >= target;
  const inningsEnded = chasedTarget ||
    wickets >= MAX_WICKETS_PER_INNINGS ||
    legalBalls >= oversPerInnings * LEGAL_BALLS_PER_OVER;
  const matchEnded = inningsEnded && match.innings === 2;
  const matchResult = matchEnded
    ? chaseResult({ ...match, firstInningsScore, target }, inningsRuns, wickets)
    : { winner: null, result: null };
  let update;
  if (inningsEnded && match.innings === 1) {
    firstInningsScore = inningsRuns;
    target = inningsRuns + 1;
    update = {
      $set: {
        cycle,
        innings: 2,
        inningsRuns: 0,
        firstInningsScore,
        target,
        legalBalls: 0,
        wickets: 0,
        format: match.format || "T20",
        oversPerInnings,
        winner: null,
        result: null
      }
    };
  } else if (matchEnded) {
    update = {
      $set: {
        cycle,
        inningsRuns,
        firstInningsScore,
        target,
        legalBalls,
        wickets,
        status: "complete",
        format: match.format || "T20",
        oversPerInnings,
        winner: matchResult.winner,
        result: matchResult.result
      }
    };
  } else {
    update = {
      $set: {
        cycle,
        inningsRuns,
        firstInningsScore,
        target,
        legalBalls,
        wickets,
        format: match.format || "T20",
        oversPerInnings
      }
    };
  }
  const updateResult = await Match.updateOne(
    { matchId, cycle, innings: match.innings, status: "live" },
    update
  );
  if (!updateResult.matchedCount) throw new Error(`Could not reconcile live match "${matchId}"`);

  return {
    status: matchEnded ? "complete" : "live",
    cycle,
    innings: inningsEnded && match.innings === 1 ? 2 : match.innings,
    inningsRuns: inningsEnded && match.innings === 1 ? 0 : inningsRuns,
    firstInningsScore,
    target,
    legalBalls: inningsEnded && match.innings === 1 ? 0 : legalBalls,
    wickets: inningsEnded && match.innings === 1 ? 0 : wickets,
    inningsAdvanced: inningsEnded,
    matchEnded,
    winner: matchResult.winner,
    result: matchResult.result
  };
}

async function startNextCycle(matchId, cycle) {
  const completed = await Match.findOne({ matchId, cycle, status: "complete" }).lean();
  if (!completed) return false;
  const update = await Match.updateOne(
    { matchId, cycle, status: "complete" },
    {
      $set: {
        cycle: cycle + 1,
        innings: 1,
        inningsRuns: 0,
        firstInningsScore: null,
        target: null,
        legalBalls: 0,
        wickets: 0,
        status: "live",
        lastResultCycle: cycle,
        lastWinner: completed.winner,
        lastResult: completed.result,
        winner: null,
        result: null
      }
    }
  );
  return update.matchedCount === 1;
}

async function repairInvalidInnings(match, cycle) {
  const { matchId, innings } = match;
  await Ball.updateMany(
    { matchId, cycle, innings: { $gt: 2 } },
    { $set: { cycle: 0 } }
  );
  await Prediction.updateMany(
    { matchId, cycle, innings: { $gt: 2 } },
    { $set: { cycle: 0 } }
  );
  const nextCycle = cycle + 1;
  const result = await Match.updateOne(
    { matchId, cycle, innings, status: "live" },
    {
      $set: {
        cycle: nextCycle,
        innings: 1,
        inningsRuns: 0,
        firstInningsScore: null,
        target: null,
        legalBalls: 0,
        wickets: 0,
        winner: null,
        result: null,
        format: match.format || "T20",
        oversPerInnings: match.oversPerInnings || DEFAULT_OVERS_PER_INNINGS
      }
    }
  );
  if (!result.matchedCount) throw new Error(`Could not repair invalid innings for match "${matchId}"`);
  return {
    status: "live",
    cycle: nextCycle,
    innings: 1,
    legalBalls: 0,
    wickets: 0,
    inningsAdvanced: true,
    matchEnded: true,
    repairedInnings: innings
  };
}

async function migrateLegacyDemoCycle(matchId = "demo") {
  const legacyMatch = await Match.collection.findOne({ matchId, cycle: { $exists: false } });
  if (legacyMatch) {
    await Ball.updateMany({ matchId, cycle: { $exists: false } }, { $set: { cycle: 0 } });
    await Prediction.updateMany({ matchId, cycle: { $exists: false } }, { $set: { cycle: 0 } });
    const latestBall = await Ball.findOne({ matchId }).sort({ seq: -1 }).select("seq").lean();
    const nextSeq = Math.max(legacyMatch.nextSeq || 1, (latestBall?.seq || 0) + 1);
    const result = await Match.updateOne(
      { matchId, cycle: { $exists: false } },
      {
        $set: {
          cycle: 1,
          innings: 1,
          inningsRuns: 0,
          firstInningsScore: null,
          target: null,
          legalBalls: 0,
          wickets: 0,
          winner: null,
          result: null,
          lastResultCycle: null,
          lastWinner: null,
          lastResult: null,
          format: "T20",
          oversPerInnings: DEFAULT_OVERS_PER_INNINGS,
          nextSeq
        }
      }
    );
    if (!result.matchedCount) throw new Error(`Could not migrate legacy match "${matchId}"`);
    return { migrated: true, cycle: 1, nextSeq };
  }

  const match = await Match.findOne({ matchId })
    .select("matchId cycle innings status format oversPerInnings")
    .lean();
  if (!match) return null;
  const cycle = match.cycle || 1;
  await Ball.updateMany({ matchId, cycle: { $exists: false } }, { $set: { cycle } });
  await Prediction.updateMany({ matchId, cycle: { $exists: false } }, { $set: { cycle } });
  if (match.status === "live" && match.innings > 2) {
    return {
      ...(await repairInvalidInnings(match, cycle)),
      migrated: false,
      repaired: true
    };
  }
  return { migrated: false, cycle };
}

async function migratePredictionCycleIndex() {
  const cycleIndex = { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 };
  await Prediction.collection.createIndex(cycleIndex, { unique: true });
  const indexes = await Prediction.collection.indexes();
  const legacyIndex = indexes.find(({ key, unique }) => (
    unique &&
    key.matchId === 1 &&
    key.userId === 1 &&
    key.innings === 1 &&
    key.over === 1 &&
    !Object.prototype.hasOwnProperty.call(key, "cycle")
  ));
  if (legacyIndex) await Prediction.collection.dropIndex(legacyIndex.name);
}

async function getScorecard(matchId) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) return null;
  const cycle = match.cycle || 1;
  const balls = await Ball.find({ matchId, cycle }).sort({ seq: 1 }).lean();
  const innings = {};
  for (const ball of balls) {
    const score = (innings[ball.innings] ||= {
      innings: ball.innings,
      battingTeam: ball.battingTeam,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      runRate: 0
    });
    score.runs += ball.runs;
    if (ball.wicket) score.wickets += 1;
    if (ball.legalBall) score.legalBalls += 1;
  }
  if (!innings[match.innings]) {
    innings[match.innings] = {
      innings: match.innings,
      battingTeam: match.teams?.length
        ? match.teams[(match.innings - 1) % match.teams.length]
        : null,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      runRate: 0
    };
  }
  for (const score of Object.values(innings)) {
    score.overs = `${Math.floor(score.legalBalls / LEGAL_BALLS_PER_OVER)}.${score.legalBalls % LEGAL_BALLS_PER_OVER}`;
    score.runRate = score.legalBalls
      ? Number((score.runs / (score.legalBalls / LEGAL_BALLS_PER_OVER)).toFixed(2))
      : 0;
  }
  return {
    ...match,
    cycle,
    inningsScores: Object.values(innings),
    latestBall: balls[balls.length - 1] || null
  };
}

function startSimulator({ createBall: makeBall, onBall }) {
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const ball = await makeBall("demo");
      await onBall(ball);
    } catch (error) {
      console.error("Demo ball generation failed:", error.message);
    } finally {
      busy = false;
    }
  }, 3000);
}

module.exports = {
  createBall,
  createBallNow,
  getScorecard,
  migrateLegacyDemoCycle,
  migratePredictionCycleIndex,
  reconcileMatchState,
  scorePredictions,
  startSimulator,
  withMatchLock
};
