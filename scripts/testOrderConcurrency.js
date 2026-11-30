import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import pool from "../config/db.js";

const baseUrl = (
  process.env.TEST_BASE_URL || `http://localhost:${process.env.PORT || 4000}`
).replace(/\/+$/, "");
const email = process.env.ORDER_TEST_EMAIL || "customer1@nova-mart.test";
const password =
  process.env.ORDER_TEST_PASSWORD || process.env.SEED_PASSWORD || "demo123";
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const keys = [`oversell-${runId}-a`, `oversell-${runId}-b`];
const reportPath = path.join(
  process.cwd(),
  "scripts",
  "order-concurrency-report.txt",
);
const report = [
  "تقرير اختبار التزامن وإعادة الطلب",
  `التاريخ: ${new Date().toISOString()}`,
  `الخادم: ${baseUrl}`,
  `الحساب: ${email}`,
  "",
];
let productId;
let variantId;
let finalResult = "FAIL";

const log = (message = "") => {
  console.log(message);
  report.push(message);
};

const request = async (url, options) => {
  const response = await fetch(url, options);
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body };
};

const orderRequest = (token, fixture, key) =>
  request(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({
      store_id: Number(fixture.store_id),
      shipping_id: Number(fixture.shipping_id),
      currency: "SAR",
      items: [{ variant_id: Number(variantId), quantity: 1 }],
      paymentProvider: "concurrency-test",
    }),
  });

const getOrderFacts = async () => {
  const [orders, stock, idempotency] = await Promise.all([
    pool.query(
      `SELECT COUNT(DISTINCT o.id)::int AS order_count,
              COALESCE(SUM(oi.quantity), 0)::int AS ordered_quantity
       FROM orders o
       LEFT JOIN order_items oi
         ON oi.order_id = o.id AND oi.variant_id = $2
       WHERE o.idempotency_key = ANY($1::text[])`,
      [keys, variantId],
    ),
    pool.query("SELECT stock FROM product_variants WHERE id = $1", [variantId]),
    pool.query(
      "SELECT key, status FROM idempotency WHERE key = ANY($1::text[])",
      [keys],
    ),
  ]);
  return {
    orderCount: orders.rows[0].order_count,
    orderedQuantity: orders.rows[0].ordered_quantity,
    stock: Number(stock.rows[0]?.stock),
    idempotency: idempotency.rows,
  };
};

