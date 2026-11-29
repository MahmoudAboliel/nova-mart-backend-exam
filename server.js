import app from "./app.js";
import "dotenv/config";
import "./config/db.js";


const PORT = process.env.PORT || 4000;

app.listen(PORT, async () => {
  console.log(`Server at port http://localhost:${PORT}`);
});
