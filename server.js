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
const dataDir = process.env.DATA_DIR || __dirname;
fs.mkdirSync(dataDir, { recursive: true });

if (isProduction) {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must be set and at least 32 characters in production.");
  }
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12) {
    throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters in production.");
  }
}

const db = new Database(path.join(dataDir, "store.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, wallet INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL, category TEXT NOT NULL DEFAULT 'Diamond', active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, player_uid TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(product_id) REFERENCES products(id));
CREATE TABLE IF NOT EXISTS deposits(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL, sender TEXT NOT NULL, trxid TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE UNIQUE INDEX IF NOT EXISTS deposits_trxid_unique ON deposits(LOWER(trxid));
`);
const count = db.prepare("SELECT COUNT(*) n FROM products").get().n;
if (!count) {
  const items = [
    ["25 Diamonds",22],["50 Diamonds",39],["115 Diamonds",79],["240 Diamonds",158],
    ["355 Diamonds",237],["480 Diamonds",315],["610 Diamonds",410],["850 Diamonds",565],
    ["1090 Diamonds",716],["1240 Diamonds",800],["2530 Diamonds",1590],["5060 Diamonds",3200],
    ["10120 Diamonds",6400],["Weekly Membership",158],["Monthly Membership",790]
  ];
  const insert = db.prepare("INSERT INTO products(name,price,category) VALUES(?,?,?)");
  const seed = db.transaction(() => items.forEach(([name,price]) => insert.run(name,price,name.includes("Membership")?"Membership":"Diamond")));
  seed();
}

const adminEmail = (process.env.ADMIN_EMAIL || "admin@tahinitopupbd.com").toLowerCase().trim();
const adminPassword = process.env.ADMIN_PASSWORD || "ChangeThisAdminPassword123!";
const adminHash = bcrypt.hashSync(adminPassword, 12);

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));
app.use(express.json({ limit: "20kb" }));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: dataDir, concurrentDB: true }),
  name: "tahini.sid",
  secret: process.env.SESSION_SECRET || "local-development-only-change-this-secret-123456",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: isProduction, maxAge: 1000 * 60 * 60 * 8 }
}));
app.use(express.static(path.join(__dirname, "public")));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-7", legacyHeaders: false, message: "অনেকবার চেষ্টা হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করুন।" });
const money = n => "৳" + Number(n).toLocaleString("en-BD");
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const page = (title, body, user=null) => `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#17102d"><title>${esc(title)} - TAHINI TOPUP BD</title><link rel="stylesheet" href="/style.css"></head><body><header><a class="brand" href="/">💎 TAHINI <b>TOPUP BD</b></a><nav><a href="/">Home</a><a href="/orders">Orders</a><a href="/wallet">Wallet</a>${user?`<a href="/logout">Logout</a>`:`<a href="/login">Login</a>`}<a class="admin-link" href="/admin">Admin</a></nav></header><main>${body}</main><footer>© ${new Date().getFullYear()} TAHINI TOPUP BD · Secure top-up store</footer></body></html>`;
const userOnly=(req,res,next)=>req.session.user?next():res.redirect("/login");
const adminOnly=(req,res,next)=>req.session.admin?next():res.redirect("/admin/login");
const currentUser=req=>req.session.user?db.prepare("SELECT id,name,email,wallet FROM users WHERE id=?").get(req.session.user.id):null;
const regenerateSession = req => new Promise((resolve,reject)=>req.session.regenerate(err=>err?reject(err):resolve()));
const saveSession = req => new Promise((resolve,reject)=>req.session.save(err=>err?reject(err):resolve()));

app.get("/health",(req,res)=>res.json({status:"ok"}));
app.get("/",(req,res)=>{
 const products=db.prepare("SELECT * FROM products WHERE active=1 ORDER BY id").all();
 const u=currentUser(req);
 const cards=products.map(p=>`<article class="product"><span class="tag">${esc(p.category)}</span><h3>💎 ${esc(p.name)}</h3><strong>${money(p.price)}</strong><form method="post" action="/order"><input type="hidden" name="product_id" value="${p.id}"><label>Player UID<input name="uid" inputmode="numeric" required minlength="5" maxlength="20" placeholder="Free Fire Player UID"></label><button>Order Now</button></form></article>`).join("");
 res.send(page("Home",`<section class="hero"><span class="pill">⚡ FAST TOP-UP · BD SERVER</span><h1>Free Fire Top-Up<br><em>সহজ, দ্রুত ও নিরাপদ</em></h1><p>প্যাকেজ বেছে UID দিন। অর্ডার ও পেমেন্টের অবস্থা আপনার অ্যাকাউন্টে দেখুন।</p>${u?`<p>স্বাগতম, ${esc(u.name)} · Wallet: <b>${money(u.wallet)}</b></p>`:`<a class="button" href="/register">Create Account</a> <a class="button secondary" href="/login">Login</a>`}</section><h2>💎 Top-Up Packages</h2><div class="grid">${cards}</div><section class="notice"><h3>পেমেন্ট নোটিশ</h3>শুধু bKash ও Nagad। পেমেন্টের পর Sender Number ও TrxID জমা দিন। Admin যাচাই করার পর Wallet-এ টাকা যোগ হবে।</section>`,u));
});
app.get("/register",(req,res)=>res.send(page("Register",`<section class="panel narrow"><h1>Create Account</h1><form method="post"><label>Name<input name="name" required maxlength="60"></label><label>Email<input name="email" type="email" required maxlength="150"></label><label>Password<input name="password" type="password" required minlength="8" maxlength="100"></label><button>Register</button></form><p>Already registered? <a href="/login">Login</a></p></section>`)));
app.post("/register",loginLimiter,async(req,res)=>{
 const name=String(req.body.name||"").trim(), email=String(req.body.email||"").toLowerCase().trim(), password=String(req.body.password||"");
 if(!name||name.length>60||!email||email.length>150||password.length<8||password.length>100)return res.status(400).send("Valid name, email and 8-100 character password required.");
 try{const info=db.prepare("INSERT INTO users(name,email,password) VALUES(?,?,?)").run(name,email,bcrypt.hashSync(password,12));await regenerateSession(req);req.session.user={id:info.lastInsertRowid};await saveSession(req);res.redirect("/");}
 catch(e){res.status(400).send("এই ইমেইল দিয়ে অ্যাকাউন্ট আছে অথবা তথ্য ভুল। <a href='/register'>Try again</a>");}
});
app.get("/login",(req,res)=>res.send(page("Login",`<section class="panel narrow"><h1>Login</h1><form method="post"><label>Email<input name="email" type="email" required></label><label>Password<input name="password" type="password" required></label><button>Login</button></form><p>New here? <a href="/register">Register</a></p></section>`)));
app.post("/login",loginLimiter,async(req,res)=>{const u=db.prepare("SELECT * FROM users WHERE email=?").get(String(req.body.email||"").toLowerCase().trim());if(!u||!bcrypt.compareSync(String(req.body.password||""),u.password))return res.status(401).send("Login failed. <a href='/login'>Try again</a>");await regenerateSession(req);req.session.user={id:u.id};await saveSession(req);res.redirect("/");});
app.get("/logout",(req,res)=>req.session.destroy(()=>res.redirect("/")));
app.post("/order",userOnly,(req,res)=>{
 const p=db.prepare("SELECT * FROM products WHERE id=? AND active=1").get(Number(req.body.product_id));const uid=String(req.body.uid||"").trim();if(!p||!/^[0-9]{5,20}$/.test(uid))return res.status(400).send("Invalid package or UID.");
 const tx=db.transaction(()=>{const result=db.prepare("UPDATE users SET wallet=wallet-? WHERE id=? AND wallet>=?").run(p.price,req.session.user.id,p.price);if(!result.changes)return false;db.prepare("INSERT INTO orders(user_id,product_id,player_uid,amount) VALUES(?,?,?,?)").run(req.session.user.id,p.id,uid,p.price);return true;});
 if(!tx())return res.redirect("/wallet?need=1");res.redirect("/orders");
});
app.get("/wallet",userOnly,(req,res)=>{
 const u=currentUser(req);const bk=process.env.BKASH_NUMBER||"আপনার bKash নম্বর সেট করুন";const ng=process.env.NAGAD_NUMBER||"আপনার Nagad নম্বর সেট করুন";
 res.send(page("Wallet",`<section class="panel"><h1>Wallet · ${money(u.wallet)}</h1>${req.query.need?'<p class="error">পর্যাপ্ত Wallet Balance নেই। আগে Add Money করুন।</p>':""}<div class="grid two"><div class="paybox"><h3>bKash</h3><b>${esc(bk)}</b></div><div class="paybox"><h3>Nagad</h3><b>${esc(ng)}</b></div></div><p class="muted">আপনার অনুমোদিত নম্বরে Send Money করুন, তারপর নিচের ফর্ম দিন। নম্বরগুলো Hosting Environment Variables-এ সেট করুন।</p><form method="post" action="/deposit"><label>Payment Method<select name="method"><option>bKash</option><option>Nagad</option></select></label><label>Amount (৳)<input type="number" name="amount" min="10" max="50000" required></label><label>Sender Number<input name="sender" required pattern="01[0-9]{9}" placeholder="01XXXXXXXXX"></label><label>Transaction ID (TrxID)<input name="trxid" required maxlength="80"></label><button>Submit for Admin Verification</button></form><p class="muted">TrxID দিলেই অটো টাকা যোগ হবে না। Admin পেমেন্ট যাচাই করবেন।</p></section>` ,u));
});
app.post("/deposit",userOnly,(req,res)=>{const {method,amount,sender,trxid}=req.body;const a=Number(amount), cleanTrx=String(trxid||"").trim();if(!["bKash","Nagad"].includes(method)||!Number.isInteger(a)||a<10||a>50000||!/^01[0-9]{9}$/.test(sender||"")||!cleanTrx||cleanTrx.length>80)return res.status(400).send("Invalid payment details.");try{db.prepare("INSERT INTO deposits(user_id,method,amount,sender,trxid) VALUES(?,?,?,?,?)").run(req.session.user.id,method,a,String(sender),cleanTrx);res.redirect("/orders?deposit=pending");}catch(e){res.status(409).send("এই TrxID আগে জমা দেওয়া হয়েছে।");}});
app.get("/orders",userOnly,(req,res)=>{const u=currentUser(req);const orders=db.prepare("SELECT o.*,p.name FROM orders o JOIN products p ON p.id=o.product_id WHERE o.user_id=? ORDER BY o.id DESC").all(u.id);const deps=db.prepare("SELECT * FROM deposits WHERE user_id=? ORDER BY id DESC").all(u.id);res.send(page("Orders",`<section class="panel"><h1>My Orders</h1>${orders.length?orders.map(o=>`<div class="rowcard"><b>#${o.id} · ${esc(o.name)}</b><span class="status">${esc(o.status)}</span><p>UID: ${esc(o.player_uid)} · ${money(o.amount)} · ${esc(o.created_at)}</p></div>`).join(""):"<p>No orders yet.</p>"}</section><section class="panel"><h2>Wallet Deposit History</h2>${deps.length?deps.map(d=>`<div class="rowcard"><b>${esc(d.method)} · ${money(d.amount)}</b><span class="status">${esc(d.status)}</span><p>TrxID: ${esc(d.trxid)} · ${esc(d.created_at)}</p></div>`).join(""):"<p>No deposits yet.</p>"}</section>`,u));});

function adminShell(title,body){return page("Admin "+title,`<div class="admin-head"><h1>🛠 Admin Panel</h1><div><a href="/admin">Dashboard</a> · <a href="/admin/products">Products</a> · <a href="/admin/orders">Orders</a> · <a href="/admin/deposits">Deposits</a> · <a href="/admin/logout">Logout</a></div></div>${body}`);}
app.get("/admin/login",(req,res)=>res.send(page("Admin Login",`<section class="panel narrow"><h1>Admin Login</h1><form method="post"><label>Admin Email<input name="email" type="email" required></label><label>Password<input name="password" type="password" required></label><button>Login to Admin</button></form></section>`)));
app.post("/admin/login",loginLimiter,async(req,res)=>{if(String(req.body.email||"").toLowerCase().trim()!==adminEmail||!bcrypt.compareSync(String(req.body.password||""),adminHash))return res.status(401).send("Admin login failed.");await regenerateSession(req);req.session.admin=true;await saveSession(req);res.redirect("/admin");});
app.get("/admin/logout",(req,res)=>req.session.destroy(()=>res.redirect("/admin/login")));
app.get("/admin",adminOnly,(req,res)=>{const stats={users:db.prepare("SELECT COUNT(*) n FROM users").get().n,orders:db.prepare("SELECT COUNT(*) n FROM orders").get().n,pending:db.prepare("SELECT COUNT(*) n FROM orders WHERE status='Pending'").get().n,sales:db.prepare("SELECT COALESCE(SUM(amount),0) n FROM orders").get().n,deposits:db.prepare("SELECT COUNT(*) n FROM deposits WHERE status='Pending'").get().n};res.send(adminShell("Dashboard",`<div class="grid stats">${Object.entries({Customers:stats.users,Orders:stats.orders,"Pending Orders":stats.pending,"Order Value":money(stats.sales),"Pending Deposits":stats.deposits}).map(([k,v])=>`<article class="stat"><span>${k}</span><strong>${v}</strong></article>`).join("")}</div><section class="panel"><h2>Admin Tasks</h2><p>নতুন পেমেন্ট যাচাই করুন, অর্ডারের অবস্থা আপডেট করুন এবং প্যাকেজের দাম পরিবর্তন করুন।</p></section>`));});
app.get("/admin/products",adminOnly,(req,res)=>{const ps=db.prepare("SELECT * FROM products ORDER BY id").all();res.send(adminShell("Products",`<section class="panel"><h2>Add Product</h2><form method="post" action="/admin/products/add"><label>Package Name<input name="name" required maxlength="100"></label><label>Price (৳)<input name="price" type="number" min="1" required></label><label>Category<select name="category"><option>Diamond</option><option>Membership</option></select></label><button>Add Product</button></form></section><section class="panel"><h2>Manage Products</h2>${ps.map(p=>`<form class="manage-row" method="post" action="/admin/products/${p.id}"><input name="name" value="${esc(p.name)}" required><input name="price" type="number" value="${p.price}" min="1" required><select name="active"><option value="1" ${p.active?"selected":""}>Active</option><option value="0" ${!p.active?"selected":""}>Hidden</option></select><button>Save</button></form>`).join("")}</section>`));});
app.post("/admin/products/add",adminOnly,(req,res)=>{const price=Number(req.body.price),name=String(req.body.name||"").trim();if(!name||name.length>100||!Number.isSafeInteger(price)||price<1)return res.status(400).send("Invalid product.");db.prepare("INSERT INTO products(name,price,category) VALUES(?,?,?)").run(name,price,req.body.category==="Membership"?"Membership":"Diamond");res.redirect("/admin/products");});
app.post("/admin/products/:id",adminOnly,(req,res)=>{const price=Number(req.body.price),name=String(req.body.name||"").trim();if(!name||name.length>100||!Number.isSafeInteger(price)||price<1)return res.status(400).send("Invalid product.");db.prepare("UPDATE products SET name=?,price=?,active=? WHERE id=?").run(name,price,req.body.active==="1"?1:0,Number(req.params.id));res.redirect("/admin/products");});
app.get("/admin/orders",adminOnly,(req,res)=>{const os=db.prepare("SELECT o.*,u.name,u.email,p.name product FROM orders o JOIN users u ON u.id=o.user_id JOIN products p ON p.id=o.product_id ORDER BY o.id DESC").all();res.send(adminShell("Orders",`<section class="panel"><h2>All Orders</h2>${os.map(o=>`<div class="rowcard"><b>#${o.id} · ${esc(o.product)} · ${money(o.amount)}</b><p>${esc(o.name)} (${esc(o.email)}) · UID ${esc(o.player_uid)}</p><form class="inline" method="post" action="/admin/orders/${o.id}"><select name="status">${["Pending","Processing","Completed","Cancelled"].map(s=>`<option ${o.status===s?"selected":""}>${s}</option>`).join("")}</select><button>Update</button><span class="status">${esc(o.status)}</span></form></div>`).join("")||"<p>No orders.</p>"}</section>`));});
app.post("/admin/orders/:id",adminOnly,(req,res)=>{if(!["Pending","Processing","Completed","Cancelled"].includes(req.body.status))return res.status(400).send("Invalid status.");db.prepare("UPDATE orders SET status=? WHERE id=?").run(req.body.status,Number(req.params.id));res.redirect("/admin/orders");});
app.get("/admin/deposits",adminOnly,(req,res)=>{const ds=db.prepare("SELECT d.*,u.name,u.email FROM deposits d JOIN users u ON u.id=d.user_id ORDER BY d.id DESC").all();res.send(adminShell("Deposits",`<section class="panel"><h2>bKash / Nagad Verification</h2><p class="muted">প্রতিটি TrxID আপনার merchant/personal account-এ যাচাই করে তারপর Approve করুন।</p>${ds.map(d=>`<div class="rowcard"><b>#${d.id} · ${esc(d.method)} · ${money(d.amount)} · ${esc(d.status)}</b><p>${esc(d.name)} (${esc(d.email)}) · Sender ${esc(d.sender)} · TrxID ${esc(d.trxid)}</p>${d.status==="Pending"?`<form class="inline" method="post" action="/admin/deposits/${d.id}"><button name="action" value="approve">Approve & Add Wallet</button><button class="danger" name="action" value="reject">Reject</button></form>`:""}</div>`).join("")||"<p>No deposits.</p>"}</section>`));});
app.post("/admin/deposits/:id",adminOnly,(req,res)=>{const d=db.prepare("SELECT * FROM deposits WHERE id=?").get(Number(req.params.id));if(!d||d.status!=="Pending")return res.redirect("/admin/deposits");if(req.body.action==="approve"){const tx=db.transaction(()=>{const updated=db.prepare("UPDATE deposits SET status='Approved' WHERE id=? AND status='Pending'").run(d.id);if(updated.changes)db.prepare("UPDATE users SET wallet=wallet+? WHERE id=?").run(d.amount,d.user_id);});tx();}else if(req.body.action==="reject")db.prepare("UPDATE deposits SET status='Rejected' WHERE id=? AND status='Pending'").run(d.id);res.redirect("/admin/deposits");});

app.use((req,res)=>res.status(404).send(page("Not Found","<section class='panel'><h1>404</h1><a href='/'>Go Home</a></section>")));
app.use((err,req,res,next)=>{console.error(err);res.status(500).send("Server error. Please try again later.");});
const port=Number(process.env.PORT)||3000;
app.listen(port,"0.0.0.0",()=>console.log(`TAHINI TOPUP BD running on port ${port}`));
