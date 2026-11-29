export const addItemPrice = async (item_id, totalPrice, unit_pirce, client) => {
  await client.query(
    `
    INSERT INTO "item_prices" (item_id, total, unit_price)
    VALUES ($1, $2, $3)
    `,
    [item_id, totalPrice, unit_pirce],
  );
};
