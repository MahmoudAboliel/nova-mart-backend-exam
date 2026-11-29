import "dotenv/config";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import pool from "../config/db.js";

const baseUrl = (
  process.env.TEST_BASE_URL || `http://localhost:${process.env.PORT || 4000}`
).replace(/\/+$/, "");
const email = process.env.ORDER_TEST_EMAIL || "customer1@nova-mart.test";
const password =
  process.env.ORDER_TEST_PASSWORD || process.env.SEED_PASSWORD || "demo123";
const storeId = Number(process.env.ORDER_TEST_STORE_ID);
const shippingId = Number(process.env.ORDER_TEST_SHIPPING_ID);
const variantId = Number(process.env.ORDER_TEST_VARIANT_ID);
const keyPrefix = `oversell-test-${Date.now()}`;
const reportPath = path.join(
  process.cwd(),
  "scripts",
  "order-concurrency-report.txt",
);
const report = [`اختبار التزامن ومنع بيع المخزون الزائد`, `التاريخ: ${new Date().toISOString()}`, ""];

const log = (message = "") => {
  console.log(message);
  report.push(message);
};

const parseResponse = async (response) => ({
  status: response.status,
  body: await response.json(),
});

const sendOrder = async (token, key) =>
  parseResponse(
    await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify({
        store_id: storeId,
        shipping_id: shippingId,
        currency: "SAR",
        items: [{ variant_id: variantId, quantity: 1 }],
        paymentProvider: "concurrency-test",
      }),
    }),
  );

const run = async () => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Do not run this test in production.");
  }
  if (![storeId, shippingId, variantId].every(Number.isInteger)) {
    throw new Error(
      "Set ORDER_TEST_STORE_ID, ORDER_TEST_SHIPPING_ID, and ORDER_TEST_VARIANT_ID.",
    );
  }

  const before = await pool.query(
    "SELECT stock FROM product_variants WHERE id = $1",
    [variantId],
  );
  assert.equal(before.rowCount, 1, "The test variant must exist.");
  assert.equal(Number(before.rows[0].stock), 1, "Set the test variant stock to 1.");

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).then(parseResponse);
  assert.equal(login.status, 200, "Login must succeed before placing orders.");
  const token = login.body.data?.token;
  assert.ok(token, "Login response must include a token.");
  log(`نجح تسجيل الدخول للحساب ${email}.`);

  const keys = [`${keyPrefix}-a`, `${keyPrefix}-b`];
  const responses = await Promise.all(keys.map((key) => sendOrder(token, key)));
  log("نتائج الطلبين المتزامنين:");
  responses.forEach((response, index) => {
    log(`${keys[index]}: HTTP ${response.status}`);
    log(JSON.stringify(response.body, null, 2));
  });

  const acceptedIndex = responses.findIndex((response) =>
    [201, 202].includes(response.status),
  );
  assert.notEqual(acceptedIndex, -1, "At least one request should be accepted.");
  assert.equal(
    responses.filter((response) => [201, 202].includes(response.status)).length,
    1,
    "Only one request may purchase the final unit.",
  );

  const retry = await sendOrder(token, keys[acceptedIndex]);
  assert.equal(retry.status, 200, "Retrying a completed key should return the existing order.");
  log(`إعادة الطلب بالمفتاح نفسه: HTTP ${retry.status} (أُعيد الطلب الموجود).`);

  const after = await pool.query(
    `SELECT pv.stock,
            COALESCE(SUM(oi.quantity), 0)::int AS ordered_quantity
     FROM product_variants pv
     LEFT JOIN orders o ON o.idempotency_key = ANY($2::text[])
     LEFT JOIN order_items oi
       ON oi.order_id = o.id AND oi.variant_id = pv.id
     WHERE pv.id = $1
     GROUP BY pv.id`,
    [variantId, keys],
  );
  const stock = Number(after.rows[0].stock);
  const orderedQuantity = Number(after.rows[0].ordered_quantity);
  assert.ok(stock >= 0, "Stock must never become negative.");
  assert.ok(orderedQuantity <= 1, "The test keys must not order more than one unit.");

  log(`المخزون النهائي: ${stock}؛ الكمية المسجلة بمفاتيح الاختبار: ${orderedQuantity}.`);
  log("النتيجة: PASS - لم يحدث بيع زائد أو إنشاء طلب مكرر.");
};

try {
  await run();
} catch (error) {
  const failure = `النتيجة: FAIL - ${error.message}`;
  console.error(failure);
  report.push(failure);
  process.exitCode = 1;
} finally {
  try {
    fs.writeFileSync(reportPath, `${report.join("\n")}\n`, "utf8");
    console.log(`تم حفظ التقرير في: ${reportPath}`);
  } catch (error) {
    console.error(`تعذر حفظ التقرير: ${error.message}`);
    process.exitCode = 1;
  }
  await pool.end();
}
