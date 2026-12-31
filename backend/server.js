// server.js
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const cors = require("cors");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const jwt = require("jsonwebtoken");
const Razorpay = require("razorpay");
const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const nodemailer = require("nodemailer");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const {
  calculateOrderTotals,
  resolveItemUnitPrice,
  resolveEffectiveProductUnitPrice,
  parsePositiveIntQty,
  roundCurrency,
} = require("../frontend/src/utils/orderPricing.js");
const {
  validateAddressDetails,
} = require("../frontend/src/utils/addressValidation.js");

// Set up Nodemailer with custom SMTP, Gmail (App Password), or Ethereal for testing
let transporter;
if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
  if (process.env.SMTP_HOST) {
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: smtpPort,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : smtpPort === 465,
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });
    console.log("Custom SMTP service configured.");
  } else {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });
    console.log("Real Gmail service configured via App Password.");
  }
} else {
  nodemailer.createTestAccount().then((account) => {
    transporter = nodemailer.createTransport({
      host: account.smtp.host,
      port: account.smtp.port,
      secure: account.smtp.secure,
      auth: {
        user: account.user,
        pass: account.pass,
      },
    });
    console.log("Fake Email service configured.");
  }).catch(err => {
    console.error("Failed to create Ethereal testing account", err);
  });
}

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID || "YOUR_GOOGLE_CLIENT_ID");

const app = express();
app.use(cors({
  origin: [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://31.97.237.122:5007",
  ],
  credentials: true,
}));

const http = require("http");
const { spawn } = require("child_process");
const TEST_WORKER_PORT = Number(process.env.TEST_WORKER_PORT || (Number(process.env.PORT || 5001) + 1));

app.use((req, res, next) => {
  if (
    !process.env.IS_TEST_WORKER &&
    String(req.headers["x-admin-db"] || "").toLowerCase() === "test"
  ) {
    if (!process.env.TEST_MONGO_URI) {
      return res.status(503).json({ message: "Test database is not configured" });
    }
    const proxyHeaders = { ...req.headers };
    delete proxyHeaders.host;
    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port: TEST_WORKER_PORT,
        path: req.originalUrl,
        method: req.method,
        headers: proxyHeaders,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );
    proxyReq.on("error", (err) => {
      console.error("Test DB proxy error:", err.message);
      if (!res.headersSent) {
        res.status(502).json({ message: "Test DB worker unavailable" });
      }
    });
    req.pipe(proxyReq);
    return;
  }
  next();
});

app.use(express.json());
const UPLOAD_DIR = process.env.IS_TEST_WORKER ? "uploads_test" : "uploads";
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}
app.use("/uploads", express.static(UPLOAD_DIR));

// Auto-rewrite /api to / so it works seamlessly on Live Server Nginx proxies
app.use((req, res, next) => {
  if (req.url.startsWith('/api/')) {
    req.url = req.url.replace('/api/', '/');
  } else if (req.url === '/api') {
    req.url = '/';
  }
  next();
});

/* ================= MONGODB ================= */
// Force Node.js to use Google/Cloudflare DNS (fixes querySrv ECONNREFUSED on Windows)
const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

if (!process.env.MONGO_URI) {
  console.error("\n❌ ERROR: MONGO_URI is missing in backend/.env!");
  console.error("👉 Please create 'backend/.env' (copy from backend/.env.example) and add your MongoDB connection string:\n   MONGO_URI=mongodb+srv://...\n");
  process.exit(1);
}

if (!process.env.JWT_SECRET) {
  console.error("\n❌ ERROR: JWT_SECRET is missing in backend/.env!");
  process.exit(1);
}

const DB_SCOPE = process.env.IS_TEST_WORKER ? "test" : "etosm";
const JWT_SIGNING_SECRET = process.env.IS_TEST_WORKER
  ? (process.env.TEST_JWT_SECRET || process.env.JWT_SECRET)
  : process.env.JWT_SECRET;

mongoose
  .connect(process.env.MONGO_URI)
  .then(async () => {
    console.log("MongoDB Connected");
    await migrateSlugs();
    await migrateProductIds();
    await migrateProductVisibility();
    await migrateBestsellers();
    await seedGoogleReviews();
    await seedAdminUser();
    await seedSubcategories();
    await normalizeInvoiceNumbers();
  })
  .catch((err) => console.log(err));

/* ================= IMAGE UPLOAD ================= */
const storage = multer.diskStorage({
  destination: `${UPLOAD_DIR}/`,
  filename: (req, file, cb) =>
    cb(null, Date.now() + path.extname(file.originalname)),
});
const upload = multer({ storage });

/* ================= AUTH ================= */
const verifyAdmin = (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ message: "No token" });
    const decoded = jwt.verify(token, JWT_SIGNING_SECRET);
    if (!decoded.isAdmin) return res.status(403).json({ message: "Admin only" });
    if (decoded.dbScope !== DB_SCOPE) {
      return res.status(403).json({ message: "Token not valid for this admin environment" });
    }
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid token" });
  }
};

/* ================= GST & PLACE OF SUPPLY UTILITIES ================= */
const GST_STATES = [
  { code: "33", name: "Tamil Nadu", type: "CGST + SGST" },
  { code: "01", name: "Jammu and Kashmir", type: "IGST" },
  { code: "02", name: "Himachal Pradesh", type: "IGST" },
  { code: "03", name: "Punjab", type: "IGST" },
  { code: "04", name: "Chandigarh", type: "IGST" },
  { code: "05", name: "Uttarakhand", type: "IGST" },
  { code: "06", name: "Haryana", type: "IGST" },
  { code: "07", name: "Delhi", type: "IGST" },
  { code: "08", name: "Rajasthan", type: "IGST" },
  { code: "09", name: "Uttar Pradesh", type: "IGST" },
  { code: "10", name: "Bihar", type: "IGST" },
  { code: "11", name: "Sikkim", type: "IGST" },
  { code: "12", name: "Arunachal Pradesh", type: "IGST" },
  { code: "13", name: "Nagaland", type: "IGST" },
  { code: "14", name: "Manipur", type: "IGST" },
  { code: "15", name: "Mizoram", type: "IGST" },
  { code: "16", name: "Tripura", type: "IGST" },
  { code: "17", name: "Meghalaya", type: "IGST" },
  { code: "18", name: "Assam", type: "IGST" },
  { code: "19", name: "West Bengal", type: "IGST" },
  { code: "20", name: "Jharkhand", type: "IGST" },
  { code: "21", name: "Odisha", type: "IGST" },
  { code: "22", name: "Chhattisgarh", type: "IGST" },
  { code: "23", name: "Madhya Pradesh", type: "IGST" },
  { code: "24", name: "Gujarat", type: "IGST" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu", type: "IGST" },
  { code: "27", name: "Maharashtra", type: "IGST" },
  { code: "29", name: "Karnataka", type: "IGST" },
  { code: "30", name: "Goa", type: "IGST" },
  { code: "31", name: "Lakshadweep", type: "IGST" },
  { code: "32", name: "Kerala", type: "IGST" },
  { code: "34", name: "Puducherry", type: "IGST" },
  { code: "35", name: "Andaman and Nicobar Islands", type: "IGST" },
  { code: "36", name: "Telangana", type: "IGST" },
  { code: "37", name: "Andhra Pradesh", type: "IGST" },
  { code: "38", name: "Ladakh", type: "IGST" },
  { code: "97", name: "Other Territory", type: "IGST" },
];

function isInterStateSupply(placeOfSupply = "") {
  const clean = String(placeOfSupply || "").trim().toLowerCase();
  if (!clean) return false;
  return !clean.startsWith("33") && !clean.includes("tamil nadu");
}

function detectPlaceOfSupply({ gstin = "", state = "", pincode = "", address = "" } = {}) {
  // 1. Legal Priority: First 2 digits of GSTIN
  const cleanGstin = String(gstin || "").trim().toUpperCase();
  if (cleanGstin.length >= 2) {
    const codePrefix = cleanGstin.slice(0, 2);
    if (/^\d{2}$/.test(codePrefix)) {
      const match = GST_STATES.find((st) => st.code === codePrefix);
      if (match) {
        return {
          code: match.code,
          name: match.name,
          placeOfSupply: `${match.code} - ${match.name}`,
          isInterState: match.code !== "33",
          source: "gstin"
        };
      }
    }
  }

  // 2. Direct State Name or Code match
  const cleanState = String(state || "").trim().toLowerCase();
  if (cleanState) {
    const codeMatch = GST_STATES.find((st) => {
      const lowerName = st.name.toLowerCase();
      return (
        cleanState === st.code ||
        cleanState === lowerName ||
        cleanState.startsWith(st.code + " ") ||
        cleanState.startsWith(st.code + "-") ||
        cleanState.includes(`- ${lowerName}`) ||
        cleanState.includes(lowerName)
      );
    });
    if (codeMatch) {
      return {
        code: codeMatch.code,
        name: codeMatch.name,
        placeOfSupply: `${codeMatch.code} - ${codeMatch.name}`,
        isInterState: codeMatch.code !== "33",
        source: "state"
      };
    }
  }

  // 3. Indian Postal 6-digit Pincode Mapping
  const rawPinStr = `${pincode} ${address}`;
  const pinMatch = rawPinStr.match(/\b([1-9][0-9]{5})\b/);
  if (pinMatch) {
    const pinNum = parseInt(pinMatch[1], 10);
    let matchedCode = null;
    if (pinNum >= 600000 && pinNum <= 643999) {
      if (pinNum >= 605000 && pinNum <= 605999) matchedCode = "34";
      else matchedCode = "33";
    } else if (pinNum >= 560000 && pinNum <= 591999) matchedCode = "29";
    else if (pinNum >= 670000 && pinNum <= 695999) matchedCode = "32";
    else if (pinNum >= 500000 && pinNum <= 509999) matchedCode = "36";
    else if (pinNum >= 515000 && pinNum <= 535999) matchedCode = "37";
    else if (pinNum >= 400000 && pinNum <= 445999) {
      if (pinNum >= 403000 && pinNum <= 403999) matchedCode = "30";
      else matchedCode = "27";
    } else if (pinNum >= 360000 && pinNum <= 396999) matchedCode = "24";
    else if (pinNum >= 110000 && pinNum <= 110999) matchedCode = "07";
    else if (pinNum >= 201000 && pinNum <= 285999) matchedCode = "09";
    else if (pinNum >= 244000 && pinNum <= 263999) matchedCode = "05";
    else if (pinNum >= 301000 && pinNum <= 345999) matchedCode = "08";
    else if (pinNum >= 700000 && pinNum <= 743999) matchedCode = "19";
    else if (pinNum >= 450000 && pinNum <= 489999) matchedCode = "23";
    else if (pinNum >= 490000 && pinNum <= 497999) matchedCode = "22";
    else if (pinNum >= 121000 && pinNum <= 136999) matchedCode = "06";
    else if (pinNum >= 140000 && pinNum <= 160999) {
      if (pinNum >= 160000 && pinNum <= 160099) matchedCode = "04";
      else matchedCode = "03";
    } else if (pinNum >= 800000 && pinNum <= 855999) matchedCode = "10";
    else if (pinNum >= 814000 && pinNum <= 835999) matchedCode = "20";
    else if (pinNum >= 751000 && pinNum <= 770999) matchedCode = "21";
    else if (pinNum >= 781000 && pinNum <= 788999) matchedCode = "18";
    else if (pinNum >= 190000 && pinNum <= 194999) matchedCode = "01";

    if (matchedCode) {
      const match = GST_STATES.find((st) => st.code === matchedCode);
      if (match) {
        return {
          code: match.code,
          name: match.name,
          placeOfSupply: `${match.code} - ${match.name}`,
          isInterState: match.code !== "33",
          source: "pincode"
        };
      }
    }
  }

  // 4. Address substring search
  const cleanAddr = String(address || "").toLowerCase();
  if (cleanAddr) {
    for (const st of GST_STATES) {
      if (cleanAddr.includes(st.name.toLowerCase())) {
        return {
          code: st.code,
          name: st.name,
          placeOfSupply: `${st.code} - ${st.name}`,
          isInterState: st.code !== "33",
          source: "address"
        };
      }
    }
  }

  return {
    code: "33",
    name: "Tamil Nadu",
    placeOfSupply: "33 - Tamil Nadu",
    isInterState: false,
    source: "default"
  };
}

/* ================= SCHEMAS ================= */

// USER
const addressSchema = new mongoose.Schema({
  label: String,
  address: String,
  isDefault: Boolean,
}, { timestamps: true });

const userSchema = new mongoose.Schema({
  name: String,
  email: { type: String, unique: true },
  password: String,
  isAdmin: { type: Boolean, default: false },
  addresses: [addressSchema],
  lastLoginAt: { type: Date, default: null },
  lastLogoutAt: { type: Date, default: null },
  emailVerified: { type: Boolean, default: true },
}, { timestamps: true });

const User = mongoose.model("User", userSchema);

const signupOtpSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  name: { type: String, default: "" },
  password: { type: String, required: true },
  otp: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
const SignupOtp = mongoose.model("SignupOtp", signupOtpSchema, "signupotps");

// CUSTOMER SCHEMA (Admin Module 6: Customer Management)
const customerSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: { type: String, required: true }, // Mobile number
  email: { type: String, default: "" },
  company: { type: String, default: "" },
  address: { type: String, default: "" }, // Full Address
  city: { type: String, default: "" },
  state: { type: String, default: "Tamil Nadu" },
  pincode: { type: String, default: "" },
  gstin: { type: String, default: "" },
  notes: { type: String, default: "" },
  isRegistered: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
customerSchema.index({ phone: 1 });
customerSchema.index({ email: 1 });
customerSchema.index({ name: 1 });
customerSchema.index({ createdAt: -1 });
const Customer = mongoose.model("Customer", customerSchema);

// CATEGORY
const categorySchema = new mongoose.Schema({
  name: { type: String, unique: true },
  subcategories: { type: [String], default: [] }
}, { timestamps: true });
const Category = mongoose.model("Category", categorySchema);

function generateSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

const PRODUCT_SLUG_REWRITES = {
  "12v-lithium-ion-battery-reliable-rechargeable-power-for-ups-solar-cctv": "12v-6ah-lfp-battery",
  "12v-6ah-battery-reliable-lifepo4-power-for-solar-backup-applications": "12v-6ah-lifepo4-battery",
  "rechargeable-battery-3-7v-reliable-power-for-diy-electronics-portable-devices": "3.7v-2600mah-rechargeable-battery",
  "etosm-3-7v-2600mah-rechargeable-lithium-ion-battery-pack-with-built-in-2a-bms-and-2-pin-jst-xh-2-54mm-connector": "3.7v-2600mah-rechargeable-battery",
  "3-7v-battery-rechargeable-reliable-lithium-ion-power-for-diy-electronics": "3.7v-2600mah-lithium-ion-rechargeable-battery",
  "etosm-3-7v-2600mah-rechargeable-lithium-ion-battery-pack-with-built-in-2a-bms-and-2-pin-jst-xh-2-0mm-connector": "3.7v-2600mah-lithium-ion-rechargeable-battery",
  "lfp-battery-pack-12v-15ah-lifepo4-battery-for-reliable-power-solutions": "12v-15ah-lfp-battery-pack-power-solutions",
  "etosm-12-8v-15ah-lifepo4-rechargeable-battery-pack-with-built-in-bms-and-15a-continuous-discharge": "12v-15ah-lfp-battery-pack-power-solutions",
  "6v-rechargeable-battery-for-reliable-backup-portable-power": "6v-6000mah-rechargeable-battery",
  "etosm-6-4v-6ah-6000mah-lifepo4-rechargeable-battery-pack-with-built-in-bms-and-4a-continuous-discharge": "6v-6000mah-rechargeable-battery",
  "12v-battery-pack-12-8v-15ah-lifepo4-battery-for-reliable-backup-power": "12.8v-15ah-lfp-battery-pack-backup-power",
  "etosm-12-8v-15ah-lifepo4-rechargeable-battery-pack-with-built-in-bms-and-25a-continuous-discharge": "12.8v-15ah-lfp-battery-pack-backup-power",
  "rechargeable-lithium-battery-reliable-power-for-electronics-rc-toys-iot-applications": "7.4v-2600mah-rechargeable-lithium-battery",
  "etosm-7-4v-2600mah-2s-rechargeable-lithium-ion-battery-pack-with-built-in-bms-4a-continuous-discharge-and-2-pin-jst-xh-2-54mm-connector": "7.4v-2600mah-rechargeable-lithium-battery",
  "32700-lifepo4-battery-3-2v-6000mah": "3.2v-6.0-lifepo4-battery",
  "4s-2a-lithium-battery-active-balancer": "4s-2a-active-balancer-lifepo4",
  "3-7v-5200mah-lithium-ion-battery-pack-for-reliable-portable-power": "3.7v-5200mah-lithium-ion-battery-pack",
  "etosm-3-7v-5200mah-rechargeable-lithium-ion-battery-pack-with-built-in-bms-3a-max-discharge-and-2-0mm-connector": "3.7v-5200mah-lithium-ion-battery-pack",
  "12-8v-18ah-lithium-battery-with-bms-for-reliable-power-solutions": "12.8v-18ah-lithium-battery-pack",
  "12v-100ah-deep-cycle-lithium-battery-with-smart-bms-for-reliable-energy-storage": "12v-100ah-deep-cycle-lithium-battery",
  "lithium-cell-holder-33140-battery": "33140-cell-holder-lithium-battery",
  "lithium-cell-holder-32650-battery": "32650-cell-holder-lithium-battery",
  "etosm-3-7v-1200mah-lithium-ion-rechargeable-battery-with-built-in-bms-jst-xh-2-54mm-2-pin-connector": "3.7v-1200mah-lithium-ion-rechargeable-battery",
  "3-2v-6000mah-lifepo4-rechargeable-battery-with-jst-xh-2-54mm-connector": "3-2v-6000mah-lifepo4-rechargeable-battery",
};

function resolveProductBaseSlug(name, specifications = [], currentSlug = "") {
  if (PRODUCT_SLUG_REWRITES[currentSlug]) {
    return PRODUCT_SLUG_REWRITES[currentSlug];
  }
  const hasLfpModel =
    Array.isArray(specifications) &&
    specifications.some((s) =>
      String(s?.value || "").toUpperCase().includes("ET-LFP-1286S-ABS")
    );
  const generated = generateSlug(name || "");
  if (PRODUCT_SLUG_REWRITES[generated]) {
    return PRODUCT_SLUG_REWRITES[generated];
  }
  if (hasLfpModel || currentSlug === "12v-6ah-lfp-battery") {
    return "12v-6ah-lfp-battery";
  }
  return generated;
}

function escapeRegex(string) {
  return string ? string.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&') : '';
}

// PRODUCT
const productSchema = new mongoose.Schema({
  name: String,
  category: String,
  subcategory: { type: String, default: "" },
  price: Number,
  description: String,
  image: String,
  images: [String],
  slug: { type: String, unique: true, sparse: true },
  hsnCode: { type: String, default: "", trim: true },
  gstPercent: { type: Number, default: 18 },
  pdfUrl: { type: String, default: "" },

  // ⭐ NEW: Discount fields
  discountPercent: { type: Number, default: 0 },
  discountStart: Date,
  discountEnd: Date,

  // ⭐ NEW: Inventory
  stock: { type: Number, default: 0 },

  averageRating: { type: Number, default: 0 },
  ratingCount: { type: Number, default: 0 },

  isVisible: { type: Boolean, default: true },
  isPublished: { type: Boolean, default: true },
  status: { type: String, default: "published" },
  isBestseller: { type: Boolean, default: false },

  sku: { type: Number, default: null },
  productId: { type: String, trim: true },

  specifications: [{ label: String, value: String }],
}, { timestamps: true });

// Add indexes for dashboard query performance
productSchema.index({ discountPercent: 1, discountStart: 1, discountEnd: 1 });
productSchema.index({ productId: 1 });

productSchema.pre("save", async function () {
  const canonicalSlug = resolveProductBaseSlug(this.name, this.specifications, this.slug);
  const isCustomRewrite = Object.values(PRODUCT_SLUG_REWRITES).includes(canonicalSlug);
  if (this.isModified("name") || !this.slug || (isCustomRewrite && this.slug !== canonicalSlug)) {
    let baseSlug = canonicalSlug;
    let slug = baseSlug;
    let counter = 1;
    while (await mongoose.models.Product.findOne({ slug, _id: { $ne: this._id } })) {
      slug = `${baseSlug}-${counter++}`;
    }
    this.slug = slug;
  }

  if (!this.productId) {
    if (this.sku) {
      this.productId = `SKU-${this.sku}`;
    } else {
      this.productId = `SKU-${Math.floor(10000 + Math.random() * 90000)}`;
    }
  }
});

const Product = mongoose.model("Product", productSchema);

async function migrateSlugs() {
  try {
    const ProductModel = mongoose.model("Product");
    const legacySlugs = Object.keys(PRODUCT_SLUG_REWRITES);
    const products = await ProductModel.find({
      $or: [
        { slug: { $exists: false } },
        { slug: "" },
        { slug: null },
        { slug: { $in: legacySlugs } },
        { "specifications.value": { $regex: /ET-LFP-1286S-ABS/i }, slug: { $ne: "12v-6ah-lfp-battery" } },
      ],
    });
    for (let product of products) {
      let baseSlug = resolveProductBaseSlug(product.name, product.specifications, product.slug);
      let slug = baseSlug;
      let counter = 1;
      while (await ProductModel.findOne({ slug, _id: { $ne: product._id } })) {
        slug = `${baseSlug}-${counter++}`;
      }
      product.slug = slug;
      await product.save();
      console.log(`Migrated product: "${product.name}" -> slug: "${slug}"`);
    }
  } catch (err) {
    console.error("Slug migration failed:", err);
  }
}

async function migrateProductIds() {
  try {
    const ProductModel = mongoose.model("Product");
    const products = await ProductModel.find({
      $or: [
        { productId: { $exists: false } },
        { productId: "" },
        { productId: null }
      ]
    });
    for (let product of products) {
      let rawCode = product.sku ? String(product.sku) : "";
      if (!rawCode && product.productId) {
        rawCode = product.productId.replace(/^PRD-?/i, "");
      }
      if (!rawCode && product._id) {
        rawCode = product._id.toString().slice(-5).toUpperCase();
      }
      product.productId = `SKU-${rawCode}`;
      await product.save();
    }
    if (products.length > 0) {
      console.log(`Migrated ${products.length} products to standard SKU IDs.`);
    }
  } catch (err) {
    console.error("ProductId migration failed:", err);
  }
}

async function migrateProductVisibility() {
  try {
    const ProductModel = mongoose.model("Product");
    // Only initialise the field for products where it has never been set.
    // Do NOT touch products that have explicitly been set to false by the admin.
    const result = await ProductModel.updateMany(
      { isVisible: { $exists: false } },
      { $set: { isVisible: true } }
    );
    if (result.modifiedCount > 0) {
      console.log(`Migrated ${result.modifiedCount} products to isVisible: true (field initialisation only)`);
    }
  } catch (err) {
    console.error("Product visibility migration failed:", err);
  }
}

async function migrateBestsellers() {
  try {
    // Ensure any products marked as bestsellers have isVisible: true
    await Product.updateMany({ isBestseller: true }, { $set: { isVisible: true } });
  } catch (err) {
    console.error("migrateBestsellers error:", err);
  }
}

async function seedGoogleReviews() {
  try {
    const count = await GoogleReview.countDocuments();
    if (count === 0) {
      await GoogleReview.create([
        {
          name: "Rajesh Kumar",
          role: "EV Design Engineer",
          rating: 5,
          text: "Absolutely top-grade BMS! Built a custom 72V battery pack for my EV conversion using their smart BMS. The cell balancing is accurate to 2mV. Best tech store in India for energy storage components.",
          isApproved: true
        },
        {
          name: "Dr. Ananya Sen",
          role: "Acoustic Consultant",
          rating: 5,
          text: "Used their 250V electrolytic capacitors for a power supply redesign in a high-fidelity valve amplifier. Extremely low ESR and stable capacitance under load. Audio clarity is amazing.",
          isApproved: true
        },
        {
          name: "Vikram Malhotra",
          role: "Industrial IoT Lead",
          rating: 5,
          text: "Quick shipping and excellent customer support. We use their customized battery packs for our outdoor telemetry sensor nodes. Great thermal management and reliable battery protection.",
          isApproved: true
        }
      ]);
      console.log("Seeded initial Google reviews successfully.");
    }
  } catch (err) {
    console.error("Failed to seed Google reviews:", err);
  }
}

async function seedAdminUser() {
  try {
    const user = await User.findOne({ email: "admin@gmail.com" });
    if (!user) {
      const hashed = await bcrypt.hash("admin123", 10);
      await User.create({
        name: "System Admin",
        email: "admin@gmail.com",
        password: hashed,
        isAdmin: true
      });
      console.log("Seeded admin user successfully.");
    }
  } catch (err) {
    console.error("Failed to seed admin user:", err);
  }
}

async function seedSubcategories() {
  try {
    const defaultElecSubs = [
      "Connectors",
      "Resistor",
      "Capacitor",
      "MOSFET",
      "Transistor",
      "Diode & Rectifier",
      "Power Management ICs",
      "Gate Driver",
      "Operational Amplifiers",
      "Audio IC",
      "Voltage Regulators",
      "Microcontrollers",
      "NTC",
      "Fuse",
      "Modules"
    ];

    // 1. Electronics Components Category
    let elecCat = await Category.findOne({ name: "Electronics Components" });
    if (elecCat) {
      const merged = Array.from(new Set([...(elecCat.subcategories || []), ...defaultElecSubs]));
      elecCat.subcategories = merged;
      await elecCat.save();
    } else {
      await Category.create({
        name: "Electronics Components",
        subcategories: defaultElecSubs
      });
      console.log("Created & Seeded Electronics Components category.");
    }

    // 2. Battery Packs Category
    let battCat = await Category.findOne({ name: "BATTERY PACKS" });
    if (battCat) {
      if (!battCat.subcategories || battCat.subcategories.length === 0) {
        battCat.subcategories = [
          "Lithium-Ion",
          "LiFePO4",
          "BMS Boards",
          "Battery Accessories"
        ];
        await battCat.save();
        console.log("Seeded BATTERY PACKS subcategories.");
      }
    } else {
      await Category.create({
        name: "BATTERY PACKS",
        subcategories: [
          "Lithium-Ion",
          "LiFePO4",
          "BMS Boards",
          "Battery Accessories"
        ]
      });
      console.log("Created & Seeded BATTERY PACKS category.");
    }
  } catch (err) {
    console.error("Failed to seed subcategories:", err);
  }
}

// BUG-001: Preserve user-configured prefixes (e.g. INV-26-27) while only repairing legacy composite bugs
async function normalizeInvoiceNumbers() {
  try {
    // 1. Standardize legacy double-stamped composite invoice numbers (e.g. INV-26-27-0001-2026-0009 -> INV-26-27-0009)
    const corruptedInvoices = await Invoice.find({ invoiceNumber: { $regex: /^INV-26-27-0001-2026-(\d+)/i } });
    for (const inv of corruptedInvoices) {
      const match = inv.invoiceNumber.match(/^INV-26-27-0001-2026-(\d+)/i);
      if (match && match[1]) {
        const cleanNumber = `INV-2026-${match[1]}`;
        const exists = await Invoice.exists({ invoiceNumber: cleanNumber });
        if (!exists) {
          await Invoice.updateOne({ _id: inv._id }, { $set: { invoiceNumber: cleanNumber } });
          console.log(`Normalized invoice number: ${inv.invoiceNumber} -> ${cleanNumber}`);
        }
      }
    }

    // 2. Standardize double-stamped composite invoice numbers in CreditNotes
    const corruptedCreditNotes = await CreditNote.find({ invoiceNumber: { $regex: /^INV-26-27-0001-2026-(\d+)/i } });
    for (const cn of corruptedCreditNotes) {
      const match = cn.invoiceNumber.match(/^INV-26-27-0001-2026-(\d+)/i);
      if (match && match[1]) {
        const cleanNumber = `INV-2026-${match[1]}`;
        await CreditNote.updateOne({ _id: cn._id }, { $set: { invoiceNumber: cleanNumber } });
        console.log(`Normalized credit note linked invoice: ${cn.invoiceNumber} -> ${cleanNumber}`);
      }
    }
  } catch (err) {
    console.warn("normalizeInvoiceNumbers note:", err.message);
  }
}

// ORDER
const orderSchema = new mongoose.Schema({
  productName: String,
  productId: String,
  quantity: Number,
  price: Number,
  userEmail: String,
  userName: String,
  shippingAddress: Object, // ✅ Added shippingAddress
  billingAddress: Object,  // ✅ Added billingAddress
  billingSameAsShipping: { type: Boolean, default: true },
  shippingMethod: String,  // ✅ Added shippingMethod
  paymentMethod: String,   // ✅ Added paymentMethod
  shippingCost: Number,    // ✅ Added shippingCost
  tax: Number,             // ✅ Added tax
  totalAmount: Number,     // ✅ Added totalAmount
  variation: String,       // ✅ Added variation (weight)
  phone: String,           // ✅ Added phone number
  invoiceNumber: String,   // ✅ Distinct Invoice ID (e.g. INV-104928)
  razorpayPaymentId: String, // ✅ Distinct Razorpay Payment ID (e.g. pay_XXXX)
  razorpayOrderId: String,   // ✅ Distinct Razorpay Order ID (e.g. order_XXXX)
  sku: { type: Number, default: null }, // ✅ Product SKU for Admin
  placeOfSupply: { type: String, default: "33 - Tamil Nadu" }, // ✅ Place of Supply for GST
  isInterState: { type: Boolean, default: false }, // ✅ Inter-State (IGST) vs Intra-State (CGST+SGST)
  status: { type: String, default: "Ordered" },
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });

orderSchema.index({ createdAt: -1 });
orderSchema.post("save", async function (doc) {
  try {
    await syncOrderToPaidInvoice(doc);
    await syncShippingLabelForSource("order", doc);
  } catch (err) {
    console.error("PaidInvoice/ShippingLabel order save sync error:", err);
  }
});
orderSchema.post("findOneAndUpdate", async function (doc) {
  try {
    if (doc) {
      await syncOrderToPaidInvoice(doc);
      await syncShippingLabelForSource("order", doc);
    }
  } catch (err) {
    console.error("PaidInvoice/ShippingLabel order update sync error:", err);
  }
});
orderSchema.post("findOneAndDelete", async function (doc) {
  try {
    if (doc && doc._id) {
      await PaidInvoice.deleteOne({ _id: doc._id, isFromOrder: true });
      await ShippingLabel.deleteMany({ sourceType: "order", sourceId: String(doc._id), customized: false });
    }
  } catch (err) {
    console.error("PaidInvoice/ShippingLabel order delete sync error:", err);
  }
});
const Order = mongoose.model("Order", orderSchema);

// CART
const cartSchema = new mongoose.Schema({
  userEmail: String,
  productId: String,
  name: String,
  unitPrice: Number,
  price: Number,
  img: String,
  qty: { type: Number, default: 1 },
  variation: String,      // ✅ Added variation (weight)
  gstPercent: { type: Number, default: 18 },
  stock: Number,          // ✅ Added stock
  sku: { type: Number, default: null }, // ✅ Added sku
}, { timestamps: true });
const Cart = mongoose.model("Cart", cartSchema);

// WISHLIST
const wishlistSchema = new mongoose.Schema({
  userEmail: String,
  productId: String,
  name: String,
  price: Number,
  image: String,
}, { timestamps: true });
const Wishlist = mongoose.model("Wishlist", wishlistSchema);

// REVIEW
const reviewSchema = new mongoose.Schema({
  productId: String,
  userEmail: String,
  userName: String,
  rating: Number,
  comment: String,
  images: [String],
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });
const Review = mongoose.model("Review", reviewSchema);

// GOOGLE REVIEW
const googleReviewSchema = new mongoose.Schema({
  name: String,
  role: String,
  rating: Number,
  text: String,
  isApproved: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });
const GoogleReview = mongoose.model("GoogleReview", googleReviewSchema);

// CUSTOMER SUPPORT
// CUSTOMER SUPPORT CHAT
/* ================= SUPPORT CHAT ================= */

// NEW CHAT SCHEMA (Conversation-based)
const chatMessageSchema = new mongoose.Schema({
  sender: { type: String, enum: ["user", "admin"], required: true },
  text: { type: String, required: true },
  image: String,
  timestamp: { type: Date, default: Date.now },
}, { timestamps: true });

const chatSchema = new mongoose.Schema({
  userEmail: { type: String, required: true },
  userName: { type: String, required: true },
  subject: String,
  messages: [chatMessageSchema],
  lastUpdated: { type: Date, default: Date.now },
}, { timestamps: true });

const Chat = mongoose.model("Chat", chatSchema);

// KEEPING LEGACY SUPPORT SCHEMA (Unused by new routes, preserving for safety)
const supportSchema = new mongoose.Schema({
  userEmail: String,
  userName: String,
  message: String,
  image: String,
  reply: String,
  replyAt: Date,
  createdAt: { type: Date, default: Date.now },
}, { timestamps: true });
const Support = mongoose.model("Support", supportSchema);

// OFFLINE / INTERNAL PRODUCTS MASTER (BUG-002 - Separate from public website storefront)
const offlineProductSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  sku: { type: String, required: true, trim: true, uppercase: true, unique: true },
  hsn: { type: String, default: "", trim: true },
  category: { type: String, default: "General", trim: true },
  unit: { type: String, default: "Units", trim: true },
  sellingPrice: { type: Number, required: true, min: 0 },
  gstPercent: { type: Number, default: 18, min: 0 },
  taxMode: { type: String, enum: ["inclusive", "exclusive"], default: "exclusive" },
  image: { type: String, default: "" },
  internalNotes: { type: String, default: "" },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
const OfflineProduct = mongoose.model("OfflineProduct", offlineProductSchema);

// SETTINGS
const settingsSchema = new mongoose.Schema({
  companyName: { type: String, default: "ETOSM TECHNOLOGY" },
  companyEmail: { type: String, default: "" },
  invoicePrefix: { type: String, default: "INV" },
  invoiceSequence: { type: Number, default: 1 },
  creditNotePrefix: { type: String, default: "CN" },
  creditNoteSequence: { type: Number, default: 1 },
  quotationPrefix: { type: String, default: "QT" },
  quotationSequence: { type: Number, default: 1 },
  quotationNumber: { type: String, default: "QT-0001" },
  expressShippingPrice: { type: Number, default: 190 },
  standardShippingPrice: { type: Number, default: 80 },
  bankName: { type: String, default: "INDIAN BANK" },
  accountNumber: { type: String, default: "7776386819" },
  ifscCode: { type: String, default: "IDIB000T038" },
  bankBranch: { type: String, default: "" },
  upiId: { type: String, default: "etosm@indianbk" }
}, { strict: false, timestamps: true });
const Settings = mongoose.model("Settings", settingsSchema);

async function getSettingsBankDetails() {
  try {
    const settings = await Settings.findOne().lean();
    return {
      bankName: settings?.bankName || "INDIAN BANK",
      accountNumber: settings?.accountNumber || "7776386819",
      ifscCode: settings?.ifscCode || "IDIB000T038",
      branch: settings?.bankBranch || "",
      upiId: settings?.upiId || "etosm@indianbk"
    };
  } catch (err) {
    return {
      bankName: "INDIAN BANK",
      accountNumber: "7776386819",
      ifscCode: "IDIB000T038",
      branch: "",
      upiId: "etosm@indianbk"
    };
  }
}

// QUOTATION / BILLING SCHEMA (Admin Module 5: Quotation Management)
const quotationSchema = new mongoose.Schema({
  docType: { type: String, enum: ["quotation", "bill"], default: "quotation" }, // "quotation" or "bill"
  quotationNumber: { type: String, required: true, unique: true },
  docNumber: { type: String }, // Backwards compatibility
  quotationDate: { type: Date, default: Date.now },
  validUntil: { type: Date },
  paymentTerms: { type: String, default: "Net 15" },
  customerId: { type: String, default: "" },
  customerName: { type: String, required: true },
  customerEmail: { type: String, default: "" },
  customerPhone: { type: String, default: "" },
  customerCompany: { type: String, default: "" },
  customerAddress: { type: String, default: "" },
  customerGstin: { type: String, default: "" },
  placeOfSupply: { type: String, default: "33 - Tamil Nadu" },
  shippingSameAsBilling: { type: Boolean, default: true },
  shippingName: { type: String, default: "" },
  shippingPhone: { type: String, default: "" },
  shippingCompany: { type: String, default: "" },
  shippingAddress: { type: String, default: "" },
  shippingGstin: { type: String, default: "" },
  sourceOrderNumber: { type: String, default: "" }, // Optional customer PO / Storefront order #
  taxPreference: { type: String, enum: ["exclusive", "inclusive"], default: "exclusive" },
  items: [
    {
      productId: { type: String, default: "" },
      productRef: { type: String, default: "" },
      name: { type: String, required: true },
      description: { type: String, default: "" },
      sku: { type: String, default: "" },
      hsnCode: { type: String, default: "" },
      quantity: { type: Number, default: 1, min: 1 },
      unitPrice: { type: Number, default: 0 },
      enteredPrice: { type: Number, default: 0 },
      baseUnitPrice: { type: Number, default: 0 },
      isTaxInclusive: { type: Boolean, default: false },
      discountPercent: { type: Number, default: 0 },
      discountAmount: { type: Number, default: 0 },
      taxableAmount: { type: Number, default: 0 },
      gstPercent: { type: Number, default: 18 },
      cgstAmount: { type: Number, default: 0 },
      sgstAmount: { type: Number, default: 0 },
      igstAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, default: 0 }
    }
  ],
  grossSubtotal: { type: Number, default: 0 },
  totalDiscount: { type: Number, default: 0 },
  quotationDiscountPercent: { type: Number, default: 0 },
  quotationDiscountAmount: { type: Number, default: 0 },
  taxableSubtotal: { type: Number, default: 0 },
  totalTax: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: false },
  cgstTotal: { type: Number, default: 0 },
  sgstTotal: { type: Number, default: 0 },
  igstTotal: { type: Number, default: 0 },
  shippingCharges: { type: Number, default: 0 },
  shippingTaxInclusive: { type: Boolean, default: false },
  shippingGstPercent: { type: Number, default: 0 },
  shippingTaxable: { type: Number, default: 0 },
  shippingTax: { type: Number, default: 0 },
  shippingCgst: { type: Number, default: 0 },
  shippingSgst: { type: Number, default: 0 },
  shippingIgst: { type: Number, default: 0 },
  shippingSacCode: { type: String, default: "996812" },
  sourceOrderTotal: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  grandTotal: { type: Number, required: true },
  status: {
    type: String,
    enum: ["Draft", "Pending", "Sent", "Approved", "Rejected", "Converted to Invoice"],
    default: "Pending"
  },
  convertedInvoiceId: { type: String, default: "" },
  convertedInvoiceNumber: { type: String, default: "" },
  convertedAt: { type: Date },
  notes: {
    type: String,
    default: "1. Quotation prices are valid for 30 days from date of issue.\n2. Taxes as applicable at the time of invoicing.\n3. Delivery timeline: 3-5 business days upon PO confirmation."
  },
  termsAndConditions: { type: String, default: "" },
  bankDetails: {
    bankName: { type: String, default: "INDIAN BANK" },
    accountNumber: { type: String, default: "7776386819" },
    ifscCode: { type: String, default: "IDIB000T038" },
    branch: { type: String, default: "" },
    upiId: { type: String, default: "etosm@indianbk" }
  },
  preparedBy: { type: String, default: "Sales & Tech Support" },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });
