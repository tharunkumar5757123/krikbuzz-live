const jwt = require("jsonwebtoken");
const User = require("../models/user");

async function authenticate(req, res, next) {
  const token = req.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: "Authentication required" });

  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(claims.sub).select("name email role");
    if (!user) return res.status(401).json({ error: "Invalid authentication token" });
    req.user = user;
    return next();
  } catch (_error) {
    return res.status(401).json({ error: "Invalid or expired authentication token" });
  }
}

function requireFan(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Authentication required" });
  if (req.user.role !== "admin") return res.status(403).json({ error: "Admin role required" });
  return next();
}

module.exports = { authenticate, requireFan, requireAdmin };
