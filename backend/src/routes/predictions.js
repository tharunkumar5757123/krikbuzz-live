const express = require("express");
const Match = require("../models/match");
const Ball = require("../models/ball");
const Prediction = require("../models/prediction");
const { authenticate, requireFan } = require("../middleware/auth");
const { withMatchLock } = require("../services/match");

const router = express.Router();

router.post("/:id/predictions", authenticate, requireFan, async (req, res, next) => {
  try {
    const { innings, over, bucket } = req.body || {};
    if (
      !Number.isInteger(innings) ||
      innings < 1 ||
      !Number.isInteger(over) ||
      over < 1 ||
      !["0-5", "6-10", "11+"].includes(bucket)
    ) {
      return res.status(400).json({ error: "innings, over, and a valid bucket are required" });
    }
    const result = await withMatchLock(req.params.id, async () => {
      const match = await Match.findOne({ matchId: req.params.id })
        .select("cycle innings legalBalls oversPerInnings status")
        .lean();
      if (!match) return { status: 404, body: { error: "Match not found" } };
      const matchComplete = match.status === "complete";
      if (match.status !== "live" && !matchComplete) {
        return { status: 409, body: { error: "Predictions are closed because the match is complete" } };
      }
      const cycle = (match.cycle || 1) + (matchComplete ? 1 : 0);
      const targetInnings = matchComplete ? 1 : match.innings;
      const legalBalls = matchComplete ? 0 : match.legalBalls;
      const currentOver = Math.floor(legalBalls / 6) + 1;
      const currentOverStarted = await Ball.exists({
        matchId: req.params.id,
        cycle,
        innings: targetInnings,
        over: currentOver
      });
      const nextOver = currentOver + (currentOverStarted ? 1 : 0);
      if (nextOver > (match.oversPerInnings || 20)) {
        return { status: 409, body: { error: "There are no unstarted overs left in this innings" } };
      }
      if (innings !== targetInnings || over !== nextOver) {
        return {
          status: 409,
          body: { error: "Predictions are only accepted for the next unstarted over" }
        };
      }
      if (await Ball.exists({ matchId: req.params.id, cycle, innings: targetInnings, over })) {
        return { status: 409, body: { error: "Predictions are locked once the over starts" } };
      }
      const prediction = await Prediction.create({
        matchId: req.params.id,
        cycle,
        userId: req.user.id,
        innings: targetInnings,
        over,
        bucket
      });
      return { status: 201, body: { prediction } };
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "You already predicted for this over" });
    return next(error);
  }
});

module.exports = router;
