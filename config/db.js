import pg from "pg";
import "dotenv/config";

const { Pool, types } = pg;

// correct numeric type
types.setTypeParser(1700, (val) => (val === null ? null : parseFloat(val)));
// correct bigint type
types.setTypeParser(20, (val) => (val === null ? null : parseFloat(val)));

const pool = new Pool({
  host: process.env.PG_HOST,
  port: process.env.PG_PORT,
  user: process.env.PG_USER,
  password: process.env.PG_PASSWORD,
  database: process.env.PG_NAME,
});

pool.connect((err, client, release) => {
  if (err) {
    return console.error("failed to connect DB:", err.stack);
  }
  console.log("Connect DB successfully");
  release();
});

export default pool;
