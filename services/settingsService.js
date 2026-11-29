export const getTax = async (client) => {
  const {
    rows: [res],
  } = await client.query(`select tax from "settings" LIMIT 1`);

  return res.tax;
};
