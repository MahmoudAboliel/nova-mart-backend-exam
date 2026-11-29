import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import AppError from "../utils/AppError.js";
import User from "../models/userModel.js";

const login = async ({ email, password }) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET must be set before issuing tokens");
  }

  const user = await User.findByEmail(email);
  if (
    !user ||
    typeof user.password_hash !== "string" ||
    !(await bcrypt.compare(password, user.password_hash))
  ) {
    throw new AppError("البريد الإلكتروني أو كلمة المرور غير صحيحة", 401);
  }

  const token = jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
    },
    secret,
    {
      subject: String(user.id),
      expiresIn: process.env.JWT_EXPIRES_IN || "7d",
    },
  );
  const authenticatedUser = await User.updateToken(user.id, token);

  if (!authenticatedUser) {
    throw new Error("User disappeared while issuing an authentication token");
  }

  return { token, user: authenticatedUser };
};

export default { login };
