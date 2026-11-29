import pool from "../config/db.js";

const Order = {
  async create(customer_id, store_id, shipping_id, items) {
    console.log({ customer_id, store_id, shipping_id, items });
  },
};

export default Order;
