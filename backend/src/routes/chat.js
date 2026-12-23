const express = require("express");
const { rateLimit } = require("express-rate-limit");
const ChatMessage = require("../models/chat-message");
const { authenticate, requireFan } = require("../middleware/auth");
const { moderateChat } = require("../services/ai");

const router = express.Router();
const chatRateLimit = rateLimit({
  windowMs: 10_000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => req.user.id,
  message: { error: "Chat rate limit exceeded; wait before sending another message" }
});

router.post("/:id/chat", authenticate, requireFan, chatRateLimit, async (req, res, next) => {
  try {
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text || text.length > 500) return res.status(400).json({ error: "text must contain 1 to 500 characters" });
    if (!(await moderateChat(text))) return res.status(422).json({ error: "Message blocked by chat moderation" });
    const chat = await ChatMessage.create({
      matchId: req.params.id,
      userId: req.user.id,
      name: req.user.name,
      text
    });
    req.app.get("publish")?.(req.params.id, { type: "chat", chat: chat.toObject() });
    return res.status(201).json({ chat });
  } catch (error) {
    if (error.code === "AI_MODERATION_UNAVAILABLE") {
      return res.status(503).json({ error: error.message });
    }
    return next(error);
  }
});

router.get("/:id/chat", async (req, res, next) => {
  try {
    const messages = await ChatMessage.find({ matchId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.json({ messages: messages.reverse() });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
