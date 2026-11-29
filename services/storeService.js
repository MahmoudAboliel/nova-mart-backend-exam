export const getStoreDiscount = async (store_id, client) => {
  const {
    rows: [res],
  } = await client.query(`select discount from "stores" where id=$1`, [
    store_id,
  ]);

  return res;
};
