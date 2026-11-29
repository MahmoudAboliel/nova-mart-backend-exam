export const getShipping = async (shipping_id, client) => {
    const {rows: [res] } = await client.query(
      `SELECT status, price FROM "shipping" WHERE id=$1 AND status = $2`,
      [shipping_id, "available"],
    );

    return res;
}