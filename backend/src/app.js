const express = require("express");
const cors = require("cors");
const apiRoutes = require("./routes");

function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "32kb" }));
  app.get("/api/health", (_req, res) => res.status(200).json({ status: "ok" }));
  app.use("/api", apiRoutes);
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });
    console.error("Request failed:", error.message);
    return res.status(error.status === 413 ? 413 : 500).json({ error: "Request could not be processed" });
  });
  return app;
}

module.exports = { createApp };
