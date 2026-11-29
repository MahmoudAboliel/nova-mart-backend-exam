import "dotenv/config";
import fs from "fs";
import path from "path";
import { Client } from "pg";

async function ensureDatabase() {
  const admin = new Client({
    host: process.env.PG_HOST || "localhost",
    port: process.env.PG_PORT || 5432,
    user: process.env.PG_USER || "postgres",
    password: process.env.PG_PASSWORD || "0938293299mah",
    database: "postgres",
  });

  try {
    await admin.connect();
    const res = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [process.env.PG_NAME],
    );
    if (res.rowCount === 0) {
      console.log(`⏳ إنشاء قاعدة البيانات "${process.env.PG_NAME}" ...`);
      await admin.query(`CREATE DATABASE "${process.env.PG_NAME}"`);
      console.log("✅ تم إنشاء قاعدة البيانات");
    }
  } catch (err) {
    console.log("failed to create database", err);
    process.exit(1);
  } finally {
    await admin.end();
  }
}

async function migrate() {
  await ensureDatabase();
  const client = new Client({
    host: process.env.PG_HOST,
    port: process.env.PG_PORT,
    user: process.env.PG_USER,
    password: process.env.PG_PASSWORD,
    database: process.env.PG_NAME,
  });

  try {
    await client.connect();
    console.log("db connected");
    const schemaPath = path.join(process.cwd(), "db", "schema.sql");
    const sql = fs.readFileSync(schemaPath, "utf-8");
    console.log("start schema");
    await client.query(sql);
    console.log("create tables successfully");
  } catch (err) {
    console.log("failed to create tables", err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

await migrate();
