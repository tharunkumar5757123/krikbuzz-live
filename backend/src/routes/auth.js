const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/user");

const router = express.Router();

router.post("/signup", async (req, res, next) => {
  try {
    const { email, password, name } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || typeof name !== "string") {
      return res.status(400).json({ error: "name, email, and password are required" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || name.trim().length < 1) {
      return res.status(400).json({ error: "Enter a valid email, a name, and a password of at least 8 characters" });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name: name.trim(), email, passwordHash, role: "fan" });
    return res.status(201).json(createAuthResponse(user));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: "Email is already registered" });
    return next(error);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "email and password are required" });
    }
    const user = await User.findOne({ email: email.toLowerCase() }).select("+passwordHash");
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    return res.json(createAuthResponse(user));
  } catch (error) {
    return next(error);
  }
});

function createAuthResponse(user) {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET must be set before auth endpoints are used");
  const token = jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "7d" });
  return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}

module.exports = router;
