JavaScript

require("dotenv").config();

const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const rateLimit = require("express-rate-limit");
const path = require("path");
const fs = require("fs");

const app = express();
const isProduction = process.env.NODE_ENV === "production";
const publicDir = path.join(__dirname, "public");
const dataDir = process.env.DATA_DIR || __dirname;

fs.mkdirSync(dataDir, { recursive: true });

if (isProduction) {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters.");
  }
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD ||
      process.env.ADMIN_PASSWORD.length < 12) {
    throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD (minimum 12 characters).");
  }
}

const appPort = Number(process.env.PORT) || 3000;
const adminEmail = (process.env.ADMIN_EMAIL || "admin@tahinitopupbd.com")
  .toLowerCase().trim();
const adminPassword = process.env.ADMIN_PASSWORD || "ChangeThisAdminPassword123!";
const adminHash = bcrypt.hashSync(adminPassword, 12);

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

// Database
const db = new Database(path.join(dataDir, "store.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  wallet INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT 'Diamond',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  player_uid TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS deposits (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  amount INTEGER NOT NULL,
  sender TEXT NOT NULL,
  trxid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS deposits_trxid_unique
ON deposits(LOWER(trxid));
`);

// Default products: only inserted when the database is empty
const productCount = db.prepare("SELECT COUNT(*) AS n FROM products").get().n;

if (productCount === 0) {
  const products = [
    ["25 Diamonds", 22, "Diamond"],
    ["50 Diamonds", 39, "Diamond"],
    ["115 Diamonds", 79, "Diamond"],
    ["240 Diamonds", 158, "Diamond"],
    ["355 Diamonds", 237, "Diamond"],
    ["480 Diamonds", 315, "Diamond"],
    ["610 Diamonds", 410, "Diamond"],
    ["850 Diamonds", 565, "Diamond"],
    ["1090 Diamonds", 716, "Diamond"],
    ["1240 Diamonds", 800, "Diamond"],
    ["2530 Diamonds", 1590, "Diamond"],
    ["5060 Diamonds", 3200, "Diamond"],
    ["10120 Diamonds", 6400, "Diamond"],
    ["Weekly Membership", 158, "Membership"],
    ["Monthly Membership", 790, "Membership"]
  ];

  const insert = db.prepare(
    "INSERT INTO products(name, price, category) VALUES (?, ?, ?)"
  );

  const seed = db.transaction(() => {
    for (const item of products) insert.run(...item);
  });

  seed();
}

// Sessions
app.use(session({
  store: new SQLiteStore({
    db: "sessions.sqlite",
    dir: dataDir,
    concurrentDB: true
  }),
  name: "tahini.sid",
  secret: process.env.SESSION_SECRET ||
    "local-development-only-change-this-secret-123456",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: 1000 * 60 * 60 * 8
  }
}));

// Helpers
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "অনেকবার চেষ্টা হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করুন।" }
});

const money = value => Number(value).toLocaleString("en-BD");

const safeUser = user => ({
  id: user.id,
  name: user.name,
  email: user.email,
  wallet: user.wallet
});

const currentUser = req => {
  if (!req.session.user) return null;
  return db.prepare(
    "SELECT id, name, email, wallet FROM users WHERE id = ?"
  ).get(req.session.user.id) || null;
};

const userOnly = (req, res, next) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "প্রথমে Login করুন।" });
  req.user = user;
  next();
};

const adminOnly = (req, res, next) => {
  if (!req.session.admin) {
    return res.status(401).json({ error: "Admin Login প্রয়োজন।" });
  }
  next();
};

const regenerateSession = req =>
  new Promise((resolve, reject) => {
    req.session.regenerate(error => error ? reject(error) : resolve());
  });

const saveSession = req =>
  new Promise((resolve, reject) => {
    req.session.save(error => error ? reject(error) : resolve());
  });

const validEmail = email =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const validUid = uid => /^[0-9]{5,20}$/.test(uid);

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// Public website settings
app.get("/api/settings", (req, res) => {
  res.json({
    siteName: "TAHINI TOPUP BD",
    currency: "BDT",
    bkashNumber: process.env.BKASH_NUMBER || "",
    nagadNumber: process.env.NAGAD_NUMBER || "",
    whatsappNumber: process.env.WHATSAPP_NUMBER || ""
  });
});

// Products
app.get("/api/products", (req, res) => {
  const products = db.prepare(`
    SELECT id, name, price, category
    FROM products
    WHERE active = 1
    ORDER BY id ASC
  `).all();

  res.json({ products });
});

// Current account
app.get("/api/me", (req, res) => {
  const user = currentUser(req);

  res.json({
    loggedIn: !!user,
    user: user ? safeUser(user) : null,
    isAdmin: !!req.session.admin
  });
});

// Register
app.post("/api/register", loginLimiter, async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").toLowerCase().trim();
  const password = String(req.body.password || "");

  if (!name || name.length > 60 || !validEmail(email) ||
      email.length > 150 || password.length < 8 || password.length > 100) {
    return res.status(400).json({
      error: "সঠিক নাম, ইমেইল এবং কমপক্ষে ৮ অক্ষরের Password দিন।"
    });
  }

  try {
    const hash = bcrypt.hashSync(password, 12);
    const result = db.prepare(
      "INSERT INTO users(name, email, password) VALUES (?, ?, ?)"
    ).run(name, email, hash);

    await regenerateSession(req);
    req.session.user = { id: Number(result.lastInsertRowid) };
    await saveSession(req);

    const user = currentUser(req);
    res.status(201).json({ message: "অ্যাকাউন্ট তৈরি হয়েছে।", user: safeUser(user) });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "এই ইমেইল দিয়ে আগে অ্যাকাউন্ট করা হয়েছে।" });
    }
    console.error(error);
    res.status(500).json({ error: "অ্যাকাউন্ট তৈরি করা যায়নি।" });
  }
});

// Login
app.post("/api/login", loginLimiter, async (req, res) => {
  const email = String(req.body.email || "").toLowerCase().trim();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);

  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: "ইমেইল অথবা Password ভুল।" });
  }

  await regenerateSession(req);
  req.session.user = { id: user.id };
  await saveSession(req);

  res.json({
    message: "Login সফল হয়েছে।",
    user: safeUser(currentUser(req))
  });
});

// Logout
app.post("/api/logout", (req, res) => {
  req.session.destroy(error => {
    if (error) return res.status(500).json({ error: "Logout করা যায়নি।" });
    res.clearCookie("tahini.sid");
    res.json({ message: "Logout সফল হয়েছে।" });
  });
});

// User order history
app.get("/api/orders", userOnly, (req, res) => {
  const orders = db.prepare(`
    SELECT o.id, o.player_uid, o.amount, o.status, o.created_at,
           p.name AS product_name, p.category
    FROM orders o
    JOIN products p ON p.id = o.product_id
    WHERE o.user_id = ?
    ORDER BY o.id DESC
  `).all(req.user.id);

  const deposits = db.prepare(`
    SELECT id, method, amount, sender, trxid, status, created_at
    FROM deposits
    WHERE user_id = ?
    ORDER BY id DESC
  `).all(req.user.id);

  res.json({ orders, deposits });
});

// Create order
app.post("/api/orders", userOnly, (req, res) => {
  const productId = Number(req.body.productId);
  const uid = String(req.body.uid || "").trim();

  if (!Number.isSafeInteger(productId) || !validUid(uid)) {
    return res.status(400).json({ error: "সঠিক Package এবং Player UID দিন।" });
  }

  const product = db.prepare(
    "SELECT * FROM products WHERE id = ? AND active = 1"
  ).get(productId);

  if (!product) {
    return res.status(404).json({ error: "এই Package পাওয়া যায়নি।" });
  }

  const createOrder = db.transaction(() => {
    const debit = db.prepare(`
      UPDATE users SET wallet = wallet - ?
      WHERE id = ? AND wallet >= ?
    `).run(product.price, req.user.id, product.price);

    if (!debit.changes) return false;

    db.prepare(`
      INSERT INTO orders(user_id, product_id, player_uid, amount)
      VALUES (?, ?, ?, ?)
    `).run(req.user.id, product.id, uid, product.price);

    return true;
  });

  if (!createOrder()) {
    return res.status(400).json({
      error: "আপনার Wallet-এ পর্যাপ্ত টাকা নেই। আগে Add Money করুন।"
    });
  }

  res.status(201).json({
    message: "অর্ডার গ্রহণ করা হয়েছে।",
    wallet: currentUser(req).wallet
  });
});

// Submit wallet deposit
app.post("/api/deposits", userOnly, (req, res) => {
  const method = String(req.body.method || "");
  const amount = Number(req.body.amount);
  const sender = String(req.body.sender || "").trim();
  const trxid = String(req.body.trxid || "").trim();

  if (!["bKash", "Nagad"].includes(method) ||
      !Number.isSafeInteger(amount) || amount < 10 || amount > 50000 ||
      !/^01[0-9]{9}$/.test(sender) || !trxid || trxid.length > 80) {
    return res.status(400).json({ error: "পেমেন্টের তথ্য সঠিকভাবে দিন।" });
  }

  try {
    db.prepare(`
      INSERT INTO deposits(user_id, method, amount, sender, trxid)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.user.id, method, amount, sender, trxid);

    res.status(201).json({
      message: "পেমেন্টের তথ্য জমা হয়েছে। Admin যাচাই করবেন।"
    });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "এই TrxID আগে জমা দেওয়া হয়েছে।" });
    }
    console.error(error);
    res.status(500).json({ error: "Deposit জমা দেওয়া যায়নি।" });
  }
});

