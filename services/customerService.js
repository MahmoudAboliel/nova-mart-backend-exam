export const getCustomer = async (user_id, client) => {
    const {
      rows: [res],
    } = await client.query(
      `select id, customer_for from "customers" where user_id=$1`,
      [user_id],
    );

    return res;
}