import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import pool from "../config/db.js";

const BASE_URL = (process.env.TEST_BASE_URL || `http://localhost:${process.env.PORT || 4000}`)
  .replace(/\/+$/, "");
const REPORT_PATH = path.join(
  process.cwd(),
  "scripts",
  "order-test-report.txt",
);
const password = process.env.SEED_PASSWORD || "demo123";
const results = [];
let fixture;
let token;

const now = () => new Date().toISOString();

const label = (name, status, details) => {
  const record = {
    name,
    status,
    details,
    time: now(),
  };
  results.push(record);
  const mark = status === "PASS" ? "نجح" : status === "WARN" ? "تنبيه" : "فشل";
  console.log(`[${mark}] ${name}`);
  if (details) console.log(`       ${details}`);
};

const prettyJson = (value) =>
  JSON.stringify(value, null, 2)
    .split("\n")
    .map((line) => `  ${line}`)
    .join("\n");

const request = async ({ method = "POST", route, body, idempotencyKey, auth = true }) => {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  if (idempotencyKey !== undefined) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  const response = await fetch(`${BASE_URL}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, data };
};

const getFixture = async () => {
  const customerResult = await pool.query(
    `SELECT c.id AS customer_id,
            c.user_id,
            c.customer_for,
            u.email,
            u.name
     FROM customers c
     JOIN users u ON u.id = c.user_id
     WHERE u.role = 'customer'
     ORDER BY c.id
     LIMIT 1`,
  );
  if (!customerResult.rows[0]) {
    throw new Error("لا يوجد عميل في قاعدة البيانات. شغّل npm run seed أولًا.");
  }

  const customer = customerResult.rows[0];
  let storeId = customer.customer_for?.[0];

  if (!storeId) {
    const storeResult = await pool.query(
      "SELECT id FROM stores ORDER BY id LIMIT 1",
    );
    storeId = storeResult.rows[0]?.id;
  }
  if (!storeId) throw new Error("لا يوجد متجر في قاعدة البيانات.");

  const variantResult = await pool.query(
    `SELECT pv.id AS variant_id,
            pv.price,
            pv.stock,
            pv.title,
            p.store_id
     FROM product_variants pv
     JOIN products p ON p.id = pv.product_id
     WHERE p.store_id = $1
     ORDER BY pv.id
     LIMIT 1`,
    [storeId],
  );
  if (!variantResult.rows[0]) {
    throw new Error("لا يوجد متغير منتج مرتبط بالمتجر.");
  }

  const shippingResult = await pool.query(
    `SELECT id AS shipping_id, price
     FROM shipping
     WHERE status = 'available'
     ORDER BY id
     LIMIT 1`,
  );
  if (!shippingResult.rows[0]) {
    throw new Error("لا يوجد خيار شحن متاح.");
  }

  const countResult = await pool.query("SELECT COUNT(*)::int AS count FROM orders");
  return {
    ...customer,
    storeId,
    ...variantResult.rows[0],
    ...shippingResult.rows[0],
    initialOrderCount: countResult.rows[0].count,
  };
};

const getVariantState = async (variantId) => {
  const result = await pool.query(
    "SELECT stock FROM product_variants WHERE id = $1",
    [variantId],
  );
  return result.rows[0]?.stock;
};

const getOrderCount = async () => {
  const result = await pool.query("SELECT COUNT(*)::int AS count FROM orders");
  return result.rows[0].count;
};

const recordResponse = (name, expectedStatus, response, extra = "") => {
  const passed =
    Array.isArray(expectedStatus)
      ? expectedStatus.includes(response.status)
      : response.status === expectedStatus;
  label(
    name,
    passed ? "PASS" : "FAIL",
    `HTTP ${response.status}${extra ? ` — ${extra}` : ""}\nالرد:\n${prettyJson(response.data)}`,
  );
  return passed;
};

const writeReport = () => {
  const passCount = results.filter((item) => item.status === "PASS").length;
  const warnCount = results.filter((item) => item.status === "WARN").length;
  const failCount = results.filter((item) => item.status === "FAIL").length;
  const lines = [
    "تقرير اختبار سيناريوهات الطلبات",
    "===============================",
    `وقت الاختبار: ${now()}`,
    `عنوان الخادم: ${BASE_URL}`,
    `النتيجة الإجمالية: ${passCount} نجح، ${failCount} فشل، ${warnCount} تنبيه`,
    "",
  ];

  for (const [index, item] of results.entries()) {
    const arabicStatus =
      item.status === "PASS" ? "نجح" : item.status === "WARN" ? "تنبيه" : "فشل";
    lines.push(`${index + 1}. ${item.name}`);
    lines.push(`   الحالة: ${arabicStatus}`);
    lines.push(`   الوقت: ${item.time}`);
    if (item.details) {
      lines.push(
        item.details
          .split("\n")
          .map((line) => `   ${line}`)
          .join("\n"),
      );
    }
    lines.push("");
  }

  fs.writeFileSync(REPORT_PATH, `${lines.join("\n")}\n`, "utf8");
};

const makeOrderBody = (overrides = {}) => ({
  store_id: Number(fixture.storeId),
  shipping_id: Number(fixture.shipping_id),
  currency: "SAR",
  items: [
    {
      variant_id: Number(fixture.variant_id),
      quantity: 1,
    },
  ],
  paymentProvider: "demo-provider",
  ...overrides,
});

const run = async () => {
  console.log("بدء اختبار سيناريوهات الطلبات...");
  try {
    const readiness = await fetch(`${BASE_URL}/api/auth/login`);
    label(
      "الاتصال بالخادم",
      readiness.status ? "PASS" : "FAIL",
      `استجابة GET وهمية للحصول على حالة الخادم: HTTP ${readiness.status}`,
    );
  } catch (error) {
    label("الاتصال بالخادم", "FAIL", `الخادم غير متاح: ${error.message}`);
  }

  fixture = await getFixture();
  label(
    "تحميل بيانات الاختبار",
    "PASS",
    `العميل: ${fixture.email}، المتجر: ${fixture.storeId}، المتغير: ${fixture.variant_id}، المخزون الأولي: ${fixture.stock}، عدد الطلبات: ${fixture.initialOrderCount}`,
  );

  const login = await request({
    route: "/api/auth/login",
    body: { email: fixture.email, password },
    auth: false,
  });
  const loginPassed = recordResponse(
    "تسجيل دخول العميل",
    200,
    login,
  );
  token = login.data?.data?.token;
  if (!loginPassed || !token) {
    throw new Error("تعذر تسجيل الدخول؛ توقف الاختبار لأن بقية الطلبات تتطلب JWT.");
  }

  const noAuth = await request({
    route: "/api/orders",
    body: makeOrderBody(),
    idempotencyKey: `test-no-auth-${Date.now()}`,
    auth: false,
  });
  recordResponse("طلب بدون رمز JWT", 401, noAuth);

  token = "invalid.jwt.token";
  const invalidAuth = await request({
    route: "/api/orders",
    body: makeOrderBody(),
    idempotencyKey: `test-invalid-auth-${Date.now()}`,
  });
  recordResponse("طلب برمز JWT غير صالح", 401, invalidAuth);

  const loginAgain = await request({
    route: "/api/auth/login",
    body: { email: fixture.email, password },
    auth: false,
  });
  token = loginAgain.data?.data?.token;

  const missingKey = await request({
    route: "/api/orders",
    body: makeOrderBody(),
  });
  recordResponse("طلب بلا Idempotency-Key", 400, missingKey);

  const invalidBody = await request({
    route: "/api/orders",
    body: {
      store_id: 0,
      shipping_id: 0,
      items: [],
      paymentProvider: "demo-provider",
    },
    idempotencyKey: `test-validation-${Date.now()}`,
  });
  recordResponse("بيانات طلب غير صالحة", 400, invalidBody);

  const duplicateVariant = await request({
    route: "/api/orders",
    body: makeOrderBody({
      items: [
        { variant_id: Number(fixture.variant_id), quantity: 1 },
        { variant_id: Number(fixture.variant_id), quantity: 1 },
      ],
    }),
    idempotencyKey: `test-duplicate-variant-${Date.now()}`,
  });
  recordResponse("تكرار نفس المتغير داخل الطلب", 400, duplicateVariant);

  const missingVariant = await request({
    route: "/api/orders",
    body: makeOrderBody({
      items: [{ variant_id: 2147483647, quantity: 1 }],
    }),
    idempotencyKey: `test-missing-variant-${Date.now()}`,
  });
  recordResponse("متغير غير موجود", 404, missingVariant);

  const oversupply = await request({
    route: "/api/orders",
    body: makeOrderBody({
      items: [
        {
          variant_id: Number(fixture.variant_id),
          quantity: Number(fixture.stock) + 100,
        },
      ],
    }),
    idempotencyKey: `test-excess-stock-${Date.now()}`,
  });
  recordResponse("كمية أكبر من المخزون", 400, oversupply);

  const newKey = `test-repeat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const stockBefore = await getVariantState(fixture.variant_id);
  const ordersBefore = await getOrderCount();

  const firstResponse = await request({
    route: "/api/orders",
    body: makeOrderBody(),
    idempotencyKey: newKey,
  });
  recordResponse(
    "طلب جديد بالمفتاح المكرر",
    [201, 202, 402],
    firstResponse,
  );

  const stockAfterFirst = await getVariantState(fixture.variant_id);
  const ordersAfterFirst = await getOrderCount();
  label(
    "حالة قاعدة البيانات بعد الطلب الأول",
    "PASS",
    `المخزون: ${stockBefore} ← ${stockAfterFirst}، عدد الطلبات: ${ordersBefore} ← ${ordersAfterFirst}`,
  );

  const repeatResponse = await request({
    route: "/api/orders",
    body: makeOrderBody(),
    idempotencyKey: newKey,
  });

  const repeatExpected =
    firstResponse.status === 201
      ? [200]
      : firstResponse.status === 402
        ? [409]
        : [200, 202];
  recordResponse(
    "إعادة إرسال الطلب نفسه بالمفتاح نفسه",
    repeatExpected,
    repeatResponse,
  );

  const stockAfterRepeat = await getVariantState(fixture.variant_id);
  const ordersAfterRepeat = await getOrderCount();
  label(
    "تأكد عدم تكرار المخزون والطلب",
    stockAfterRepeat === stockAfterFirst && ordersAfterRepeat === ordersAfterFirst
      ? "PASS"
      : "FAIL",
    `المخزون بعد التكرار: ${stockAfterRepeat}، عدد الطلبات بعد التكرار: ${ordersAfterRepeat}`,
  );

  const thirdResponse = await request({
    route: "/api/orders",
    body: makeOrderBody(),
    idempotencyKey: newKey,
  });
  recordResponse(
    "إعادة إرسال الطلب للمرة الثالثة",
    repeatExpected,
    thirdResponse,
  );

  const failedKey = `test-failed-key-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const oversupplyWithKey = await request({
    route: "/api/orders",
    body: makeOrderBody({
      items: [
        {
          variant_id: Number(fixture.variant_id),
          quantity: Number(fixture.stock) + 200,
        },
      ],
    }),
    idempotencyKey: failedKey,
  });
  recordResponse("حالة فاشلة تحفظ في مفتاح التكرار", 400, oversupplyWithKey);
  const failedKeyRepeat = await request({
    route: "/api/orders",
    body: makeOrderBody({
      items: [
        {
          variant_id: Number(fixture.variant_id),
          quantity: Number(fixture.stock) + 200,
        },
      ],
    }),
    idempotencyKey: failedKey,
  });
  recordResponse("إعادة استخدام مفتاح حالة فاشلة", [400, 409], failedKeyRepeat);

  const concurrentKey = `test-concurrent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const concurrentResponses = await Promise.all([
    request({
      route: "/api/orders",
      body: makeOrderBody(),
      idempotencyKey: concurrentKey,
    }),
    request({
      route: "/api/orders",
      body: makeOrderBody(),
      idempotencyKey: concurrentKey,
    }),
  ]);
  const concurrentStatuses = concurrentResponses.map((response) => response.status);
  label(
    "إرسال الطلب نفسه بالتزامن",
    concurrentStatuses.includes(409) ? "PASS" : "WARN",
    `الاستجابتان: HTTP ${concurrentStatuses.join(" و HTTP ")}\nالرد الأول:\n${prettyJson(concurrentResponses[0].data)}\nالرد الثاني:\n${prettyJson(concurrentResponses[1].data)}`,
  );

  writeReport();
};

run()
  .then(() => {
    const failures = results.filter((item) => item.status === "FAIL").length;
    console.log("\nاكتمل الاختبار.");
    console.log(`النجاحات: ${results.filter((item) => item.status === "PASS").length}`);
    console.log(`الفشل: ${failures}`);
    console.log(`التقرير: ${REPORT_PATH}`);
    if (failures > 0) process.exitCode = 1;
  })
  .catch(async (error) => {
    label("تنفيذ الاختبار", "FAIL", error.message);
    writeReport();
    console.error(`\nفشل الاختبار: ${error.message}`);
    console.log(`التقرير: ${REPORT_PATH}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