// Admin login
app.post("/api/admin/login", loginLimiter, async (req, res) => {
  const email = String(req.body.email || "").toLowerCase().trim();
  const password = String(req.body.password || "");

  if (email !== adminEmail || !bcrypt.compareSync(password, adminHash)) {
    return res.status(401).json({ error: "Admin Email অথবা Password ভুল।" });
  }

  await regenerateSession(req);
  req.session.admin = true;
  await saveSession(req);

  res.json({ message: "Admin Login সফল হয়েছে।" });
});

// Admin dashboard summary
app.get("/api/admin/dashboard", adminOnly, (req, res) => {
  const stats = {
    users: db.prepare("SELECT COUNT(*) AS n FROM users").get().n,
    orders: db.prepare("SELECT COUNT(*) AS n FROM orders").get().n,
    pendingOrders: db.prepare(
      "SELECT COUNT(*) AS n FROM orders WHERE status = 'Pending'"
    ).get().n,
    pendingDeposits: db.prepare(
      "SELECT COUNT(*) AS n FROM deposits WHERE status = 'Pending'"
    ).get().n,
    sales: db.prepare(
      "SELECT COALESCE(SUM(amount), 0) AS n FROM orders"
    ).get().n
  };

  res.json({ stats });
});

// Admin: all products
app.get("/api/admin/products", adminOnly, (req, res) => {
  const products = db.prepare(
    "SELECT id, name, price, category, active FROM products ORDER BY id"
  ).all();

  res.json({ products });
});

