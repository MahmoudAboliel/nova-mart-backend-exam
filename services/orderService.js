import pool from "../config/db.js";
import {
  calcItemPrice,
  calculateFinalPrice,
  paymentProvider,
  selectOrderStatus,
} from "../utils/lib.js";
import AppError from "../utils/AppError.js";
import * as keyServ from "./keyService.js";
import * as settingsServ from "./settingsService.js";
import * as storeServ from "./storeService.js";
import * as shippingServ from "./shippingService.js";
import * as customerServ from "./customerService.js";
import * as variantServ from "./variantService.js";
import * as orderItemServ from "./orderItemService.js";
import * as itemPriceServ from "./itemPriceService.js";
import * as transactionServ from "./transactionService.js";

export const createOrder = async (
  user_id,
  store_id,
  shipping_id,
  currency,
  items,
  payment,
  idempotencyKey,
) => {
  // var
  let myNewKey = false;
  let totalItem = 0;
  let discount = 0;
  let total = 0;
  let details = [];
  let tax = 0;
  let shipping_inputs = 0;

  const client = await pool.connect();
  try {
    const newKey = await keyServ.createKey(idempotencyKey, client);

    if (newKey) {
      myNewKey = true;

      await client.query("BEGIN");

      await keyServ.updateKey(idempotencyKey, "inProgress", client);
      tax = await settingsServ.getTax(client);
      const discounts = await storeServ.getStoreDiscount(store_id, client);
      const shipping = await shippingServ.getShipping(shipping_id, client);

      // check customer
      const customer = await customerServ.getCustomer(user_id, client);
      if (!customer) throw new AppError("customer not found", 404);

      // set data
      if (customer.customer_for.includes(String(store_id))) {
        discount = discounts.discount;
      }
      if (shipping) {
        shipping_inputs = shipping.price;
      }

      const ids = items.map((i) => i.variant_id);
      if (new Set(ids).size !== ids.length) {
        throw new AppError("duplicate product", 400);
      }

      const locked = await variantServ.getVariantsAndLock(ids, client);

      if (locked.length !== ids.length)
        throw new AppError("variant not found in store", 404);

      for (let i = 0; i < items.length; i++) {
        const vp = locked.find(
          (v) => Number(v.id) === Number(items[i].variant_id),
        );
        let quantity = items[i].quantity;

        if (quantity > vp.stock) {
          await keyServ.updateKey(idempotencyKey, "failure", client);

          throw new AppError(
            `quantity not valid for prduct variant: ${vp.id}`,
            400,
          );
        }

        // calc the price
        total += calcItemPrice(vp.price, quantity, discount);
        details.push({
          variant_id: vp.id,
          quantity,
          totalItem,
          unit_price: vp.price,
        });
      }

      const { finalTotal, calcTax } = calculateFinalPrice(
        total,
        tax,
        shipping_inputs,
      );
      total = finalTotal;

      // pull the stock
      for (let i = 0; i < details.length; i++) {
        await variantServ.updateVariant(
          "pull",
          details[i].quantity,
          details[i].variant_id,
          client,
        );
      }

      // create the order
      const order = await addOrder(
        store_id,
        customer.id,
        shipping_id,
        currency,
        total,
        discount,
        calcTax,
        shipping_inputs,
        idempotencyKey,
        client,
      );

      for (let i = 0; i < details.length; i++) {
        const order_item = await orderItemServ.addOrderItem(
          order.id,
          details[i].variant_id,
          details[i].quantity,
          client,
        );
        await itemPriceServ.addItemPrice(
          order_item.id,
          details[i].totalItem,
          details[i].unit_price,
          client,
        );
      }

      await client.query("COMMIT");

      // payment
      const paymentResult = paymentProvider(total, payment);
      const orderStatus = selectOrderStatus(paymentResult.status);

      await client.query("BEGIN");
      await transactionServ.addTransaction(
        order.id,
        total,
        paymentResult.status,
        paymentResult.provider_reference,
        client,
      );

      await updateOrderStatus(order.id, orderStatus, client);

      if (paymentResult.status === "complete") {
        await keyServ.updateKey(idempotencyKey, "complete", client);

        await client.query("COMMIT");

        return {
          success: true,
          code: 201,
          data: {
            paymentResult,
            store_id,
            shipping_id,
            total,
            discount,
            calcTax,
            shipping_inputs,
            currency,
            items: details,
          },
        };
      } else if (paymentResult.status === "failure") {
        // return the stock
        for (let i = 0; i < details.length; i++) {
          await variantServ.updateVariant(
            "push",
            details[i].quantity,
            details[i].variant_id,
            client,
          );
        }

        await keyServ.updateKey(idempotencyKey, "failure");

        await client.query("COMMIT");
        throw new AppError("payment failed", 402);
      } else {
        // payment unknown
        await keyServ.updateKey(idempotencyKey, "complete");
        await client.query("COMMIT");
        return {
          success: true,
          code: 202,
          data: {
            order_id: order.id,
            status: "Pending Payment",
            message: "payment_under_review",
          },
        };
      }
    } else {
      // already exists
      const oldKey = await keyServ.getKey(idempotencyKey, client);
      if (oldKey.status === "inProgress") {
        throw new AppError("order in progress...", 409);
      }

      if (oldKey.status === "complete") {
        const order = await getOrder(idempotencyKey, client);
        const order_items = await orderItemServ.getItemsWithPrice(
          order.id,
          client,
        );

        return {
          success: true,
          code: 200,
          data: { order: { ...order, items: order_items } },
        };
      }
      throw new AppError("this order is failed", 409);
    }
  } catch (err) {
    // console.error(err);
    await client.query("ROLLBACK").catch(() => {});
    if (myNewKey) await keyServ.updateKey(idempotencyKey, "failure", client);

    return {
      success: false,
      code: err instanceof AppError ? err.statusCode : 500,
      message: err instanceof AppError ? err.message : err,
    };
  } finally {
    client.release();
  }
}; 

export const addOrder = async (
  store_id,
  customer_id,
  shipping_id,
  currency,
  total,
  discount,
  tax,
  shipping_inputs,
  key,
  client,
) => {
  const {
    rows: [res],
  } = await client.query(
    `
     INSERT INTO orders (store_id, customer_id, shipping_id, status, currency, total_amount, discount, tax, shipping_inputs, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id
    `,
    [
      store_id,
      customer_id,
      shipping_id,
      "Processing",
      currency,
      total,
      discount,
      tax,
      shipping_inputs,
      key,
    ],
  );

  return res;
};

export const updateOrderStatus = async (id, status, client) => {
  await client.query(
    `
        UPDATE orders
        SET 
            status = $1,
            updated_at = NOW()
        WHERE id = $2
        `,
    [status, id],
  );
};

export const getOrder = async (key, client) => {
  const {
    rows: [res],
  } = await client.query(
    'SELECT id, store_id, shipping_id, status, currency, total_amount, discount, tax, shipping_inputs FROM "orders" WHERE idempotency_key = $1',
    [key],
  );

  return res;
};
