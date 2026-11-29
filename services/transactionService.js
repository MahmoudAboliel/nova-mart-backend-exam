export const addTransaction = async (
  order_id,
  total,
  result,
  provider,
  client,
) => {
  await client.query(
    `
    INSERT INTO "payment_transactions" (order_id, amount, status, provider_reference)
    VALUES ($1, $2, $3, $4)
    `,
    [order_id, total, result, provider],
  );
};