// Admin: add product
app.post("/api/admin/products", adminOnly, (req, res) => {
  const name = String(req.body.name || "").trim();
  const price = Number(req.body.price);
  const category = req.body.category === "membership" ||
    req.body.category === "Membership" ? "Membership" : "Diamond";

  if (!name || name.length > 100 ||
      !Number.isSafeInteger(price) || price < 1) {
    return res.status(400).json({ error: "Package-এর নাম ও দাম সঠিকভাবে দিন।" });
  }

  const result = db.prepare(
    "INSERT INTO products(name, price, category) VALUES (?, ?, ?)"
  ).run(name, price, category);

  res.status(201).json({
    message: "Package যোগ হয়েছে।",
    id: Number(result.lastInsertRowid)
  });
});

// Admin: edit or hide product
app.patch("/api/admin/products/:id", adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const name = String(req.body.name || "").trim();
  const price = Number(req.body.price);
  const active = Number(req.body.active);

  if (!Number.isSafeInteger(id) || !name || name.length > 100 ||
      !Number.isSafeInteger(price) || price < 1 ||
      ![0, 1].includes(active)) {
    return res.status(400).json({ error: "Package-এর তথ্য সঠিক নয়।" });
  }

  const result = db.prepare(`
    UPDATE products SET name = ?, price = ?, active = ?
    WHERE id = ?
  `).run(name, price, active, id);

  if (!result.changes) {
    return res.status(404).json({ error: "Package পাওয়া যায়নি।" });
  }

  res.json({ message: "Package আপডেট হয়েছে।" });
});