const setupFixture = async () => {
  const result = await pool.query(
    `SELECT s.id AS store_id, w.id AS warehouse_id
     FROM users u
     JOIN customers c ON c.user_id = u.id
     JOIN stores s ON s.id = ANY(c.customer_for)
     JOIN warehouses w ON w.store_id = s.id
     WHERE u.email = $1 AND u.role = 'customer'
     ORDER BY s.id, w.id
     LIMIT 1`,
    [email],
  );
  if (!result.rows[0]) {
    throw new Error(
      `لم أجد متجرًا ومستودعًا للعميل ${email}. شغّل npm run seed أو اضبط ORDER_TEST_EMAIL.`,
    );
  }
  const shipping = await pool.query(
    `SELECT id FROM shipping WHERE status = 'available' ORDER BY id LIMIT 1`,
  );
  if (!shipping.rows[0]) throw new Error("لا يوجد خيار شحن متاح.");

  const product = await pool.query(
    `INSERT INTO products (store_id, title, description)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [
      result.rows[0].store_id,
      `اختبار تزامن ${runId}`,
      "بيانات مؤقتة لاختبار منع بيع المخزون الزائد",
    ],
  );
  productId = product.rows[0].id;

  const variant = await pool.query(
    `INSERT INTO product_variants (title, product_id, warehouse_id, price, stock)
     VALUES ($1, $2, $3, 10, 1)
     RETURNING id`,
    [`متغير اختبار ${runId}`, productId, result.rows[0].warehouse_id],
  );
  variantId = variant.rows[0].id;

  return {
    store_id: result.rows[0].store_id,
    shipping_id: shipping.rows[0].id,
  };
};

const cleanup = async () => {
  if (!keys.length && !variantId && !productId) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "DELETE FROM orders WHERE idempotency_key = ANY($1::text[])",
      [keys],
    );
    await client.query(
      "DELETE FROM idempotency WHERE key = ANY($1::text[])",
      [keys],
    );
    if (variantId) {
      await client.query("DELETE FROM product_variants WHERE id = $1", [
        variantId,
      ]);
    }
    if (productId) {
      await client.query("DELETE FROM products WHERE id = $1", [productId]);
    }
    await client.query("COMMIT");
    log("تنظيف بيانات الاختبار المؤقتة: تم.");
  } catch (error) {
    await client.query("ROLLBACK");
    log(`تنظيف بيانات الاختبار المؤقتة: فشل - ${error.message}`);
    finalResult = "FAIL";
  } finally {
    client.release();
  }
};

const run = async () => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("يرفض الاختبار العمل على production.");
  }

  const fixture = await setupFixture();
  log(`جهزت منتجًا مؤقتًا بمخزون قطعة واحدة (variant ${variantId}).`);

  const login = await request(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (login.status !== 200 || !login.body?.data?.token) {
    throw new Error(
      `فشل تسجيل الدخول: HTTP ${login.status} ${JSON.stringify(login.body)}`,
    );
  }
  const token = login.body.data.token;
  log(`تسجيل الدخول: نجح (${email}).`);

  const responses = await Promise.all(
    keys.map((key) => orderRequest(token, fixture, key)),
  );
  log("");
  log("الحالة 1: طلبان متزامنان على آخر قطعة، بمفتاحين مختلفين");
  responses.forEach((response, index) => {
    log(`الطلب ${index + 1} - المفتاح ${keys[index]} - HTTP ${response.status}`);
    log(JSON.stringify(response.body, null, 2));
  });

  const factsAfterConcurrent = await getOrderFacts();
  log(
    `بعد التزامن: الطلبات المسجلة=${factsAfterConcurrent.orderCount}، ` +
      `الكمية المباعة=${factsAfterConcurrent.orderedQuantity}، ` +
      `المخزون المتبقي=${factsAfterConcurrent.stock}.`,
  );
  const noOversell =
    factsAfterConcurrent.stock >= 0 &&
    factsAfterConcurrent.orderCount <= 1 &&
    factsAfterConcurrent.orderedQuantity <= 1;
  log(
    `فحص منع البيع الزائد: ${noOversell ? "PASS" : "FAIL"} ` +
      "(لا يزيد الطلب المسجل عن قطعة واحدة).",
  );
  if (!noOversell) finalResult = "FAIL";

  const retryIndex = responses.findIndex((response) =>
    [201, 202].includes(response.status),
  );
  const selectedIndex = retryIndex === -1 ? 0 : retryIndex;
  const keyToRetry = keys[selectedIndex];
  const retry = await orderRequest(token, fixture, keyToRetry);
  const expectedRetryStatus =
    factsAfterConcurrent.idempotency.find((entry) => entry.key === keyToRetry)
      ?.status === "complete"
      ? 200
      : 409;
  log("");
  log(`الحالة 2: إعادة الطلب بالمفتاح نفسه (${keyToRetry})`);
  log(`المتوقع HTTP ${expectedRetryStatus}؛ الفعلي HTTP ${retry.status}.`);
  log(JSON.stringify(retry.body, null, 2));

  const factsAfterRetry = await getOrderFacts();
  const noDuplicate =
    retry.status === expectedRetryStatus &&
    factsAfterRetry.orderCount === factsAfterConcurrent.orderCount &&
    factsAfterRetry.orderedQuantity === factsAfterConcurrent.orderedQuantity &&
    factsAfterRetry.stock === factsAfterConcurrent.stock;
  log(
    `فحص عدم تكرار الطلب أو خصم المخزون: ${noDuplicate ? "PASS" : "FAIL"}.`,
  );
  if (!noDuplicate) finalResult = "FAIL";

  if (noOversell && noDuplicate) finalResult = "PASS";
  if (responses.some((response) => response.status >= 500)) {
    log("تنبيه: الخادم أعاد خطأ 5xx في إحدى المحاولات؛ راجع منطق الدفع/الخادم.");
  }
};

try {
  await run();
} catch (error) {
  log(`تعذر إكمال الاختبار: ${error.message}`);
  finalResult = "FAIL";
  process.exitCode = 1;
} finally {
  await cleanup();
  log("");
  log(`النتيجة النهائية: ${finalResult}`);
  try {
    fs.writeFileSync(reportPath, `${report.join("\n")}\n`, "utf8");
    console.log(`تم حفظ التقرير في: ${reportPath}`);
  } catch (error) {
    console.error(`تعذر حفظ التقرير: ${error.message}`);
    process.exitCode = 1;
  }
  await pool.end();
  if (finalResult === "FAIL") process.exitCode = 1;
}
