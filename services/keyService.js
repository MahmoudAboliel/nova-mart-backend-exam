export const createKey = async (key, client) => {
  const {
    rows: [res],
  } = await client.query(
    `
        INSERT INTO "idempotency" (key, status)
        VALUES ($1, $2)
        ON CONFLICT (key) DO NOTHING
        RETURNING key
        `,
    [key, "inProgress"],
  );
  return res;
};

export const updateKey = async (key, status, client) => {
  const {
    rows: [res],
  } = await client.query(
    `
            UPDATE "idempotency"
            SET 
                status = $1,
                updated_at = NOW()
            WHERE key = $2
            `,
    [status, key],
  );
  return res;
};

export const getKey = async (key, client) => {
  const {
    rows: [res],
  } = await client.query(
    `
    SELECT key, status FROM "idempotency" WHERE key = $1
    `,
    [key],
  );

  return res;
};
