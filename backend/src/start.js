require("dotenv").config();

const http = require("node:http");
const mongoose = require("mongoose");
const { createApp } = require("./app");
const Match = require("./models/match");
const { attachWebSocketHub } = require("./realtime/websocket");
const {
  createBall,
  migrateLegacyDemoCycle,
  migratePredictionCycleIndex,
  reconcileMatchState,
  startSimulator
} = require("./services/match");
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
          cycle: 1,
          innings: 1,
          inningsRuns: 0,
          nextSeq: 1
        },
        $set: { format: "T20", oversPerInnings: 20 }
      },
      { upsert: true }
    );
    const migration = await migrateLegacyDemoCycle("demo");
    if (migration?.migrated) {
      console.warn(`Migrated legacy demo history; starting cycle 1 at sequence ${migration.nextSeq}`);
    }
    if (migration?.repaired) {
      console.warn(
        `Repaired invalid demo innings ${migration.repairedInnings}; starting cycle ${migration.cycle}`
      );
    }
    await migratePredictionCycleIndex();
    const recovered = await reconcileMatchState("demo");
    if (recovered.inningsAdvanced && recovered.matchEnded) {
      console.warn(`Demo cycle ${recovered.cycle - 1} was complete; starting cycle ${recovered.cycle}`);
    } else if (recovered.inningsAdvanced) {
      console.warn(`Demo innings ${recovered.innings - 1} was complete; starting innings ${recovered.innings}`);
    }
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
