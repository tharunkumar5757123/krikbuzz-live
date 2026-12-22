const express = require("express");
const { authenticate, requireAdmin } = require("../middleware/auth");
const { createBall } = require("../services/match");

const router = express.Router();

router.post("/:id/simulate", authenticate, requireAdmin, async (req, res, next) => {
  try {
    const ball = await createBall(req.params.id);
    req.app.get("onBall")?.(ball);
    return res.status(201).json({ ball });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