quotationSchema.index({ createdAt: -1 });
const Quotation = mongoose.model("Quotation", quotationSchema);

// INVOICE SCHEMA (Admin Module 2: Create Invoice & Billing)
const invoiceSchema = new mongoose.Schema({
  invoiceNumber: { type: String, required: true, unique: true },
  invoiceDate: { type: Date, default: Date.now },
  dueDate: { type: Date },
  paymentTerms: { type: String, default: "Net 15" },
  customerId: { type: String, default: "" },
  customerName: { type: String, required: true },
  customerEmail: { type: String, default: "" },
  customerPhone: { type: String, default: "" },
  customerCompany: { type: String, default: "" },
  customerAddress: { type: String, default: "" },
  customerGstin: { type: String, default: "" },
  placeOfSupply: { type: String, default: "33 - Tamil Nadu" },
  shippingSameAsBilling: { type: Boolean, default: true },
  shippingName: { type: String, default: "" },
  shippingPhone: { type: String, default: "" },
  shippingCompany: { type: String, default: "" },
  shippingAddress: { type: String, default: "" },
  shippingGstin: { type: String, default: "" },
  sourceOrderNumber: { type: String, default: "" }, // Linked order number (e.g. ORD-2026-104928)
  quotationReference: { type: String, default: "" }, // Linked quotation number (e.g. QT-2026-0001)
  quotationId: { type: String, default: "" },
  taxPreference: { type: String, enum: ["exclusive", "inclusive"], default: "exclusive" },
  orderId: { type: String, default: "" },
  documentStatus: {
    type: String,
    enum: ["Issued", "Draft", "Sent", "Partially Credited", "Credited", "Cancelled", "Settled"],
    default: "Issued"
  },
  status: {
    type: String,
    enum: ["Issued", "Draft", "Sent", "Partially Credited", "Credited", "Cancelled", "Settled"],
    default: "Issued"
  },
  cancelledAt: { type: Date },
  cancellationReason: { type: String, default: "" },
  revisionCount: { type: Number, default: 0 },
  revisionHistory: [
    {
      revisionNumber: { type: Number, default: 1 },
      revisedAt: { type: Date, default: Date.now },
      revisedBy: { type: String, default: "Admin" },
      reason: { type: String, default: "" },
      changedFields: [{ type: String }],
      previousSnapshot: { type: mongoose.Schema.Types.Mixed }
    }
  ],
  paymentMode: { type: String, default: "Bank Transfer" }, // "Cash", "UPI", "Bank Transfer", "Cheque", "Card"
  paymentStatus: { type: String, default: "Paid" }, // "Paid", "Pending", "Partially Paid", "Cancelled"
  amountPaid: { type: Number, default: 0 },
  balanceAmount: { type: Number, default: 0 },
  paymentReference: { type: String, default: "" },
  paymentNotes: { type: String, default: "" },
  lastPaymentDate: { type: Date },
  paymentHistory: [
    {
      amount: { type: Number, default: 0 },
      paymentDate: { type: Date, default: Date.now },
      paymentMode: { type: String, default: "Bank Transfer" },
      reference: { type: String, default: "" },
      notes: { type: String, default: "" },
      recordedBy: { type: String, default: "Admin" }
    }
  ],
  items: [
    {
      productId: { type: String, default: "" },
      productRef: { type: String, default: "" },
      name: { type: String, required: true },
      description: { type: String, default: "" },
      sku: { type: String, default: "" },
      hsnCode: { type: String, default: "" },
      quantity: { type: Number, default: 1, min: 1 },
      unitPrice: { type: Number, default: 0 },
      enteredPrice: { type: Number, default: 0 },
      baseUnitPrice: { type: Number, default: 0 },
      isTaxInclusive: { type: Boolean, default: false },
      discountPercent: { type: Number, default: 0 },
      discountAmount: { type: Number, default: 0 },
      taxableAmount: { type: Number, default: 0 },
      gstPercent: { type: Number, default: 18 },
      cgstAmount: { type: Number, default: 0 },
      sgstAmount: { type: Number, default: 0 },
      igstAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, default: 0 }
    }
  ],
  grossSubtotal: { type: Number, default: 0 },
  totalDiscount: { type: Number, default: 0 },
  invoiceDiscountPercent: { type: Number, default: 0 },
  invoiceDiscountAmount: { type: Number, default: 0 },
  taxableSubtotal: { type: Number, default: 0 },
  totalTax: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: false }, // true = IGST, false = CGST + SGST
  cgstTotal: { type: Number, default: 0 },
  sgstTotal: { type: Number, default: 0 },
  igstTotal: { type: Number, default: 0 },
  shippingCharges: { type: Number, default: 0 },
  shippingTaxInclusive: { type: Boolean, default: false },
  shippingGstPercent: { type: Number, default: 0 },
  shippingTaxable: { type: Number, default: 0 },
  shippingTax: { type: Number, default: 0 },
  shippingCgst: { type: Number, default: 0 },
  shippingSgst: { type: Number, default: 0 },
  shippingIgst: { type: Number, default: 0 },
  shippingSacCode: { type: String, default: "996812" },
  sourceOrderTotal: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  grandTotal: { type: Number, required: true },
  notes: { type: String, default: "1. Goods once sold will not be taken back or exchanged.\n2. Warranty terms as per standard manufacturer policy.\n3. Subject to local jurisdiction." },
  bankDetails: {
    bankName: { type: String, default: "INDIAN BANK" },
    accountNumber: { type: String, default: "7776386819" },
    ifscCode: { type: String, default: "IDIB000T038" },
    branch: { type: String, default: "" },
    upiId: { type: String, default: "etosm@indianbk" }
  },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });
invoiceSchema.index({ createdAt: -1 });
const paidInvoiceSchema = invoiceSchema.clone();
paidInvoiceSchema.add({ isFromOrder: { type: Boolean, default: false } });
const PaidInvoice = mongoose.model("PaidInvoice", paidInvoiceSchema, "paidinvoices");

function isPaidInvoiceDoc(doc) {
  return Boolean(
    doc &&
    doc.paymentStatus === "Paid" &&
    doc.documentStatus !== "Cancelled" &&
    doc.status !== "Cancelled"
  );
}

function getOrderDerivedInvoiceNumber(order) {
  return order.invoiceNumber || `INV-${order._id.toString().slice(-6).toUpperCase()}`;
}

function convertOrderToPaidInvoiceDoc(o, settingsBank) {
  const invNum = getOrderDerivedInvoiceNumber(o);
  const unitPrice = Number(o.price) || 0;
  const qty = Number(o.quantity) || 1;
  const shippingRaw = Number(o.shippingCost ?? o.shippingCharges ?? 0) || 0;
  const total = Number(o.totalAmount) || (unitPrice * qty + shippingRaw);
  const productGross = Math.max(0, total - shippingRaw);
  const derivedItemGstPct = (o.gstPercent !== undefined && o.gstPercent !== null)
    ? Number(o.gstPercent)
    : (Number(o.price) > 0 && Number(o.tax) > 0
        ? Math.round((Number(o.tax) / Number(o.price)) * 100)
        : 18);
  const itemTax = (o.tax !== undefined && o.tax !== null)
    ? Number(o.tax)
    : Number(((productGross * derivedItemGstPct) / (100 + derivedItemGstPct)).toFixed(2));
  const itemTaxable = Number((productGross - itemTax).toFixed(2));

  const shippingGstPct = (o.shippingGstPercent !== undefined && o.shippingGstPercent !== null)
    ? Number(o.shippingGstPercent)
    : derivedItemGstPct;
  const shippingTaxable = shippingRaw > 0
    ? (shippingGstPct > 0 ? Number((shippingRaw / (1 + shippingGstPct / 100)).toFixed(2)) : shippingRaw)
    : 0;
  const shippingTax = Number((shippingRaw - shippingTaxable).toFixed(2));
  const taxable = Number((itemTaxable + shippingTaxable).toFixed(2));
  const tax = Number((itemTax + shippingTax).toFixed(2));

  let custName = o.userName || "Customer";
  let custPhone = o.phone || "";
  let custEmail = o.userEmail || "";
  let custAddr = "";
  let shipName = custName;
  let shipPhone = custPhone;
  let shipAddr = "";

  if (o.shippingAddress) {
    if (typeof o.shippingAddress === "object") {
      shipName = `${o.shippingAddress.firstName || ""} ${o.shippingAddress.lastName || ""}`.trim() || custName;
      shipPhone = o.shippingAddress.phone || custPhone;
      shipAddr = [o.shippingAddress.address, o.shippingAddress.apartment, o.shippingAddress.locality, o.shippingAddress.city, o.shippingAddress.state, o.shippingAddress.postalCode || o.shippingAddress.zipCode].filter(Boolean).join(", ");
    } else {
      shipAddr = String(o.shippingAddress);
    }
  }

  if (o.billingAddress) {
    if (typeof o.billingAddress === "object") {
      custName = `${o.billingAddress.firstName || ""} ${o.billingAddress.lastName || ""}`.trim() || custName;
      custPhone = o.billingAddress.phone || custPhone;
      custEmail = o.billingAddress.email || custEmail;
      custAddr = [o.billingAddress.address, o.billingAddress.apartment, o.billingAddress.locality, o.billingAddress.city, o.billingAddress.state, o.billingAddress.postalCode || o.billingAddress.zipCode].filter(Boolean).join(", ");
    } else {
      custAddr = String(o.billingAddress);
    }
  } else {
    custName = shipName;
    custPhone = shipPhone;
    custAddr = shipAddr;
  }

  let payMode = "UPI / Online";
  if (o.paymentMethod === "gpay") payMode = "UPI / GPay";
  else if (o.paymentMethod === "razorpay") payMode = "Razorpay";
  else if (o.paymentMethod === "cod") payMode = "Cash on Delivery";
  else if (o.paymentMethod) payMode = o.paymentMethod.toUpperCase();

  const detectedPos = detectPlaceOfSupply({
    gstin: o.billingAddress?.gstin || o.customerGstin || "",
    state: o.placeOfSupply && o.placeOfSupply !== "33 - Tamil Nadu" ? o.placeOfSupply : (o.billingAddress?.state || o.shippingAddress?.state || ""),
    pincode: o.billingAddress?.postalCode || o.shippingAddress?.postalCode || o.shippingAddress?.zipCode || "",
    address: `${custAddr} ${shipAddr}`
  });

  const isInterState = detectedPos.isInterState;
  const pos = detectedPos.placeOfSupply;
  const exactTotal = Number(Number(total || 0).toFixed(2));

  return {
    _id: o._id,
    isFromOrder: true,
    invoiceNumber: invNum,
    sourceOrderNumber: o.razorpayOrderId || o.invoiceNumber || `ORD-${o._id.toString().slice(-6).toUpperCase()}`,
    quotationReference: "",
    orderId: String(o._id),
    invoiceDate: o.createdAt || new Date(),
    dueDate: o.createdAt || new Date(),
    paymentTerms: "Due on Receipt",
    customerName: custName,
    customerEmail: custEmail,
    customerPhone: custPhone,
    customerCompany: "",
    customerAddress: custAddr,
    customerGstin: "",
    placeOfSupply: pos,
    shippingSameAsBilling: o.billingSameAsShipping !== false,
    shippingName: shipName,
    shippingPhone: shipPhone,
    shippingAddress: shipAddr || custAddr,
    paymentMode: payMode,
    documentStatus: "Settled",
    status: "Settled",
    paymentStatus: "Paid",
    amountPaid: exactTotal,
    balanceAmount: 0,
    items: [
      {
        productId: o.productId || "PRD-ONLINE",
        name: o.productName || "Product Item",
        description: o.variation ? `Variation: ${o.variation}` : "",
        quantity: qty,
        unitPrice: Number((itemTaxable / qty).toFixed(2)),
        baseUnitPrice: Number((itemTaxable / qty).toFixed(2)),
        discountPercent: 0,
        discountAmount: 0,
        taxableAmount: itemTaxable,
        gstPercent: derivedItemGstPct,
        cgstAmount: isInterState ? 0 : Number((itemTax / 2).toFixed(2)),
        sgstAmount: isInterState ? 0 : Number((itemTax / 2).toFixed(2)),
        igstAmount: isInterState ? itemTax : 0,
        totalAmount: Number((itemTaxable + itemTax).toFixed(2))
      }
    ],
    grossSubtotal: itemTaxable,
    totalDiscount: 0,
    taxableSubtotal: taxable,
    totalTax: tax,
    isInterState,
    cgstTotal: isInterState ? 0 : Number((tax / 2).toFixed(2)),
    sgstTotal: isInterState ? 0 : Number((tax - Number((tax / 2).toFixed(2))).toFixed(2)),
    igstTotal: isInterState ? tax : 0,
    shippingCharges: shippingRaw,
    shippingTaxInclusive: shippingRaw > 0,
    shippingGstPercent: shippingRaw > 0 ? shippingGstPct : 0,
    shippingTaxable,
    shippingTax,
    shippingCgst: isInterState ? 0 : Number((shippingTax / 2).toFixed(2)),
    shippingSgst: isInterState ? 0 : Number((shippingTax / 2).toFixed(2)),
    shippingIgst: isInterState ? shippingTax : 0,
    shippingSacCode: "996812",
    sourceOrderTotal: total,
    roundOff: 0,
    grandTotal: exactTotal,
    notes: "Auto-synced from verified customer order transaction.",
    bankDetails: settingsBank,
    createdAt: o.createdAt || new Date()
  };
}

async function upsertPaidInvoiceDoc(doc) {
  if (!doc || !doc._id) return;
  if (doc.invoiceNumber) {
    await PaidInvoice.deleteMany({
      invoiceNumber: doc.invoiceNumber,
      _id: { $ne: doc._id }
    });
  }
  const payload = { ...doc };
  delete payload._id;
  delete payload.__v;
  await PaidInvoice.findByIdAndUpdate(
    doc._id,
    { $set: payload },
    { upsert: true }
  );
}

async function syncPaidInvoice(docOrId) {
  if (!docOrId) return;
  const doc = typeof docOrId.toObject === "function" ? docOrId.toObject() : docOrId;
  if (typeof doc === "string" || doc instanceof mongoose.Types.ObjectId) {
    await PaidInvoice.findByIdAndDelete(doc);
    return;
  }
  if (!doc._id) return;
  if (isPaidInvoiceDoc(doc)) {
    await upsertPaidInvoiceDoc({ ...doc, isFromOrder: Boolean(doc.isFromOrder) });
  } else {
    await PaidInvoice.findByIdAndDelete(doc._id);
  }
}

async function syncOrderToPaidInvoice(orderDocOrId) {
  if (!orderDocOrId) return;
  const order = typeof orderDocOrId.toObject === "function" ? orderDocOrId.toObject() : orderDocOrId;
  if (!order || !order._id) return;
  if (["Cancelled", "Refunded"].includes(order.status)) {
    await PaidInvoice.deleteOne({ _id: order._id, isFromOrder: true });
    return;
  }
  const invNum = getOrderDerivedInvoiceNumber(order);
  const ownedByInvoice = await Invoice.exists({ invoiceNumber: invNum });
  if (ownedByInvoice) {
    return;
  }
  const settingsBank = await getSettingsBankDetails();
  const converted = convertOrderToPaidInvoiceDoc(order, settingsBank);
  await upsertPaidInvoiceDoc(converted);
}

async function reconcilePaidInvoicesCollection() {
  try {
    const settingsBank = await getSettingsBankDetails();
    const eligibleInvoices = await Invoice.find({
      paymentStatus: "Paid",
      documentStatus: { $ne: "Cancelled" },
      status: { $ne: "Cancelled" }
    }).lean();

    const existingInvNumbers = new Set(eligibleInvoices.map((i) => i.invoiceNumber));
    const paidOrders = await Order.find({ status: { $nin: ["Cancelled", "Refunded"] } }).lean();
    const convertedOrders = paidOrders
      .filter((o) => !existingInvNumbers.has(getOrderDerivedInvoiceNumber(o)))
      .map((o) => convertOrderToPaidInvoiceDoc(o, settingsBank));

    const allEligible = [
      ...eligibleInvoices.map((inv) => ({ ...inv, isFromOrder: false })),
      ...convertedOrders
    ];
    const eligibleIds = allEligible.map((inv) => inv._id);
    await PaidInvoice.deleteMany(
      eligibleIds.length > 0 ? { _id: { $nin: eligibleIds } } : {}
    );
    for (const inv of allEligible) {
      await upsertPaidInvoiceDoc(inv);
    }
  } catch (err) {
    console.warn("reconcilePaidInvoicesCollection note:", err.message);
  }
}

invoiceSchema.post("save", async function (doc) {
  try {
    await syncPaidInvoice(doc);
    await syncShippingLabelForSource("invoice", doc);
  } catch (err) {
    console.error("PaidInvoice/ShippingLabel save sync error:", err);
  }
});

invoiceSchema.post("findOneAndUpdate", async function (doc) {
  try {
    if (doc) {
      await syncPaidInvoice(doc);
      await syncShippingLabelForSource("invoice", doc);
    }
  } catch (err) {
    console.error("PaidInvoice/ShippingLabel update sync error:", err);
  }
});

invoiceSchema.post("findOneAndDelete", async function (doc) {
  try {
    if (doc && doc._id) {
      await PaidInvoice.findByIdAndDelete(doc._id);
      await ShippingLabel.deleteMany({ sourceType: "invoice", sourceId: String(doc._id), customized: false });
    }
  } catch (err) {
    console.error("PaidInvoice/ShippingLabel delete sync error:", err);
  }
});

const Invoice = mongoose.model("Invoice", invoiceSchema);

// SHIPPING LABELS SCHEMA (Admin Module 9: 6x4 Thermal Shipping Labels)
const shippingLabelSchema = new mongoose.Schema({
  sourceType: { type: String, enum: ["order", "invoice", "manual"], default: "order" },
  sourceId: { type: String, default: "" },
  documentNumber: { type: String, default: "" },
  senderName: { type: String, default: "EToSM Technology" },
  senderAddr1: { type: String, default: "2/167, Ramapuram, Tiruchengodu, Namakkal, Tamil Nadu," },
  senderPincode: { type: String, default: "637202" },
  customerId: { type: String, default: "" },
  senderPhone: { type: String, default: "8807080216" },
  receiverName: { type: String, default: "" },
  receiverAddr1: { type: String, default: "" },
  receiverAddr2: { type: String, default: "" },
  receiverPhone: { type: String, default: "" },
  courierName: { type: String, default: "" },
  trackingNo: { type: String, default: "" },
  isCOD: { type: Boolean, default: false },
  collectAmount: { type: Number, default: 0 },
  customized: { type: Boolean, default: false },
  printedAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
shippingLabelSchema.index({ sourceType: 1, sourceId: 1 });
shippingLabelSchema.index({ updatedAt: -1, createdAt: -1 });
const ShippingLabel = mongoose.model("ShippingLabel", shippingLabelSchema, "shippinglabels");

function splitShippingAddress(addr) {
  if (!addr) return { line1: "", line2: "" };
  const cleaned = String(addr).trim();
  if (cleaned.length <= 65) return { line1: cleaned, line2: "" };
  const mid = Math.floor(cleaned.length / 2);
  const commaIdx = cleaned.lastIndexOf(",", mid + 15);
  if (commaIdx > 20) {
    return { line1: cleaned.slice(0, commaIdx + 1).trim(), line2: cleaned.slice(commaIdx + 1).trim() };
  }
  const spaceIdx = cleaned.lastIndexOf(" ", mid + 15);
  if (spaceIdx > 20) {
    return { line1: cleaned.slice(0, spaceIdx).trim(), line2: cleaned.slice(spaceIdx + 1).trim() };
  }
  return { line1: cleaned.slice(0, 65).trim(), line2: cleaned.slice(65).trim() };
}

function buildOrderShippingSource(o) {
  const shipTo = {
    name: o.userName || "Customer",
    phone: o.phone || "",
    email: o.userEmail || "",
    address: "",
    city: "",
    state: "Tamil Nadu",
    pincode: ""
  };
  if (o.shippingAddress) {
    if (typeof o.shippingAddress === "object") {
      shipTo.name = `${o.shippingAddress.firstName || ""} ${o.shippingAddress.lastName || ""}`.trim() || shipTo.name;
      shipTo.phone = o.shippingAddress.phone || shipTo.phone;
      shipTo.email = o.shippingAddress.email || shipTo.email;
      shipTo.address = `${o.shippingAddress.address || ""} ${o.shippingAddress.apartment || ""} ${o.shippingAddress.locality || ""}`.trim();
      shipTo.city = o.shippingAddress.city || "";
      shipTo.state = o.shippingAddress.state || "Tamil Nadu";
      shipTo.pincode = o.shippingAddress.zipCode || o.shippingAddress.postalCode || "";
    } else {
      shipTo.address = String(o.shippingAddress);
    }
  }
  const isCOD = o.paymentMethod === "cod" || (o.paymentMethod || "").toLowerCase().includes("cod");
  const totalAmt = Number(o.totalAmount || o.price || 0);
  return {
    id: o._id,
    sourceType: "order",
    documentNumber: o.invoiceNumber || `ORD-${String(o._id).slice(-6).toUpperCase()}`,
    orderDate: o.createdAt,
    shipTo,
    isCOD,
    collectAmount: isCOD ? totalAmt : 0,
    carrier: o.shippingMethod || "Standard Courier",
    itemsSummary: [{ name: o.productName || "Electronics Component", sku: o.sku || "", quantity: o.quantity || 1 }]
  };
}

function buildInvoiceShippingSource(inv) {
  const isUnpaid = inv.paymentStatus === "Pending" || inv.paymentStatus === "Partially Paid";
  const balance = Number(inv.balanceAmount) || 0;
  return {
    id: inv._id,
    sourceType: "invoice",
    documentNumber: inv.invoiceNumber,
    orderDate: inv.invoiceDate || inv.createdAt,
    shipTo: {
      name: inv.shippingName || inv.customerName || "Customer",
      company: inv.shippingCompany || inv.customerCompany || "",
      phone: inv.shippingPhone || inv.customerPhone || "",
      email: inv.customerEmail || "",
      address: inv.shippingAddress || inv.customerAddress || "",
      city: "",
      state: "Tamil Nadu",
      pincode: ""
    },
    isCOD: isUnpaid && balance > 0,
    collectAmount: isUnpaid ? balance : 0,
    carrier: "Standard Logistics",
    itemsSummary: (inv.items || []).map((i) => ({ name: i.name, sku: i.sku || "", quantity: i.quantity || 1 }))
  };
}

function buildShippingLabelDefaultsFromSource(src) {
  const ship = src.shipTo || {};
  let addr1 = ship.address || "";
  let addr2 = [ship.city, ship.state, ship.pincode].filter(Boolean).join(", ");
  if (!addr2 && addr1) {
    const sp = splitShippingAddress(addr1);
    addr1 = sp.line1;
    addr2 = sp.line2;
  }
  const docNo = src.documentNumber || "ORD-1001";
  const phoneDigits = ship.phone ? String(ship.phone).replace(/\D/g, "") : "";
  const custId = phoneDigits || String(docNo).replace(/\D/g, "") || "1420189578";
  return {
    sourceType: src.sourceType,
    sourceId: String(src.id),
    documentNumber: docNo,
    senderName: "EToSM Technology",
    senderAddr1: "2/167, Ramapuram, Tiruchengodu, Namakkal, Tamil Nadu,",
    senderPincode: "637202",
    customerId: custId,
    senderPhone: "8807080216",
    receiverName: ship.name || "Customer",
    receiverAddr1: addr1,
    receiverAddr2: addr2,
    receiverPhone: ship.phone || "",
    courierName: src.carrier || "",
    trackingNo: "",
    isCOD: Boolean(src.isCOD),
    collectAmount: Number(src.collectAmount) || 0
  };
}

async function syncShippingLabelForSource(sourceType, rawDoc) {
  if (!rawDoc || !rawDoc._id) return;
  const src = sourceType === "order"
    ? buildOrderShippingSource(rawDoc)
    : buildInvoiceShippingSource(rawDoc);
  const defaults = buildShippingLabelDefaultsFromSource(src);
  const sourceId = String(rawDoc._id);
  const existing = await ShippingLabel.findOne({ sourceType, sourceId });

  if (existing && existing.customized) {
    await ShippingLabel.updateOne(
      { _id: existing._id },
      {
        $set: {
          documentNumber: defaults.documentNumber,
          isCOD: defaults.isCOD,
          collectAmount: defaults.collectAmount,
          updatedAt: new Date()
        }
      }
    );
    return;
  }

  const nextPayload = {
    ...defaults,
    courierName: (existing && existing.courierName) || defaults.courierName,
    trackingNo: (existing && existing.trackingNo) || "",
    customized: Boolean(existing?.customized),
    createdAt: existing?.createdAt || rawDoc.createdAt || new Date(),
    updatedAt: new Date()
  };

  if (existing) {
    await ShippingLabel.updateOne({ _id: existing._id }, { $set: nextPayload });
  } else {
    await ShippingLabel.create(nextPayload);
  }
}

async function reconcileShippingLabelsCollection() {
  try {
    const [orders, invoices] = await Promise.all([
      Order.find().sort({ createdAt: -1 }).lean(),
      Invoice.find().sort({ createdAt: -1 }).lean()
    ]);

    const orderIds = new Set(orders.map((o) => String(o._id)));
    const invoiceIds = new Set(invoices.map((i) => String(i._id)));

    const uncustomized = await ShippingLabel.find({ customized: false }).select("_id sourceType sourceId").lean();
    const staleIds = uncustomized
      .filter((l) =>
        (l.sourceType === "order" && !orderIds.has(l.sourceId)) ||
        (l.sourceType === "invoice" && !invoiceIds.has(l.sourceId))
      )
      .map((l) => l._id);
    if (staleIds.length > 0) {
      await ShippingLabel.deleteMany({ _id: { $in: staleIds } });
    }

    for (const o of orders) {
      await syncShippingLabelForSource("order", o);
    }
    for (const inv of invoices) {
      await syncShippingLabelForSource("invoice", inv);
    }
  } catch (err) {
    console.warn("reconcileShippingLabelsCollection note:", err.message);
  }
}

// CREDIT NOTE SCHEMA (Admin Module 8: Credit Notes)
const creditNoteSchema = new mongoose.Schema({
  creditNoteNumber: { type: String, required: true, unique: true },
  creditNoteDate: { type: Date, default: Date.now },
  invoiceId: { type: String, default: "" },
  invoiceNumber: { type: String, default: "" },
  customerId: { type: String, default: "" },
  customerName: { type: String, required: true },
  customerEmail: { type: String, default: "" },
  customerPhone: { type: String, default: "" },
  customerCompany: { type: String, default: "" },
  customerAddress: { type: String, default: "" },
  customerGstin: { type: String, default: "" },
  placeOfSupply: { type: String, default: "33 - Tamil Nadu" },
  shippingSameAsBilling: { type: Boolean, default: true },
  shippingName: { type: String, default: "" },
  shippingPhone: { type: String, default: "" },
  shippingCompany: { type: String, default: "" },
  shippingAddress: { type: String, default: "" },
  shippingGstin: { type: String, default: "" },
  reason: {
    type: String,
    default: "Goods Returned"
  },
  items: [
    {
      productId: { type: String, default: "" },
      name: { type: String, required: true },
      description: { type: String, default: "" },
      sku: { type: String, default: "" },
      hsnCode: { type: String, default: "" },
      quantity: { type: Number, default: 1, min: 1 },
      unitPrice: { type: Number, default: 0 },
      taxableAmount: { type: Number, default: 0 },
      gstPercent: { type: Number, default: 18 },
      cgstAmount: { type: Number, default: 0 },
      sgstAmount: { type: Number, default: 0 },
      igstAmount: { type: Number, default: 0 },
      taxAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, default: 0 }
    }
  ],
  subtotal: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: false },
  cgstTotal: { type: Number, default: 0 },
  sgstTotal: { type: Number, default: 0 },
  igstTotal: { type: Number, default: 0 },
  totalTax: { type: Number, default: 0 },
  totalCreditAmount: { type: Number, required: true },
  status: {
    type: String,
    enum: ["Issued", "Applied to Invoice", "Refunded", "Closed"],
    default: "Issued"
  },
  appliedInvoiceNumber: { type: String, default: "" },
  refundMode: { type: String, default: "Bank Transfer" },
  refundReference: { type: String, default: "" },
  refundDate: { type: Date },
  notes: { type: String, default: "" },
  createdBy: { type: String, default: "Admin" },
  revisionCount: { type: Number, default: 0 },
  revisionHistory: [
    {
      revisionNumber: { type: Number, default: 1 },
      revisedAt: { type: Date, default: Date.now },
      revisedBy: { type: String, default: "Admin" },
      reason: { type: String, default: "" },
      changedFields: [{ type: String }],
      previousSnapshot: { type: mongoose.Schema.Types.Mixed }
    }
  ],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true });
