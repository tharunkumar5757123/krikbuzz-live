const express = require("express");
const Ball = require("../models/ball");
const { getScorecard } = require("../services/match");

const router = express.Router();

router.post("/:id/ask", async (req, res, next) => {
  try {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!question) return res.status(400).json({ error: "question is required" });
    const balls = await Ball.find({ matchId: req.params.id }).lean();
    if (balls.length === 0) return res.json({ answer: "I don't have match data to answer that yet." });

    const topScorer = balls.reduce((scores, ball) => {
      scores[ball.batsman] = (scores[ball.batsman] || 0) + ball.batterRuns;
      return scores;
    }, {});
    const highest = Object.entries(topScorer).sort((a, b) => b[1] - a[1])[0];
    const lowerQuestion = question.toLowerCase();
    if (/(top scorer|most runs|highest scorer)/.test(lowerQuestion)) {
      return res.json({ answer: `${highest[0]} is the top scorer with ${highest[1]} runs in the stored ball data.` });
    }
    if (/\b(score|runs|wickets|overs|run rate)\b/.test(lowerQuestion)) {
      const scorecard = await getScorecard(req.params.id);
      const current = scorecard.inningsScores.at(-1);
      return res.json({
        answer: `The current innings score is ${current.runs}/${current.wickets} in ${current.overs} overs (run rate ${current.runRate}).`
      });
    }
    return res.json({ answer: "I can't answer that from the match data currently stored." });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
