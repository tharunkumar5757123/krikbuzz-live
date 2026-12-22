const express = require("express");
const authRoutes = require("./auth");
const matchRoutes = require("./matches");
const predictionRoutes = require("./predictions");
const leaderboardRoutes = require("./leaderboard");
const chatRoutes = require("./chat");
const askRoutes = require("./ask");
const adminRoutes = require("./admin");

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/matches", matchRoutes);
router.use("/matches", predictionRoutes);
router.use("/matches", leaderboardRoutes);
router.use("/matches", chatRoutes);
router.use("/matches", askRoutes);
router.use("/matches", adminRoutes);

router.use((error, _req, res, _next) => {
  console.error("API request failed:", error.message);
  if (error.statusCode === 503) return res.status(503).json({ error: error.message });
  if (error.name === "ValidationError") return res.status(400).json({ error: error.message });
  if (
    error.name === "MongooseServerSelectionError" ||
    error.name === "MongoNotConnectedError" ||
    error.name === "MongooseError"
  ) {
    return res.status(503).json({ error: "Database is unavailable" });
  }
  return res.status(500).json({ error: "Internal server error" });
});

module.exports = router;