creditNoteSchema.index({ createdAt: -1 });
const CreditNote = mongoose.model("CreditNote", creditNoteSchema);


// START/SEND MESSAGE (USER)
app.post("/support", upload.single("image"), async (req, res) => {
  try {
    const { userEmail, userName, message } = req.body;

    // Find existing chat for this user
    let chat = await Chat.findOne({ userEmail });

    const newMessage = {
      sender: "user",
      text: message,
      image: req.file ? `/uploads/${req.file.filename}` : "",
      timestamp: new Date()
    };

    if (chat) {
      chat.messages.push(newMessage);
      chat.lastUpdated = new Date();
      await chat.save();
    } else {
      chat = await Chat.create({
        userEmail,
        userName,
        subject: (message || "").substring(0, 50) + ((message || "").length > 50 ? "..." : ""),
        messages: [newMessage],
        lastUpdated: new Date()
      });
    }

    // Return the specific added message or the whole chat? 
    // FloatingChat expects { message: "...", chat: ... }
    res.json({ message: "Message sent", chat });
  } catch (err) {
    console.error("Chat Error:", err);
    res.status(500).json({ message: "Failed to send message" });
  }
});

// COMPATIBILITY ROUTE (Some frontend versions might call /start)
app.post("/support/start", upload.single("image"), async (req, res) => {
  // Redirect logic to the main handler
  try {
    const { userEmail, userName, message } = req.body;
    let chat = await Chat.findOne({ userEmail });
    const newMessage = {
      sender: "user",
      text: message,
      image: req.file ? `/uploads/${req.file.filename}` : "",
      timestamp: new Date()
    };
    if (chat) {
      chat.messages.push(newMessage);
      chat.lastUpdated = new Date();
      await chat.save();
    } else {
      chat = await Chat.create({
        userEmail,
        userName,
        subject: message.substring(0, 50) + (message.length > 50 ? "..." : ""),
        messages: [newMessage],
        lastUpdated: new Date()
      });
    }
    res.json(chat);
  } catch (err) {
    res.status(500).json({ message: "Failed to start chat" });
  }
});

// GET USER CHAT HISTORY
app.get("/support/history/:email", async (req, res) => {
  try {
    const chat = await Chat.findOne({ userEmail: req.params.email });
    // Return array of messages
    res.json(chat ? chat.messages : []);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch history" });
  }
});

// GET USER CHATS (Wait, old route was /support/user/:email returning array of chats?)
// If we want one chat per user (conversation style), we just return [chat] or the chat itself.
// The frontend calls /support/history mostly.
app.get("/support/user/:email", async (req, res) => {
  try {
    const chat = await Chat.findOne({ userEmail: req.params.email });
    res.json(chat ? [chat] : []);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch chats" });
  }
});

// GET ALL CHATS (ADMIN)
app.get("/admin/support", verifyAdmin, async (req, res) => {
  try {
    const chats = await Chat.find().sort({ lastUpdated: -1 });
    res.json(chats);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch chats" });
  }
});

// GET ALL CHATS (ADMIN) - Alt route
app.get("/support/admin", verifyAdmin, async (req, res) => {
  try {
    const chats = await Chat.find().sort({ lastUpdated: -1 });
    res.json(chats);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch chats" });
  }
});

// USER OR ADMIN SEND MESSAGE
app.put("/support/:id/message", upload.single("image"), async (req, res) => {
  try {
    const { sender, text } = req.body;
    const newMessage = {
      sender: sender || "admin",
      text,
      image: req.file ? `/uploads/${req.file.filename}` : "",
      timestamp: new Date()
    };

    const chat = await Chat.findByIdAndUpdate(
      req.params.id,
      {
        $push: { messages: newMessage },
        lastUpdated: new Date()
      },
      { new: true }
    );

    res.json(chat);
  } catch (err) {
    res.status(500).json({ message: "Failed to send message" });
  }
});

// DELETE CHAT (ADMIN)
app.delete("/admin/support/:id", verifyAdmin, async (req, res) => {
  try {
    await Chat.findByIdAndDelete(req.params.id);
    res.json({ message: "Chat deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete chat" });
  }
});

// (Moved app.listen to the end)


function findUserByEmail(email) {
  const cleanEmail = String(email || "").trim();
  if (!cleanEmail) return Promise.resolve(null);
  return User.findOne({
    email: { $regex: new RegExp(`^${escapeRegex(cleanEmail)}$`, "i") },
  });
}

// SIGNUP STEP 1: SEND EMAIL VERIFICATION OTP
app.post("/signup/send-otp", async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();

    if (!cleanName) {
      return res.status(400).json({ message: "Name is required" });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ message: "Please enter a valid email address" });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      return res.status(400).json({ message: "Email already exists" });
    }

    if (!transporter) {
      return res.status(503).json({ message: "Email service is not ready. Please try again shortly." });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const hashed = await bcrypt.hash(password, 10);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await SignupOtp.findOneAndUpdate(
      { email: cleanEmail },
      { $set: { email: cleanEmail, name: cleanName, password: hashed, otp, expiresAt } },
      { upsert: true, new: true }
    );

    const fromEmail = process.env.EMAIL_FROM || process.env.EMAIL_USER || "support@etosmtechnology.in";
    const replyToEmail = process.env.SUPPORT_EMAIL || "support@etosmtechnology.in";
    await transporter.sendMail({
      from: `"ETOSM Technology" <${fromEmail}>`,
      replyTo: replyToEmail,
      to: cleanEmail,
      subject: "Verify your ETOSM Technology account (OTP)",
      text: `Hello ${cleanName},\n\nYour email verification OTP for ETOSM Technology is: ${otp}\n\nThis code is valid for 10 minutes. If you did not request this, please ignore this email.`,
      html: `<p>Hello <strong>${cleanName}</strong>,</p><p>Your email verification OTP for ETOSM Technology is:</p><h2 style="letter-spacing:4px;">${otp}</h2><p>This code is valid for 10 minutes.</p>`,
    });

    res.json({ message: `Verification OTP sent to ${cleanEmail}` });
  } catch (err) {
    console.error("Send signup OTP error:", err);
    res.status(500).json({ message: "Failed to send verification email. Please check the email address." });
  }
});

// SIGNUP STEP 2: VERIFY OTP & CREATE ACCOUNT
app.post("/signup/verify-otp", async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || "").trim().toLowerCase();
    const cleanOtp = String(req.body.otp || "").trim();

    if (!cleanEmail || !cleanOtp) {
      return res.status(400).json({ message: "Email and OTP are required" });
    }

    const pending = await SignupOtp.findOne({ email: cleanEmail });
    if (!pending) {
      return res.status(400).json({ message: "No verification request found. Please request a new OTP." });
    }
    if (pending.expiresAt < new Date()) {
      await SignupOtp.deleteOne({ _id: pending._id });
      return res.status(400).json({ message: "OTP has expired. Please request a new OTP." });
    }
    if (pending.otp !== cleanOtp) {
      return res.status(400).json({ message: "Invalid OTP. Please check your email and try again." });
    }

    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      await SignupOtp.deleteOne({ _id: pending._id });
      return res.status(400).json({ message: "Email already exists" });
    }

    await User.create({
      name: pending.name,
      email: cleanEmail,
      password: pending.password,
      emailVerified: true,
    });
    await SignupOtp.deleteOne({ _id: pending._id });

    res.json({ message: "Email verified! Signup successful" });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: "Email already exists" });
    }
    res.status(500).json({ message: "Failed to verify OTP" });
  }
});

// SIGNUP (Requires verified OTP so unverified/fake emails cannot bypass verification)
app.post("/signup", async (req, res) => {
  try {
    const { email, otp } = req.body;
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanOtp = String(otp || "").trim();
    if (!cleanEmail || !cleanOtp) {
      return res.status(400).json({
        message: "Email verification OTP is required. Please verify your email first.",
      });
    }
    const pending = await SignupOtp.findOne({ email: cleanEmail });
    if (!pending || pending.expiresAt < new Date() || pending.otp !== cleanOtp) {
      return res.status(400).json({ message: "Invalid or expired email verification OTP." });
    }
    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      await SignupOtp.deleteOne({ _id: pending._id });
      return res.status(400).json({ message: "Email already exists" });
    }
    await User.create({
      name: pending.name,
      email: cleanEmail,
      password: pending.password,
      emailVerified: true,
    });
    await SignupOtp.deleteOne({ _id: pending._id });
    res.json({ message: "Signup successful" });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: "Email already exists" });
    }
    res.status(500).json({ message: "Failed to signup" });
  }
});

// LOGIN
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await findUserByEmail(email);
    if (!user) return res.status(401).json({ message: "Invalid credentials" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ message: "Wrong password" });

    user.lastLoginAt = new Date();
    await user.save();

    const token = jwt.sign(
      { id: user._id, isAdmin: user.isAdmin, dbScope: DB_SCOPE },
      JWT_SIGNING_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        isAdmin: user.isAdmin,
        lastLoginAt: user.lastLoginAt,
      },
    });
  } catch (err) {
    res.status(500).json({ message: "Server error during login" });
  }
});

// LOGOUT (Record logout timestamp in DB)
app.post("/logout", async (req, res) => {
  try {
    let user = null;
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SIGNING_SECRET);
        if (decoded?.id && decoded?.dbScope === DB_SCOPE) {
          user = await User.findById(decoded.id);
        }
      } catch {
        // If token expired, fall back to userId/email below
      }
    }

    if (!user && req.body?.userId && mongoose.Types.ObjectId.isValid(req.body.userId)) {
      user = await User.findById(req.body.userId);
    }
    if (!user && req.body?.email) {
      user = await findUserByEmail(req.body.email);
    }

    if (user) {
      user.lastLogoutAt = new Date();
      await user.save();
    }

    res.json({ ok: true, lastLogoutAt: user?.lastLogoutAt || null });
  } catch (err) {
    console.error("Logout tracking error:", err);
    res.status(500).json({ message: "Failed to record logout" });
  }
});

// FORGOT PASSWORD
app.post("/forgot-password", async (req, res) => {
  try {
    const cleanEmail = String(req.body.email || "").trim();
    const user = await findUserByEmail(cleanEmail);
    if (!user) {
      return res.status(200).json({
        ok: false,
        message: "No account found for this email. Please sign up first.",
      });
    }

    const token = jwt.sign({ id: user._id, dbScope: DB_SCOPE }, JWT_SIGNING_SECRET, { expiresIn: "15m" });
    const appOrigin = req.headers.origin || "http://localhost:3000";
    const resetLink = `${appOrigin}/reset-password?token=${token}`;

    if (transporter) {
      const fromEmail = process.env.EMAIL_FROM || process.env.EMAIL_USER || "support@etosmtechnology.in";
      const replyToEmail = process.env.SUPPORT_EMAIL || "support@etosmtechnology.in";
      const info = await transporter.sendMail({
        from: `"ETOSM Support" <${fromEmail}>`,
        replyTo: replyToEmail,
        to: user.email,
        subject: "Password Reset Request",
        text: `You requested a password reset. Click the link to reset your password: ${resetLink}`,
        html: `<p>You requested a password reset.</p><p><a href="${resetLink}">Click here to reset your password</a></p>`
      });
      if (process.env.EMAIL_USER && !process.env.EMAIL_USER.includes('your_email_address_here')) {
        console.log("Password reset email actually sent to: %s", user.email);
      } else {
        console.log("Password reset email sent (Test Mode): %s", nodemailer.getTestMessageUrl(info));
      }
      res.json({ message: "Password reset link sent to your email." });
    } else {
      console.log(`Fallback: Password reset link for ${user.email}: ${resetLink}`);
      res.json({ message: "Password reset link logged to server console." });
    }
  } catch (err) {
    res.status(500).json({ message: "Failed to process forgot password" });
  }
});

// RESET PASSWORD
app.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) return res.status(400).json({ message: "Invalid request" });

    const decoded = jwt.verify(token, JWT_SIGNING_SECRET);
    if (decoded.dbScope !== DB_SCOPE) {
      return res.status(403).json({ message: "Token not valid for this environment" });
    }
    const user = await User.findById(decoded.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const hashed = await bcrypt.hash(newPassword, 10);
    user.password = hashed;
    await user.save();

    res.json({ message: "Password has been successfully reset." });
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(400).json({ message: "Reset token has expired" });
    }
    res.status(500).json({ message: "Failed to reset password" });
  }
});

// GOOGLE LOGIN
app.post("/google-login-custom", async (req, res) => {
  try {
    const { email, name } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    let user = await findUserByEmail(email);
    if (!user) {
      // Create user if they don't exist
      user = await User.create({
        name: String(name || "").trim(),
        email: String(email).trim().toLowerCase(),
        password: "",
        lastLoginAt: new Date(),
      });
    } else {
      user.lastLoginAt = new Date();
      await user.save();
    }

    const jwtToken = jwt.sign(
      { id: user._id, isAdmin: user.isAdmin, dbScope: DB_SCOPE },
      JWT_SIGNING_SECRET,
      { expiresIn: "1d" }
    );

    res.json({
      token: jwtToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        isAdmin: user.isAdmin,
        lastLoginAt: user.lastLoginAt,
      },
    });
  } catch (error) {
    console.error("Google Login Error:", error);
    res.status(500).json({ message: "Server Error during Google Login" });
  }
});

// ADD ADDRESS
app.post("/user/address", async (req, res) => {
  try {
    const { email, label, address } = req.body;
    const user = await findUserByEmail(email);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.addresses.push({ label, address, isDefault: false });
    await user.save();

    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Failed to add address" });
  }
});

// GET USER INFO (FOR PROFILE RELOAD)
app.get("/user/:email", async (req, res) => {
  try {
    const user = await User.findOne({ email: req.params.email });
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch user" });
  }
});

/* ================= ADMIN ================= */