// Admin: deposits
app.get("/api/admin/deposits", adminOnly, (req, res) => {
  const deposits = db.prepare(`
    SELECT d.id, d.user_id, d.method, d.amount, d.sender, d.trxid,
           d.status, d.created_at, u.name, u.email
    FROM deposits d
    JOIN users u ON u.id = d.user_id
    ORDER BY d.id DESC
  `).all();

  res.json({ deposits });
});

// Admin: approve or reject deposit
app.post("/api/admin/deposits/:id", adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const action = String(req.body.action || "");

  if (!Number.isSafeInteger(id) || !["approve", "reject"].includes(action)) {
    return res.status(400).json({ error: "সঠিক Action দিন।" });
  }

  const deposit = db.prepare(
    "SELECT * FROM deposits WHERE id = ?"
  ).get(id);

  if (!deposit || deposit.status !== "Pending") {
    return res.status(404).json({ error: "Pending Deposit পাওয়া যায়নি।" });
  }

  const updateDeposit = db.transaction(() => {
    const updated = db.prepare(`
      UPDATE deposits SET status = ?
      WHERE id = ? AND status = 'Pending'
    `).run(action === "approve" ? "Approved" : "Rejected", id);

    if (!updated.changes) return false;

    if (action === "approve") {
      db.prepare(
        "UPDATE users SET wallet = wallet + ? WHERE id = ?"
      ).run(deposit.amount, deposit.user_id);
    }

    return true;
  });

  if (!updateDeposit()) {
    return res.status(409).json({ error: "Deposit ইতিমধ্যে পরিবর্তন হয়েছে।" });
  }

  res.json({
    message: action === "approve"
      ? "Deposit Approved হয়েছে এবং Wallet-এ টাকা যোগ হয়েছে।"
      : "Deposit Reject করা হয়েছে।"
  });
});

// Admin: all orders
app.get("/api/admin/orders", adminOnly, (req, res) => {
  const orders = db.prepare(`
    SELECT o.id, o.player_uid, o.amount, o.status, o.created_at,
           u.name, u.email, p.name AS product_name
    FROM orders o
    JOIN users u ON u.id = o.user_id
    JOIN products p ON p.id = o.product_id
    ORDER BY o.id DESC
  `).all();

  res.json({ orders });
});

// Admin: update order status
app.patch("/api/admin/orders/:id", adminOnly, (req, res) => {
  const id = Number(req.params.id);
  const status = String(req.body.status || "");
  const allowed = ["Pending", "Processing", "Completed", "Cancelled"];

  if (!Number.isSafeInteger(id) || !allowed.includes(status)) {
    return res.status(400).json({ error: "Order Status সঠিক নয়।" });
  }

  const result = db.prepare(
    "UPDATE orders SET status = ? WHERE id = ?"
  ).run(status, id);

  if (!result.changes) {
    return res.status(404).json({ error: "Order পাওয়া যায়নি।" });
  }

  res.json({ message: "Order Status আপডেট হয়েছে।" });
});

// Admin logout
app.post("/api/admin/logout", adminOnly, (req, res) => {
  req.session.destroy(error => {
    if (error) return res.status(500).json({ error: "Logout করা যায়নি।" });
    res.clearCookie("tahini.sid");
    res.json({ message: "Admin Logout হয়েছে।" });
  });
});

// Serve the new website design
app.use(express.static(publicDir));

// Unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API পাওয়া যায়নি।" });
});

// Other missing pages
app.use((req, res) => {
  res.status(404).send("Page not found.");
});

// Error handler
app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "Server error. পরে আবার চেষ্টা করুন।" });
});

app.listen(appPort, "0.0.0.0", () => {
  console.log(`TAHINI TOPUP BD running on port ${appPort}`);
});
