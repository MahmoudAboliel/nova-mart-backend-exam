import AppError from "../utils/AppError.js";

export const getVariantsAndLock = async (ids, client) => {
  const { rows: locked } = await client.query(
    `
        SELECT id, price, stock
        FROM product_variants
        WHERE id = ANY($1::bigint[])
        ORDER BY id
        FOR UPDATE
        `,
    [ids],
  );

  return locked;
};

export const updateVariant = async (op, quantity, id, client) => {
  const updateStock = await client.query(
    `
    UPDATE "product_variants"
    SET 
        stock = stock ${op === "pull" ? "-" : "+"} $1,
        updated_at = NOW()
    WHERE id = $2
    AND stock >= $1
    `,
    [quantity, id],
  );
  if (updateStock.rowCount === 0)
    throw new AppError("insufficient stock race", 409);
};
