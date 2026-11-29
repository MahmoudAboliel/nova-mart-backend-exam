import "dotenv/config";
import bcrypt from "bcryptjs";
import pool from "../config/db.js";

const SEED_COUNT = 10;
const DEMO_PASSWORD = "demo123";
const ORDER_STATUSES = [
  "Pending Payment",
  "Paid",
  "Processing",
  "Shipped",
  "Delivered",
  "Cancelled",
  "Refunded",
  "Processing",
  "Shipped",
  "Delivered",
];
const IDEMPOTENCY_STATUSES = [
  "inProgress",
  "complete",
  "complete",
  "complete",
  "complete",
  "failure",
  "complete",
  "complete",
  "complete",
  "complete",
];

const getOrCreateUser = async (
  client,
  { name, email, passwordHash, role },
) => {
  const result = await client.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO UPDATE
     SET name = EXCLUDED.name,
         password_hash = EXCLUDED.password_hash,
         role = EXCLUDED.role,
         updated_at = NOW()
     RETURNING id`,
    [name, email, passwordHash, role],
  );
  return result.rows[0].id;
};

const getOrCreateCustomer = async (client, userId) => {
  const result = await client.query(
    `INSERT INTO customers (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING
     RETURNING id`,
    [userId],
  );
  if (result.rows[0]) return result.rows[0].id;

  const existing = await client.query(
    "SELECT id FROM customers WHERE user_id = $1",
    [userId],
  );
  return existing.rows[0].id;
};

const getOrCreateStore = async (client, index, userId) => {
  const location = `الرياض - متجر نوفا ${index + 1}`;
  const discount = index + 1;
  const existing = await client.query(
    "SELECT id FROM stores WHERE user_id = $1 AND location = $2 LIMIT 1",
    [userId, location],
  );
  if (existing.rows[0]) {
    await client.query(
      `UPDATE stores
       SET discount = $1, updated_at = NOW()
       WHERE id = $2`,
      [discount, existing.rows[0].id],
    );
    return existing.rows[0].id;
  }

  const result = await client.query(
    `INSERT INTO stores (user_id, discount, location)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [userId, discount, location],
  );
  return result.rows[0].id;
};

