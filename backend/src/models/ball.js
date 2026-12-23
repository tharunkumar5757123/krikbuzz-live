const mongoose = require("mongoose");

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, default: 1, min: 0 },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    batsman: { type: String, required: true },
    bowler: { type: String, required: true },
    runs: { type: Number, required: true },
    batterRuns: { type: Number, required: true },
    extraRuns: { type: Number, default: 0 },
    extraType: { type: String, default: null },
    wicket: { type: Boolean, default: false },
    legalBall: { type: Boolean, default: true },
    inningsEnded: { type: Boolean, default: false },
    matchEnded: { type: Boolean, default: false },
    firstInningsScore: { type: Number, default: null },
    target: { type: Number, default: null },
    winner: { type: String, default: null },
    result: { type: String, default: null },
    lastResultCycle: { type: Number, default: null },
    lastWinner: { type: String, default: null },
    lastResult: { type: String, default: null },
    commentary: { type: String, default: "" }
  },
  { timestamps: true }
);
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, innings: 1, over: 1 });
ballSchema.index({ matchId: 1, cycle: 1, seq: 1 });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

module.exports = mongoose.model("Ball", ballSchema);
