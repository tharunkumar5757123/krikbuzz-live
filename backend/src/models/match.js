const mongoose = require("mongoose");

const matchSchema = new mongoose.Schema({
  matchId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  teams: { type: [String], default: [] },
  status: { type: String, enum: ["live", "complete"], default: "live" },
  format: { type: String, default: "T20" },
  oversPerInnings: { type: Number, default: 20, min: 1 },
  cycle: { type: Number, default: 1, min: 1 },
  innings: { type: Number, default: 1 },
  nextSeq: { type: Number, default: 1 },
  inningsRuns: { type: Number, default: 0, min: 0 },
  firstInningsScore: { type: Number, default: null, min: 0 },
  target: { type: Number, default: null, min: 1 },
  legalBalls: { type: Number, default: 0 },
  wickets: { type: Number, default: 0, min: 0, max: 10 },
  winner: { type: String, default: null },
  result: { type: String, default: null },
  lastResultCycle: { type: Number, default: null },
  lastWinner: { type: String, default: null },
  lastResult: { type: String, default: null }
});

module.exports = mongoose.model("Match", matchSchema);
