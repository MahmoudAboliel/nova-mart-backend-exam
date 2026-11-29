import { Router } from "express";
import authController from "../controllers/authController.js";
import validate from "../middleware/validate.js";
import LoginSchema from "../validators/authValidator.js";

const authRoute = Router();

authRoute.post("/login", validate(LoginSchema), authController.login);

export default authRoute;
