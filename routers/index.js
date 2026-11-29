import { Router } from "express";
import authRoute from "./authRoute.js";
import ordersRoute from "./ordersRoute.js";

const router = Router();

router.use("/auth", authRoute);
router.use("/orders", ordersRoute);

export default router;