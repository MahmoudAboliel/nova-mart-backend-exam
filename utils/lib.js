export const paymentProvider = (amount, reference) => {
  const mode =
    Math.random() < 0.9
      ? "success"
      : Math.random() < 0.2
        ? "decline"
        : "unknown";

  if (mode === "success")
    return { status: "complete", provider_reference: reference };
  if (mode === "decline")
    return { status: "failure", provider_reference: null };
  return {
    status: "unknown",
    provider_reference: `${reference}_may_retry`,
  };
};

export const selectOrderStatus = (result) => {
  return result === "complete"
    ? "Paid"
    : result === "unknown"
      ? "Pending Payment"
      : "Cancelled";
};

export const calcItemPrice = (price, quantity, discount) => {
  let totalItem = price * quantity;
  let subdiscount = totalItem * (discount / 100);
  totalItem = totalItem - subdiscount;
  return totalItem;
};

export const calculateFinalPrice = (total, tax, shipping_inputs) => {
  const calcTax = total * tax;
  const finalTotal = total + calcTax + shipping_inputs;
  return { finalTotal, calcTax };
};
