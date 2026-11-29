import { z } from "zod";

const ItemSchema = z.object({
  variant_id: z.number().int().positive(),
  quantity: z.number().int().positive(),
});

const OrderSchema = z.object({
  store_id: z.number().int().positive(),
  shipping_id: z.number().int().positive(),
  currency: z.string().default("SAR"),
  items: z.array(ItemSchema).min(1),
  paymentProvider: z.string()
});

export default OrderSchema;