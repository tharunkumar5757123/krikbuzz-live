require("dotenv").config();

const http = require("node:http");
const mongoose = require("mongoose");
const { createApp } = require("./app");
const Match = require("./models/match");
const { attachWebSocketHub } = require("./realtime/websocket");
const { createBall } = require("./services/match");
const { createBallPublisher } = require("./services/live");

async function startServer() {
  const app = createApp();
  const server = http.createServer(app);
  const publish = attachWebSocketHub(server);
  const onBall = createBallPublisher(publish);
  app.set("publish", publish);
  app.set("onBall", onBall);

  const port = Number(process.env.PORT || 5000);
  await new Promise((resolve) => server.listen(port, resolve));
  console.log(`Krikbuzz backend listening on port ${port}`);

  try {
    await mongoose.connect(process.env.MONGODB_URI || "");
    console.log("Connected to MongoDB");
    await Match.updateOne(
      { matchId: "demo" },
      {
        $setOnInsert: {
          matchId: "demo",
          name: "Krikbuzz Live Demo",
          teams: ["India", "Australia"],
          status: "live",
          innings: 1,
          nextSeq: 1
        }
      },
      { upsert: true }
    );
    const { startSimulator } = require("./services/match");
    startSimulator({ createBall, onBall });
  } catch (error) {
    console.error("MongoDB connection failed; match APIs are unavailable:", error.message);
  }

  process.on("SIGINT", async () => {
    await mongoose.disconnect();
    server.close(() => process.exit(0));
  });
}

module.exports = { startServer };
