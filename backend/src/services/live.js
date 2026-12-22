const Ball = require("../models/ball");
const { generateCommentary } = require("./ai");

function createBallPublisher(publish) {
  return function onBall(ball) {
    publish(ball.matchId, { type: "ball", ...ball });
    void generateCommentary(ball)
      .then(async (commentary) => {
        const updated = await Ball.findOneAndUpdate(
          { matchId: ball.matchId, seq: ball.seq },
          { $set: { commentary } },
          { returnDocument: "after" }
        ).lean();
        if (updated) publish(ball.matchId, { type: "commentary", seq: ball.seq, commentary });
      })
      .catch((error) => console.error("Commentary generation failed:", error.message));
  };
}

module.exports = { createBallPublisher };