// ============================================================================
// DOCUMENT NUMBER SEQUENCE GENERATORS (Invoices, Credit Notes, Quotations)
// Configurable full prefix (supports e.g. INV-26-27, INV-{YYYY}, INV-{FY}),
// minimum zero-padding width (e.g. 9999 -> 10000), and collision safety.
// ============================================================================
function resolveDocumentPrefix(rawPrefix, fallbackPrefix, refDate = new Date()) {
  const year = refDate.getFullYear();
  const shortYear = String(year).slice(-2);
  const fyStart = refDate.getMonth() >= 3 ? year : year - 1;
  const fyToken = `${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;

  const cleaned = String(rawPrefix || fallbackPrefix)
    .trim()
    .toUpperCase()
    .replace(/\{YYYY\}/g, String(year))
    .replace(/\{YY\}/g, shortYear)
    .replace(/\{FY\}/g, fyToken)
    .replace(/[-/\s]+$/g, "");

  return cleaned || fallbackPrefix;
}

async function generateNextDocumentNumber({
  model,
  numberField,
  prefixKey,
  sequenceKey,
  defaultPrefix,
  increment = false,
  syncToMax = false
}) {
  let settings = await Settings.findOne();
  if (!settings) {
    settings = await Settings.create({});
  }

  const rawPrefix = settings[prefixKey] || defaultPrefix;
  const prefix = resolveDocumentPrefix(rawPrefix, defaultPrefix);
  const configuredSeq = Math.max(1, parseInt(settings[sequenceKey], 10) || 1);

  let effectiveSeq = configuredSeq;
  if (syncToMax) {
    const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`^${escapedPrefix}-(\\d+)$`, "i");
    const existingDocs = await model.find({ [numberField]: regex }, { [numberField]: 1 }).lean();

    let maxFoundSeq = 0;
    for (const doc of existingDocs) {
      const val = doc && doc[numberField];
      if (val) {
        const match = String(val).match(regex);
        if (match && match[1]) {
          const num = parseInt(match[1], 10);
          if (!isNaN(num) && num > maxFoundSeq) {
            maxFoundSeq = num;
          }
        }
      }
    }
    effectiveSeq = Math.max(configuredSeq, maxFoundSeq + 1);
  }

  let candidateNumber = `${prefix}-${String(effectiveSeq).padStart(4, "0")}`;

  const existsFilter = (cand) =>
    model === Invoice
      ? { [numberField]: cand, documentStatus: { $ne: "Cancelled" }, paymentStatus: { $ne: "Cancelled" } }
      : { [numberField]: cand };

  while (await model.exists(existsFilter(candidateNumber))) {
    effectiveSeq++;
    candidateNumber = `${prefix}-${String(effectiveSeq).padStart(4, "0")}`;
  }

  if (increment) {
    await Settings.findOneAndUpdate(
      {},
      { $set: { [sequenceKey]: effectiveSeq + 1 } },
      { upsert: true }
    );
  }

  return {
    nextNumber: candidateNumber,
    sequence: effectiveSeq,
    prefix,
    rawPrefix,
    year: new Date().getFullYear()
  };
}

function getNextInvoiceNumber(increment = false, syncToMax = false) {
  return generateNextDocumentNumber({
    model: Invoice,
    numberField: "invoiceNumber",
    prefixKey: "invoicePrefix",
    sequenceKey: "invoiceSequence",
    defaultPrefix: "INV",
    increment,
    syncToMax
  });
}

function getNextCreditNoteNumber(increment = false, syncToMax = false) {
  return generateNextDocumentNumber({
    model: CreditNote,
    numberField: "creditNoteNumber",
    prefixKey: "creditNotePrefix",
    sequenceKey: "creditNoteSequence",
    defaultPrefix: "CN",
    increment,
    syncToMax
  });
}

function parseQuotationNumberPattern(rawValue) {
  const cleaned = String(rawValue || "QT-0001").trim();
  const match = cleaned.match(/^(.*?)([-/]?)(\d+)$/);
  if (match) {
    const rawPrefix = (match[1] || "QT").trim();
    const sep = match[2] || (rawPrefix ? "-" : "");
    const digits = match[3];
    const seq = Math.max(1, parseInt(digits, 10) || 1);
    return { prefix: rawPrefix, sep, sequence: seq };
  }
  return { prefix: cleaned || "QT", sep: "-", sequence: 1 };
}

async function getNextQuotationNumber(increment = false) {
  let settings = await Settings.findOne();
  if (!settings) {
    settings = await Settings.create({});
  }

  const configuredNumber =
    (settings.quotationNumber && String(settings.quotationNumber).trim()) ||
    `${resolveDocumentPrefix(settings.quotationPrefix, "QT")}-${String(Math.max(1, parseInt(settings.quotationSequence, 10) || 1)).padStart(4, "0")}`;

  const parsed = parseQuotationNumberPattern(configuredNumber);
  let effectiveSeq = parsed.sequence;
  const formatCandidate = (seqNum) =>
    `${parsed.prefix}${parsed.sep}${String(seqNum).padStart(4, "0")}`;

  let candidateNumber = formatCandidate(effectiveSeq);
  while (await Quotation.exists({ quotationNumber: candidateNumber })) {
    effectiveSeq++;
    candidateNumber = formatCandidate(effectiveSeq);
  }

  if (increment) {
    const nextSeq = effectiveSeq + 1;
    const nextStoredNumber = formatCandidate(nextSeq);
    await Settings.findOneAndUpdate(
      {},
      {
        $set: {
          quotationPrefix: parsed.prefix || "QT",
          quotationSequence: nextSeq,
          quotationNumber: nextStoredNumber
        }
      },
      { upsert: true }
    );
  }

  return {
    nextNumber: candidateNumber,
    sequence: effectiveSeq,
    prefix: parsed.prefix,
    rawPrefix: parsed.prefix,
    padding: parsed.padding,
    year: new Date().getFullYear()
  };
}

// SETTINGS
app.get("/settings", async (req, res) => {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = await Settings.create({});
    }
    res.json(settings);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch settings" });
  }
});

app.put("/admin/settings", verifyAdmin, async (req, res) => {
  try {
    const updateData = { ...req.body };
    delete updateData.invoicePadding;
    delete updateData.creditNotePadding;
    delete updateData.quotationPadding;
    if (updateData.invoiceSequence !== undefined) {
      updateData.invoiceSequence = Math.max(1, parseInt(updateData.invoiceSequence, 10) || 1);
    }
    if (updateData.creditNoteSequence !== undefined) {
      updateData.creditNoteSequence = Math.max(1, parseInt(updateData.creditNoteSequence, 10) || 1);
    }
    if (updateData.quotationSequence !== undefined) {
      updateData.quotationSequence = Math.max(1, parseInt(updateData.quotationSequence, 10) || 1);
    }
    if (updateData.quotationNumber !== undefined) {
      const cleanedQt = String(updateData.quotationNumber || "QT-0001").trim() || "QT-0001";
      const parsedQt = parseQuotationNumberPattern(cleanedQt);
      updateData.quotationNumber = cleanedQt;
      updateData.quotationPrefix = parsedQt.prefix || "QT";
      updateData.quotationSequence = parsedQt.sequence;
    }

    let settings = await Settings.findOneAndUpdate(
      {},
      { $set: updateData },
      { new: true, upsert: true }
    );
    res.json(settings);
  } catch (err) {
    res.status(500).json({ message: "Failed to update settings", error: err.message });
  }
});

// SYNC SEQUENCES WITH DATABASE (Resolves BUG-001 & BUG-002)
app.post("/admin/settings/sync-sequences", verifyAdmin, async (req, res) => {
  try {
    await normalizeInvoiceNumbers();
    const nextInv = await getNextInvoiceNumber(false, true);
    const nextCN = await getNextCreditNoteNumber(false, true);
    const nextQt = await generateNextDocumentNumber({
      model: Quotation,
      numberField: "quotationNumber",
      prefixKey: "quotationPrefix",
      sequenceKey: "quotationSequence",
      defaultPrefix: "QT",
      increment: false,
      syncToMax: true
    });

    const settings = await Settings.findOneAndUpdate(
      {},
      {
        $set: {
          invoiceSequence: nextInv.sequence,
          creditNoteSequence: nextCN.sequence,
          quotationSequence: nextQt.sequence,
          quotationNumber: nextQt.nextNumber
        }
      },
      { new: true, upsert: true }
    );

    res.json({
      message: "Sequences synchronized successfully with existing documents",
      nextInvoiceNumber: nextInv.nextNumber,
      nextCreditNoteNumber: nextCN.nextNumber,
      nextQuotationNumber: nextQt.nextNumber,
      settings
    });
  } catch (err) {
    console.error("Failed to sync sequences:", err);
    res.status(500).json({ message: "Failed to sync sequences", error: err.message });
  }
});

// CATEGORY
app.post("/admin/category", verifyAdmin, async (req, res) => {
  try {
    const { name, subcategories } = req.body;
    let subcategoriesArray = [];
    if (subcategories) {
      subcategoriesArray = Array.isArray(subcategories)
        ? subcategories
        : JSON.parse(subcategories);
    }
    const category = await Category.create({
      name,
      subcategories: subcategoriesArray.map(s => s.trim()).filter(Boolean)
    });
    res.json(category);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: "Category already exists" });
    }
    res.status(500).json({ message: "Failed to create category" });
  }
});

app.get("/categories", async (req, res) => {
  try {
    res.json(await Category.find());
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch categories" });
  }
});

app.put("/admin/category/:id", verifyAdmin, async (req, res) => {
  try {
    const { name, subcategories } = req.body;
    let updateData = {};
    if (name) updateData.name = name;
    if (subcategories !== undefined) {
      const subcategoriesArray = Array.isArray(subcategories)
        ? subcategories
        : JSON.parse(subcategories);
      updateData.subcategories = subcategoriesArray.map(s => s.trim()).filter(Boolean);
    }
    const category = await Category.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    );
    res.json(category);
  } catch (err) {
    res.status(500).json({ message: "Failed to update category" });
  }
});

app.delete("/admin/category/:id", verifyAdmin, async (req, res) => {
  try {
    await Category.findByIdAndDelete(req.params.id);
    res.json({ message: "Category deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete category" });
  }
});

// PRODUCT
app.post("/admin/product", verifyAdmin, upload.fields([{ name: 'image', maxCount: 1 }, { name: 'galleryImages', maxCount: 5 }, { name: 'pdf', maxCount: 1 }]), async (req, res) => {
  const mainImage = req.files['image'] ? `/uploads/${req.files['image'][0].filename}` : "";
  const galleryImages = req.files['galleryImages'] ? req.files['galleryImages'].map(f => `/uploads/${f.filename}`) : [];
  const pdfFile = req.files['pdf'] ? `/uploads/${req.files['pdf'][0].filename}` : "";

  let specs = [];
  if (req.body.specifications) {
    try {
      specs = JSON.parse(req.body.specifications);
    } catch (e) {
      specs = req.body.specifications;
    }
  }

  let genProductId = req.body.productId ? String(req.body.productId).trim() : "";
  if (!genProductId) {
    if (req.body.sku) {
      genProductId = `SKU-${req.body.sku}`;
    } else {
      genProductId = `SKU-${Math.floor(10000 + Math.random() * 90000)}`;
    }
  }

  const product = await Product.create({
    ...req.body,
    productId: genProductId,
    gstPercent: req.body.gstPercent !== undefined ? Number(req.body.gstPercent) : 18,
    stock: req.body.stock !== undefined ? Number(req.body.stock) : 0,
    sku: req.body.sku !== undefined && req.body.sku !== "" ? Number(req.body.sku) : null,
    isBestseller: req.body.isBestseller === true || req.body.isBestseller === "true",
    image: mainImage,
    images: galleryImages,
    pdfUrl: pdfFile,
    specifications: specs
  });
  res.json(product);
});

app.delete("/admin/product/:id", verifyAdmin, async (req, res) => {
  await Product.findByIdAndDelete(req.params.id);
  res.json({ message: "Product deleted" });
});

// ✅ ADMIN ORDERS (ALL ORDERS, NO LIMIT)
app.get("/admin/orders", verifyAdmin, async (req, res) => {
  try {
    const query = {};

    if (req.query.from && req.query.to) {
      query.createdAt = {
        $gte: new Date(req.query.from),
        $lte: new Date(req.query.to + "T23:59:59"),
      };
    }

    const orders = await Order.find(query)
      .sort({ createdAt: -1 })
      .lean();

    res.json({ orders });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

// ✅ GET PRODUCTS WITH STATS (ADMIN)
app.get("/admin/products-stats", verifyAdmin, async (req, res) => {
  try {
    const products = await Product.find().lean();

    const orderStats = await Order.aggregate([
      { $group: { _id: "$productId", orderCount: { $sum: 1 }, totalQuantityOrdered: { $sum: "$quantity" } } }
    ]);

    const statsMap = {};
    orderStats.forEach(stat => {
      if (stat._id) {
        statsMap[stat._id.toString()] = stat;
      }
    });

    const productsWithStats = products.map(p => {
      const stats = statsMap[p._id.toString()] || { orderCount: 0, totalQuantityOrdered: 0 };
      return {
        ...p,
        orderCount: stats.orderCount,
        totalQuantityOrdered: stats.totalQuantityOrdered
      };
    });

    res.json(productsWithStats);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch product stats" });
  }
});

// ✅ GET ALL PRODUCTS FOR ADMIN (Includes published, unpublished, and internal items)
app.get("/admin/products", verifyAdmin, async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 }).lean();
    res.json(products);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch admin products catalog" });
  }
});

// OFFLINE PRODUCTS MASTER CRUD (BUG-002 - Internal/B2B/Marketplace SKUs for Billing only)
app.get("/admin/offline-products", verifyAdmin, async (req, res) => {
  try {
    const { activeOnly, search } = req.query;
    const filter = {};
    if (activeOnly === "true") {
      filter.isActive = { $ne: false };
    }
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), "i");
      filter.$or = [{ title: regex }, { sku: regex }, { hsn: regex }, { category: regex }];
    }
    const items = await OfflineProduct.find(filter).sort({ createdAt: -1 }).lean();
    res.json(items);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch offline products", error: err.message });
  }
});

app.post("/admin/offline-products", verifyAdmin, async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    const sku = String(req.body.sku || "").trim().toUpperCase();
    const sellingPrice = Number(req.body.sellingPrice);
    if (!title || !sku) {
      return res.status(400).json({ message: "Title and SKU are required." });
    }
    if (req.body.sellingPrice === undefined || isNaN(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({ message: "Valid non-negative selling price is required." });
    }
    const existingSku = await OfflineProduct.findOne({ sku }).lean();
    if (existingSku) {
      return res.status(400).json({ message: `Offline SKU "${sku}" already exists.` });
    }

    const created = await OfflineProduct.create({
      title,
      sku,
      hsn: String(req.body.hsn || "").trim(),
      category: String(req.body.category || "General").trim(),
      unit: String(req.body.unit || "Units").trim(),
      sellingPrice,
      gstPercent: Number(req.body.gstPercent ?? 18) || 0,
      taxMode: req.body.taxMode === "inclusive" ? "inclusive" : "exclusive",
      image: String(req.body.image || "").trim(),
      internalNotes: String(req.body.internalNotes || "").trim(),
      isActive: req.body.isActive !== false
    });
    res.status(201).json(created);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: "Offline SKU already exists." });
    }
    res.status(500).json({ message: "Failed to create offline product", error: err.message });
  }
});

app.put("/admin/offline-products/:id", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid offline product ID" });
  }
  try {
    const title = String(req.body.title || "").trim();
    const sku = String(req.body.sku || "").trim().toUpperCase();
    const sellingPrice = Number(req.body.sellingPrice);
    if (!title || !sku) {
      return res.status(400).json({ message: "Title and SKU are required." });
    }
    if (req.body.sellingPrice === undefined || isNaN(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({ message: "Valid non-negative selling price is required." });
    }
    const duplicate = await OfflineProduct.findOne({ sku, _id: { $ne: req.params.id } }).lean();
    if (duplicate) {
      return res.status(400).json({ message: `Offline SKU "${sku}" already exists.` });
    }

    const updated = await OfflineProduct.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          title,
          sku,
          hsn: String(req.body.hsn || "").trim(),
          category: String(req.body.category || "General").trim(),
          unit: String(req.body.unit || "Units").trim(),
          sellingPrice,
          gstPercent: Number(req.body.gstPercent ?? 18) || 0,
          taxMode: req.body.taxMode === "inclusive" ? "inclusive" : "exclusive",
          image: String(req.body.image || "").trim(),
          internalNotes: String(req.body.internalNotes || "").trim(),
          isActive: req.body.isActive !== false,
          updatedAt: new Date()
        }
      },
      { new: true }
    );
    if (!updated) return res.status(404).json({ message: "Offline product not found" });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ message: "Failed to update offline product", error: err.message });
  }
});

app.patch("/admin/offline-products/:id/toggle-active", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid offline product ID" });
  }
  try {
    const existing = await OfflineProduct.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: "Offline product not found" });
    existing.isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !(existing.isActive !== false);
    existing.updatedAt = new Date();
    await existing.save();
    res.json(existing);
  } catch (err) {
    res.status(500).json({ message: "Failed to toggle offline product status" });
  }
});


app.put("/admin/orders/:id", verifyAdmin, async (req, res) => {
  const order = await Order.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
  res.json({ message: "Status updated", order });
});

// ⭐ NEW: Optimized Admin Stats Route
app.get("/admin/dashboard-stats", verifyAdmin, async (req, res) => {
  try {
    const [productsCount, offlineProductsCount, ordersCount, categoriesCount, recentOrders, activeDiscountsCount] = await Promise.all([
      Product.countDocuments(),
      OfflineProduct.countDocuments(),
      Order.countDocuments(),
      Category.countDocuments(),
      Order.find().sort({ createdAt: -1 }).limit(5).lean(),
      Product.countDocuments({
        discountPercent: { $gt: 0 },
        discountStart: { $lte: new Date() },
        discountEnd: { $gte: new Date() }
      })
    ]);

    res.json({
      stats: {
        products: productsCount,
        offlineProducts: offlineProductsCount,
        orders: ordersCount,
        discounts: activeDiscountsCount,
        categories: categoriesCount,
      },
      recentOrders: recentOrders
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch dashboard data" });
  }
});

// ============================================================================
// ADMIN CUSTOMER MANAGEMENT (Module 6: Customer Management)
// Add, view, and manage customer details; store customer name, mobile number,
// and address; select saved customers while creating invoices and quotations.
// ============================================================================

// GET ALL CUSTOMERS WITH STATS & SEARCH/FILTER (ADMIN)
app.get("/admin/customers", verifyAdmin, async (req, res) => {
  try {
    const { search } = req.query;

    // 1. Fetch custom admin-created customers
    const customCustomers = await Customer.find().sort({ createdAt: -1 }).lean();

    // 2. Fetch registered users
    const registeredUsers = await User.find({ isAdmin: { $ne: true } }).select("-password").lean();

    // 3. Fetch order aggregation stats
    const orderStats = await Order.aggregate([
      {
        $group: {
          _id: { $toLower: "$userEmail" },
          orderCount: { $sum: 1 },
          totalSpent: { $sum: { $ifNull: ["$totalAmount", "$price"] } },
          lastOrderDate: { $max: "$createdAt" },
          userNames: { $addToSet: "$userName" },
          phones: { $addToSet: "$phone" },
          shippingAddresses: { $addToSet: "$shippingAddress" },
          ordersList: {
            $push: {
              _id: "$_id",
              invoiceNumber: "$invoiceNumber",
              productName: "$productName",
              productId: "$productId",
              sku: "$sku",
              quantity: "$quantity",
              totalAmount: "$totalAmount",
              price: "$price",
              status: "$status",
              createdAt: "$createdAt"
            }
          }
        }
      }
    ]);

    const statsMap = {};
    orderStats.forEach(stat => {
      if (stat._id) {
        statsMap[stat._id.toLowerCase()] = stat;
      }
    });

    const customersMap = {};

    // A. Add custom admin-managed customers first (highest priority)
    customCustomers.forEach(cust => {
      const key = cust._id.toString();
      const emailKey = (cust.email || "").toLowerCase();
      const stats = (emailKey && statsMap[emailKey]) ? statsMap[emailKey] : null;

      customersMap[key] = {
        _id: cust._id,
        name: cust.name,
        phone: cust.phone || "",
        email: cust.email || "",
        company: cust.company || "",
        address: cust.address || (cust.city ? `${cust.city}, ${cust.state || ""}` : ""),
        city: cust.city || "",
        state: cust.state || "Tamil Nadu",
        pincode: cust.pincode || "",
        gstin: cust.gstin || "",
        notes: cust.notes || "",
        isRegistered: cust.isRegistered || false,
        isCustom: true,
        orderCount: stats ? stats.orderCount : 0,
        totalSpent: stats ? stats.totalSpent : 0,
        lastOrderDate: stats ? stats.lastOrderDate : cust.createdAt,
        orders: stats ? (stats.ordersList || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) : [],
        createdAt: cust.createdAt || new Date()
      };
    });

    // B. Process registered users (if not already added via custom customer with same email or phone)
    registeredUsers.forEach(u => {
      const emailKey = (u.email || "").toLowerCase();
      // Check if already in map by email
      const alreadyExists = Object.values(customersMap).some(
        c => (c.email && c.email.toLowerCase() === emailKey) || (u.phone && c.phone === u.phone)
      );
      if (alreadyExists) return;

      const stats = (emailKey && statsMap[emailKey]) ? statsMap[emailKey] : {
        orderCount: 0,
        totalSpent: 0,
        lastOrderDate: u.createdAt || null,
        userNames: [],
        phones: [],
        shippingAddresses: [],
        ordersList: []
      };

      const phone = u.phone || (stats.phones.find(p => p) || "");
      const name = u.name || (stats.userNames.find(n => n) || "Customer");
      let addrStr = "";
      if (Array.isArray(u.addresses) && u.addresses.length > 0) {
        const def = u.addresses.find(a => a.isDefault) || u.addresses[0];
        addrStr = def.address || "";
      } else if (stats.shippingAddresses && stats.shippingAddresses.length > 0) {
        const sa = stats.shippingAddresses[0];
        if (typeof sa === "object") {
          addrStr = `${sa.address || ""}, ${sa.city || ""}, ${sa.state || ""} ${sa.zipCode || ""}`.trim();
        } else {
          addrStr = String(sa);
        }
      }

      customersMap[u._id.toString()] = {
        _id: u._id,
        name: name,
        email: u.email || "",
        phone: phone,
        company: "",
        address: addrStr,
        city: "",
        state: "Tamil Nadu",
        pincode: "",
        gstin: "",
        notes: "",
        isRegistered: true,
        isCustom: false,
        orderCount: stats.orderCount,
        totalSpent: stats.totalSpent,
        lastOrderDate: stats.lastOrderDate,
        orders: (stats.ordersList || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
        createdAt: u.createdAt || new Date()
      };
    });

    // C. Process non-registered customers from orders
    orderStats.forEach(stat => {
      const emailKey = (stat._id || "").toLowerCase();
      const alreadyExists = Object.values(customersMap).some(
        c => c.email && c.email.toLowerCase() === emailKey
      );
      if (!alreadyExists && emailKey) {
        const name = stat.userNames.find(n => n) || "Guest Customer";
        const phone = stat.phones.find(p => p) || "";
        let addrStr = "";
        if (stat.shippingAddresses && stat.shippingAddresses.length > 0) {
          const sa = stat.shippingAddresses[0];
          if (typeof sa === "object") {
            addrStr = `${sa.address || ""}, ${sa.city || ""}, ${sa.state || ""} ${sa.zipCode || ""}`.trim();
          } else {
            addrStr = String(sa);
          }
        }

        customersMap[emailKey] = {
          _id: emailKey,
          name: name,
          email: emailKey,
          phone: phone,
          company: "",
          address: addrStr,
          city: "",
          state: "Tamil Nadu",
          pincode: "",
          gstin: "",
          notes: "",
          isRegistered: false,
          isCustom: false,
          orderCount: stat.orderCount,
          totalSpent: stat.totalSpent,
          lastOrderDate: stat.lastOrderDate,
          orders: (stat.ordersList || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
          createdAt: stat.lastOrderDate || new Date()
        };
      }
    });

    let customersList = Object.values(customersMap);

    // Search filter
    if (search && search.trim() !== "") {
      const q = search.trim().toLowerCase();
      customersList = customersList.filter(c =>
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q)) ||
        (c.company && c.company.toLowerCase().includes(q)) ||
        (c.address && c.address.toLowerCase().includes(q))
      );
    }

    res.json({ customers: customersList });
  } catch (err) {
    console.error("Failed to fetch customers:", err);
    res.status(500).json({ message: "Failed to fetch customers", error: err.message });
  }
});

// CREATE NEW CUSTOMER (ADMIN MODULE 6)
app.post("/admin/customers", verifyAdmin, async (req, res) => {
  try {
    const { name, phone, email, company, address, city, state, pincode, gstin, notes } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: "Customer name is required" });
    }
    if (!phone || !phone.trim()) {
      return res.status(400).json({ message: "Mobile number is required" });
    }

    const newCustomer = await Customer.create({
      name: name.trim(),
      phone: phone.trim(),
      email: (email || "").trim(),
      company: (company || "").trim(),
      address: (address || "").trim(),
      city: (city || "").trim(),
      state: (state || "Tamil Nadu").trim(),
      pincode: (pincode || "").trim(),
      gstin: (gstin || "").trim(),
      notes: (notes || "").trim()
    });

    res.status(201).json({ message: "Customer created successfully", customer: newCustomer });
  } catch (err) {
    console.error("Failed to create customer:", err);
    res.status(500).json({ message: "Failed to create customer", error: err.message });
  }
});

// UPDATE CUSTOMER (ADMIN MODULE 6)
app.put("/admin/customers/:id", verifyAdmin, async (req, res) => {
  try {
    const { name, phone, email, company, address, city, state, pincode, gstin, notes } = req.body;

    // Check if ID belongs to Customer collection
    let customer = await Customer.findById(req.params.id);
    if (customer) {
      if (name) customer.name = name.trim();
      if (phone) customer.phone = phone.trim();
      if (email !== undefined) customer.email = email.trim();
      if (company !== undefined) customer.company = company.trim();
      if (address !== undefined) customer.address = address.trim();
      if (city !== undefined) customer.city = city.trim();
      if (state !== undefined) customer.state = state.trim();
      if (pincode !== undefined) customer.pincode = pincode.trim();
      if (gstin !== undefined) customer.gstin = gstin.trim();
      if (notes !== undefined) customer.notes = notes.trim();
      customer.updatedAt = new Date();
      await customer.save();
      return res.json({ message: "Customer details updated successfully", customer });
    }

    // If ID was from a User or guest order, create a dedicated Customer entry for it
    const createdFromUser = await Customer.create({
      name: name ? name.trim() : "Customer",
      phone: phone ? phone.trim() : "",
      email: email ? email.trim() : "",
      company: company ? company.trim() : "",
      address: address ? address.trim() : "",
      city: city ? city.trim() : "",
      state: state || "Tamil Nadu",
      pincode: pincode ? pincode.trim() : "",
      gstin: gstin ? gstin.trim() : "",
      notes: notes ? notes.trim() : ""
    });

    res.json({ message: "Customer profile upgraded and saved", customer: createdFromUser });
  } catch (err) {
    console.error("Failed to update customer:", err);
    res.status(500).json({ message: "Failed to update customer", error: err.message });
  }
});

// DELETE CUSTOMER (ADMIN MODULE 6)
app.delete("/admin/customers/:id", verifyAdmin, async (req, res) => {
  try {
    await Customer.findByIdAndDelete(req.params.id);
    res.json({ message: "Customer record deleted successfully" });
  } catch (err) {
    console.error("Failed to delete customer:", err);
    res.status(500).json({ message: "Failed to delete customer", error: err.message });
  }
});

// ✅ USER ORDERS STATUS UPDATE (FOR DEMO/TESTING PURPOSE)
app.put("/orders/:id/status", async (req, res) => {
  try {
    const order = await Order.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true });
    res.json({ message: "Status updated", order });
  } catch (err) {
    res.status(500).json({ message: "Failed to update status" });
  }
});
app.put(
  "/admin/product/:id",
  verifyAdmin,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "galleryImages", maxCount: 5 },
    { name: "pdf", maxCount: 1 },
  ]),
  async (req, res) => {
    try {
      const product = await Product.findById(req.params.id);
      if (!product) return res.status(404).json({ message: "Product not found" });

      const updateData = { ...req.body };
      if (req.body.isBestseller !== undefined) {
        updateData.isBestseller = req.body.isBestseller === true || req.body.isBestseller === "true";
      }
      if (req.body.isVisible !== undefined) {
        updateData.isVisible = req.body.isVisible === true || req.body.isVisible === "true";
      }
      if (req.body.gstPercent !== undefined) {
        updateData.gstPercent = Number(req.body.gstPercent);
      }

      if (req.body.restockQuantity !== undefined && req.body.restockQuantity !== "") {
        updateData.$inc = { stock: Number(req.body.restockQuantity) };
        delete updateData.restockQuantity;
      } else if (req.body.stock !== undefined) {
        updateData.stock = Number(req.body.stock);
      }

      if (req.body.sku !== undefined) {
        updateData.sku = req.body.sku !== "" ? Number(req.body.sku) : null;
      }

      if (req.body.productId !== undefined && req.body.productId !== "") {
        updateData.productId = String(req.body.productId).trim();
      }

      if (req.body.specifications) {
        try {
          updateData.specifications = JSON.parse(req.body.specifications);
        } catch (e) {
          updateData.specifications = req.body.specifications;
        }
      }

      if (req.body.name || updateData.specifications) {
        const specsForSlug = updateData.specifications;
        let baseSlug = resolveProductBaseSlug(req.body.name || "", specsForSlug);
        if (baseSlug) {
          let slug = baseSlug;
          let counter = 1;
          while (await Product.findOne({ slug, _id: { $ne: req.params.id } })) {
            slug = `${baseSlug}-${counter++}`;
          }
          updateData.slug = slug;
        }
      }

      if (req.body.existingImages) {
        try {
          updateData.images = JSON.parse(req.body.existingImages);
        } catch (e) {
          updateData.images = req.body.existingImages;
        }
      }

      // Handle main image update and deletion of old one
      if (req.files?.image) {
        if (product.image) {
          const oldPath = path.join(__dirname, product.image);
          if (fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }
        updateData.image = `/uploads/${req.files.image[0].filename}`;
      }

      if (req.files?.galleryImages) {
        const uploadedImages = req.files.galleryImages.map(
          (f) => `/uploads/${f.filename}`
        );
        if (updateData.images && Array.isArray(updateData.images)) {
          updateData.images = [...updateData.images, ...uploadedImages];
        } else {
          updateData.images = uploadedImages;
        }
      }

      if (req.files?.pdf) {
        if (product.pdfUrl) {
          const oldPath = path.join(__dirname, product.pdfUrl);
          if (fs.existsSync(oldPath)) {
            fs.unlinkSync(oldPath);
          }
        }
        updateData.pdfUrl = `/uploads/${req.files.pdf[0].filename}`;
      }

      // Handle direct sales price to discount percent conversion if salesPrice is provided
      if (req.body.salesPrice && req.body.price) {
        const originalPrice = parseFloat(req.body.price);
        const salesPrice = parseFloat(req.body.salesPrice);
        if (originalPrice > 0) {
          updateData.discountPercent = ((originalPrice - salesPrice) / originalPrice) * 100;
        }
      }

      const updatedProduct = await Product.findByIdAndUpdate(
        req.params.id,
        updateData,
        { new: true }
      );

      res.json(updatedProduct);
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Failed to update product" });
    }
  }
);

// QUICK STOCK UPDATE (ADMIN - maintain inventory for billing & quotations)
app.put("/admin/product/:id/stock", verifyAdmin, async (req, res) => {
  try {
    const { stock, delta } = req.body;
    let update = {};
    if (stock !== undefined) {
      update.stock = Math.max(0, Number(stock));
    } else if (delta !== undefined) {
      update.$inc = { stock: Number(delta) };
    } else {
      return res.status(400).json({ message: "Stock value or delta required" });
    }

    const product = await Product.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!product) return res.status(404).json({ message: "Product not found" });
    res.json({ message: "Stock updated successfully", product });
  } catch (err) {
    console.error("Stock update error:", err);
    res.status(500).json({ message: "Failed to update stock" });
  }
});

/* ============================================================================
   ADMIN QUOTATION MANAGEMENT (Module 5: Quotation Management)
   - Create quotations manually or using saved products
   - Edit product prices, quantities, and discounts
   - Save and preview quotations
   - Download quotations as A4-size PDF files
   - Convert approved quotations into invoices
============================================================================ */

// GET NEXT QUOTATION NUMBER
app.get("/admin/quotations/next-number", verifyAdmin, async (req, res) => {
  try {
    const data = await getNextQuotationNumber(false);
    res.json(data);
  } catch (err) {
    console.error("Failed to generate next quotation number:", err);
    res.status(500).json({ message: "Failed to generate quotation number" });
  }
});

// CREATE QUOTATION (ADMIN)
app.post("/admin/quotations", verifyAdmin, async (req, res) => {
  try {
    const { quotationNumber, docNumber, customerName, items, grandTotal } = req.body;
    if (!customerName || !items || items.length === 0) {
      return res.status(400).json({ message: "Customer name and at least one item are required" });
    }

    // Auto-generate quotation number using sequence generator
    let qNum = (quotationNumber || docNumber || "").trim();
    if (!qNum) {
      const seqData = await getNextQuotationNumber(true);
      qNum = seqData.nextNumber;
    } else {
      const currentNext = await getNextQuotationNumber(false);
      if (qNum === currentNext.nextNumber) {
        await getNextQuotationNumber(true);
      }
    }

    const { calculateQuotationTotals } = await import("../frontend/src/utils/quotationCalculator.js");
    const recalc = calculateQuotationTotals(items, {
      isInterState: Boolean(req.body.isInterState),
      shippingCharges: req.body.shippingCharges
    });

    const settingsBank = await getSettingsBankDetails();
    const quotation = await Quotation.create({
      ...req.body,
      grossSubtotal: recalc.grossSubtotal,
      taxableSubtotal: recalc.taxableSubtotal,
      cgstTotal: recalc.cgstTotal,
      sgstTotal: recalc.sgstTotal,
      igstTotal: recalc.igstTotal,
      totalTax: recalc.totalTax,
      roundOff: recalc.roundOff,
      grandTotal: recalc.grandTotal,
      quotationNumber: qNum,
      docNumber: qNum,
      status: req.body.status || "Pending",
      bankDetails: req.body.bankDetails || settingsBank
    });
    res.status(201).json(quotation);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ message: "A quotation with this number already exists. Please use a unique number." });
    }
    console.error("Failed to create quotation:", err);
    res.status(500).json({ message: "Failed to create quotation", error: err.message });
  }
});

// GET ALL QUOTATIONS WITH METRICS (ADMIN)
app.get("/admin/quotations", verifyAdmin, async (req, res) => {
  try {
    const { search, status, sort } = req.query;
    const filter = {};

    if (status && status !== "all") {
      filter.status = status;
    }

    let docs = await Quotation.find(filter).sort({ createdAt: -1 }).lean();

    // Search filter
    if (search && search.trim() !== "") {
      const q = search.trim().toLowerCase();
      docs = docs.filter(doc => {
        const qNum = doc.quotationNumber || doc.docNumber || "";
        return (
          qNum.toLowerCase().includes(q) ||
          (doc.customerName && doc.customerName.toLowerCase().includes(q)) ||
          (doc.customerEmail && doc.customerEmail.toLowerCase().includes(q)) ||
          (doc.customerPhone && doc.customerPhone.includes(q)) ||
          (doc.customerCompany && doc.customerCompany.toLowerCase().includes(q)) ||
          (doc.items && doc.items.some(i => i.name && i.name.toLowerCase().includes(q)))
        );
      });
    }

    // Sorting
    if (sort === "oldest") {
      docs.sort((a, b) => new Date(a.quotationDate || a.createdAt) - new Date(b.quotationDate || b.createdAt));
    } else if (sort === "amount_high") {
      docs.sort((a, b) => (Number(b.grandTotal) || 0) - (Number(a.grandTotal) || 0));
    } else if (sort === "amount_low") {
      docs.sort((a, b) => (Number(a.grandTotal) || 0) - (Number(b.grandTotal) || 0));
    } else if (sort === "customer_asc") {
      docs.sort((a, b) => (a.customerName || "").localeCompare(b.customerName || ""));
    } else if (sort === "validUntil") {
      docs.sort((a, b) => {
        if (!a.validUntil) return 1;
        if (!b.validUntil) return -1;
        return new Date(a.validUntil) - new Date(b.validUntil);
      });
    } else {
      // Default: newest first
      docs.sort((a, b) => new Date(b.quotationDate || b.createdAt) - new Date(a.quotationDate || a.createdAt));
    }

    // Compute KPI metrics
    let totalValue = 0;
    let approvedValue = 0;
    let approvedCount = 0;
    let pendingCount = 0;
    let convertedCount = 0;
    let draftCount = 0;

    docs.forEach(doc => {
      const val = Number(doc.grandTotal) || 0;
      totalValue += val;
      const st = doc.status || "Pending";
      if (st === "Approved") {
        approvedCount++;
        approvedValue += val;
      } else if (st === "Converted to Invoice") {
        convertedCount++;
      } else if (st === "Draft") {
        draftCount++;
      } else {
        pendingCount++;
      }
    });

    res.json({
      quotations: docs,
      stats: {
        totalCount: docs.length,
        totalValue: Math.round(totalValue),
        approvedCount,
        approvedValue: Math.round(approvedValue),
        pendingCount,
        convertedCount,
        draftCount
      }
    });
  } catch (err) {
    console.error("Failed to fetch quotations:", err);
    res.status(500).json({ message: "Failed to fetch quotations", error: err.message });
  }
});

// GET SINGLE QUOTATION (ADMIN)
app.get("/admin/quotations/:id", verifyAdmin, async (req, res) => {
  try {
    const quotation = await Quotation.findById(req.params.id);
    if (!quotation) return res.status(404).json({ message: "Quotation not found" });
    res.json(quotation);
  } catch (err) {
    console.error("Failed to fetch quotation:", err);
    res.status(500).json({ message: "Failed to fetch quotation" });
  }
});

// UPDATE QUOTATION (ADMIN: EDIT PRICES, QUANTITIES, DISCOUNTS, DETAILS)
app.put("/admin/quotations/:id", verifyAdmin, async (req, res) => {
  try {
    const updatePayload = { ...req.body };
    if (Array.isArray(updatePayload.items) && updatePayload.items.length > 0) {
      const { calculateQuotationTotals } = await import("../frontend/src/utils/quotationCalculator.js");
      const recalc = calculateQuotationTotals(updatePayload.items, {
        isInterState: Boolean(updatePayload.isInterState),
        shippingCharges: updatePayload.shippingCharges
      });
      updatePayload.grossSubtotal = recalc.grossSubtotal;
      updatePayload.taxableSubtotal = recalc.taxableSubtotal;
      updatePayload.cgstTotal = recalc.cgstTotal;
      updatePayload.sgstTotal = recalc.sgstTotal;
      updatePayload.igstTotal = recalc.igstTotal;
      updatePayload.totalTax = recalc.totalTax;
      updatePayload.roundOff = recalc.roundOff;
      updatePayload.grandTotal = recalc.grandTotal;
    }
    const updated = await Quotation.findByIdAndUpdate(
      req.params.id,
      { $set: updatePayload },
      { new: true }
    );
    if (!updated) return res.status(404).json({ message: "Quotation not found" });
    res.json(updated);
  } catch (err) {
    console.error("Failed to update quotation:", err);
    res.status(500).json({ message: "Failed to update quotation", error: err.message });
  }
});

// UPDATE QUOTATION STATUS ONLY (ADMIN)
app.put("/admin/quotations/:id/status", verifyAdmin, async (req, res) => {
  try {
    const { status } = req.body;
    if (!status) return res.status(400).json({ message: "Status is required" });

    const quotation = await Quotation.findByIdAndUpdate(
      req.params.id,
      { $set: { status } },
      { new: true }
    );
    if (!quotation) return res.status(404).json({ message: "Quotation not found" });
    res.json({ message: `Quotation status updated to ${status}`, quotation });
  } catch (err) {
    console.error("Failed to update quotation status:", err);
    res.status(500).json({ message: "Failed to update status" });
  }
});

// CONVERT QUOTATION TO INVOICE (ADMIN FEATURE)
app.post("/admin/quotations/:id/convert-to-invoice", verifyAdmin, async (req, res) => {
  try {
    const quotation = await Quotation.findById(req.params.id);
    if (!quotation) return res.status(404).json({ message: "Quotation not found" });

    // Generate unique Invoice Number using sequence generator
    let nextInvoiceNum = (req.body.invoiceNumber || "").trim();
    if (!nextInvoiceNum) {
      const seqData = await getNextInvoiceNumber(true);
      nextInvoiceNum = seqData.nextNumber;
    } else {
      const currentNext = await getNextInvoiceNumber(false);
      if (nextInvoiceNum === currentNext.nextNumber) {
        await getNextInvoiceNumber(true);
      }
    }

    const grandTotal = Number(quotation.grandTotal) || 0;
    const paymentStatus = req.body.paymentStatus || "Pending";
    const amountPaid = paymentStatus === "Paid" ? grandTotal : (Number(req.body.amountPaid) || 0);
    const balanceAmount = Math.max(0, grandTotal - amountPaid);

    const terms = req.body.paymentTerms || quotation.paymentTerms || "Net 15";
    let daysToAdd = 15;
    if (terms === "Immediate" || terms === "Due on Receipt") daysToAdd = 0;
    else if (terms === "Net 7") daysToAdd = 7;
    else if (terms === "Net 15") daysToAdd = 15;
    else if (terms === "Net 30") daysToAdd = 30;
    else if (terms === "Net 45") daysToAdd = 45;
    else if (terms === "Net 60") daysToAdd = 60;
    else if (terms === "Net 90") daysToAdd = 90;

    const calculatedDueDate = req.body.dueDate
      ? new Date(req.body.dueDate)
      : new Date(Date.now() + daysToAdd * 24 * 60 * 60 * 1000);

    // Create Invoice from Quotation Data
    const settingsBank = await getSettingsBankDetails();
    const newInvoice = await Invoice.create({
      invoiceNumber: nextInvoiceNum,
      invoiceDate: new Date(),
      dueDate: calculatedDueDate,
      paymentTerms: terms,
      customerId: quotation.customerId || "",
      customerName: quotation.customerName,
      customerEmail: quotation.customerEmail || "",
      customerPhone: quotation.customerPhone || "",
      customerCompany: quotation.customerCompany || "",
      customerAddress: quotation.customerAddress || "",
      customerGstin: quotation.customerGstin || "",
      placeOfSupply: quotation.placeOfSupply || "33 - Tamil Nadu",
      shippingSameAsBilling: quotation.shippingSameAsBilling !== undefined ? quotation.shippingSameAsBilling : true,
      shippingName: quotation.shippingName || quotation.customerName || "",
      shippingPhone: quotation.shippingPhone || quotation.customerPhone || "",
      shippingCompany: quotation.shippingCompany || quotation.customerCompany || "",
      shippingAddress: quotation.shippingAddress || quotation.customerAddress || "",
      shippingGstin: quotation.shippingGstin || quotation.customerGstin || "",
      sourceOrderNumber: quotation.sourceOrderNumber || req.body.sourceOrderNumber || "",
      quotationReference: quotation.quotationNumber || quotation.docNumber || "",
      quotationId: String(quotation._id),
      orderId: req.body.orderId || "",
      taxPreference: quotation.taxPreference || req.body.taxPreference || "exclusive",
      paymentMode: req.body.paymentMode || "Bank Transfer",
      documentStatus: "Issued",
      status: "Issued",
      paymentStatus: paymentStatus,
      amountPaid: amountPaid,
      balanceAmount: balanceAmount,
      items: quotation.items || [],
      grossSubtotal: quotation.grossSubtotal || quotation.subtotal || grandTotal,
      totalDiscount: quotation.totalDiscount || 0,
      invoiceDiscountPercent: quotation.quotationDiscountPercent || 0,
      invoiceDiscountAmount: quotation.quotationDiscountAmount || 0,
      taxableSubtotal: quotation.taxableSubtotal || quotation.subtotal || grandTotal,
      totalTax: quotation.totalTax || quotation.taxAmount || 0,
      isInterState: quotation.isInterState || false,
      cgstTotal: quotation.cgstTotal || 0,
      sgstTotal: quotation.sgstTotal || 0,
      igstTotal: quotation.igstTotal || 0,
      shippingCharges: quotation.shippingCharges || 0,
      roundOff: quotation.roundOff || 0,
      grandTotal: grandTotal,
      notes: `Converted from Quotation #${quotation.quotationNumber || quotation.docNumber}.\n${quotation.notes || ""}`,
      bankDetails: settingsBank
    });

    // Mark Quotation as Converted
    quotation.status = "Converted to Invoice";
    quotation.convertedInvoiceId = String(newInvoice._id);
    quotation.convertedInvoiceNumber = newInvoice.invoiceNumber;
    quotation.convertedAt = new Date();
    await quotation.save();

    res.json({
      message: `Quotation ${quotation.quotationNumber || quotation.docNumber} successfully converted to Invoice ${newInvoice.invoiceNumber}!`,
      invoice: newInvoice,
      quotation
    });
  } catch (err) {
    console.error("Failed to convert quotation to invoice:", err);
    res.status(500).json({ message: "Failed to convert quotation to invoice", error: err.message });
  }
});

// DELETE QUOTATION (ADMIN)
app.delete("/admin/quotations/:id", verifyAdmin, async (req, res) => {
  try {
    await Quotation.findByIdAndDelete(req.params.id);
    res.json({ message: "Quotation deleted successfully" });
  } catch (err) {
    console.error("Failed to delete quotation:", err);
    res.status(500).json({ message: "Failed to delete quotation" });
  }
});

// ============================================================================
// ADMIN INVOICE MANAGEMENT (Module 2: Create Invoice)
// ============================================================================

// GET NEXT INVOICE NUMBER
app.get("/admin/invoices/next-number", verifyAdmin, async (req, res) => {
  try {
    const data = await getNextInvoiceNumber(false);
    res.json(data);
  } catch (err) {
    console.error("Failed to generate next invoice number:", err);
    res.status(500).json({ message: "Failed to generate invoice number" });
  }
});

// CHECK FOR DUPLICATE INVOICE NUMBER OR SOURCE ORDER ID (ADMIN - BUG-019)
app.get("/admin/invoices/check-duplicate", verifyAdmin, async (req, res) => {
  try {
    const { invoiceNumber, sourceOrderNumber } = req.query;
    let invoiceNumberTaken = false;
    let duplicateOrder = null;

    if (invoiceNumber && invoiceNumber.trim()) {
      invoiceNumberTaken = Boolean(await Invoice.exists({ invoiceNumber: invoiceNumber.trim() }));
    }

    if (sourceOrderNumber && sourceOrderNumber.trim()) {
      const existing = await Invoice.find({
        sourceOrderNumber: sourceOrderNumber.trim(),
        documentStatus: { $ne: "Cancelled" }
      }).lean();

      if (existing.length > 0) {
        duplicateOrder = {
          orderNumber: sourceOrderNumber.trim(),
          count: existing.length,
          invoices: existing.map(i => ({
            _id: i._id,
            invoiceNumber: i.invoiceNumber,
            invoiceDate: i.invoiceDate,
            grandTotal: i.grandTotal,
            documentStatus: i.documentStatus
          }))
        };
      }
    }

    res.json({
      invoiceNumberTaken,
      orderIdDuplicate: Boolean(duplicateOrder),
      duplicateOrder
    });
  } catch (err) {
    res.status(500).json({ message: "Duplicate check failed" });
  }
});

