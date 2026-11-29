import { Router } from "express";
import validate from "../middleware/validate.js";
import auth from "../middleware/auth.js";
import keyAuth from "../middleware/keyAuth.js";
import OrderSchema from "../validators/orderValidator.js";
import * as orderCtr from "../controllers/orderController.js";

const ordersRoute = Router();

ordersRoute.post("/", auth, keyAuth, validate(OrderSchema), orderCtr.createOrder);

export default ordersRoute;