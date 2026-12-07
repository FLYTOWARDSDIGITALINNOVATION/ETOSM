const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const mongoose = require("mongoose");

if (!process.env.MONGO_URI) {
  console.error("ERROR: MONGO_URI is missing in backend/.env");
  process.exit(1);
}

mongoose.connect(process.env.MONGO_URI);
const db = mongoose.connection;
db.once("open", async () => {
  console.log("Connected to DB:", mongoose.connection.name);
  const products = mongoose.connection.db.collection("products");
  const categories = await products.distinct("category");
  console.log("Categories in products:");
  console.log(categories);
  await mongoose.disconnect();
  process.exit(0);
});
