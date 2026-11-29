export const addOrderItem = async (order_id, variant_id, quantity, client) => {
  const {
    rows: [res],
  } = await client.query(
    `
            INSERT INTO "order_items" (order_id, variant_id, quantity)
            VALUES ($1, $2, $3)
            RETURNING id
            `,
    [order_id, variant_id, quantity],
  );

  return res;
};

export const getItemsWithPrice = async (order_id, client) => {
  const { rows: res } = await client.query(
    `
    SELECT oi.variant_id, oi.quantity, ip.total, ip.unit_price 
    FROM "order_items" oi 
    LEFT JOIN "item_prices" ip 
    ON oi.id = ip.item_id
    WHERE oi.order_id = $1
    `,
    [order_id],
  );

  return res;
};