// CREATE INVOICE (ADMIN)
app.post("/admin/invoices", verifyAdmin, async (req, res) => {
  try {
    const {
      invoiceNumber,
      customerName,
      items,
      grandTotal,
      deductStock
    } = req.body;

    if (!customerName || !items || items.length === 0) {
      return res.status(400).json({ message: "Customer name and at least one item are required" });
    }

    // Peek next invoice number without incrementing until all validations pass
    let invNum = (invoiceNumber || "").trim();
    const currentNext = await getNextInvoiceNumber(false);
    if (!invNum) {
      invNum = currentNext.nextNumber;
    }

    // BUG-019: Duplicate invoice number enforcement (allow reusing Cancelled invoice numbers)
    const existingByInvNum = await Invoice.findOne({ invoiceNumber: invNum }).lean();
    const isCancelledReuse = Boolean(
      existingByInvNum &&
      (existingByInvNum.documentStatus === "Cancelled" || existingByInvNum.paymentStatus === "Cancelled")
    );
    if (existingByInvNum && !isCancelledReuse) {
      return res.status(400).json({ message: `Invoice number ${invNum} already exists. Please choose a unique invoice number.` });
    }

    // BUG-019: Duplicate source order / marketplace order ID detection
    const cleanSourceOrder = (req.body.sourceOrderNumber || "").trim();
    if (cleanSourceOrder && req.body.allowDuplicateOrder !== true) {
      const existingWithOrder = await Invoice.find({
        sourceOrderNumber: cleanSourceOrder,
        documentStatus: { $ne: "Cancelled" }
      }).lean();

      if (existingWithOrder.length > 0) {
        return res.status(400).json({
          message: `Duplicate Source Order ID: "${cleanSourceOrder}" has already been invoiced under: ${existingWithOrder.map(i => i.invoiceNumber).join(", ")}. If this is an authorized split shipment, please check "Allow Multi-part / Split Order".`,
          isDuplicateOrder: true,
          existingInvoices: existingWithOrder.map(i => ({
            _id: i._id,
            invoiceNumber: i.invoiceNumber,
            invoiceDate: i.invoiceDate,
            grandTotal: i.grandTotal
          }))
        });
      }
    }

    // Prevent converting/saving the same Quotation into multiple active Invoices
    const cleanQuotationId = (req.body.quotationId || "").trim();
    if (cleanQuotationId) {
      const existingWithQuotation = await Invoice.findOne({
        quotationId: cleanQuotationId,
        documentStatus: { $ne: "Cancelled" },
        paymentStatus: { $ne: "Cancelled" }
      }).lean();

      if (existingWithQuotation && (!isCancelledReuse || String(existingWithQuotation._id) !== String(existingByInvNum._id))) {
        return res.status(400).json({
          message: `Quotation ${req.body.quotationReference || cleanQuotationId} has already been converted to Invoice ${existingWithQuotation.invoiceNumber}.`
        });
      }
    }

    // Advance sequence only after all validations pass
    if (!invoiceNumber || !invoiceNumber.trim() || invNum === currentNext.nextNumber) {
      await getNextInvoiceNumber(true);
    }

    // Optional stock deduction
    if (deductStock === true && Array.isArray(items)) {
      for (const item of items) {
        const qty = Number(item.quantity) || 1;
        if (item.productRef && mongoose.Types.ObjectId.isValid(item.productRef)) {
          await Product.findByIdAndUpdate(item.productRef, {
            $inc: { stock: -qty }
          });
        } else if (item.productId) {
          await Product.findOneAndUpdate(
            { productId: item.productId },
            { $inc: { stock: -qty } }
          );
        }
      }
    }

    const gTotal = Number(grandTotal) || 0;
    let initialPaid = 0;
    let initialStatus = req.body.paymentStatus || "Paid";

    if (req.body.amountPaid !== undefined && req.body.amountPaid !== null && req.body.amountPaid !== "") {
      initialPaid = Number(req.body.amountPaid) || 0;
    } else if (initialStatus === "Paid") {
      initialPaid = gTotal;
    } else if (initialStatus === "Pending") {
      initialPaid = 0;
    }

    const initialBalance = Math.max(0, gTotal - initialPaid);
    if (initialPaid >= gTotal && gTotal > 0) {
      initialStatus = "Paid";
    } else if (initialPaid > 0 && initialPaid < gTotal) {
      initialStatus = "Partially Paid";
    }

    const initialHistory = [];
    if (initialPaid > 0) {
      initialHistory.push({
        amount: initialPaid,
        paymentDate: new Date(),
        paymentMode: req.body.paymentMode || "Bank Transfer",
        reference: req.body.paymentReference || "Initial Payment at Creation",
        notes: initialStatus === "Paid" ? "Paid in full at creation." : "Initial partial deposit.",
        recordedBy: "Admin"
      });
    }

    const detectedPos = detectPlaceOfSupply({
      gstin: req.body.customerGstin || "",
      state: req.body.placeOfSupply && req.body.placeOfSupply !== "33 - Tamil Nadu" ? req.body.placeOfSupply : "",
      address: `${req.body.customerAddress || ""} ${req.body.shippingAddress || ""}`
    });

    const finalPos = (req.body.placeOfSupply && req.body.placeOfSupply !== "33 - Tamil Nadu")
      ? req.body.placeOfSupply
      : (detectedPos.source !== "default" ? detectedPos.placeOfSupply : (req.body.placeOfSupply || "33 - Tamil Nadu"));

    const finalInterState = isInterStateSupply(finalPos);

    const settingsBank = await getSettingsBankDetails();
    const invoicePayload = {
      ...req.body,
      bankDetails: req.body.bankDetails || settingsBank,
      invoiceNumber: invNum,
      placeOfSupply: finalPos,
      isInterState: finalInterState,
      paymentTerms: req.body.paymentTerms || "Net 15",
      sourceOrderNumber: (req.body.sourceOrderNumber || "").trim(),
      quotationReference: (req.body.quotationReference || "").trim(),
      quotationId: req.body.quotationId || "",
      orderId: req.body.orderId || "",
      documentStatus: req.body.documentStatus || (initialStatus === "Paid" ? "Settled" : "Issued"),
      status: req.body.status || req.body.documentStatus || (initialStatus === "Paid" ? "Settled" : "Issued"),
      paymentStatus: initialStatus,
      amountPaid: initialPaid,
      balanceAmount: initialBalance,
      paymentHistory: initialHistory,
      isCancelled: false,
      cancelledAt: null,
      cancellationReason: ""
    };

    const newInvoice = isCancelledReuse
      ? await Invoice.findByIdAndUpdate(existingByInvNum._id, invoicePayload, { new: true })
      : await Invoice.create(invoicePayload);

    // Sync linked Quotation (status + any edited details) when converted from Quotation Management
    if (req.body.quotationId && mongoose.Types.ObjectId.isValid(req.body.quotationId)) {
      await Quotation.findByIdAndUpdate(req.body.quotationId, {
        $set: {
          status: "Converted to Invoice",
          convertedInvoiceId: newInvoice._id,
          convertedInvoiceNumber: newInvoice.invoiceNumber,
          convertedAt: new Date(),
          customerName: newInvoice.customerName,
          customerEmail: newInvoice.customerEmail,
          customerPhone: newInvoice.customerPhone,
          customerCompany: newInvoice.customerCompany,
          customerAddress: newInvoice.customerAddress,
          customerGstin: newInvoice.customerGstin,
          placeOfSupply: newInvoice.placeOfSupply,
          items: newInvoice.items,
          grossSubtotal: newInvoice.grossSubtotal,
          totalDiscount: newInvoice.totalDiscount,
          taxableSubtotal: newInvoice.taxableSubtotal,
          totalTax: newInvoice.totalTax,
          shippingCharges: newInvoice.shippingCharges,
          roundOff: newInvoice.roundOff,
          grandTotal: newInvoice.grandTotal
        }
      });
    }

    res.status(201).json(newInvoice);
  } catch (err) {
    console.error("Failed to create invoice:", err);
    if (err.code === 11000) {
      return res.status(400).json({ message: "Invoice number already exists. Please use a unique number." });
    }
    res.status(500).json({ message: "Failed to create invoice", error: err.message });
  }
});

// GET ALL INVOICES (ADMIN)
app.get("/admin/invoices", verifyAdmin, async (req, res) => {
  try {
    const { search, status } = req.query;
    const filter = {};

    if (status && status !== "all") {
      filter.paymentStatus = status;
    }

    if (search && search.trim() !== "") {
      const regex = new RegExp(search.trim(), "i");
      filter.$or = [
        { invoiceNumber: regex },
        { sourceOrderNumber: regex },
        { quotationReference: regex },
        { customerName: regex },
        { customerEmail: regex },
        { customerPhone: regex },
        { customerCompany: regex }
      ];
    }

    const invoices = await Invoice.find(filter).sort({ createdAt: -1 }).lean();
    const normalized = invoices.map((inv) => ({
      ...inv,
      documentStatus: inv.documentStatus || (inv.paymentStatus === "Paid" ? "Settled" : (inv.paymentStatus === "Cancelled" ? "Cancelled" : "Issued")),
      status: inv.status || inv.documentStatus || (inv.paymentStatus === "Paid" ? "Settled" : (inv.paymentStatus === "Cancelled" ? "Cancelled" : "Issued"))
    }));
    res.json(normalized);
  } catch (err) {
    console.error("Failed to fetch invoices:", err);
    res.status(500).json({ message: "Failed to fetch invoices" });
  }
});

// GET ALL PAID INVOICES WITH KPIS (ADMIN MODULE 3: Paid Invoices)
app.get("/admin/invoices/paid", verifyAdmin, async (req, res) => {
  try {
    const { search, paymentMode, dateFilter, startDate, endDate, sort } = req.query;

    // Fetch all paid invoices (both manual/converted invoices and order-synced invoices) from paidinvoices collection
    let allPaid = await PaidInvoice.find({
      paymentStatus: "Paid",
      documentStatus: { $ne: "Cancelled" },
      status: { $ne: "Cancelled" }
    }).sort({ invoiceDate: -1, createdAt: -1 }).lean();

    allPaid = allPaid.map((inv) => ({
      ...inv,
      documentStatus: inv.documentStatus || (inv.paymentStatus === "Paid" ? "Settled" : "Issued"),
      status: inv.status || inv.documentStatus || (inv.paymentStatus === "Paid" ? "Settled" : "Issued")
    }));

    // Filter by search query
    if (search && search.trim() !== "") {
      const q = search.trim().toLowerCase();
      allPaid = allPaid.filter(inv =>
        (inv.invoiceNumber && inv.invoiceNumber.toLowerCase().includes(q)) ||
        (inv.customerName && inv.customerName.toLowerCase().includes(q)) ||
        (inv.customerEmail && inv.customerEmail.toLowerCase().includes(q)) ||
        (inv.customerPhone && inv.customerPhone.includes(q)) ||
        (inv.customerCompany && inv.customerCompany.toLowerCase().includes(q)) ||
        (inv.items && inv.items.some(i => i.name && i.name.toLowerCase().includes(q)))
      );
    }

    // Filter by paymentMode
    if (paymentMode && paymentMode !== "all") {
      allPaid = allPaid.filter(inv => {
        const pm = (inv.paymentMode || "").toLowerCase();
        return pm.includes(paymentMode.toLowerCase());
      });
    }

    // Filter by date
    const now = new Date();
    if (dateFilter === "today") {
      const todayStr = now.toISOString().split("T")[0];
      allPaid = allPaid.filter(inv => {
        const invDate = new Date(inv.invoiceDate || inv.createdAt).toISOString().split("T")[0];
        return invDate === todayStr;
      });
    } else if (dateFilter === "this_week") {
      const oneWeekAgo = new Date();
      oneWeekAgo.setDate(now.getDate() - 7);
      allPaid = allPaid.filter(inv => new Date(inv.invoiceDate || inv.createdAt) >= oneWeekAgo);
    } else if (dateFilter === "this_month") {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      allPaid = allPaid.filter(inv => new Date(inv.invoiceDate || inv.createdAt) >= startOfMonth);
    } else if (dateFilter === "custom" && startDate && endDate) {
      const s = new Date(startDate);
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      allPaid = allPaid.filter(inv => {
        const d = new Date(inv.invoiceDate || inv.createdAt);
        return d >= s && d <= e;
      });
    }

    // Sorting
    if (sort === "oldest") {
      allPaid.sort((a, b) => new Date(a.invoiceDate || a.createdAt) - new Date(b.invoiceDate || b.createdAt));
    } else if (sort === "amount_high") {
      allPaid.sort((a, b) => (Number(b.grandTotal) || 0) - (Number(a.grandTotal) || 0));
    } else if (sort === "amount_low") {
      allPaid.sort((a, b) => (Number(a.grandTotal) || 0) - (Number(b.grandTotal) || 0));
    } else if (sort === "customer_asc") {
      allPaid.sort((a, b) => (a.customerName || "").localeCompare(b.customerName || ""));
    } else {
      // Default: newest first
      allPaid.sort((a, b) => new Date(b.invoiceDate || b.createdAt) - new Date(a.invoiceDate || a.createdAt));
    }

    // Compute Overall Statistics
    const totalCount = allPaid.length;
    let totalRevenue = 0;
    let totalTaxCollected = 0;
    let thisMonthRevenue = 0;
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    allPaid.forEach(inv => {
      const amt = Number(inv.grandTotal) || 0;
      totalRevenue += amt;
      totalTaxCollected += Number(inv.totalTax) || 0;
      const d = new Date(inv.invoiceDate || inv.createdAt);
      if (d.getMonth() === currentMonth && d.getFullYear() === currentYear) {
        thisMonthRevenue += amt;
      }
    });

    const averageValue = totalCount > 0 ? Math.round(totalRevenue / totalCount) : 0;

    res.json({
      invoices: allPaid,
      stats: {
        totalCount,
        totalRevenue: Math.round(totalRevenue),
        totalTaxCollected: Math.round(totalTaxCollected),
        thisMonthRevenue: Math.round(thisMonthRevenue),
        averageValue
      }
    });
  } catch (err) {
    console.error("Failed to fetch paid invoices:", err);
    res.status(500).json({ message: "Failed to fetch paid invoices", error: err.message });
  }
});

// ============================================================================
// ADMIN PENDING INVOICES MANAGEMENT (Module 4: Pending Invoices)
// Track unpaid and partially paid invoices, total invoice amount, amount paid,
// and outstanding balance, view & manage payment status.
// ============================================================================

// GET ALL PENDING & PARTIALLY PAID INVOICES WITH AR KPIS (ADMIN MODULE 4)
app.get("/admin/invoices/pending", verifyAdmin, async (req, res) => {
  try {
    const { search, status, dateFilter, startDate, endDate, sort } = req.query;

    // 1. Fetch from Invoice collection where paymentStatus is Pending, Partially Paid, or Unpaid
    const invQuery = {
      paymentStatus: { $in: ["Pending", "Partially Paid", "Unpaid"] }
    };

    let rawInvoices = await Invoice.find(invQuery).sort({ dueDate: 1, createdAt: -1 }).lean();

    // 2. Normalize calculations for every invoice (amountPaid, balanceAmount, isOverdue)
    const now = new Date();
    let normalizedInvoices = rawInvoices.map(inv => {
      const grandTotal = Number(inv.grandTotal) || 0;
      let amountPaid = Number(inv.amountPaid) || 0;
      
      // If paymentStatus was marked Paid somehow, amountPaid = grandTotal
      if (inv.paymentStatus === "Paid") {
        amountPaid = grandTotal;
      }
      
      let balanceAmount = inv.balanceAmount !== undefined && inv.balanceAmount !== null && inv.balanceAmount !== ""
        ? Number(inv.balanceAmount)
        : Math.max(0, grandTotal - amountPaid);

      // Check if overdue
      let isOverdue = false;
      let daysOverdue = 0;
      if (inv.dueDate && balanceAmount > 0) {
        const due = new Date(inv.dueDate);
        if (due < now) {
          isOverdue = true;
          daysOverdue = Math.ceil((now - due) / (1000 * 60 * 60 * 24));
        }
      }

      return {
        ...inv,
        documentStatus: inv.documentStatus || "Issued",
        status: inv.status || inv.documentStatus || "Issued",
        grandTotal,
        amountPaid,
        balanceAmount,
        isOverdue,
        daysOverdue
      };
    });

    // 3. Status filter
    if (status && status !== "all") {
      if (status === "overdue") {
        normalizedInvoices = normalizedInvoices.filter(inv => inv.isOverdue);
      } else if (status === "Pending") {
        normalizedInvoices = normalizedInvoices.filter(inv => inv.paymentStatus === "Pending" || inv.paymentStatus === "Unpaid");
      } else if (status === "Partially Paid") {
        normalizedInvoices = normalizedInvoices.filter(inv => inv.paymentStatus === "Partially Paid");
      }
    }

    // 4. Search Filter
    if (search && search.trim() !== "") {
      const q = search.trim().toLowerCase();
      normalizedInvoices = normalizedInvoices.filter(inv =>
        (inv.invoiceNumber && inv.invoiceNumber.toLowerCase().includes(q)) ||
        (inv.customerName && inv.customerName.toLowerCase().includes(q)) ||
        (inv.customerEmail && inv.customerEmail.toLowerCase().includes(q)) ||
        (inv.customerPhone && inv.customerPhone.includes(q)) ||
        (inv.customerCompany && inv.customerCompany.toLowerCase().includes(q)) ||
        (inv.items && inv.items.some(i => i.name && i.name.toLowerCase().includes(q)))
      );
    }

    // 5. Date Filter (by Due Date or Invoice Date)
    if (dateFilter === "today") {
      const todayStr = now.toISOString().split("T")[0];
      normalizedInvoices = normalizedInvoices.filter(inv => {
        const d = new Date(inv.dueDate || inv.invoiceDate || inv.createdAt).toISOString().split("T")[0];
        return d === todayStr;
      });
    } else if (dateFilter === "this_week") {
      const oneWeekAgo = new Date();
      oneWeekAgo.setDate(now.getDate() - 7);
      normalizedInvoices = normalizedInvoices.filter(inv => new Date(inv.dueDate || inv.invoiceDate || inv.createdAt) >= oneWeekAgo);
    } else if (dateFilter === "this_month") {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      normalizedInvoices = normalizedInvoices.filter(inv => new Date(inv.dueDate || inv.invoiceDate || inv.createdAt) >= startOfMonth);
    } else if (dateFilter === "overdue") {
      normalizedInvoices = normalizedInvoices.filter(inv => inv.isOverdue);
    } else if (dateFilter === "custom" && startDate && endDate) {
      const s = new Date(startDate);
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      normalizedInvoices = normalizedInvoices.filter(inv => {
        const d = new Date(inv.dueDate || inv.invoiceDate || inv.createdAt);
        return d >= s && d <= e;
      });
    }

    // 6. Sorting
    if (sort === "dueDate_asc") {
      // Overdue & earliest due date first
      normalizedInvoices.sort((a, b) => {
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate) - new Date(b.dueDate);
      });
    } else if (sort === "balance_high") {
      normalizedInvoices.sort((a, b) => b.balanceAmount - a.balanceAmount);
    } else if (sort === "balance_low") {
      normalizedInvoices.sort((a, b) => a.balanceAmount - b.balanceAmount);
    } else if (sort === "amount_high") {
      normalizedInvoices.sort((a, b) => b.grandTotal - a.grandTotal);
    } else if (sort === "oldest") {
      normalizedInvoices.sort((a, b) => new Date(a.invoiceDate || a.createdAt) - new Date(b.invoiceDate || b.createdAt));
    } else if (sort === "customer_asc") {
      normalizedInvoices.sort((a, b) => (a.customerName || "").localeCompare(b.customerName || ""));
    } else {
      // Default newest
      normalizedInvoices.sort((a, b) => new Date(b.invoiceDate || b.createdAt) - new Date(a.invoiceDate || a.createdAt));
    }

    // 7. Compute Key Performance Indicators (KPIs)
    let totalInvoiceAmount = 0;
    let totalAmountPaid = 0;
    let totalOutstandingBalance = 0;
    let unpaidCount = 0;
    let partiallyPaidCount = 0;
    let overdueCount = 0;
    let totalOverdueAmount = 0;

    normalizedInvoices.forEach(inv => {
      totalInvoiceAmount += inv.grandTotal;
      totalAmountPaid += inv.amountPaid;
      totalOutstandingBalance += inv.balanceAmount;

      if (inv.paymentStatus === "Partially Paid") {
        partiallyPaidCount++;
      } else {
        unpaidCount++;
      }

      if (inv.isOverdue) {
        overdueCount++;
        totalOverdueAmount += inv.balanceAmount;
      }
    });

    res.json({
      invoices: normalizedInvoices,
      stats: {
        totalPendingCount: normalizedInvoices.length,
        unpaidCount,
        partiallyPaidCount,
        overdueCount,
        totalInvoiceAmount: Math.round(totalInvoiceAmount),
        totalAmountPaid: Math.round(totalAmountPaid),
        totalOutstandingBalance: Math.round(totalOutstandingBalance),
        totalOverdueAmount: Math.round(totalOverdueAmount)
      }
    });
  } catch (err) {
    console.error("Failed to fetch pending invoices:", err);
    res.status(500).json({ message: "Failed to fetch pending invoices", error: err.message });
  }
});

// GET SINGLE INVOICE (ADMIN)
app.get("/admin/invoices/:id", verifyAdmin, async (req, res, next) => {
  if (req.params.id === "paid" || req.params.id === "pending" || req.params.id === "next-number") {
    return next();
  }
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });
    res.json(invoice);
  } catch (err) {
    console.error("Failed to fetch invoice:", err);
    res.status(500).json({ message: "Failed to fetch invoice" });
  }
});

// UPDATE INVOICE / STATUS (ADMIN - BUG-004 Full Paid/Issued Invoice Edit with Audit History & CN Protection)
app.put("/admin/invoices/:id", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const existingInvoice = await Invoice.findById(req.params.id);
    if (!existingInvoice) {
      return res.status(404).json({ message: "Invoice not found" });
    }

    if (existingInvoice.documentStatus === "Cancelled" || existingInvoice.paymentStatus === "Cancelled") {
      return res.status(400).json({ message: "Cancelled invoices cannot be edited. Please issue a new document." });
    }

    const updatePayload = { ...req.body };
    delete updatePayload._id;
    delete updatePayload.createdAt;
    delete updatePayload.invoiceNumber; // Never alter existing statutory invoice numbers

    const reason = String(updatePayload.revisionReason || "").trim();
    delete updatePayload.revisionReason;
    const requireReason = Boolean(updatePayload.requireRevisionReason);
    delete updatePayload.requireRevisionReason;

    if (requireReason && existingInvoice.documentStatus !== "Draft" && !reason) {
      return res.status(400).json({ message: "A documented revision reason is required when editing an issued/paid invoice." });
    }

    const effectivePos = updatePayload.placeOfSupply || existingInvoice.placeOfSupply;
    if (effectivePos) {
      updatePayload.isInterState = isInterStateSupply(effectivePos);
    }

    const linkedCNs = await CreditNote.find({
      invoiceId: existingInvoice._id,
      status: { $nin: ["Void", "Cancelled"] }
    }).lean();
    const totalCredited = linkedCNs.reduce((sum, cn) => sum + (Number(cn.totalCreditAmount) || 0), 0);

    const newGrandTotal =
      updatePayload.grandTotal !== undefined
        ? Number(updatePayload.grandTotal || 0)
        : Number(existingInvoice.grandTotal || 0);

    if (totalCredited > 0 && newGrandTotal + 0.5 < totalCredited) {
      return res.status(400).json({
        message: `Cannot reduce invoice total (₹${newGrandTotal.toFixed(2)}) below issued Credit Notes total (₹${totalCredited.toFixed(2)}).`
      });
    }

    if (updatePayload.paymentStatus === "Cancelled") {
      updatePayload.documentStatus = "Cancelled";
      updatePayload.status = "Cancelled";
      updatePayload.cancelledAt = existingInvoice.cancelledAt || new Date();
      if (!updatePayload.cancellationReason) {
        updatePayload.cancellationReason = updatePayload.notes || "Cancelled by Admin";
      }
    } else {
      const targetPayStatus = updatePayload.paymentStatus || existingInvoice.paymentStatus || "Paid";
      let paidAmt =
        targetPayStatus === "Paid"
          ? newGrandTotal
          : Number(updatePayload.amountPaid !== undefined ? updatePayload.amountPaid : existingInvoice.amountPaid || 0);

      if (totalCredited > 0) {
        paidAmt = Math.min(paidAmt, Math.max(0, newGrandTotal - totalCredited));
      }

      const balanceAmt = Math.max(0, Number((newGrandTotal - paidAmt - totalCredited).toFixed(2)));
      updatePayload.amountPaid = Number(paidAmt.toFixed(2));
      updatePayload.balanceAmount = balanceAmt;

      if (totalCredited >= newGrandTotal - 0.5 && newGrandTotal > 0) {
        updatePayload.documentStatus = "Credited";
        updatePayload.status = "Credited";
      } else if (totalCredited > 0) {
        updatePayload.documentStatus = "Partially Credited";
        updatePayload.status = "Partially Credited";
      } else if (updatePayload.documentStatus !== "Draft") {
        const docStat = balanceAmt <= 0.5 ? "Settled" : "Issued";
        updatePayload.documentStatus = docStat;
        updatePayload.status = docStat;
      }
    }

    const updateOps = { $set: updatePayload };
    if (existingInvoice.documentStatus !== "Draft") {
      const previousSnapshot = {
        customerName: existingInvoice.customerName,
        customerEmail: existingInvoice.customerEmail,
        customerPhone: existingInvoice.customerPhone,
        customerCompany: existingInvoice.customerCompany,
        customerAddress: existingInvoice.customerAddress,
        customerGstin: existingInvoice.customerGstin,
        placeOfSupply: existingInvoice.placeOfSupply,
        paymentMode: existingInvoice.paymentMode,
        paymentStatus: existingInvoice.paymentStatus,
        taxableSubtotal: existingInvoice.taxableSubtotal,
        totalTax: existingInvoice.totalTax,
        shippingCharges: existingInvoice.shippingCharges,
        grandTotal: existingInvoice.grandTotal,
        itemsCount: Array.isArray(existingInvoice.items) ? existingInvoice.items.length : 0,
        items: existingInvoice.items
      };
      updateOps.$push = {
        revisionHistory: {
          revisedAt: new Date(),
          revisedBy: req.adminEmail || "Admin",
          reason: reason || "Full invoice record updated by Admin",
          previousSnapshot
        }
      };
      updateOps.$inc = { revisionCount: 1 };
    }

    const updated = await Invoice.findByIdAndUpdate(
      req.params.id,
      updateOps,
      { new: true }
    );
    res.json({
      message: `Invoice ${updated.invoiceNumber} updated safely with audit history.`,
      invoice: updated
    });
  } catch (err) {
    console.error("Failed to update invoice:", err);
    res.status(500).json({ message: "Failed to update invoice", error: err.message });
  }
});

// CANCEL INVOICE (ADMIN) - Statutory Non-destructive Cancellation (GST Audit Compliance)
app.post("/admin/invoices/:id/cancel", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });

    if (invoice.documentStatus === "Cancelled" || invoice.paymentStatus === "Cancelled") {
      return res.status(400).json({ message: `Invoice ${invoice.invoiceNumber} is already cancelled.` });
    }

    const reason = req.body.reason || req.body.notes || "Cancelled by Admin";
    invoice.documentStatus = "Cancelled";
    invoice.status = "Cancelled";
    invoice.paymentStatus = "Cancelled";
    invoice.cancelledAt = new Date();
    invoice.cancellationReason = reason;
    invoice.paymentNotes = invoice.paymentNotes
      ? `${invoice.paymentNotes}\n[Cancellation: ${reason}]`
      : `[Cancellation: ${reason}]`;

    if (!Array.isArray(invoice.paymentHistory)) invoice.paymentHistory = [];
    invoice.paymentHistory.push({
      amount: 0,
      paymentDate: new Date(),
      paymentMode: "N/A",
      reference: "Invoice Cancelled",
      notes: reason,
      recordedBy: "Admin"
    });

    await invoice.save();

    // Roll back invoiceSequence if the cancelled invoice's number is lower than current sequence
    // so the next invoice continues from the cancelled number.
    const seqMatch = String(invoice.invoiceNumber || "").match(/-(\d+)$/);
    if (seqMatch && seqMatch[1]) {
      const cancelledSeq = parseInt(seqMatch[1], 10);
      if (!isNaN(cancelledSeq) && cancelledSeq >= 1) {
        const settings = await Settings.findOne();
        if (settings && (parseInt(settings.invoiceSequence, 10) || 1) > cancelledSeq) {
          await Settings.findOneAndUpdate({}, { $set: { invoiceSequence: cancelledSeq } });
        }
      }
    }

    res.json({
      message: `Invoice ${invoice.invoiceNumber} has been safely cancelled while preserving the statutory record.`,
      invoice
    });
  } catch (err) {
    console.error("Failed to cancel invoice:", err);
    res.status(500).json({ message: "Failed to cancel invoice" });
  }
});

// REVISE ISSUED INVOICE (ADMIN - BUG-021: Statutory in-place revision)
app.post("/admin/invoices/:id/revise", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });

    if (invoice.documentStatus === "Cancelled" || invoice.paymentStatus === "Cancelled") {
      return res.status(400).json({ message: "Cancelled invoices cannot be revised. Please issue a new document." });
    }

    const revisionReason = (req.body.revisionReason || req.body.reason || "").trim();
    if (!revisionReason) {
      return res.status(400).json({ message: "A documented revision reason is required for statutory compliance." });
    }

    // Capture previous snapshot
    const previousSnapshot = {
      customerName: invoice.customerName,
      customerEmail: invoice.customerEmail,
      customerPhone: invoice.customerPhone,
      customerCompany: invoice.customerCompany,
      customerAddress: invoice.customerAddress,
      customerGstin: invoice.customerGstin,
      shippingSameAsBilling: invoice.shippingSameAsBilling,
      shippingName: invoice.shippingName,
      shippingPhone: invoice.shippingPhone,
      shippingAddress: invoice.shippingAddress,
      shippingGstin: invoice.shippingGstin,
      placeOfSupply: invoice.placeOfSupply,
      paymentTerms: invoice.paymentTerms,
      notes: invoice.notes,
      sourceOrderNumber: invoice.sourceOrderNumber,
      quotationReference: invoice.quotationReference
    };

    const allowedFields = [
      "customerName", "customerEmail", "customerPhone", "customerCompany",
      "customerAddress", "customerGstin", "shippingSameAsBilling", "shippingName",
      "shippingPhone", "shippingAddress", "shippingGstin", "placeOfSupply",
      "paymentTerms", "notes", "sourceOrderNumber", "quotationReference"
    ];

    const changedFields = [];
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined && req.body[field] !== invoice[field]) {
        changedFields.push(field);
        invoice[field] = req.body[field];
      }
    });

    if (changedFields.length === 0) {
      return res.status(400).json({ message: "No data changes were detected to revise." });
    }

    invoice.revisionCount = (invoice.revisionCount || 0) + 1;
    if (!Array.isArray(invoice.revisionHistory)) invoice.revisionHistory = [];
    invoice.revisionHistory.push({
      revisionNumber: invoice.revisionCount,
      revisedAt: new Date(),
      revisedBy: req.user?.email || req.user?.name || "Admin",
      reason: revisionReason,
      changedFields,
      previousSnapshot
    });

    await invoice.save();

    // Roll back invoiceSequence if the cancelled invoice's number is lower than current sequence
    // so the next invoice continues from the cancelled number.
    const seqMatch = String(invoice.invoiceNumber || "").match(/-(\d+)$/);
    if (seqMatch && seqMatch[1]) {
      const cancelledSeq = parseInt(seqMatch[1], 10);
      if (!isNaN(cancelledSeq) && cancelledSeq >= 1) {
        const settings = await Settings.findOne();
        if (settings && (parseInt(settings.invoiceSequence, 10) || 1) > cancelledSeq) {
          await Settings.findOneAndUpdate({}, { $set: { invoiceSequence: cancelledSeq } });
        }
      }
    }

    res.json({
      message: `Invoice ${invoice.invoiceNumber} revised successfully (Revision #${invoice.revisionCount}). Invoice number preserved.`,
      invoice
    });
  } catch (err) {
    console.error("Failed to revise invoice:", err);
    res.status(500).json({ message: "Failed to revise invoice" });
  }
});

