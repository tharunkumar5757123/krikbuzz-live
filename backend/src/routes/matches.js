const express = require("express");
const Match = require("../models/match");
const Ball = require("../models/ball");
const { getScorecard } = require("../services/match");

const router = express.Router();

router.get("/", async (_req, res, next) => {
  try {
    const matches = await Match.find().lean();
    const results = await Promise.all(matches.map((match) => getScorecard(match.matchId)));
    return res.json(results.filter(Boolean));
  } catch (error) {
    return next(error);
  }
});

router.get("/:id/balls", async (req, res, next) => {
  try {
    const since = Number(req.query.since || 0);
    if (!Number.isSafeInteger(since) || since < 0) {
      return res.status(400).json({ error: "since must be a non-negative integer" });
    }
    const balls = await Ball.find({ matchId: req.params.id, seq: { $gt: since } })
      .sort({ seq: 1 })
      .lean();
    return res.json({ balls });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
