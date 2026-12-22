const mongoose = require("mongoose");

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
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
    commentary: { type: String, default: "" }
  },
  { timestamps: true }
);
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, innings: 1, over: 1 });

module.exports = mongoose.model("Ball", ballSchema);