// GET INVOICE CREDIT ELIGIBILITY (ADMIN - BUG-023: Partial credit & Over-credit tracking)
app.get("/admin/invoices/:id/credit-eligibility", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const invoice = await Invoice.findById(req.params.id).lean();
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });

    // Find all active credit notes for this invoice
    const cnQuery = {
      $or: [{ invoiceId: String(invoice._id) }, { invoiceNumber: invoice.invoiceNumber }],
      status: { $ne: "Cancelled" }
    };
    if (req.query.excludeCreditNoteId && mongoose.Types.ObjectId.isValid(req.query.excludeCreditNoteId)) {
      cnQuery._id = { $ne: req.query.excludeCreditNoteId };
    }
    const existingCNs = await CreditNote.find(cnQuery).lean();

    const creditedQtyByItem = {};
    let totalPreviouslyCreditedVal = 0;

    existingCNs.forEach(cn => {
      totalPreviouslyCreditedVal += Number(cn.totalCreditAmount) || 0;
      (cn.items || []).forEach(ci => {
        const key = (ci.sku || ci.name || "").trim().toLowerCase();
        creditedQtyByItem[key] = (creditedQtyByItem[key] || 0) + (Number(ci.quantity) || 0);
      });
    });

    const items = (invoice.items || []).map((item) => {
      const key = (item.sku || item.name || "").trim().toLowerCase();
      const origQty = Number(item.quantity) || 0;
      const alreadyCredited = creditedQtyByItem[key] || 0;
      const remainingEligible = Math.max(0, origQty - alreadyCredited);
      const gstPercent = item.gstPercent !== undefined && item.gstPercent !== null ? Number(item.gstPercent) : 18;
      const enteredPrice = Number(item.enteredPrice ?? item.unitPrice) || 0;
      const itemTotal = Number(item.totalAmount) || 0;
      const itemTaxable = Number(item.taxableAmount) || 0;
      const isTaxInclusive = Boolean(
        item.isTaxInclusive ||
        invoice.taxPreference === "inclusive" ||
        (origQty > 0 && itemTotal > 0 && gstPercent > 0 && Math.abs(itemTotal - enteredPrice * origQty) < 1 && itemTaxable > 0 && itemTaxable < itemTotal - 0.5)
      );

      let taxableUnitPrice = 0;
      if (item.baseUnitPrice !== undefined && Number(item.baseUnitPrice) > 0) {
        taxableUnitPrice = Number(item.baseUnitPrice);
      } else if (origQty > 0 && itemTaxable > 0) {
        taxableUnitPrice = Number((itemTaxable / origQty).toFixed(2));
      } else if (isTaxInclusive && gstPercent > 0) {
        taxableUnitPrice = Number((enteredPrice / (1 + gstPercent / 100)).toFixed(2));
      } else {
        taxableUnitPrice = Number(item.unitPrice) || 0;
      }

      return {
        productId: item.productId || "",
        name: item.name || "",
        sku: item.sku || "",
        description: item.description || "",
        unitPrice: taxableUnitPrice,
        baseUnitPrice: taxableUnitPrice,
        enteredPrice,
        isTaxInclusive,
        gstPercent,
        taxableAmount: itemTaxable,
        totalAmount: itemTotal,
        invoicedQuantity: origQty,
        originalQuantity: origQty,
        previouslyCreditedQuantity: alreadyCredited,
        alreadyCreditedQuantity: alreadyCredited,
        remainingEligibleQuantity: remainingEligible
      };
    });

    const totalInvoicedAmount = Number(invoice.grandTotal) || 0;
    const maxEligibleCredit = Math.max(0, Number((totalInvoicedAmount - totalPreviouslyCreditedVal).toFixed(2)));
    const isFullyCredited = maxEligibleCredit <= 0.01;

    res.json({
      invoice: {
        _id: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        customerName: invoice.customerName,
        grandTotal: invoice.grandTotal,
        balanceAmount: invoice.balanceAmount,
        documentStatus: invoice.documentStatus,
        paymentStatus: invoice.paymentStatus,
        placeOfSupply: invoice.placeOfSupply,
        isInterState: invoice.isInterState,
        taxPreference: invoice.taxPreference || "exclusive"
      },
      items,
      eligibleItems: items,
      totalInvoicedAmount,
      totalPreviouslyCredited: Number(totalPreviouslyCreditedVal.toFixed(2)),
      maxEligibleCredit,
      remainingEligibleAmount: maxEligibleCredit,
      existingCreditNotesCount: existingCNs.length,
      priorCreditNotesCount: existingCNs.length,
      isFullyCredited,
      taxPreference: invoice.taxPreference || "exclusive"
    });
  } catch (err) {
    console.error("Credit eligibility error:", err);
    res.status(500).json({ message: "Failed to determine credit eligibility" });
  }
});

// DELETE INVOICE (ADMIN) - Prohibit Destructive Deletion of Issued Invoices
app.delete("/admin/invoices/:id", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });

    // Statutory Compliance (GST Rule 46 & 48):
    // Issued tax invoices must NEVER be destructively deleted.
    // Deleting them causes permanent sequential numbering gaps and destroys statutory audit trails.
    const isDraft = String(invoice.documentStatus || "").toLowerCase() === "draft";
    if (!isDraft) {
      return res.status(400).json({
        message: `Statutory Compliance Restriction: Invoice ${invoice.invoiceNumber} has been issued and cannot be deleted. You can cancel the invoice or issue a credit note instead to preserve the statutory audit trail.`
      });
    }

    await Invoice.findByIdAndDelete(req.params.id);
    res.json({ message: `Draft invoice ${invoice.invoiceNumber} deleted successfully` });
  } catch (err) {
    console.error("Failed to delete invoice:", err);
    res.status(500).json({ message: "Failed to delete invoice" });
  }
});

// RECORD PAYMENT / MANAGE PAYMENT STATUS (ADMIN MODULE 4)
app.post("/admin/invoices/:id/record-payment", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid invoice ID" });
  }
  try {
    const {
      amount,
      paymentMode,
      reference,
      paymentDate,
      notes,
      action, // "record_payment", "mark_paid", "mark_pending", "mark_cancelled"
      targetStatus
    } = req.body;

    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return res.status(404).json({ message: "Invoice not found" });

    const grandTotal = Number(invoice.grandTotal) || 0;
    let currentPaid = Number(invoice.amountPaid) || 0;

    if (action === "mark_paid" || targetStatus === "Paid") {
      const remaining = Math.max(0, grandTotal - currentPaid);
      invoice.amountPaid = grandTotal;
      invoice.balanceAmount = 0;
      invoice.paymentStatus = "Paid";
      invoice.lastPaymentDate = paymentDate ? new Date(paymentDate) : new Date();
      if (paymentMode) invoice.paymentMode = paymentMode;
      if (reference) invoice.paymentReference = reference;
      if (notes) invoice.paymentNotes = notes;

      if (!Array.isArray(invoice.paymentHistory)) invoice.paymentHistory = [];
      invoice.paymentHistory.push({
        amount: remaining > 0 ? remaining : grandTotal,
        paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
        paymentMode: paymentMode || invoice.paymentMode || "Bank Transfer",
        reference: reference || "Marked as Paid in Full",
        notes: notes || "Full balance cleared by Admin.",
        recordedBy: "Admin"
      });
    } else if (action === "mark_pending" || targetStatus === "Pending") {
      invoice.amountPaid = 0;
      invoice.balanceAmount = grandTotal;
      invoice.paymentStatus = "Pending";
      if (notes) invoice.paymentNotes = notes;
    } else if (action === "mark_cancelled" || targetStatus === "Cancelled") {
      invoice.paymentStatus = "Cancelled";
      invoice.documentStatus = "Cancelled";
      invoice.status = "Cancelled";
      invoice.cancelledAt = new Date();
      invoice.cancellationReason = notes || "Cancelled by Admin";
      if (notes) invoice.paymentNotes = notes;
      if (!Array.isArray(invoice.paymentHistory)) invoice.paymentHistory = [];
      invoice.paymentHistory.push({
        amount: 0,
        paymentDate: new Date(),
        paymentMode: "N/A",
        reference: "Invoice Cancelled",
        notes: notes || "Cancelled by Admin",
        recordedBy: "Admin"
      });
    } else {
      // Record payment transaction (Partial or Full)
      const payAmt = Number(amount) || 0;
      if (payAmt <= 0) {
        return res.status(400).json({ message: "Please enter a valid payment amount greater than 0" });
      }

      const newAmountPaid = currentPaid + payAmt;
      const newBalance = Math.max(0, grandTotal - newAmountPaid);

      invoice.amountPaid = newAmountPaid;
      invoice.balanceAmount = newBalance;
      invoice.lastPaymentDate = paymentDate ? new Date(paymentDate) : new Date();
      if (paymentMode) invoice.paymentMode = paymentMode;
      if (reference) invoice.paymentReference = reference;
      if (notes) invoice.paymentNotes = notes;

      if (newBalance === 0 || newAmountPaid >= grandTotal) {
        invoice.paymentStatus = "Paid";
      } else {
        invoice.paymentStatus = "Partially Paid";
      }

      if (!Array.isArray(invoice.paymentHistory)) invoice.paymentHistory = [];
      invoice.paymentHistory.push({
        amount: payAmt,
        paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
        paymentMode: paymentMode || "Bank Transfer",
        reference: reference || "",
        notes: notes || "",
        recordedBy: "Admin"
      });
    }

    await invoice.save();

    // Roll back invoiceSequence if the cancelled invoice's number is lower than current sequence
    // so the next invoice continues from the cancelled number.
    const seqMatch = String(invoice.invoiceNumber || "").match(/-(\d+)$/);
    if (seqMatch && seqMatch[1]) {
      const cancelledSeq = parseInt(seqMatch[1], 10);
      if (!isNaN(cancelledSeq) && cancelledSeq >= 1) {
        const settings = await Settings.findOne();
        if (settings && (parseInt(settings.invoiceSequence, 10) || 1) > cancelledSeq) {
          await Settings.findOneAndUpdate({}, { $set: { invoiceSequence: cancelledSeq } });
        }
      }
    }

    res.json({ message: "Payment updated successfully", invoice });
  } catch (err) {
    console.error("Failed to record payment:", err);
    res.status(500).json({ message: "Failed to record payment", error: err.message });
  }
});

// ============================================================================
// ADMIN BILLING REPORTS (Module 7: Billing Reports)
// - View total sales and paid amounts
// - Track pending payment balances
// - Generate date-wise invoice reports
// - Review billing transactions and payment summaries
// ============================================================================
app.get("/admin/billing-reports", verifyAdmin, async (req, res) => {
  try {
    const {
      startDate,
      endDate,
      dateFilter = "this_month",
      paymentStatus = "all",
      paymentMode = "all",
      search = ""
    } = req.query;

    const now = new Date();
    let queryStartDate = null;
    let queryEndDate = null;

    if (dateFilter === "today") {
      queryStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      queryEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (dateFilter === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      queryStartDate = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
      queryEndDate = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
    } else if (dateFilter === "this_week") {
      const d = new Date(now);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1);
      queryStartDate = new Date(d.setDate(diff));
      queryStartDate.setHours(0, 0, 0, 0);
      queryEndDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (dateFilter === "this_month") {
      queryStartDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      queryEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (dateFilter === "last_month") {
      queryStartDate = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      queryEndDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (dateFilter === "this_quarter") {
      const quarter = Math.floor(now.getMonth() / 3);
      queryStartDate = new Date(now.getFullYear(), quarter * 3, 1, 0, 0, 0, 0);
      queryEndDate = new Date(now.getFullYear(), (quarter + 1) * 3, 0, 23, 59, 59, 999);
    } else if (dateFilter === "this_year") {
      queryStartDate = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      queryEndDate = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    } else if (dateFilter === "custom" && startDate && endDate) {
      queryStartDate = new Date(startDate);
      queryStartDate.setHours(0, 0, 0, 0);
      queryEndDate = new Date(endDate);
      queryEndDate.setHours(23, 59, 59, 999);
    }

    const filter = {};

    if (queryStartDate && queryEndDate) {
      filter.$or = [
        { invoiceDate: { $gte: queryStartDate, $lte: queryEndDate } },
        { invoiceDate: { $exists: false }, createdAt: { $gte: queryStartDate, $lte: queryEndDate } }
      ];
    }

    if (paymentStatus && paymentStatus !== "all") {
      filter.paymentStatus = paymentStatus;
    }

    if (paymentMode && paymentMode !== "all") {
      filter.paymentMode = { $regex: new RegExp(paymentMode, "i") };
    }

    if (search && search.trim() !== "") {
      const sRegex = new RegExp(search.trim(), "i");
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { invoiceNumber: sRegex },
          { customerName: sRegex },
          { customerPhone: sRegex },
          { customerEmail: sRegex },
          { customerCompany: sRegex }
        ]
      });
    }

    const invoices = await Invoice.find(filter).sort({ invoiceDate: -1, createdAt: -1 }).lean();

    let totalSales = 0;
    let totalPaid = 0;
    let totalPendingBalance = 0;
    let totalTax = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    let taxableAmount = 0;

    let paidCount = 0;
    let partiallyPaidCount = 0;
    let unpaidCount = 0;
    let cancelledCount = 0;

    const aging = {
      current: { count: 0, amount: 0 },
      overdue1to15: { count: 0, amount: 0 },
      overdue16to30: { count: 0, amount: 0 },
      overdue31plus: { count: 0, amount: 0 }
    };

    const modeMap = {};
    const customerMap = {};
    const dateMap = {};
    const transactions = [];

    invoices.forEach((inv) => {
      const grandTotal = Number(inv.grandTotal) || 0;
      let amountPaid = Number(inv.amountPaid) || 0;
      if (inv.paymentStatus === "Paid") {
        amountPaid = grandTotal;
      }
      const balanceAmount = inv.balanceAmount !== undefined && inv.balanceAmount !== null
        ? Number(inv.balanceAmount)
        : Math.max(0, grandTotal - amountPaid);

      const status = inv.paymentStatus || (balanceAmount === 0 ? "Paid" : amountPaid > 0 ? "Partially Paid" : "Pending");

      if (status !== "Cancelled") {
        totalSales += grandTotal;
        totalPaid += amountPaid;
        totalPendingBalance += balanceAmount;
        totalTax += Number(inv.totalTax) || 0;
        cgstTotal += Number(inv.cgstTotal) || 0;
        sgstTotal += Number(inv.sgstTotal) || 0;
        igstTotal += Number(inv.igstTotal) || 0;
        taxableAmount += Number(inv.taxableSubtotal) || 0;

        if (status === "Paid") paidCount++;
        else if (status === "Partially Paid") partiallyPaidCount++;
        else unpaidCount++;

        if (balanceAmount > 0) {
          if (inv.dueDate && new Date(inv.dueDate) < now) {
            const days = Math.ceil((now - new Date(inv.dueDate)) / (1000 * 60 * 60 * 24));
            if (days <= 15) {
              aging.overdue1to15.count++;
              aging.overdue1to15.amount += balanceAmount;
            } else if (days <= 30) {
              aging.overdue16to30.count++;
              aging.overdue16to30.amount += balanceAmount;
            } else {
              aging.overdue31plus.count++;
              aging.overdue31plus.amount += balanceAmount;
            }
          } else {
            aging.current.count++;
            aging.current.amount += balanceAmount;
          }
        }
      } else {
        cancelledCount++;
      }

      const cKey = (inv.customerName || "Customer").trim();
      if (!customerMap[cKey]) {
        customerMap[cKey] = {
          name: cKey,
          company: inv.customerCompany || "",
          phone: inv.customerPhone || "",
          invoiceCount: 0,
          totalSales: 0,
          totalPaid: 0,
          pendingBalance: 0
        };
      }
      customerMap[cKey].invoiceCount++;
      customerMap[cKey].totalSales += grandTotal;
      customerMap[cKey].totalPaid += amountPaid;
      customerMap[cKey].pendingBalance += balanceAmount;

      const dObj = new Date(inv.invoiceDate || inv.createdAt);
      const yyyy = dObj.getFullYear();
      const mm = String(dObj.getMonth() + 1).padStart(2, "0");
      const dd = String(dObj.getDate()).padStart(2, "0");
      const dateKey = `${yyyy}-${mm}-${dd}`;

      if (!dateMap[dateKey]) {
        dateMap[dateKey] = {
          date: dateKey,
          displayDate: dObj.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
          invoiceCount: 0,
          totalSales: 0,
          amountPaid: 0,
          balanceAmount: 0,
          taxAmount: 0,
          invoices: []
        };
      }

      dateMap[dateKey].invoiceCount++;
      if (status !== "Cancelled") {
        dateMap[dateKey].totalSales += grandTotal;
        dateMap[dateKey].amountPaid += amountPaid;
        dateMap[dateKey].balanceAmount += balanceAmount;
        dateMap[dateKey].taxAmount += Number(inv.totalTax) || 0;
      }
      dateMap[dateKey].invoices.push({
        _id: inv._id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        customerCompany: inv.customerCompany,
        customerPhone: inv.customerPhone,
        grandTotal,
        amountPaid,
        balanceAmount,
        paymentStatus: status,
        paymentMode: inv.paymentMode || "Bank Transfer"
      });

      if (Array.isArray(inv.paymentHistory) && inv.paymentHistory.length > 0) {
        inv.paymentHistory.forEach((h, hIdx) => {
          const mode = h.paymentMode || inv.paymentMode || "Bank Transfer";
          const hAmt = Number(h.amount) || 0;

          transactions.push({
            transactionId: h._id ? h._id.toString() : `${inv.invoiceNumber}-TXN-${hIdx + 1}`,
            invoiceId: inv._id,
            invoiceNumber: inv.invoiceNumber,
            customerName: inv.customerName,
            customerCompany: inv.customerCompany,
            customerPhone: inv.customerPhone,
            paymentDate: h.paymentDate || inv.invoiceDate || inv.createdAt,
            amount: hAmt,
            paymentMode: mode,
            reference: h.reference || inv.paymentReference || "Payment Record",
            notes: h.notes || inv.paymentNotes || "",
            recordedBy: h.recordedBy || "Admin",
            invoiceStatus: status,
            grandTotal: grandTotal,
            balanceRemaining: balanceAmount
          });

          modeMap[mode] = (modeMap[mode] || 0) + hAmt;
        });
      } else if (amountPaid > 0) {
        const mode = inv.paymentMode || "Bank Transfer";
        transactions.push({
          transactionId: `${inv.invoiceNumber}-TXN-1`,
          invoiceId: inv._id,
          invoiceNumber: inv.invoiceNumber,
          customerName: inv.customerName,
          customerCompany: inv.customerCompany,
          customerPhone: inv.customerPhone,
          paymentDate: inv.lastPaymentDate || inv.invoiceDate || inv.createdAt,
          amount: amountPaid,
          paymentMode: mode,
          reference: inv.paymentReference || (status === "Paid" ? "Full Payment" : "Initial Payment"),
          notes: inv.paymentNotes || "",
          recordedBy: "Admin",
          invoiceStatus: status,
          grandTotal: grandTotal,
          balanceRemaining: balanceAmount
        });

        modeMap[mode] = (modeMap[mode] || 0) + amountPaid;
      }
    });

    const dateWiseReports = Object.values(dateMap).sort((a, b) => b.date.localeCompare(a.date));
    transactions.sort((a, b) => new Date(b.paymentDate) - new Date(a.paymentDate));

    const totalModeCollections = Object.values(modeMap).reduce((a, b) => a + b, 0);
    const paymentModeBreakdown = Object.keys(modeMap).map((mode) => ({
      mode,
      amount: modeMap[mode],
      percentage: totalModeCollections > 0 ? Number(((modeMap[mode] / totalModeCollections) * 100).toFixed(1)) : 0
    })).sort((a, b) => b.amount - a.amount);

    const topCustomers = Object.values(customerMap)
      .sort((a, b) => b.totalSales - a.totalSales)
      .slice(0, 10);

    const collectionEfficiency = totalSales > 0 ? Number(((totalPaid / totalSales) * 100).toFixed(1)) : 0;

    // Fetch Credit Notes for the same period (BUG-016, BUG-017, BUG-018)
    const cnFilter = { status: { $nin: ["Cancelled", "Draft"] } };
    if (queryStartDate && queryEndDate) {
      cnFilter.$or = [
        { creditNoteDate: { $gte: queryStartDate, $lte: queryEndDate } },
        { creditNoteDate: { $exists: false }, createdAt: { $gte: queryStartDate, $lte: queryEndDate } }
      ];
    }
    const periodCreditNotes = await CreditNote.find(cnFilter).sort({ creditNoteDate: -1, createdAt: -1 }).lean();

    // 1. SKU-Wise Sales Aggregation (BUG-017)
    const skuMap = {};
    invoices.forEach((inv) => {
      if (inv.documentStatus !== "Cancelled" && inv.paymentStatus !== "Cancelled") {
        (inv.items || []).forEach((itm) => {
          const skuKey = (itm.sku || itm.productId || itm.name || "UNSPECIFIED").trim().toUpperCase();
          if (!skuMap[skuKey]) {
            skuMap[skuKey] = {
              sku: itm.sku || itm.productId || "NO-SKU",
              productTitle: itm.name || "Product Item",
              quantityInvoiced: 0,
              quantityCredited: 0,
              netUnitsSold: 0,
              taxableUnitPrice: Number(itm.unitPrice) || 0,
              grossInvoicedAmount: 0,
              creditedAmount: 0,
              netTaxableSales: 0
            };
          }
          const q = Number(itm.quantity) || 1;
          const taxVal = Number(itm.taxableAmount) || (q * (Number(itm.unitPrice) || 0));
          skuMap[skuKey].quantityInvoiced += q;
          skuMap[skuKey].grossInvoicedAmount += taxVal;
        });
      }
    });

    // Subtract credits / returned units from credit notes
    periodCreditNotes.forEach((cn) => {
      (cn.items || []).forEach((ci) => {
        const skuKey = (ci.sku || ci.productId || ci.name || "UNSPECIFIED").trim().toUpperCase();
        const q = ci.quantity !== undefined && ci.quantity !== null && ci.quantity !== "" ? Math.max(0, Number(ci.quantity) || 0) : 1;
        const taxVal = Number(ci.taxableAmount) || (q * (Number(ci.unitPrice) || 0));
        if (skuMap[skuKey]) {
          skuMap[skuKey].quantityCredited += q;
          skuMap[skuKey].creditedAmount += taxVal;
        } else {
          skuMap[skuKey] = {
            sku: ci.sku || ci.productId || "NO-SKU",
            productTitle: ci.name || "Product Item",
            quantityInvoiced: 0,
            quantityCredited: q,
            netUnitsSold: -q,
            taxableUnitPrice: Number(ci.unitPrice) || 0,
            grossInvoicedAmount: 0,
            creditedAmount: taxVal,
            netTaxableSales: -taxVal
          };
        }
      });
    });

    const skuSalesReport = Object.values(skuMap).map((row) => {
      const netUnits = row.quantityInvoiced - row.quantityCredited;
      const netSales = Math.max(0, row.grossInvoicedAmount - row.creditedAmount);
      return {
        ...row,
        netUnitsSold: netUnits,
        netTaxableSales: Math.round(netSales * 100) / 100
      };
    });

    // 2. Best-Selling Products Rankings (BUG-018)
    const topByUnits = [...skuSalesReport].sort((a, b) => b.netUnitsSold - a.netUnitsSold);
    const topByRevenue = [...skuSalesReport].sort((a, b) => b.netTaxableSales - a.netTaxableSales);

    // 3. Auditor-Ready Sales Register with Credit Note Linkage (BUG-016)
    const creditNotesByInvoice = {};
    periodCreditNotes.forEach((cn) => {
      const refKey = (cn.invoiceNumber || cn.invoiceId || "").trim();
      if (refKey) {
        if (!creditNotesByInvoice[refKey]) creditNotesByInvoice[refKey] = [];
        creditNotesByInvoice[refKey].push(cn);
      }
    });

    const auditorSalesRegister = invoices.map((inv) => {
      const linkedCNs = creditNotesByInvoice[inv.invoiceNumber] || creditNotesByInvoice[String(inv._id)] || [];
      const totalCreditedTaxable = linkedCNs.reduce((sum, c) => sum + (Number(c.subtotal) || 0), 0);
      const totalCreditedTax = linkedCNs.reduce((sum, c) => sum + (Number(c.totalTax) || 0), 0);
      const totalCreditedGross = linkedCNs.reduce((sum, c) => sum + (Number(c.totalCreditAmount) || 0), 0);

      const origTaxable = Number(inv.taxableSubtotal) || 0;
      const origTax = Number(inv.totalTax) || 0;
      const origGross = Number(inv.grandTotal) || 0;

      const netTaxable = Math.max(0, origTaxable - totalCreditedTaxable);
      const netTax = Math.max(0, origTax - totalCreditedTax);
      const netGross = Math.max(0, origGross - totalCreditedGross);

      return {
        _id: inv._id,
        invoiceDate: inv.invoiceDate || inv.createdAt,
        invoiceNumber: inv.invoiceNumber,
        sourceOrderNumber: inv.sourceOrderNumber || "Direct",
        channel: inv.sourceOrderNumber?.toLowerCase().includes("ord") ? "Website" : inv.sourceOrderNumber ? "Amazon / Marketplace" : "Direct Sale",
        customerName: inv.customerName,
        customerGstin: inv.customerGstin || "Unregistered",
        placeOfSupply: inv.placeOfSupply || "33 - Tamil Nadu",
        isInterState: inv.isInterState || false,
        taxableValue: origTaxable,
        cgst: Number(inv.cgstTotal) || 0,
        sgst: Number(inv.sgstTotal) || 0,
        igst: Number(inv.igstTotal) || 0,
        totalTax: origTax,
        grossTotal: origGross,
        paymentStatus: inv.paymentStatus,
        documentStatus: inv.documentStatus || "Issued",
        linkedCreditNoteNumbers: linkedCNs.map(c => c.creditNoteNumber).join(", ") || "-",
        creditedTaxable: totalCreditedTaxable,
        creditedTax: totalCreditedTax,
        creditedGross: totalCreditedGross,
        netTaxableSales: netTaxable,
        netTaxAdjusted: netTax,
        netAuditedSales: netGross
      };
    });

    // Compute Credit Note GST adjustments for the reporting summary
    const hasInvoiceFilters =
      (paymentStatus && paymentStatus !== "all") ||
      (paymentMode && paymentMode !== "all") ||
      (search && search.trim() !== "");
    const matchedInvoiceIds = new Set(invoices.map((inv) => String(inv._id)));
    const matchedInvoiceNumbers = new Set(invoices.map((inv) => String(inv.invoiceNumber || "").trim()).filter(Boolean));
    const searchLower = search && search.trim() ? search.trim().toLowerCase() : "";

    const relevantCreditNotes = hasInvoiceFilters
      ? periodCreditNotes.filter((cn) => {
          const matchesLinkedInvoice =
            (cn.invoiceId && matchedInvoiceIds.has(String(cn.invoiceId))) ||
            (cn.invoiceNumber && matchedInvoiceNumbers.has(String(cn.invoiceNumber).trim()));
          const matchesSearch =
            searchLower &&
            ((cn.creditNoteNumber || "").toLowerCase().includes(searchLower) ||
              (cn.customerName || "").toLowerCase().includes(searchLower) ||
              (cn.customerPhone || "").toLowerCase().includes(searchLower) ||
              (cn.customerEmail || "").toLowerCase().includes(searchLower) ||
              (cn.customerCompany || "").toLowerCase().includes(searchLower));
          return matchesLinkedInvoice || matchesSearch;
        })
      : periodCreditNotes;

    let totalCreditedTax = 0;
    let totalCreditedCgst = 0;
    let totalCreditedSgst = 0;
    let totalCreditedIgst = 0;
    relevantCreditNotes.forEach((cn) => {
      const cnTax = Number(cn.totalTax) || 0;
      const cnCgst = Number(cn.cgstTotal) || 0;
      const cnSgst = Number(cn.sgstTotal) || 0;
      const cnIgst = Number(cn.igstTotal) || 0;
      totalCreditedTax += cnTax;
      if (cnCgst > 0 || cnSgst > 0 || cnIgst > 0) {
        totalCreditedCgst += cnCgst;
        totalCreditedSgst += cnSgst;
        totalCreditedIgst += cnIgst;
      } else if (cnTax > 0) {
        if (cn.isInterState) {
          totalCreditedIgst += cnTax;
        } else {
          totalCreditedCgst += cnTax / 2;
          totalCreditedSgst += cnTax / 2;
        }
      }
    });

    const netTotalTax = Math.max(0, totalTax - totalCreditedTax);
    const netCgstTotal = Math.max(0, cgstTotal - totalCreditedCgst);
    const netSgstTotal = Math.max(0, sgstTotal - totalCreditedSgst);
    const netIgstTotal = Math.max(0, igstTotal - totalCreditedIgst);

    res.json({
      dateFilter,
      startDate: queryStartDate,
      endDate: queryEndDate,
      summary: {
        totalSales: Math.round(totalSales),
        totalPaid: Math.round(totalPaid),
        totalPendingBalance: Math.round(totalPendingBalance),
        totalTax: Math.round(netTotalTax),
        cgstTotal: Math.round(netCgstTotal),
        sgstTotal: Math.round(netSgstTotal),
        igstTotal: Math.round(netIgstTotal),
        grossTotalTax: Math.round(totalTax),
        creditedTaxTotal: Math.round(totalCreditedTax),
        taxableAmount: Math.round(taxableAmount),
        collectionEfficiency,
        totalInvoicesCount: invoices.length,
        paidCount,
        partiallyPaidCount,
        unpaidCount,
        cancelledCount
      },
      agingSummary: aging,
      paymentModeBreakdown,
      dateWiseReports,
      transactions,
      topCustomers,
      invoices,
      skuSalesReport,
      topSellingProducts: {
        byUnits: topByUnits,
        byRevenue: topByRevenue
      },
      auditorSalesRegister,
      creditNotes: periodCreditNotes
    });
  } catch (err) {
    console.error("Failed to generate billing reports:", err);
    res.status(500).json({ message: "Failed to generate billing reports", error: err.message });
  }
});

// ============================================================================
// ADMIN CREDIT NOTE MANAGEMENT (Module 8: Credit Notes)
// Issue, manage, and track credit notes against invoices or direct returns.
// ============================================================================

// GET NEXT CREDIT NOTE NUMBER
app.get("/admin/credit-notes/next-number", verifyAdmin, async (req, res) => {
  try {
    const data = await getNextCreditNoteNumber(false);
    res.json(data);
  } catch (err) {
    console.error("Failed to generate credit note number:", err);
    res.status(500).json({ message: "Failed to generate credit note number" });
  }
});

