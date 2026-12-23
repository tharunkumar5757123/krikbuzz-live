const express = require("express");
const Match = require("../models/match");
const Ball = require("../models/ball");
const Prediction = require("../models/prediction");
const { authenticate, requireFan } = require("../middleware/auth");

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
    const match = await Match.findOne({ matchId: req.params.id }).select("innings legalBalls").lean();
    if (!match) return res.status(404).json({ error: "Match not found" });
    const currentOver = Math.floor(match.legalBalls / 6) + 1;
    const currentOverStarted = await Ball.exists({
      matchId: req.params.id,
      innings: match.innings,
      over: currentOver
    });
    const nextOver = currentOver + (currentOverStarted ? 1 : 0);
    if (innings !== match.innings || over !== nextOver) {
      return res.status(409).json({ error: "Predictions are only accepted for the next unstarted over" });
    }
    if (await Ball.exists({ matchId: req.params.id, innings, over })) {
      return res.status(409).json({ error: "Predictions are locked once the over starts" });
    }
    const prediction = await Prediction.create({
      matchId: req.params.id,
      userId: req.user.id,
      innings,
      over,
      bucket
    });
    return res.status(201).json({ prediction });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "You already predicted for this over" });
    return next(error);
  }
});

module.exports = router;
