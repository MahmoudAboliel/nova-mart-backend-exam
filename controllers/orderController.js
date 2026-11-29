import * as Order from "../services/orderService.js";

export const createOrder = async (req, res) => {
  const user_id = Number(req.user.id);
  const store_id = req.body.store_id;
  const shipping_id = req.body.shipping_id;
  const currency = req.body.currency;
  const items = req.body.items;
  const payment = req.body.paymentProvider;
  const idempotencyKey = req.idempotencyKey;

  const data = await Order.createOrder(user_id, store_id, shipping_id, currency, items, payment, idempotencyKey);
  res.status(data.code).json(data);
};
