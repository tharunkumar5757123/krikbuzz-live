const mongoose = require("mongoose");

const matchSchema = new mongoose.Schema({
  matchId: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  teams: { type: [String], default: [] },
  status: { type: String, enum: ["live", "complete"], default: "live" },
  innings: { type: Number, default: 1 },
  nextSeq: { type: Number, default: 1 },
  legalBalls: { type: Number, default: 0 }
});

module.exports = mongoose.model("Match", matchSchema);
