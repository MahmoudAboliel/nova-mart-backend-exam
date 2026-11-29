const keyAuth = async (req, res, next) => {
  const key = req.get("Idempotency-Key");
  if (!key) {
    return res.status(400).json({ error: "missing idempotency key" });
  }
  req.idempotencyKey = key;
  next();
};

export default keyAuth;