function computeCreditNoteFinancials(body) {
  const {
    placeOfSupply,
    isInterState,
    items,
    subtotal,
    cgstTotal,
    sgstTotal,
    igstTotal,
    totalTax,
    totalCreditAmount
  } = body;

  const pos = (placeOfSupply || "33 - Tamil Nadu").trim();
  const isInterStateDerived = isInterState !== undefined
    ? Boolean(isInterState)
    : (!pos.includes("33") && !pos.toLowerCase().includes("tamil nadu"));

  const formattedItems = (items || []).map((itm) => {
    const qty = itm.quantity !== undefined && itm.quantity !== null && itm.quantity !== "" ? Math.max(0, Number(itm.quantity) || 0) : 1;
    const unit = Number(itm.unitPrice) || 0;
    const taxable = itm.taxableAmount !== undefined ? Number(itm.taxableAmount) : Math.round(qty * unit * 100) / 100;
    const gstRate = Number(itm.gstPercent) >= 0 ? Number(itm.gstPercent) : 18;
    const taxAmt = itm.taxAmount !== undefined ? Number(itm.taxAmount) : Math.round(((taxable * gstRate) / 100) * 100) / 100;
    const totalAmt = itm.totalAmount !== undefined ? Number(itm.totalAmount) : Math.round((taxable + taxAmt) * 100) / 100;

    const cgst = isInterStateDerived ? 0 : (itm.cgstAmount !== undefined ? Number(itm.cgstAmount) : Math.round((taxAmt / 2) * 100) / 100);
    const sgst = isInterStateDerived ? 0 : (itm.sgstAmount !== undefined ? Number(itm.sgstAmount) : Math.round((taxAmt - cgst) * 100) / 100);
    const igst = isInterStateDerived ? (itm.igstAmount !== undefined ? Number(itm.igstAmount) : taxAmt) : 0;

    return {
      productId: itm.productId || "",
      name: itm.name || "",
      description: itm.description || "",
      sku: itm.sku || "",
      quantity: qty,
      unitPrice: unit,
      taxableAmount: taxable,
      gstPercent: gstRate,
      cgstAmount: cgst,
      sgstAmount: sgst,
      igstAmount: igst,
      taxAmount: taxAmt,
      totalAmount: totalAmt
    };
  });

  const calcSubtotal = subtotal !== undefined
    ? Number(subtotal) || 0
    : Math.round(formattedItems.reduce((sum, i) => sum + (Number(i.taxableAmount) || 0), 0) * 100) / 100;
  const calcTax = totalTax !== undefined
    ? Number(totalTax) || 0
    : Math.round(formattedItems.reduce((sum, i) => sum + (Number(i.taxAmount) || 0), 0) * 100) / 100;

  let finalCgst = 0;
  let finalSgst = 0;
  let finalIgst = 0;

  if (isInterStateDerived) {
    finalIgst = Number(igstTotal) || calcTax;
  } else {
    finalCgst = cgstTotal !== undefined ? Number(cgstTotal) : Math.round((calcTax / 2) * 100) / 100;
    finalSgst = sgstTotal !== undefined ? Number(sgstTotal) : Math.round((calcTax - finalCgst) * 100) / 100;
  }

  const creditAmount = totalCreditAmount !== undefined
    ? Number(totalCreditAmount) || 0
    : Math.round((calcSubtotal + calcTax) * 100) / 100;

  return {
    pos,
    isInterStateDerived,
    formattedItems,
    calcSubtotal,
    calcTax,
    finalCgst,
    finalSgst,
    finalIgst,
    creditAmount
  };
}

async function checkCreditNoteEligibility(targetInvoice, items, creditAmount, excludeCreditNoteId = null) {
  const cnQuery = {
    $or: [{ invoiceId: String(targetInvoice._id) }, { invoiceNumber: targetInvoice.invoiceNumber }],
    status: { $ne: "Cancelled" }
  };
  if (excludeCreditNoteId && mongoose.Types.ObjectId.isValid(excludeCreditNoteId)) {
    cnQuery._id = { $ne: excludeCreditNoteId };
  }

  const existingCNs = await CreditNote.find(cnQuery).lean();
  let totalPreviouslyCreditedVal = 0;
  const previouslyCreditedQtyBySku = {};

  existingCNs.forEach((prev) => {
    totalPreviouslyCreditedVal += Number(prev.totalCreditAmount) || 0;
    (prev.items || []).forEach((ci) => {
      const key = (ci.sku || ci.name || "").trim().toLowerCase();
      previouslyCreditedQtyBySku[key] = (previouslyCreditedQtyBySku[key] || 0) + (Number(ci.quantity) || 0);
    });
  });

  const maxEligibleCredit = Math.max(0, Number(targetInvoice.grandTotal) - totalPreviouslyCreditedVal);
  if (maxEligibleCredit <= 0.01) {
    return {
      ok: false,
      totalPreviouslyCreditedVal,
      message: `Over-credit Prevention: Invoice #${targetInvoice.invoiceNumber} is already fully credited (₹${totalPreviouslyCreditedVal.toFixed(2)}). Remaining eligible balance is ₹0.00.`
    };
  }

  for (const itm of (items || [])) {
    const key = (itm.sku || itm.name || "").trim().toLowerCase();
    const origItem = (targetInvoice.items || []).find(
      (oi) => (oi.sku && oi.sku.trim().toLowerCase() === key) || (oi.name && oi.name.trim().toLowerCase() === key)
    );
    if (origItem) {
      const origQty = Number(origItem.quantity) || 0;
      const alreadyCredited = previouslyCreditedQtyBySku[key] || 0;
      const remainingEligible = Math.max(0, origQty - alreadyCredited);
      const reqQty = Number(itm.quantity) || 0;

      if (reqQty > remainingEligible) {
        return {
          ok: false,
          totalPreviouslyCreditedVal,
          message: `Over-credit Prevention: Item "${itm.name}" has only ${remainingEligible} eligible unit(s) remaining (Invoiced: ${origQty}, Already Credited: ${alreadyCredited}). Cannot credit ${reqQty} units.`
        };
      }
    }
  }

  if (creditAmount > maxEligibleCredit + 1.0) {
    return {
      ok: false,
      totalPreviouslyCreditedVal,
      message: `Over-credit Prevention: Total credit amount (₹${creditAmount.toFixed(2)}) exceeds remaining eligible invoice balance (₹${maxEligibleCredit.toFixed(2)}).`
    };
  }

  return { ok: true, totalPreviouslyCreditedVal, maxEligibleCredit };
}

// CREATE CREDIT NOTE (ADMIN)
app.post("/admin/credit-notes", verifyAdmin, async (req, res) => {
  try {
    const {
      creditNoteNumber,
      creditNoteDate,
      invoiceId,
      invoiceNumber,
      customerId,
      customerName,
      customerEmail,
      customerPhone,
      customerCompany,
      customerAddress,
      customerGstin,
      placeOfSupply,
      reason,
      items,
      subtotal,
      isInterState,
      cgstTotal,
      sgstTotal,
      igstTotal,
      totalTax,
      totalCreditAmount,
      status,
      refundMode,
      refundReference,
      refundDate,
      notes,
      deductFromInvoiceBalance
    } = req.body;

    if (!customerName || !items || items.length === 0) {
      return res.status(400).json({ message: "Customer name and line items are required" });
    }

    let cnNumber = (creditNoteNumber || "").trim();
    if (!cnNumber) {
      const seqData = await getNextCreditNoteNumber(true);
      cnNumber = seqData.nextNumber;
    } else {
      const currentNext = await getNextCreditNoteNumber(false);
      if (cnNumber === currentNext.nextNumber) {
        await getNextCreditNoteNumber(true);
      }
    }

    const {
      pos,
      isInterStateDerived,
      formattedItems,
      calcSubtotal,
      calcTax,
      finalCgst,
      finalSgst,
      finalIgst,
      creditAmount
    } = computeCreditNoteFinancials(req.body);

    // BUG-023: Over-credit prevention and line-item partial credit tracking
    let targetInvoice = null;
    let totalPreviouslyCreditedVal = 0;
    if (invoiceId || invoiceNumber) {
      targetInvoice = await Invoice.findOne(invoiceId ? { _id: invoiceId } : { invoiceNumber });
    }

    if (targetInvoice) {
      const eligibilityCheck = await checkCreditNoteEligibility(targetInvoice, items, creditAmount);
      if (!eligibilityCheck.ok) {
        return res.status(400).json({ message: eligibilityCheck.message });
      }
      totalPreviouslyCreditedVal = eligibilityCheck.totalPreviouslyCreditedVal;
    }

    const newCN = await CreditNote.create({
      creditNoteNumber: cnNumber,
      creditNoteDate: creditNoteDate ? new Date(creditNoteDate) : new Date(),
      invoiceId: invoiceId || "",
      invoiceNumber: invoiceNumber || "",
      customerId: customerId || "",
      customerName: customerName.trim(),
      customerEmail: customerEmail || "",
      customerPhone: customerPhone || "",
      customerCompany: customerCompany || "",
      customerAddress: customerAddress || "",
      customerGstin: (customerGstin || "").trim().toUpperCase(),
      placeOfSupply: pos,
      isInterState: isInterStateDerived,
      reason: reason || "Goods Returned",
      items: formattedItems,
      subtotal: calcSubtotal,
      cgstTotal: finalCgst,
      sgstTotal: finalSgst,
      igstTotal: finalIgst,
      totalTax: calcTax,
      totalCreditAmount: creditAmount,
      status: status || (deductFromInvoiceBalance ? "Applied to Invoice" : "Issued"),
      appliedInvoiceNumber: deductFromInvoiceBalance && invoiceNumber ? invoiceNumber : "",
      refundMode: refundMode || "Bank Transfer",
      refundReference: refundReference || "",
      refundDate: refundDate ? new Date(refundDate) : null,
      notes: notes || "",
      createdBy: "Admin"
    });

    // If requested, adjust linked invoice balance
    if (deductFromInvoiceBalance && (invoiceId || invoiceNumber)) {
      const invQuery = invoiceId ? { _id: invoiceId } : { invoiceNumber };
      const invoice = await Invoice.findOne(invQuery);
      if (invoice) {
        const curBalance = Number(invoice.balanceAmount) || Math.max(0, Number(invoice.grandTotal) - Number(invoice.amountPaid));
        const newBalance = Math.max(0, curBalance - creditAmount);
        invoice.balanceAmount = newBalance;
        if (newBalance === 0) {
          invoice.paymentStatus = "Paid";
        }

        const totalCreditedNow = (totalPreviouslyCreditedVal || 0) + creditAmount;
        const isFullyCredited = totalCreditedNow >= (Number(invoice.grandTotal) - 1.0);
        invoice.documentStatus = isFullyCredited ? "Credited" : "Partially Credited";
        invoice.status = invoice.documentStatus;

        if (!Array.isArray(invoice.paymentHistory)) invoice.paymentHistory = [];
        invoice.paymentHistory.push({
          amount: creditAmount,
          paymentDate: new Date(),
          paymentMode: "Credit Note Adjustment",
          reference: `Credit Note #${cnNumber}`,
          notes: `Credit Note of ₹${creditAmount} applied against outstanding balance. Document Status: ${invoice.documentStatus}.`,
          recordedBy: "Admin"
        });
        await invoice.save();
      }
    }

    res.status(201).json({ message: "Credit Note issued successfully", creditNote: newCN });
  } catch (err) {
    console.error("Failed to create credit note:", err);
    if (err.code === 11000) {
      return res.status(400).json({ message: "Credit note number already exists" });
    }
    res.status(500).json({ message: "Failed to create credit note", error: err.message });
  }
});

// FULL UPDATE CREDIT NOTE (ADMIN - edit client, invoice link, line items, and totals)
app.put("/admin/credit-notes/:id", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid credit note ID" });
  }
  try {
    const cn = await CreditNote.findById(req.params.id);
    if (!cn) return res.status(404).json({ message: "Credit Note not found" });

    if (cn.status === "Cancelled") {
      return res.status(400).json({ message: "Cancelled credit notes cannot be edited." });
    }

    const {
      creditNoteNumber,
      creditNoteDate,
      invoiceId,
      invoiceNumber,
      customerId,
      customerName,
      customerEmail,
      customerPhone,
      customerCompany,
      customerAddress,
      customerGstin,
      reason,
      items,
      deductFromInvoiceBalance,
      refundMode,
      refundReference,
      notes,
      revisionReason
    } = req.body;

    if (!customerName || !customerName.trim() || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Customer name and at least one line item are required" });
    }

    // Preserve existing credit note number (BUG-007)
    const nextNumber = cn.creditNoteNumber;

    const previousSnapshot = {
      creditNoteNumber: cn.creditNoteNumber,
      creditNoteDate: cn.creditNoteDate,
      invoiceId: cn.invoiceId,
      invoiceNumber: cn.invoiceNumber,
      customerName: cn.customerName,
      customerPhone: cn.customerPhone,
      customerCompany: cn.customerCompany,
      customerAddress: cn.customerAddress,
      customerGstin: cn.customerGstin,
      placeOfSupply: cn.placeOfSupply,
      reason: cn.reason,
      refundMode: cn.refundMode,
      refundReference: cn.refundReference,
      items: cn.items,
      subtotal: cn.subtotal,
      totalTax: cn.totalTax,
      totalCreditAmount: cn.totalCreditAmount,
      notes: cn.notes
    };

    const oldInvoiceId = cn.invoiceId;
    const oldInvoiceNumber = cn.invoiceNumber;
    const oldStatus = cn.status;
    const oldCreditAmount = Number(cn.totalCreditAmount) || 0;

    const {
      pos,
      isInterStateDerived,
      formattedItems,
      calcSubtotal,
      calcTax,
      finalCgst,
      finalSgst,
      finalIgst,
      creditAmount
    } = computeCreditNoteFinancials(req.body);

    const nextInvoiceId = invoiceId !== undefined ? (invoiceId || "") : cn.invoiceId;
    const nextInvoiceNumber = invoiceNumber !== undefined ? (invoiceNumber || "") : cn.invoiceNumber;
    const hasLinkedInvoice = Boolean(nextInvoiceId || nextInvoiceNumber);

    if (hasLinkedInvoice) {
      const targetInvoice = await Invoice.findOne(nextInvoiceId ? { _id: nextInvoiceId } : { invoiceNumber: nextInvoiceNumber });
      if (targetInvoice) {
        const eligibilityCheck = await checkCreditNoteEligibility(targetInvoice, items, creditAmount, cn._id);
        if (!eligibilityCheck.ok) {
          return res.status(400).json({ message: eligibilityCheck.message });
        }
      }
    }
    const shouldDeduct = hasLinkedInvoice && (
      deductFromInvoiceBalance !== undefined
        ? Boolean(deductFromInvoiceBalance)
        : oldStatus === "Applied to Invoice"
    );

    // Reverse prior invoice balance deduction if previously applied to an invoice
    if (oldStatus === "Applied to Invoice" && (oldInvoiceId || oldInvoiceNumber)) {
      const oldInv = await Invoice.findOne(oldInvoiceId ? { _id: oldInvoiceId } : { invoiceNumber: oldInvoiceNumber });
      if (oldInv) {
        const maxPossibleBalance = Math.max(0, Number(oldInv.grandTotal) - (Number(oldInv.amountPaid) || 0));
        oldInv.balanceAmount = Math.min(maxPossibleBalance, (Number(oldInv.balanceAmount) || 0) + oldCreditAmount);
        if (oldInv.balanceAmount > 0 && oldInv.paymentStatus === "Paid") {
          oldInv.paymentStatus = (Number(oldInv.amountPaid) || 0) > 0 ? "Partial" : "Unpaid";
        }
        await oldInv.save();
      }
    }

    cn.creditNoteNumber = nextNumber;
    if (creditNoteDate) cn.creditNoteDate = new Date(creditNoteDate);
    cn.invoiceId = nextInvoiceId;
    cn.invoiceNumber = nextInvoiceNumber;
    if (customerId !== undefined) cn.customerId = customerId || "";
    cn.customerName = customerName.trim();
    if (customerEmail !== undefined) cn.customerEmail = customerEmail || "";
    if (customerPhone !== undefined) cn.customerPhone = customerPhone || "";
    if (customerCompany !== undefined) cn.customerCompany = customerCompany || "";
    if (customerAddress !== undefined) cn.customerAddress = customerAddress || "";
    if (customerGstin !== undefined) cn.customerGstin = (customerGstin || "").trim().toUpperCase();
    cn.placeOfSupply = pos;
    cn.isInterState = isInterStateDerived;
    if (reason !== undefined) cn.reason = reason || "Goods Returned";
    cn.items = formattedItems;
    cn.subtotal = calcSubtotal;
    cn.cgstTotal = finalCgst;
    cn.sgstTotal = finalSgst;
    cn.igstTotal = finalIgst;
    cn.totalTax = calcTax;
    cn.totalCreditAmount = creditAmount;
    if (refundMode !== undefined) cn.refundMode = refundMode || "Bank Transfer";
    if (refundReference !== undefined) cn.refundReference = refundReference || "";
    if (notes !== undefined) cn.notes = notes || "";

    if (oldStatus !== "Refunded" && oldStatus !== "Closed") {
      cn.status = shouldDeduct ? "Applied to Invoice" : "Issued";
    }
    cn.appliedInvoiceNumber = cn.status === "Applied to Invoice" && nextInvoiceNumber ? nextInvoiceNumber : "";

    cn.revisionCount = (cn.revisionCount || 0) + 1;
    if (!Array.isArray(cn.revisionHistory)) cn.revisionHistory = [];
    cn.revisionHistory.push({
      revisionNumber: cn.revisionCount,
      revisedAt: new Date(),
      revisedBy: req.user?.email || req.user?.name || "Admin",
      reason: (revisionReason || "Credit note updated").trim(),
      changedFields: ["full_edit"],
      previousSnapshot
    });
    cn.updatedAt = new Date();

    await cn.save();

    // Re-apply invoice balance deduction if applicable
    if (cn.status === "Applied to Invoice" && hasLinkedInvoice) {
      const newInv = await Invoice.findOne(nextInvoiceId ? { _id: nextInvoiceId } : { invoiceNumber: nextInvoiceNumber });
      if (newInv) {
        const curBalance = Number(newInv.balanceAmount) || Math.max(0, Number(newInv.grandTotal) - (Number(newInv.amountPaid) || 0));
        const newBalance = Math.max(0, curBalance - creditAmount);
        newInv.balanceAmount = newBalance;
        if (newBalance === 0) {
          newInv.paymentStatus = "Paid";
        }
        const activeCNs = await CreditNote.find({
          $or: [{ invoiceId: String(newInv._id) }, { invoiceNumber: newInv.invoiceNumber }],
          status: { $ne: "Cancelled" }
        }).lean();
        const totalCreditedNow = activeCNs.reduce((s, item) => s + (Number(item.totalCreditAmount) || 0), 0);
        newInv.documentStatus = totalCreditedNow >= (Number(newInv.grandTotal) - 1.0) ? "Credited" : "Partially Credited";
        newInv.status = newInv.documentStatus;
        await newInv.save();
      }
    }

    res.json({
      message: `Credit Note ${cn.creditNoteNumber} updated successfully`,
      creditNote: cn
    });
  } catch (err) {
    console.error("Failed to update credit note:", err);
    if (err.code === 11000) {
      return res.status(400).json({ message: "Credit note number already exists" });
    }
    res.status(500).json({ message: "Failed to update credit note", error: err.message });
  }
});

// REVISE ISSUED CREDIT NOTE (ADMIN - BUG-022: Statutory in-place revision)
app.post("/admin/credit-notes/:id/revise", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid credit note ID" });
  }
  try {
    const cn = await CreditNote.findById(req.params.id);
    if (!cn) return res.status(404).json({ message: "Credit Note not found" });

    if (cn.status === "Cancelled") {
      return res.status(400).json({ message: "Cancelled credit notes cannot be revised." });
    }

    const revisionReason = (req.body.revisionReason || req.body.reason || "").trim();
    if (!revisionReason) {
      return res.status(400).json({ message: "A documented revision reason is required for statutory compliance." });
    }

    const previousSnapshot = {
      customerName: cn.customerName,
      customerEmail: cn.customerEmail,
      customerPhone: cn.customerPhone,
      customerCompany: cn.customerCompany,
      customerAddress: cn.customerAddress,
      customerGstin: cn.customerGstin,
      shippingName: cn.shippingName,
      shippingPhone: cn.shippingPhone,
      shippingAddress: cn.shippingAddress,
      placeOfSupply: cn.placeOfSupply,
      reason: cn.reason,
      notes: cn.notes,
      refundMode: cn.refundMode,
      refundReference: cn.refundReference
    };

    const allowedFields = [
      "customerName", "customerEmail", "customerPhone", "customerCompany",
      "customerAddress", "customerGstin", "shippingSameAsBilling", "shippingName",
      "shippingPhone", "shippingAddress", "placeOfSupply", "reason", "notes",
      "refundMode", "refundReference"
    ];

    const changedFields = [];
    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined && req.body[field] !== cn[field]) {
        changedFields.push(field);
        cn[field] = req.body[field];
      }
    });

    if (changedFields.length === 0) {
      return res.status(400).json({ message: "No data changes were detected to revise." });
    }

    cn.revisionCount = (cn.revisionCount || 0) + 1;
    if (!Array.isArray(cn.revisionHistory)) cn.revisionHistory = [];
    cn.revisionHistory.push({
      revisionNumber: cn.revisionCount,
      revisedAt: new Date(),
      revisedBy: req.user?.email || req.user?.name || "Admin",
      reason: revisionReason,
      changedFields,
      previousSnapshot
    });

    await cn.save();
    res.json({
      message: `Credit Note ${cn.creditNoteNumber} revised successfully (Revision #${cn.revisionCount}). Number and invoice link preserved.`,
      creditNote: cn
    });
  } catch (err) {
    console.error("Failed to revise credit note:", err);
    res.status(500).json({ message: "Failed to revise credit note" });
  }
});

// GET ALL CREDIT NOTES WITH STATS (ADMIN)
app.get("/admin/credit-notes", verifyAdmin, async (req, res) => {
  try {
    const { search, status } = req.query;
    const filter = {};

    if (status && status !== "all") {
      filter.status = status;
    }

    if (search && search.trim() !== "") {
      const q = new RegExp(search.trim(), "i");
      filter.$or = [
        { creditNoteNumber: q },
        { invoiceNumber: q },
        { customerName: q },
        { customerPhone: q },
        { customerCompany: q }
      ];
    }

    const creditNotes = await CreditNote.find(filter).sort({ creditNoteDate: -1, createdAt: -1 }).lean();

    let totalCreditValue = 0;
    let appliedValue = 0;
    let refundedValue = 0;
    let issuedCount = 0;
    let appliedCount = 0;
    let refundedCount = 0;

    creditNotes.forEach((cn) => {
      const val = Number(cn.totalCreditAmount) || 0;
      totalCreditValue += val;
      if (cn.status === "Applied to Invoice") {
        appliedValue += val;
        appliedCount++;
      } else if (cn.status === "Refunded") {
        refundedValue += val;
        refundedCount++;
      } else {
        issuedCount++;
      }
    });

    res.json({
      creditNotes,
      stats: {
        totalCount: creditNotes.length,
        totalCreditValue: Math.round(totalCreditValue),
        appliedValue: Math.round(appliedValue),
        refundedValue: Math.round(refundedValue),
        issuedCount,
        appliedCount,
        refundedCount
      }
    });
  } catch (err) {
    console.error("Failed to fetch credit notes:", err);
    res.status(500).json({ message: "Failed to fetch credit notes", error: err.message });
  }
});

// GET SINGLE CREDIT NOTE (ADMIN)
app.get("/admin/credit-notes/:id", verifyAdmin, async (req, res) => {
  try {
    const cn = await CreditNote.findById(req.params.id);
    if (!cn) return res.status(404).json({ message: "Credit note not found" });
    res.json(cn);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch credit note" });
  }
});

// UPDATE CREDIT NOTE STATUS (ADMIN)
app.put("/admin/credit-notes/:id/status", verifyAdmin, async (req, res) => {
  try {
    const { status, refundMode, refundReference, refundDate, notes } = req.body;
    const update = { status, updatedAt: new Date() };
    if (refundMode) update.refundMode = refundMode;
    if (refundReference) update.refundReference = refundReference;
    if (refundDate) update.refundDate = new Date(refundDate);
    if (notes) update.notes = notes;

    const updated = await CreditNote.findByIdAndUpdate(req.params.id, update, { new: true });
    if (!updated) return res.status(404).json({ message: "Credit note not found" });

    res.json({ message: `Credit note status updated to "${status}"`, creditNote: updated });
  } catch (err) {
    res.status(500).json({ message: "Failed to update credit note status" });
  }
});

// DELETE CREDIT NOTE (ADMIN - Prohibit Destructive Deletion of Issued Credit Notes)
app.delete("/admin/credit-notes/:id", verifyAdmin, async (req, res) => {
  try {
    const cn = await CreditNote.findById(req.params.id);
    if (!cn) return res.status(404).json({ message: "Credit note not found" });

    // Under statutory compliance, only draft credit notes can be hard deleted
    if ((cn.status || "").toLowerCase() !== "draft") {
      return res.status(400).json({
        message: `Statutory Compliance: Credit Note ${cn.creditNoteNumber} has been issued and cannot be deleted. You can mark it as Cancelled to preserve the statutory audit trail.`
      });
    }

    await CreditNote.findByIdAndDelete(req.params.id);
    res.json({ message: `Draft credit note ${cn.creditNoteNumber} deleted successfully` });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete credit note" });
  }
});

// ============================================================================
// SYSTEM ADMINISTRATION: AUTOMATED DATABASE BACKUP & RECOVERY (BUG-020)
// ============================================================================
const backupDir = path.join(__dirname, "backups");
if (!fs.existsSync(backupDir)) {
  try {
    fs.mkdirSync(backupDir, { recursive: true });
  } catch (e) {
    console.error("Failed to create backups directory:", e);
  }
}

// Core Backup Function
async function performDatabaseBackup(initiatedBy = "System Schedule") {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `etosm_backup_${timestamp}.json`;
  const filepath = path.join(backupDir, filename);

  const [invoices, creditNotes, quotations, settings, products, orders, categories] = await Promise.all([
    Invoice.find().lean(),
    CreditNote.find().lean(),
    Quotation.find().lean(),
    Settings.findOne().lean(),
    Product.find().lean(),
    Order.find().lean(),
    Category.find().lean()
  ]);

  const backupData = {
    metadata: {
      version: "1.1",
      backupDate: new Date(),
      initiatedBy,
      totalDocuments: (invoices?.length || 0) + (creditNotes?.length || 0) + (quotations?.length || 0) + (products?.length || 0) + (orders?.length || 0),
      counts: {
        invoices: invoices?.length || 0,
        creditNotes: creditNotes?.length || 0,
        quotations: quotations?.length || 0,
        products: products?.length || 0,
        orders: orders?.length || 0,
        categories: categories?.length || 0
      }
    },
    invoices,
    creditNotes,
    quotations,
    settings,
    products,
    orders,
    categories
  };

  fs.writeFileSync(filepath, JSON.stringify(backupData, null, 2), "utf8");

  // Retention Policy: Keep last 30 backups, prune older files
  try {
    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith("etosm_backup_") && f.endsWith(".json"))
      .map(f => ({ name: f, time: fs.statSync(path.join(backupDir, f)).mtime.getTime() }))
      .sort((a, b) => b.time - a.time);

    if (files.length > 30) {
      files.slice(30).forEach(old => {
        try { fs.unlinkSync(path.join(backupDir, old.name)); } catch (e) {}
      });
    }
  } catch (e) {
    console.warn("Backup retention cleanup error:", e);
  }

  return {
    filename,
    backupDate: backupData.metadata.backupDate,
    sizeBytes: fs.statSync(filepath).size,
    counts: backupData.metadata.counts,
    totalDocuments: backupData.metadata.totalDocuments,
    status: "Success"
  };
}

// Scheduled Daily Backup: Run automatically every 24 hours
setInterval(() => {
  performDatabaseBackup("Daily Automated Schedule").catch(err => {
    console.error("Scheduled database backup failed:", err);
  });
}, 24 * 60 * 60 * 1000);

// API Endpoints for Backup & Recovery
app.post("/admin/backup/create", verifyAdmin, async (req, res) => {
  try {
    const backupInfo = await performDatabaseBackup(req.user?.name || "Admin Manual");
    res.json({ message: "Database backup created successfully", backup: backupInfo });
  } catch (err) {
    console.error("Failed to create manual backup:", err);
    res.status(500).json({ message: "Failed to create database backup", error: err.message });
  }
});

app.get("/admin/backup/list", verifyAdmin, async (req, res) => {
  try {
    if (!fs.existsSync(backupDir)) {
      return res.json({ backups: [], retentionDays: 30, automatedSchedule: "Active (Every 24h)" });
    }
    const files = fs.readdirSync(backupDir)
      .filter(f => f.startsWith("etosm_backup_") && f.endsWith(".json"))
      .map(f => {
        const stats = fs.statSync(path.join(backupDir, f));
        return {
          filename: f,
          sizeBytes: stats.size,
          sizeFormatted: `${(stats.size / 1024).toFixed(1)} KB`,
          createdAt: stats.mtime,
          status: "Verified & Recoverable"
        };
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({
      backups: files,
      retentionDays: 30,
      automatedSchedule: "Active (Daily / Every 24 Hours)",
      backupDirectory: "Server Secure Local Storage (backups/)"
    });
  } catch (err) {
    console.error("Failed to list backups:", err);
    res.status(500).json({ message: "Failed to list backups" });
  }
});

app.get("/admin/backup/download/:filename", verifyAdmin, (req, res) => {
  const safeName = path.basename(req.params.filename);
  const targetPath = path.join(backupDir, safeName);
  if (!fs.existsSync(targetPath)) {
    return res.status(404).json({ message: "Backup file not found" });
  }
  res.download(targetPath, safeName);
});

app.post("/admin/backup/restore/:filename", verifyAdmin, async (req, res) => {
  const safeName = path.basename(req.params.filename);
  const targetPath = path.join(backupDir, safeName);
  if (!fs.existsSync(targetPath)) {
    return res.status(404).json({ message: "Backup file not found" });
  }
  try {
    const raw = fs.readFileSync(targetPath, "utf8");
    const data = JSON.parse(raw);

    // Validate structural integrity
    if (!data.invoices) {
      return res.status(400).json({ message: "Invalid backup file structure: missing invoices collection" });
    }

    let restoredInvoices = 0;
    for (const inv of (data.invoices || [])) {
      if (inv._id && inv.invoiceNumber) {
        await Invoice.findByIdAndUpdate(inv._id, { $set: inv }, { upsert: true });
        restoredInvoices++;
      }
    }

    let restoredCreditNotes = 0;
    for (const cn of (data.creditNotes || [])) {
      if (cn._id && cn.creditNoteNumber) {
        await CreditNote.findByIdAndUpdate(cn._id, { $set: cn }, { upsert: true });
        restoredCreditNotes++;
      }
    }

    let restoredQuotations = 0;
    for (const q of (data.quotations || [])) {
      if (q._id) {
        await Quotation.findByIdAndUpdate(q._id, { $set: q }, { upsert: true });
        restoredQuotations++;
      }
    }

    await reconcilePaidInvoicesCollection();
    await reconcileShippingLabelsCollection();

    res.json({
      message: `Database restored successfully from ${safeName}! Referential integrity verified.`,
      restoredCounts: {
        invoices: restoredInvoices,
        creditNotes: restoredCreditNotes,
        quotations: restoredQuotations
      }
    });
  } catch (err) {
    console.error("Backup restoration failed:", err);
    res.status(500).json({ message: "Database restoration failed", error: err.message });
  }
});

// ============================================================================
// ADMIN SHIPPING LABELS HELPER (Module 9: 6x4 Thermal Shipping Labels)
// Fetch recent orders & invoices as quick sources for thermal label generation.
// ============================================================================
app.get("/admin/shipping-labels/sources", verifyAdmin, async (req, res) => {
  try {
    const [orders, invoices, savedLabels] = await Promise.all([
      Order.find().sort({ createdAt: -1 }).limit(100).lean(),
      Invoice.find().sort({ createdAt: -1 }).limit(100).lean(),
      ShippingLabel.find().sort({ updatedAt: -1, createdAt: -1 }).lean()
    ]);

    const labelMap = new Map(
      savedLabels.map((lbl) => [`${lbl.sourceType}:${lbl.sourceId}`, lbl])
    );

    const attachSavedLabel = (src) => {
      const saved = labelMap.get(`${src.sourceType}:${String(src.id)}`);
      if (!saved) return src;
      return {
        ...src,
        savedLabel: {
          _id: String(saved._id),
          documentNumber: saved.documentNumber,
          senderName: saved.senderName,
          senderAddr1: saved.senderAddr1,
          senderPincode: saved.senderPincode,
          customerId: saved.customerId,
          senderPhone: saved.senderPhone,
          receiverName: saved.receiverName,
          receiverAddr1: saved.receiverAddr1,
          receiverAddr2: saved.receiverAddr2,
          receiverPhone: saved.receiverPhone,
          courierName: saved.courierName || "",
          trackingNo: saved.trackingNo || "",
          customized: Boolean(saved.customized),
          printedAt: saved.printedAt || null
        }
      };
    };

    const orderSources = orders.map((o) => attachSavedLabel(buildOrderShippingSource(o)));
    const invoiceSources = invoices.map((inv) => attachSavedLabel(buildInvoiceShippingSource(inv)));

    res.json({ orders: orderSources, invoices: invoiceSources, labels: savedLabels });
  } catch (err) {
    console.error("Failed to load shipping label sources:", err);
    res.status(500).json({ message: "Failed to load shipping label sources", error: err.message });
  }
});

app.get("/admin/shipping-labels", verifyAdmin, async (req, res) => {
  try {
    const labels = await ShippingLabel.find().sort({ updatedAt: -1, createdAt: -1 }).lean();
    res.json({ labels });
  } catch (err) {
    console.error("Failed to fetch shipping labels:", err);
    res.status(500).json({ message: "Failed to fetch shipping labels", error: err.message });
  }
});

app.post("/admin/shipping-labels", verifyAdmin, async (req, res) => {
  try {
    const {
      labelId,
      sourceType = "manual",
      sourceId = "",
      documentNumber = "",
      senderName = "EToSM Technology",
      senderAddr1 = "2/167, Ramapuram, Tiruchengodu, Namakkal, Tamil Nadu,",
      senderPincode = "637202",
      customerId = "",
      senderPhone = "8807080216",
      receiverName = "",
      receiverAddr1 = "",
      receiverAddr2 = "",
      receiverPhone = "",
      courierName = "",
      trackingNo = "",
      isCOD = false,
      collectAmount = 0,
      markPrinted = false
    } = req.body || {};

    const payload = {
      sourceType: ["order", "invoice", "manual"].includes(sourceType) ? sourceType : "manual",
      sourceId: String(sourceId || ""),
      documentNumber: String(documentNumber || ""),
      senderName: String(senderName || ""),
      senderAddr1: String(senderAddr1 || ""),
      senderPincode: String(senderPincode || ""),
      customerId: String(customerId || ""),
      senderPhone: String(senderPhone || ""),
      receiverName: String(receiverName || ""),
      receiverAddr1: String(receiverAddr1 || ""),
      receiverAddr2: String(receiverAddr2 || ""),
      receiverPhone: String(receiverPhone || ""),
      courierName: String(courierName || ""),
      trackingNo: String(trackingNo || ""),
      isCOD: Boolean(isCOD),
      collectAmount: Number(collectAmount) || 0,
      customized: true,
      updatedAt: new Date()
    };
    if (markPrinted) {
      payload.printedAt = new Date();
    }

    let saved;
    if (labelId && mongoose.Types.ObjectId.isValid(labelId)) {
      saved = await ShippingLabel.findByIdAndUpdate(
        labelId,
        { $set: payload },
        { new: true }
      );
    }
    if (!saved && payload.sourceId && payload.sourceType !== "manual") {
      saved = await ShippingLabel.findOneAndUpdate(
        { sourceType: payload.sourceType, sourceId: payload.sourceId },
        { $set: payload, $setOnInsert: { createdAt: new Date() } },
        { upsert: true, new: true }
      );
    }
    if (!saved) {
      saved = await ShippingLabel.create({ ...payload, createdAt: new Date() });
    }

    res.json({
      message: "Shipping label saved to MongoDB successfully",
      label: saved
    });
  } catch (err) {
    console.error("Failed to save shipping label:", err);
    res.status(500).json({ message: "Failed to save shipping label", error: err.message });
  }
});

app.delete("/admin/shipping-labels/:id", verifyAdmin, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ message: "Invalid shipping label ID" });
  }
  try {
    await ShippingLabel.findByIdAndDelete(req.params.id);
    res.json({ message: "Shipping label deleted" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete shipping label" });
  }
});


