const express = require("express");
const Prediction = require("../models/prediction");

const router = express.Router();

router.get("/:id/leaderboard", async (req, res, next) => {
  try {
    const leaderboard = await Prediction.aggregate([
      { $match: { matchId: req.params.id } },
      { $group: { _id: "$userId", points: { $sum: "$points" }, predictions: { $sum: 1 } } },
      { $sort: { points: -1, predictions: -1 } },
      { $limit: 100 },
      { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "user" } },
      { $unwind: "$user" },
      { $project: { _id: 0, name: "$user.name", points: 1, predictions: 1 } }
    ]);
    return res.json({ leaderboard });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
