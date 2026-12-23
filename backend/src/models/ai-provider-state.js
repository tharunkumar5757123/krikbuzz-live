const mongoose = require("mongoose");

const aiProviderStateSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ["groq", "gemini"], required: true, unique: true },
    cooldownUntil: { type: Date, default: null },
    disabledUntil: { type: Date, default: null },
    failureCount: { type: Number, default: 0 },
    rateLimitCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

module.exports = mongoose.model("AIProviderState", aiProviderStateSchema);
