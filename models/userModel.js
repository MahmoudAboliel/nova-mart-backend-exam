import pool from "../config/db.js";

const User = {
  async findByEmail(email) {
    const result = await pool.query(
      `SELECT id, name, email, password_hash, role
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [email],
    );
    return result.rows[0] ?? null;
  },

  async updateToken(id, token) {
    const result = await pool.query(
      `UPDATE users
       SET token = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, name, email, role`,
      [token, id],
    );
    return result.rows[0] ?? null;
  },
};

export default User;
