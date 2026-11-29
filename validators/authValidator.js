import { z } from "zod";

const LoginSchema = z.object({
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
  password: z.string().min(1, "كلمة المرور مطلوبة"),
});

export default LoginSchema;
