import jwt from "jsonwebtoken";
import "dotenv/config";
import pool from "../config/db.js";

const auth = async (req, res, next) => {
  const SECRET = process.env.JWT_SECRET;
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({ error: "missing_token" });
    }
    const token = header.slice(7).trim();
    const payload = jwt.verify(token, SECRET);

    const { rows } = await pool.query(
      "SELECT id, role, token FROM users WHERE id = $1",
      [payload.id],
    );
    if (rows.length === 0 || rows[0].token !== token) {
      return res.status(401).json({ error: "invalid_token" });
    }
    req.user = {
      id: rows[0].id,
      role: rows[0].role,
      token,
    };
    next();
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "token_expired" });
    }
    return res.status(401).json({ error: "invalid_token" });
  }
};

export default auth;