const getOrCreateWarehouse = async (client, index, storeId) => {
  const location = `مستودع الرياض ${index + 1}`;
  const existing = await client.query(
    "SELECT id FROM warehouses WHERE store_id = $1 AND location = $2 LIMIT 1",
    [storeId, location],
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const result = await client.query(
    `INSERT INTO warehouses (store_id, location)
     VALUES ($1, $2)
     RETURNING id`,
    [storeId, location],
  );
  return result.rows[0].id;
};

const getOrCreateProduct = async (client, index, storeId) => {
  const title = `منتج تجريبي ${index + 1}`;
  const existing = await client.query(
    "SELECT id FROM products WHERE store_id = $1 AND title = $2 LIMIT 1",
    [storeId, title],
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const result = await client.query(
    `INSERT INTO products (store_id, title, description)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [storeId, title, `وصف تجريبي للمنتج رقم ${index + 1}`],
  );
  return result.rows[0].id;
};

const getOrCreateVariant = async (
  client,
  index,
  productId,
  warehouseId,
) => {
  const title = `الخيار الأساسي ${index + 1}`;
  const price = (25 + index * 10).toFixed(2);
  const stock = 20 + index;
  const existing = await client.query(
    `SELECT id FROM product_variants
     WHERE product_id = $1 AND warehouse_id = $2 AND title = $3
     ORDER BY id
     LIMIT 1`,
    [productId, warehouseId, title],
  );
  if (existing.rows[0]) {
    await client.query(
      `UPDATE product_variants
       SET price = $1, stock = $2, updated_at = NOW()
       WHERE id = $3`,
      [price, stock, existing.rows[0].id],
    );
    return { id: existing.rows[0].id, price, stock };
  }

  const result = await client.query(
    `INSERT INTO product_variants
       (title, product_id, warehouse_id, price, stock)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [title, productId, warehouseId, price, stock],
  );
  return { id: result.rows[0].id, price, stock };
};

const getOrCreateShipping = async (client, index) => {
  const status = "available";
  const price = (10 + index * 2).toFixed(2);
  const existing = await client.query(
    `SELECT id, price FROM shipping
     WHERE status = $1 AND price = $2
     ORDER BY id
     LIMIT 1`,
    [status, price],
  );
  if (existing.rows[0]) return existing.rows[0];

  const result = await client.query(
    `INSERT INTO shipping (status, price)
     VALUES ($1, $2)
     RETURNING id, price`,
    [status, price],
  );
  return result.rows[0];
};

const getOrCreateSetting = async (client, index) => {
  const tax = ((5 + index) / 100).toFixed(4);
  const existing = await client.query(
    "SELECT id, tax FROM settings WHERE tax = $1 ORDER BY id LIMIT 1",
    [tax],
  );
  if (existing.rows[0]) return Number(existing.rows[0].tax);

  const result = await client.query(
    "INSERT INTO settings (tax) VALUES ($1) RETURNING tax",
    [tax],
  );
  return Number(result.rows[0].tax);
};

const getOrCreateIdempotency = async (client, index) => {
  const key = `nova-mart-demo-order-${index + 1}`;
  const status = IDEMPOTENCY_STATUSES[index];
  await client.query(
    `INSERT INTO idempotency (key, status)
     VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE
     SET status = EXCLUDED.status, updated_at = NOW()`,
    [key, status],
  );
};

const getOrCreateOrder = async (
  client,
  index,
  { storeId, customerId, shippingId, variantId, unitPrice, stock, taxRate },
) => {
  const status = ORDER_STATUSES[index];
  const quantity = (index % 3) + 1;
  const subtotal = Number(unitPrice) * quantity;
  const discount = Number(((subtotal * (index + 1)) / 100).toFixed(4));
  const tax = Number(((subtotal - discount) * taxRate).toFixed(4));
  const shippingPrice = Number((10 + index * 2).toFixed(2));
  const total = Number(
    (subtotal - discount + tax + shippingPrice).toFixed(4),
  );

  if (quantity > stock) {
    throw new Error(`Seed order quantity exceeds stock for record ${index + 1}`);
  }

  const existing = await client.query(
    `SELECT id FROM orders
     WHERE store_id = $1 AND customer_id = $2 AND shipping_id = $3
     ORDER BY id
     LIMIT 1`,
    [storeId, customerId, shippingId],
  );
  let orderId = existing.rows[0]?.id;

  if (orderId) {
    await client.query(
      `UPDATE orders
       SET status = $1, currency = 'SAR', total_amount = $2,
           discount = $3, tax = $4, shipping_inputs = $5,
           updated_at = NOW()
       WHERE id = $6`,
      [status, total, discount, tax, shippingPrice, orderId],
    );
  } else {
    const result = await client.query(
      `INSERT INTO orders
         (store_id, customer_id, shipping_id, status, currency,
          total_amount, discount, tax, shipping_inputs)
       VALUES ($1, $2, $3, $4, 'SAR', $5, $6, $7, $8)
       RETURNING id`,
      [
        storeId,
        customerId,
        shippingId,
        status,
        total,
        discount,
        tax,
        shippingPrice,
      ],
    );
    orderId = result.rows[0].id;
  }

  const existingItem = await client.query(
    `SELECT id FROM order_items
     WHERE order_id = $1 AND variant_id = $2
     ORDER BY id
     LIMIT 1`,
    [orderId, variantId],
  );
  let itemId = existingItem.rows[0]?.id;

  if (itemId) {
    await client.query(
      `UPDATE order_items
       SET quantity = $1, updated_at = NOW()
       WHERE id = $2`,
      [quantity, itemId],
    );
  } else {
    const result = await client.query(
      `INSERT INTO order_items (order_id, variant_id, quantity)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [orderId, variantId, quantity],
    );
    itemId = result.rows[0].id;
  }

  await client.query(
    `INSERT INTO item_prices (item_id, total, unit_price)
     VALUES ($1, $2, $3)
     ON CONFLICT (item_id) DO UPDATE
     SET total = EXCLUDED.total,
         unit_price = EXCLUDED.unit_price,
         updated_at = NOW()`,
    [itemId, subtotal, unitPrice],
  );

  const paymentStatus =
    status === "Pending Payment"
      ? "unknown"
      : status === "Cancelled" || status === "Refunded"
        ? "failure"
        : "complete";
  const providerReference = `nova-mart-demo-payment-${index + 1}`;
  const existingPayment = await client.query(
    `SELECT id FROM payment_transactions
     WHERE order_id = $1 AND provider_reference = $2
     ORDER BY id
     LIMIT 1`,
    [orderId, providerReference],
  );
  if (existingPayment.rows[0]) {
    await client.query(
      `UPDATE payment_transactions
       SET amount = $1, status = $2, updated_at = NOW()
       WHERE id = $3`,
      [total, paymentStatus, existingPayment.rows[0].id],
    );
  } else {
    await client.query(
      `INSERT INTO payment_transactions
         (order_id, amount, status, provider_reference)
       VALUES ($1, $2, $3, $4)`,
      [orderId, total, paymentStatus, providerReference],
    );
  }

  return orderId;
};

const seed = async () => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to add demo data in production.");
  }

  const password = process.env.SEED_PASSWORD || DEMO_PASSWORD;
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    for (let index = 0; index < SEED_COUNT; index += 1) {
      const number = index + 1;
      const tenantId = await getOrCreateUser(client, {
        name: `بائع نوفا ${number}`,
        email: `seller${number}@nova-mart.test`,
        passwordHash,
        role: "tenant",
      });
      const customerUserId = await getOrCreateUser(client, {
        name: `عميل نوفا ${number}`,
        email: `customer${number}@nova-mart.test`,
        passwordHash,
        role: "customer",
      });
      const customerId = await getOrCreateCustomer(client, customerUserId);
      const storeId = await getOrCreateStore(client, index, tenantId);
      const warehouseId = await getOrCreateWarehouse(
        client,
        index,
        storeId,
      );
      const productId = await getOrCreateProduct(client, index, storeId);
      const variant = await getOrCreateVariant(
        client,
        index,
        productId,
        warehouseId,
      );
      const shipping = await getOrCreateShipping(client, index);
      const taxRate = await getOrCreateSetting(client, index);

      await client.query(
        `UPDATE customers
         SET customer_for = CASE
           WHEN $1 = ANY(customer_for) THEN customer_for
           ELSE array_append(customer_for, $1)
         END,
         updated_at = NOW()
         WHERE id = $2`,
        [storeId, customerId],
      );

      await getOrCreateIdempotency(client, index);
      await getOrCreateOrder(client, index, {
        storeId,
        customerId,
        shippingId: shipping.id,
        variantId: variant.id,
        unitPrice: variant.price,
        stock: variant.stock,
        taxRate,
      });
    }

    await client.query("COMMIT");
    console.log("تمت إضافة/تحديث 10 سجلات على الأقل لكل جدول.");
    console.log(`حسابات الدخول التجريبية تستخدم كلمة المرور: ${password}`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
};

seed().catch((error) => {
  console.error("فشل إنشاء البيانات الافتراضية:", error);
  process.exitCode = 1;
});
