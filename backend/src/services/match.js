const Match = require("../models/match");
const Ball = require("../models/ball");
const Prediction = require("../models/prediction");

const legalBallOutcomes = [
  { batterRuns: 0, wicket: false },
  { batterRuns: 1, wicket: false },
  { batterRuns: 2, wicket: false },
  { batterRuns: 3, wicket: false },
  { batterRuns: 4, wicket: false },
  { batterRuns: 6, wicket: false },
  { batterRuns: 0, wicket: true }
];

async function createBallNow(matchId = "demo") {
  const outcome = legalBallOutcomes[Math.floor(Math.random() * legalBallOutcomes.length)];
  const extra = Math.random() < 0.07;
  const legalBall = !extra;
  const match = await Match.findOneAndUpdate(
    { matchId, status: "live" },
    { $inc: { nextSeq: 1, legalBalls: legalBall ? 1 : 0 } },
    { returnDocument: "before" }
  );
  if (!match) throw new Error(`Live match "${matchId}" does not exist`);

  const innings = match.innings;
  const legalCount = match.legalBalls;
  const over = Math.floor(legalCount / 6) + 1;
  const ball = await Ball.create({
    matchId,
    seq: match.nextSeq,
    innings,
    over,
    battingTeam: match.teams[(innings - 1) % match.teams.length],
    batsman: "Batter " + ((legalCount % 11) + 1),
    bowler: "Bowler " + ((over % 5) + 1),
    batterRuns: outcome.batterRuns,
    extraRuns: extra ? 1 : 0,
    extraType: extra ? (Math.random() < 0.5 ? "wide" : "no-ball") : null,
    runs: outcome.batterRuns + (extra ? 1 : 0),
    wicket: outcome.wicket,
    legalBall
  });
  await scorePredictions(matchId, innings, over, legalCount, ball);
  return ball.toObject();
}

let ballGeneration = Promise.resolve();

function createBall(matchId = "demo") {
  const generation = ballGeneration.then(() => createBallNow(matchId));
  ballGeneration = generation.catch(() => {});
  return generation;
}

async function scorePredictions(matchId, innings, over, legalCount, latestBall) {
  if (!latestBall.legalBall || legalCount % 6 !== 5) return;
  const overBalls = await Ball.find({ matchId, innings, over }).select("runs").lean();
  const overRuns = overBalls.reduce((sum, ball) => sum + ball.runs, 0);
  const actualBucket = overRuns <= 5 ? "0-5" : overRuns <= 10 ? "6-10" : "11+";
  const bucketOrder = ["0-5", "6-10", "11+"];
  const predictions = await Prediction.find({ matchId, innings, over, scored: false });
  for (const prediction of predictions) {
    const distance = Math.abs(bucketOrder.indexOf(prediction.bucket) - bucketOrder.indexOf(actualBucket));
    prediction.points = distance === 0 ? 10 : distance === 1 ? 3 : 0;
    prediction.scored = true;
    await prediction.save();
  }
}

async function getScorecard(matchId) {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) return null;
  const balls = await Ball.find({ matchId }).sort({ seq: 1 }).lean();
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
  for (const score of Object.values(innings)) {
    score.overs = `${Math.floor(score.legalBalls / 6)}.${score.legalBalls % 6}`;
    score.runRate = score.legalBalls ? Number((score.runs / (score.legalBalls / 6)).toFixed(2)) : 0;
  }
  return { ...match, inningsScores: Object.values(innings), latestBall: balls[balls.length - 1] || null };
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

module.exports = { createBall, getScorecard, startSimulator };