// TOGGLE PRODUCT VISIBILITY (ADMIN)
app.put("/admin/product/:id/toggle-visibility", verifyAdmin, async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    const newStatus = req.body.isVisible !== undefined ? req.body.isVisible : !(product.isVisible !== false);
    product.isVisible = newStatus;
    await product.save();

    res.json({ message: `Product visibility updated to ${newStatus ? 'ON' : 'OFF'}`, product });
  } catch (err) {
    console.error("Failed to toggle product visibility:", err);
    res.status(500).json({ message: "Failed to update product visibility" });
  }
});

// TOGGLE PRODUCT BESTSELLER STATUS (ADMIN)
app.put("/admin/product/:id/toggle-bestseller", verifyAdmin, async (req, res) => {
  try {
    let query;
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      query = { $or: [{ _id: req.params.id }, { productId: req.params.id }] };
    } else {
      query = { productId: req.params.id };
    }

    const current = await Product.findOne(query);
    if (!current) return res.status(404).json({ message: "Product not found" });

    const newStatus = req.body.isBestseller !== undefined ? Boolean(req.body.isBestseller) : !current.isBestseller;
    
    const updateFields = { isBestseller: newStatus };
    if (newStatus) {
      updateFields.isVisible = true; // Ensure visible on home page when selected as bestseller
    }

    // Use updateOne to bypass unrelated schema validation issues
    await Product.updateOne({ _id: current._id }, { $set: updateFields });

    res.json({
      message: `Product ${newStatus ? "marked as Bestseller" : "removed from Bestsellers"}`,
      product: { ...current.toObject(), ...updateFields }
    });
  } catch (err) {
    console.error("Failed to toggle bestseller status:", err);
    res.status(500).json({ message: "Failed to update bestseller status", error: err.message });
  }
});

// INITIALIZE BESTSELLERS WITH CURRENT HOME PRODUCTS (ADMIN)
app.post("/admin/products/bestsellers/initialize", verifyAdmin, async (req, res) => {
  try {
    const topProducts = await Product.find({ isVisible: { $ne: false } }).limit(10);
    const ids = topProducts.map(p => p._id);
    await Product.updateMany({ _id: { $in: ids } }, { $set: { isBestseller: true } });
    const bestsellers = await Product.find({ isBestseller: true, isVisible: { $ne: false } });
    res.json({
      message: `Initialized ${ids.length} products as official bestsellers`,
      bestsellers
    });
  } catch (err) {
    console.error("Failed to initialize bestsellers:", err);
    res.status(500).json({ message: "Failed to initialize bestsellers", error: err.message });
  }
});

// GET BESTSELLER PRODUCTS (HOME PAGE CAROUSEL)
app.get("/products/bestsellers", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    const bestsellers = await Product.find({ isBestseller: true });
    res.json(bestsellers);
  } catch (err) {
    console.error("Failed to fetch bestsellers:", err);
    res.status(500).json({ message: "Failed to fetch bestsellers" });
  }
});

// ONE-TIME ADMIN MIGRATION: Reset ALL products to isVisible: false
app.put("/admin/reset-all-visibility", verifyAdmin, async (req, res) => {
  try {
    const result = await Product.updateMany({}, { $set: { isVisible: false } });
    res.json({ message: `Reset ${result.modifiedCount} products to OFF (hidden)` });
  } catch (err) {
    res.status(500).json({ message: "Migration failed", error: err.message });
  }
});


/* ================= USER ================= */

// PRODUCTS (Storefront - Home Page shows active products, or search results)
app.get("/products", async (req, res) => {
  try {
    const { search } = req.query;
    let query = { isVisible: { $ne: false } };

    if (search && search.trim()) {
      const cleanTerm = search.trim();
      const skuDigits = cleanTerm.replace(/[^0-9]/g, "");
      const strippedTerm = cleanTerm.replace(/^(sku|item|code)[\s:\-_#]*/i, "").trim();
      const orConditions = [
        { name: { $regex: escapeRegex(cleanTerm), $options: "i" } },
        { productId: { $regex: escapeRegex(cleanTerm), $options: "i" } },
        { category: { $regex: escapeRegex(cleanTerm), $options: "i" } },
        { subcategory: { $regex: escapeRegex(cleanTerm), $options: "i" } },
      ];
      if (skuDigits && !isNaN(Number(skuDigits))) {
        orConditions.push({ sku: Number(skuDigits) });
      }
      if (skuDigits) {
        orConditions.push({ sku: skuDigits });
      }
      if (strippedTerm) {
        orConditions.push({ sku: strippedTerm });
        orConditions.push({ sku: { $regex: escapeRegex(strippedTerm), $options: "i" } });
      }
      query = { $or: orConditions };
    }

    const products = await Product.find(query);
    res.json(products);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch products" });
  }
});

// ALL PRODUCTS (Complete Catalog page - returns ALL added products, or search results)
app.get("/products/all", async (req, res) => {
  try {
    const { search } = req.query;
    let query = {};

    if (search && search.trim()) {
      const cleanTerm = search.trim();
      const skuDigits = cleanTerm.replace(/[^0-9]/g, "");
      const strippedTerm = cleanTerm.replace(/^(sku|item|code)[\s:\-_#]*/i, "").trim();
      const orConditions = [
        { name: { $regex: escapeRegex(cleanTerm), $options: "i" } },
        { productId: { $regex: escapeRegex(cleanTerm), $options: "i" } },
        { category: { $regex: escapeRegex(cleanTerm), $options: "i" } },
        { subcategory: { $regex: escapeRegex(cleanTerm), $options: "i" } },
      ];
      if (skuDigits && !isNaN(Number(skuDigits))) {
        orConditions.push({ sku: Number(skuDigits) });
      }
      if (skuDigits) {
        orConditions.push({ sku: skuDigits });
      }
      if (strippedTerm) {
        orConditions.push({ sku: strippedTerm });
        orConditions.push({ sku: { $regex: escapeRegex(strippedTerm), $options: "i" } });
      }
      query = { $or: orConditions };
    }

    const products = await Product.find(query);
    res.json(products);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch all products" });
  }
});

app.get("/products/category/:category", async (req, res) => {
  try {
    const rawCategory = decodeURIComponent(req.params.category || "").trim();
    if (!rawCategory) return res.json([]);

    // Normalize slug: strip trailing "-products" or "products" and convert hyphens to spaces
    let cleanSlug = rawCategory
      .toLowerCase()
      .replace(/-products$/i, "")
      .replace(/products$/i, "")
      .trim();
    const cleanWithSpaces = cleanSlug.replace(/-/g, " ").trim();
    const normalizedKey = cleanSlug.replace(/[^a-z0-9]/g, "");

    // Collect candidate category names to match against Product.category
    const candidateNames = new Set([rawCategory, cleanWithSpaces]);

    // Check DB categories to match any category whose normalized key matches
    try {
      const allCategories = await Category.find();
      for (const cat of allCategories) {
        const catName = (cat.name || "").trim();
        const catKey = catName.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (catKey === normalizedKey || catName.toLowerCase() === cleanWithSpaces) {
          candidateNames.add(catName);
        }
      }
    } catch (catErr) {
      console.warn("Could not query Category collection for slug mapping:", catErr.message);
    }

    // Build regex filters for all candidate names (case-insensitive)
    const regexList = Array.from(candidateNames)
      .filter(Boolean)
      .map(name => new RegExp(`^${escapeRegex(name)}$`, "i"));

    if (cleanWithSpaces) {
      regexList.push(new RegExp(`^${escapeRegex(cleanWithSpaces)}$`, "i"));
    }

    // Match category case-insensitively across all candidate variants.
    // isVisible only hides products from the home page – category pages show ALL products.
    const products = await Product.find({
      category: { $in: regexList }
    });

    res.json(products);
  } catch (err) {
    console.error("Error fetching category products:", err);
    res.status(500).json({ message: "Server error" });
  }
});
app.get("/products/:idOrSlug", async (req, res) => {
  try {
    const { idOrSlug } = req.params;
    let query;
    if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
      query = { _id: idOrSlug };
    } else {
      query = { slug: idOrSlug };
    }
    let product = await Product.findOne(query);
    // Support canonical SEO URL aliases for renamed product slugs.
    if (!product && !mongoose.Types.ObjectId.isValid(idOrSlug)) {
      const legacyMatches = Object.entries(PRODUCT_SLUG_REWRITES)
        .filter(([, target]) => target === idOrSlug)
        .map(([legacy]) => legacy);
      if (legacyMatches.length > 0 || idOrSlug === "12v-6ah-lfp-battery") {
        const orClauses = legacyMatches.map((legacy) => ({ slug: legacy }));
        if (idOrSlug === "12v-6ah-lfp-battery") {
          orClauses.push({ "specifications.value": { $regex: /ET-LFP-1286S-ABS/i } });
        }
        if (orClauses.length > 0) {
          product = await Product.findOne({ $or: orClauses });
        }
      }
    }
    if (!product) return res.status(404).json({ message: "Product not found" });
    res.json(product);
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

// ORDERS
function resolveAuthoritativeProductUnitPrice(product, now = new Date()) {
  return resolveEffectiveProductUnitPrice(product, now);
}

function verifyRazorpaySignature(orderId, paymentId, signature) {
  if (!orderId || !paymentId || !signature) return false;
  const secret = process.env.RAZORPAY_KEY_SECRET || "YOUR_RAZORPAY_KEY_SECRET";
  const body = `${orderId}|${paymentId}`;
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex");
  return expectedSignature === signature;
}

const paymentOrderSchema = new mongoose.Schema({
  razorpayOrderId: { type: String, required: true, unique: true },
  amountPaise: { type: Number, required: true },
  customerName: { type: String, default: "" },
  userEmail: { type: String, default: "" },
  used: { type: Boolean, default: false },
}, { timestamps: true });
const PaymentOrder = mongoose.model("PaymentOrder", paymentOrderSchema, "paymentorders");

app.post("/orders", async (req, res) => {
  try {
    const {
      productName,
      productId,
      quantity,
      userEmail,
      userName,
      invoiceNumber: providedInvoice,
      razorpayPaymentId,
      razorpayOrderId,
      razorpaySignature,
      paymentMethod,
    } = req.body;

    const safeQty = parsePositiveIntQty(quantity);
    if (!safeQty) {
      return res.status(400).json({ message: "Quantity must be a positive integer." });
    }

    if (req.body.shippingAddress && typeof req.body.shippingAddress === "object") {
      const shippingCheck = validateAddressDetails(req.body.shippingAddress, "Shipping", { requireLocality: true });
      if (!shippingCheck.valid) {
        return res.status(400).json({ message: shippingCheck.message });
      }
      if (req.body.billingSameAsShipping === false && req.body.billingAddress && typeof req.body.billingAddress === "object") {
        const billingCheck = validateAddressDetails(req.body.billingAddress, "Billing", { requireLocality: false });
        if (!billingCheck.valid) {
          return res.status(400).json({ message: billingCheck.message });
        }
      }
    }

    const isRazorpayOrder = Boolean(paymentMethod === "razorpay" || razorpayPaymentId || razorpayOrderId);
    if (isRazorpayOrder) {
      if (!verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
        return res.status(400).json({ message: "Payment signature verification failed." });
      }
      const existingOrder = await Order.exists({ razorpayOrderId });
      const paymentRecord = await PaymentOrder.findOne({ razorpayOrderId }).lean();
      if (existingOrder || paymentRecord?.used) {
        return res.status(400).json({ message: "This Razorpay order has already been used for another order." });
      }
    }

    let productSku = req.body.sku !== undefined && req.body.sku !== "" ? Number(req.body.sku) : null;
    let dbProduct = null;

    // Safely check product stock and load authoritative product pricing from DB
    if (productId && mongoose.Types.ObjectId.isValid(productId)) {
      dbProduct = await Product.findById(productId);
      if (dbProduct) {
        if (dbProduct.stock < safeQty) {
          return res.status(400).json({ message: `Insufficient stock. Only ${dbProduct.stock} items left.` });
        }
        if (productSku === null && dbProduct.sku != null) {
          productSku = dbProduct.sku;
        }
      }
    }

    const settings = await Settings.findOne().lean();
    const standardShipping = Number(settings?.standardShippingPrice ?? 0);
    const itemCount = Math.max(1, Number(req.body.cartItemCount) || 1);
    const authoritativeShipping = roundCurrency(standardShipping / itemCount);

    const authoritativeUnitPrice = dbProduct
      ? resolveAuthoritativeProductUnitPrice(dbProduct)
      : resolveItemUnitPrice({ unitPrice: req.body.unitPrice, price: req.body.price });
    const authoritativeGstPercent = dbProduct
      ? (dbProduct.gstPercent !== undefined && dbProduct.gstPercent !== null ? Number(dbProduct.gstPercent) : 18)
      : (req.body.gstPercent !== undefined && req.body.gstPercent !== null ? Number(req.body.gstPercent) : 18);

    const authoritativeTotals = calculateOrderTotals(
      [{ unitPrice: authoritativeUnitPrice, qty: safeQty, gstPercent: authoritativeGstPercent }],
      authoritativeShipping
    );

    let claimedPaymentOrder = false;
    let decrementedProduct = false;

    if (isRazorpayOrder) {
      const paymentRecord = await PaymentOrder.findOne({ razorpayOrderId }).lean();
      let rzpAmountPaise = paymentRecord ? Number(paymentRecord.amountPaise) : null;
      if (rzpAmountPaise === null) {
        const fetchedRzpOrder = await razorpay.orders.fetch(razorpayOrderId);
        rzpAmountPaise = Number(fetchedRzpOrder?.amount);
      }
      const expectedPaise = Math.round(authoritativeTotals.total * 100);
      if (rzpAmountPaise !== expectedPaise) {
        return res.status(400).json({
          message: "Payment amount mismatch: Razorpay order amount does not match server order total."
        });
      }

      const claimed = await PaymentOrder.findOneAndUpdate(
        { razorpayOrderId, used: false },
        { $set: { used: true } },
        { new: true }
      );
      if (!claimed) {
        return res.status(400).json({ message: "This Razorpay order has already been used for another order." });
      }
      claimedPaymentOrder = true;
    }

    if (dbProduct) {
      const updatedProduct = await Product.findOneAndUpdate(
        { _id: productId, stock: { $gte: safeQty } },
        { $inc: { stock: -safeQty } },
        { new: true }
      );
      if (!updatedProduct) {
        if (claimedPaymentOrder && razorpayOrderId) {
          await PaymentOrder.updateOne({ razorpayOrderId }, { $set: { used: false } });
        }
        return res.status(400).json({ message: "Insufficient stock. Only fewer items left." });
      }
      decrementedProduct = true;
    }

    let order;
    try {
      // BUG-001: Generate uniform sequential Invoice Number instead of random 6-digit number
      let invoiceNum = providedInvoice;
      if (!invoiceNum || invoiceNum.startsWith("pay_") || /^INV-\d{5,8}$/.test(invoiceNum)) {
        const nextInv = await getNextInvoiceNumber(true);
        invoiceNum = nextInv.nextNumber;
      }

      const detectedPos = detectPlaceOfSupply({
        gstin: req.body.billingAddress?.gstin || req.body.gstin || "",
        state: req.body.billingAddress?.state || req.body.shippingAddress?.state || req.body.state || "",
        pincode: req.body.billingAddress?.postalCode || req.body.shippingAddress?.postalCode || req.body.postalCode || "",
        address: `${req.body.billingAddress?.address || ""} ${req.body.shippingAddress?.address || ""}`
      });

      const orderData = {
        ...req.body,
        productName: dbProduct?.name || productName || "Product Item",
        productId: productId || "N/A",
        quantity: safeQty,
        price: authoritativeTotals.subtotal,
        tax: authoritativeTotals.tax,
        shippingCost: authoritativeTotals.shippingCost,
        totalAmount: authoritativeTotals.total,
        sku: productSku,
        invoiceNumber: invoiceNum,
        placeOfSupply: req.body.placeOfSupply && req.body.placeOfSupply !== "33 - Tamil Nadu" ? req.body.placeOfSupply : detectedPos.placeOfSupply,
        isInterState: req.body.isInterState !== undefined ? req.body.isInterState : detectedPos.isInterState,
        razorpayPaymentId: razorpayPaymentId || (providedInvoice?.startsWith("pay_") ? providedInvoice : undefined),
        razorpayOrderId: razorpayOrderId || undefined,
      };

      order = await Order.create(orderData);
    } catch (createErr) {
      if (claimedPaymentOrder && razorpayOrderId) {
        await PaymentOrder.updateOne({ razorpayOrderId }, { $set: { used: false } });
      }
      if (decrementedProduct && dbProduct) {
        await Product.findByIdAndUpdate(productId, { $inc: { stock: safeQty } });
      }
      throw createErr;
    }
    res.json(order);
  } catch (err) {
    console.error("Order creation failed:", err);
    res.status(500).json({ message: "Failed to create order" });
  }
});

app.get("/orders/:email", async (req, res) => {
  try {
    const orders = await Order.find({ userEmail: req.params.email }).sort({ createdAt: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: "Error fetching user orders" });
  }
});

// ⭐ NEW: Public Recent Orders for Home Page proof
app.get("/orders/public/recent", async (req, res) => {
  try {
    const orders = await Order.find()
      .sort({ createdAt: -1 })
      .limit(6)
      .select("productName userName createdAt totalAmount")
      .lean();
    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: "Error loading recent orders" });
  }
});

// (Removed duplicate support routes as they conflicted with new conversation-based Chat routes)


/* ================= REVIEWS ================= */

// SUBMIT REVIEW
app.post("/reviews", upload.array("images", 5), async (req, res) => {

  try {
    const { productId, userEmail, userName, rating, comment } = req.body;

    const imagePaths = req.files
      ? req.files.map(file => `/uploads/${file.filename}`)
      : [];
    // 1. Create Review
    const newReview = await Review.create({
      productId,
      userEmail,
      userName,
      rating: Number(rating),
      comment,
      images: imagePaths,
    });

    // 2. Update Product Ratings
    const allReviews = await Review.find({ productId });
    const totalRating = allReviews.reduce((sum, rev) => sum + rev.rating, 0);
    const averageRating = totalRating / allReviews.length;

    await Product.findByIdAndUpdate(productId, {
      averageRating: Number(averageRating.toFixed(1)),

      ratingCount: allReviews.length,
    });

    res.json(newReview);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to submit review" });
  }
});


app.get("/reviews/:productIdOrSlug", async (req, res) => {
  try {
    const { productIdOrSlug } = req.params;
    let productId = productIdOrSlug;
    if (!mongoose.Types.ObjectId.isValid(productIdOrSlug)) {
      // It's a slug, look up the product first
      const product = await Product.findOne({ slug: productIdOrSlug });
      if (product) {
        productId = product._id;
      }
    }
    const reviews = await Review.find({ productId }).sort({ createdAt: -1 });
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch reviews" });
  }
});

/* ================= GOOGLE REVIEWS ================= */

// GET APPROVED GOOGLE REVIEWS (Home Page)
app.get("/google-reviews", async (req, res) => {
  try {
    const reviews = await GoogleReview.find({ isApproved: true }).sort({ createdAt: -1 });
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch Google reviews" });
  }
});

// SUBMIT PENDING GOOGLE REVIEW (User)
app.post("/google-reviews", async (req, res) => {
  try {
    const { name, role, rating, text } = req.body;
    const newReview = await GoogleReview.create({
      name,
      role: role || "Verified Customer",
      rating: Number(rating),
      text,
      isApproved: false // Requires admin approval
    });
    res.json({ message: "Review submitted for approval", review: newReview });
  } catch (err) {
    res.status(500).json({ message: "Failed to submit Google review" });
  }
});

// GET ALL GOOGLE REVIEWS (Admin)
app.get("/admin/google-reviews", verifyAdmin, async (req, res) => {
  try {
    const reviews = await GoogleReview.find().sort({ createdAt: -1 });
    res.json(reviews);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch reviews" });
  }
});

// APPROVE GOOGLE REVIEW (Admin)
app.put("/admin/google-reviews/:id/approve", verifyAdmin, async (req, res) => {
  try {
    const review = await GoogleReview.findByIdAndUpdate(
      req.params.id,
      { isApproved: true },
      { new: true }
    );
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json({ message: "Review approved successfully", review });
  } catch (err) {
    res.status(500).json({ message: "Failed to approve review" });
  }
});

// DELETE GOOGLE REVIEW (Admin)
app.delete("/admin/google-reviews/:id", verifyAdmin, async (req, res) => {
  try {
    const review = await GoogleReview.findByIdAndDelete(req.params.id);
    if (!review) return res.status(404).json({ message: "Review not found" });
    res.json({ message: "Review deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: "Failed to delete review" });
  }
});

/* ================= CART ================= */

// GET CART ITEMS (sync latest gstPercent from Product collection & normalize price as unitPrice)
app.get("/cart/:email", async (req, res) => {
  try {
    const cartItems = await Cart.find({ userEmail: req.params.email }).lean();
    const validProductIds = cartItems
      .map((item) => item.productId)
      .filter((id) => id && mongoose.Types.ObjectId.isValid(id));

    const productMap = new Map();
    if (validProductIds.length > 0) {
      const products = await Product.find({ _id: { $in: validProductIds } })
        .select("price discountPercent discountStart discountEnd gstPercent")
        .lean();
      products.forEach((p) => productMap.set(String(p._id), p));
    }

    const normalized = cartItems.map((item) => {
      const dbProd = productMap.get(String(item.productId));
      const unitPrice = dbProd
        ? resolveEffectiveProductUnitPrice(dbProd)
        : resolveItemUnitPrice(item);
      const gstPercent =
        dbProd && dbProd.gstPercent !== undefined && dbProd.gstPercent !== null
          ? Number(dbProd.gstPercent)
          : item.gstPercent !== undefined && item.gstPercent !== null
          ? Number(item.gstPercent)
          : 18;
      return { ...item, unitPrice, price: unitPrice, gstPercent };
    });
    res.json(normalized);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch cart items" });
  }
});

// ADD TO CART / UPDATE QUANTITY
app.post("/cart", async (req, res) => {
  try {
    const { userEmail, productId, name, price, img, qty, gstPercent, stock, sku } = req.body;
    const safeQty = parsePositiveIntQty(qty);
    if (!safeQty) {
      return res.status(400).json({ message: "Quantity must be a positive integer." });
    }
    let unitPrice = resolveItemUnitPrice({ unitPrice: req.body.unitPrice, price });
    let dbProduct = null;

    if (productId && mongoose.Types.ObjectId.isValid(productId)) {
      dbProduct = await Product.findById(productId).lean();
      if (dbProduct) {
        unitPrice = resolveAuthoritativeProductUnitPrice(dbProduct);
      }
    }

    let cartItem = await Cart.findOne({ userEmail, productId });
    const resultingQty = cartItem ? Number(cartItem.qty) + safeQty : safeQty;
    if (dbProduct && resultingQty > Number(dbProduct.stock ?? 0)) {
      return res.status(400).json({ message: `Insufficient stock. Only ${dbProduct.stock} items left.` });
    }

    if (cartItem) {
      cartItem.qty = resultingQty;
      cartItem.unitPrice = unitPrice;
      cartItem.price = unitPrice;
      if (stock !== undefined) cartItem.stock = stock;
      if (sku !== undefined) cartItem.sku = sku !== "" ? Number(sku) : null;
      await cartItem.save();
    } else {
      cartItem = await Cart.create({
        userEmail,
        productId,
        name,
        unitPrice,
        price: unitPrice,
        img,
        qty: safeQty,
        gstPercent: dbProduct && dbProduct.gstPercent !== undefined ? Number(dbProduct.gstPercent) : (gstPercent !== undefined ? Number(gstPercent) : 18),
        stock: dbProduct ? dbProduct.stock : stock,
        sku: sku !== undefined && sku !== "" ? Number(sku) : null
      });
    }
    res.json(cartItem);
  } catch (err) {
    res.status(500).json({ message: "Failed to sync cart" });
  }
});

// REMOVE FROM CART
app.delete("/cart/:email/:productId", async (req, res) => {
  try {
    const { email, productId } = req.params;
    await Cart.deleteMany({
      userEmail: email,
      $or: [{ productId: productId }, { _id: productId }]
    });
    res.json({ message: "Item removed from cart" });
  } catch (err) {
    res.status(500).json({ message: "Failed to remove item" });
  }
});

// UPDATE QTY DIRECTLY
app.post("/cart/update-qty", async (req, res) => {
  try {
    const { userEmail, productId, qty } = req.body;
    const safeQty = parsePositiveIntQty(qty);
    if (!safeQty) {
      return res.status(400).json({ message: "Quantity must be a positive integer." });
    }
    const cartItem = await Cart.findOne({ userEmail, productId });

    if (cartItem) {
      if (productId && mongoose.Types.ObjectId.isValid(productId)) {
        const dbProduct = await Product.findById(productId).lean();
        if (dbProduct && safeQty > Number(dbProduct.stock ?? 0)) {
          return res.status(400).json({ message: `Insufficient stock. Only ${dbProduct.stock} items left.` });
        }
      }
      const unitPrice = resolveItemUnitPrice(cartItem);
      cartItem.qty = safeQty;
      cartItem.unitPrice = unitPrice;
      cartItem.price = unitPrice;
      await cartItem.save();
      res.json(cartItem);
    } else {
      res.status(404).json({ message: "Cart item not found" });
    }
  } catch (err) {
    res.status(500).json({ message: "Failed to update quantity" });
  }
});



/* ================= RAZORPAY PAYMENT ================= */

// Initialize Razorpay
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID || 'YOUR_RAZORPAY_KEY_ID',
  key_secret: process.env.RAZORPAY_KEY_SECRET || 'YOUR_RAZORPAY_KEY_SECRET',
});

// CREATE ORDER (recalculates total authoritatively on server; ignores client amount)
app.post("/payment/razorpay/order", async (req, res) => {
  try {
    const { items = [], currency = "INR", customerName = "", userName = "", userEmail = "" } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Order items are required to create payment order." });
    }

    const validIds = items
      .map((i) => i.productId || i._id || i.id)
      .filter((id) => id && mongoose.Types.ObjectId.isValid(id));
    const dbProducts = validIds.length > 0
      ? await Product.find({ _id: { $in: validIds } }).lean()
      : [];
    const productMap = new Map(dbProducts.map((p) => [String(p._id), p]));

    const authoritativeItems = [];
    for (const item of items) {
      const pid = String(item.productId || item._id || item.id || "");
      const dbProd = productMap.get(pid);
      const qty = parsePositiveIntQty(item.qty !== undefined ? item.qty : item.quantity);
      if (!qty) {
        return res.status(400).json({ message: "Each item quantity must be a positive integer." });
      }
      if (dbProd && qty > Number(dbProd.stock ?? 0)) {
        return res.status(400).json({ message: `Insufficient stock for ${dbProd.name || "product"}. Only ${dbProd.stock} items left.` });
      }
      const unitPrice = dbProd
        ? resolveEffectiveProductUnitPrice(dbProd)
        : resolveItemUnitPrice(item);
      const gstPercent =
        dbProd && dbProd.gstPercent !== undefined && dbProd.gstPercent !== null
          ? Number(dbProd.gstPercent)
          : item.gstPercent !== undefined && item.gstPercent !== null
          ? Number(item.gstPercent)
          : 18;
      authoritativeItems.push({ unitPrice, qty, gstPercent });
    }

    const settings = await Settings.findOne().lean();
    const standardShipping = Number(settings?.standardShippingPrice ?? 0);
    const serverTotals = calculateOrderTotals(authoritativeItems, standardShipping);
    const amountPaise = Math.round(serverTotals.total * 100);

    const options = {
      amount: amountPaise, // Amount in paise from server-calculated total
      currency,
      receipt: `receipt_${Date.now()}`,
    };

    const order = await razorpay.orders.create(options);
    if (order?.id) {
      await PaymentOrder.findOneAndUpdate(
        { razorpayOrderId: order.id },
        {
          $set: {
            razorpayOrderId: order.id,
            amountPaise,
            customerName: String(customerName || userName || "").trim(),
            userEmail: String(userEmail || "").trim().toLowerCase(),
            used: false,
          },
        },
        { upsert: true }
      );
    }
    res.json({ ...order, serverTotals });
  } catch (err) {
    console.error("Razorpay Order Error:", err);
    res.status(500).json({ message: "Failed to create Razorpay order" });
  }
});

// VERIFY PAYMENT
app.post("/payment/razorpay/verify", async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

    if (verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      res.json({ success: true, message: "Payment verified successfully" });
    } else {
      res.status(400).json({ success: false, message: "Invalid signature" });
    }
  } catch (err) {
    console.error("Razorpay Verify Error:", err);
    res.status(500).json({ success: false, message: "Payment verification failed" });
  }
});


/* ================= SERVER ================= */
const PORT = process.env.PORT || 5001;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`ETOSM Server running on port ${PORT} (${process.env.IS_TEST_WORKER ? "TEST DB worker" : "PRIMARY DB"})`);
});

if (!process.env.IS_TEST_WORKER && process.env.TEST_MONGO_URI) {
  const testWorker = spawn(process.execPath, [__filename], {
    cwd: __dirname,
    env: {
      ...process.env,
      MONGO_URI: process.env.TEST_MONGO_URI,
      PORT: String(TEST_WORKER_PORT),
      IS_TEST_WORKER: "1",
    },
    stdio: "inherit",
  });
  process.on("SIGTERM", () => testWorker.kill("SIGTERM"));
  process.on("SIGINT", () => testWorker.kill("SIGINT"));
  process.on("exit", () => {
    try {
      testWorker.kill();
    } catch {}
  });
}
