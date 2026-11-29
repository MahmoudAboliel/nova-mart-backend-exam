import authService from "../services/authService.js";

const login = async (req, res) => {
  const data = await authService.login(req.body);
  res.json({ success: true, data });
};

export default { login };
