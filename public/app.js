JavaScript

"use strict";

const $ = (id) => document.getElementById(id);

let currentUser = null;
let products = [];
let settings = {};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function money(value) {
  return "৳" + Number(value || 0).toLocaleString("en-US");
}

function toast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3000);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "কিছু একটা সমস্যা হয়েছে।");
  }

  return data;
}

function openModal(html) {
  $("modalContent").innerHTML = html;
  $("modal").hidden = false;
}

function closeModal() {
  $("modal").hidden = true;
  $("modalContent").innerHTML = "";
}

function showAuth(mode = "login") {
  const isRegister = mode === "register";

  openModal(`
    <h2>${isRegister ? "নতুন অ্যাকাউন্ট তৈরি করুন" : "Login করুন"}</h2>
    <form id="authForm" class="form">
      ${isRegister ? `
        <input name="name" placeholder="আপনার নাম" required>
      ` : ""}
      <input name="email" type="email" placeholder="ইমেইল" required>
      <input name="password" type="password" placeholder="পাসওয়ার্ড" minlength="6" required>
      <button type="submit" class="button block">
        ${isRegister ? "Register" : "Login"}
      </button>
    </form>
    <p class="muted">
      ${isRegister
        ? `আগে অ্যাকাউন্ট আছে? <a href="#" id="switchAuth">Login করুন</a>`
        : `অ্যাকাউন্ট নেই? <a href="#" id="switchAuth">Register করুন</a>`}
    </p>
  `);

  $("switchAuth").onclick = (event) => {
    event.preventDefault();
    showAuth(isRegister ? "login" : "register");
  };

  $("authForm").onsubmit = async (event) => {
    event.preventDefault();
    const form = new FormData(event.target);
    const body = Object.fromEntries(form.entries());

    try {
      await api(isRegister ? "/api/register" : "/api/login", {
        method: "POST",
        body: JSON.stringify(body)
      });

      closeModal();
      toast(isRegister ? "অ্যাকাউন্ট তৈরি হয়েছে!" : "Login সফল হয়েছে!");
      await refreshAll();
    } catch (error) {
      toast(error.message);
    }
  };
}

async function loadSettings() {
  try {
    const data = await api("/api/settings");
    settings = data;

    const phone = String(data.whatsappNumber || "").replace(/\D/g, "");
    const link = $("waLink");

    if (link && phone) {
      link.href = "https://wa.me/" + phone;
    } else if (link) {
      link.href = "#";
    }
  } catch (error) {
    console.error("Settings:", error);
  }
}

async function loadProducts() {
  try {
    const data = await api("/api/products");
    products = data.products || [];

    const diamonds = products.filter(p => p.category === "diamond");
    const memberships = products.filter(p => p.category === "membership");

    renderProducts("packageGrid", diamonds);
    renderProducts("membershipGrid", memberships);
  } catch (error) {
    toast("প্যাকেজ লোড হয়নি: " + error.message);
  }
}

function renderProducts(containerId, items) {
  const container = $(containerId);
  if (!container) return;

  if (!items.length) {
    container.innerHTML = `<p class="muted">এখন কোনো প্যাকেজ পাওয়া যাচ্ছে না।</p>`;
    return;
  }

  container.innerHTML = items.map(product => `
    <article class="product">
      <span class="tag">${product.category === "membership" ? "MEMBERSHIP" : "DIAMOND"}</span>
      <h3>${escapeHtml(product.name)}</h3>
      <p class="price">${money(product.price)}</p>
      <button class="button order-btn" data-id="${Number(product.id)}">
        অর্ডার করুন
      </button>
    </article>
  `).join("");

  container.querySelectorAll(".order-btn").forEach(button => {
    button.onclick = () => orderProduct(Number(button.dataset.id));
  });
}

function orderProduct(productId) {
  if (!currentUser) {
    showAuth("login");
    toast("অর্ডার করতে আগে Login করুন।");
    return;
  }

  const product = products.find(p => Number(p.id) === productId);
  if (!product) return;

  openModal(`
    <h2>অর্ডার নিশ্চিত করুন</h2>
    <p>${escapeHtml(product.name)}</p>
    <h3>${money(product.price)}</h3>
    <form id="orderForm">
      <input name="uid" placeholder="Free Fire Player UID" required>
      <button class="button block" type="submit">অর্ডার কনফার্ম করুন</button>
    </form>
  `);

  $("orderForm").onsubmit = async (event) => {
    event.preventDefault();
    const uid = new FormData(event.target).get("uid").trim();

    try {
      await api("/api/orders", {
        method: "POST",
        body: JSON.stringify({ productId, uid })
      });

      closeModal();
      toast("অর্ডার সফল হয়েছে!");
      await refreshAll();
    } catch (error) {
      toast(error.message);
    }
  };
}

async function loadAccount() {
  const box = $("accountBox");
  if (!box) return;

  if (!currentUser) {
    box.innerHTML = `
      আপনি Login করেননি।
      <button onclick="showAuth('login')">Login করুন</button>
    `;
    return;
  }

  try {
    const data = await api("/api/orders");
    const orders = data.orders || [];
    const deposits = data.deposits || [];

    box.innerHTML = `
      <div class="stats">
        <div class="stat">
          <span>অ্যাকাউন্ট</span>
          <strong>${escapeHtml(currentUser.name || currentUser.email)}</strong>
        </div>
        <div class="stat">
          <span>Wallet Balance</span>
          <strong>${money(currentUser.balance)}</strong>
        </div>
      </div>

      <button class="button" id="addMoneyBtn">Add Money</button>
      <button class="ghost" id="logoutBtn">Logout</button>

      <h3>আপনার অর্ডার</h3>
      <div>
        ${orders.length ? orders.map(order => `
          <div class="rowcard">
            <b>${escapeHtml(order.product_name || "Top-up")}</b>
            <span>${money(order.amount)}</span>
            <small>UID: ${escapeHtml(order.player_uid)}</small>
            <span class="status">${escapeHtml(order.status)}</span>
          </div>
        `).join("") : `<p class="muted">এখনো কোনো অর্ডার নেই।</p>`}
      </div>

      <h3>Deposit History</h3>
      <div>
        ${deposits.length ? deposits.map(deposit => `
          <div class="rowcard">
            <b>${escapeHtml(deposit.method)}</b>
            <span>${money(deposit.amount)}</span>
            <small>TrxID: ${escapeHtml(deposit.trxid)}</small>
            <span class="status">${escapeHtml(deposit.status)}</span>
          </div>
        `).join("") : `<p class="muted">এখনো কোনো Deposit নেই।</p>`}
      </div>
    `;

    $("addMoneyBtn").onclick = showDepositForm;
    $("logoutBtn").onclick = logoutUser;
  } catch (error) {
    box.innerHTML = `<p>${escapeHtml(error.message)}</p>`;
  }
}

function showDepositForm() {
  const bkash = settings.bkashNumber || "নম্বর সেট করা হয়নি";
  const nagad = settings.nagadNumber || "নম্বর সেট করা হয়নি";

  openModal(`
    <h2>Wallet Add Money</h2>
    <p>bKash: <b>${escapeHtml(bkash)}</b></p>
    <p>Nagad: <b>${escapeHtml(nagad)}</b></p>
    <p class="muted">পেমেন্ট করার পর TrxID জমা দিন। Admin যাচাই করবেন।</p>

    <form id="depositForm">
      <select name="method" required>
        <option value="bkash">bKash</option>
        <option value="nagad">Nagad</option>
      </select>
      <input name="amount" type="number" min="1" placeholder="টাকার পরিমাণ" required>
      <input name="sender" placeholder="যে নম্বর থেকে টাকা পাঠিয়েছেন" required>
      <input name="trxid" placeholder="Transaction ID (TrxID)" required>
      <button class="button block" type="submit">Submit Deposit</button>
    </form>
  `);

  $("depositForm").onsubmit = async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target).entries());
    body.amount = Number(body.amount);

    try {
      await api("/api/deposits", {
        method: "POST",
        body: JSON.stringify(body)
      });

      closeModal();
      toast("Deposit জমা হয়েছে। Admin যাচাই করবেন।");
      await refreshAll();
    } catch (error) {
      toast(error.message);
    }
  };
}

async function logoutUser() {
  try {
    await api("/api/logout", { method: "POST" });
    currentUser = null;
    toast("Logout সফল হয়েছে।");
    await refreshAll();
  } catch (error) {
    toast(error.message);
  }
}

function showAdminLogin() {
  openModal(`
    <h2>Admin Login</h2>
    <form id="adminLoginForm">
      <input name="email" type="email" placeholder="Admin Email" required>
      <input name="password" type="password" placeholder="Admin Password" required>
      <button class="button block" type="submit">Admin Login</button>
    </form>
  `);

  $("adminLoginForm").onsubmit = async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target).entries());

    try {
      await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify(body)
      });
      closeModal();
      toast("Admin Login সফল হয়েছে!");
      await loadAdmin();
    } catch (error) {
      toast(error.message);
    }
  };
}

async function loadAdmin() {
  const panel = $("admin");
  if (!panel) return;

  panel.hidden = false;

  try {
    const data = await api("/api/admin/dashboard");

    $("adminSummary").innerHTML = `
      <div class="stat">Users: <b>${Number(data.users || 0)}</b></div>
      <div class="stat">Orders: <b>${Number(data.orders || 0)}</b></div>
      <div class="stat">Pending Orders: <b>${Number(data.pendingOrders || 0)}</b></div>
      <div class="stat">Pending Deposits: <b>${Number(data.pendingDeposits || 0)}</b></div>
      <div class="stat">Sales: <b>${money(data.sales)}</b></div>
    `;

    const depositData = await api("/api/admin/deposits");
    const orderData = await api("/api/admin/orders");

    renderAdminDeposits(depositData.deposits || []);
    renderAdminOrders(orderData.orders || []);

  } catch (error) {
    $("adminSummary").innerHTML = `<p>Admin Login প্রয়োজন।</p>`;
    $("adminDeposits").innerHTML = "";
    $("adminOrders").innerHTML = "";
    showAdminLogin();
  }
}

function renderAdminDeposits(deposits) {
  const container = $("adminDeposits");
  if (!container) return;

  container.innerHTML = deposits.length ? deposits.map(item => `
    <div class="rowcard">
      <b>${escapeHtml(item.name || item.email)}</b>
      <span>${escapeHtml(item.method)} - ${money(item.amount)}</span>
      <small>Sender: ${escapeHtml(item.sender)}</small>
      <small>TrxID: ${escapeHtml(item.trxid)}</small>
      <span class="status">${escapeHtml(item.status)}</span>
      ${item.status === "pending" ? `
        <button data-id="${Number(item.id)}" data-action="approve">Approve</button>
        <button class="danger" data-id="${Number(item.id)}" data-action="reject">Reject</button>
      ` : ""}
    </div>
  `).join("") : `<p class="muted">কোনো Deposit নেই।</p>`;

  container.querySelectorAll("button[data-action]").forEach(button => {
    button.onclick = async () => {
      try {
        await api(`/api/admin/deposits/${button.dataset.id}`, {
          method: "POST",
          body: JSON.stringify({ action: button.dataset.action })
        });
        toast("Deposit আপডেট হয়েছে।");
        await loadAdmin();
      } catch (error) {
        toast(error.message);
      }
    };
  });
}

function renderAdminOrders(orders) {
  const container = $("adminOrders");
  if (!container) return;

  container.innerHTML = orders.length ? orders.map(item => `
    <div class="rowcard">
      <b>${escapeHtml(item.product_name)}</b>
      <span>${money(item.amount)}</span>
      <small>Customer: ${escapeHtml(item.name || item.email)}</small>
      <small>Player UID: ${escapeHtml(item.player_uid)}</small>
      <span class="status">${escapeHtml(item.status)}</span>
      <select class="order-status" data-id="${Number(item.id)}">
        <option value="">Status পরিবর্তন</option>
        <option value="processing">Processing</option>
        <option value="completed">Completed</option>
        <option value="rejected">Rejected</option>
      </select>
    </div>
  `).join("") : `<p class="muted">কোনো Order নেই।</p>`;

  container.querySelectorAll(".order-status").forEach(select => {
    select.onchange = async () => {
      if (!select.value) return;

      try {
        await api(`/api/admin/orders/${select.dataset.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: select.value })
        });
        toast("Order Status আপডেট হয়েছে।");
        await loadAdmin();
      } catch (error) {
        toast(error.message);
      }
    };
  });
}

function setupAdminButton() {
  const nav = $("authNav");
  if (!nav || $("adminOpenBtn")) return;

  const button = document.createElement("button");
  button.id = "adminOpenBtn";
  button.className = "ghost";
  button.textContent = "Admin";
  button.onclick = () => {
    $("admin").hidden = false;
    $("admin").scrollIntoView({ behavior: "smooth" });
    loadAdmin();
  };

  nav.appendChild(button);
}

function setupPackageForm() {
  const form = $("packageForm");
  if (!form) return;

  form.onsubmit = async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(form).entries());
    body.price = Number(body.price);

    try {
      await api("/api/admin/products", {
        method: "POST",
        body: JSON.stringify(body)
      });
      form.reset();
      toast("নতুন প্যাকেজ যোগ হয়েছে!");
      await loadProducts();
    } catch (error) {
      toast(error.message);
    }
  };
}

async function refreshAll() {
  try {
    const data = await api("/api/me");
    currentUser = data.loggedIn ? data.user : null;

    await loadProducts();
    await loadAccount();

    const nav = $("authNav");
    if (nav) {
      const oldButtons = nav.querySelectorAll(".user-auth-button");
      oldButtons.forEach(button => button.remove());

      if (!currentUser) {
        const login = document.createElement("button");
        login.className = "ghost user-auth-button";
        login.textContent = "Login";
        login.onclick = () => showAuth("login");

        const register = document.createElement("button");
        register.className = "user-auth-button";
        register.textContent = "Register";
        register.onclick = () => showAuth("register");

        nav.prepend(register);
        nav.prepend(login);
      }
    }
  } catch (error) {
    console.error(error);
    toast("সার্ভারের সঙ্গে যোগাযোগ করা যাচ্ছে না।");
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  const year = $("year");
  if (year) year.textContent = new Date().getFullYear();

  $("modal")?.addEventListener("click", event => {
    if (event.target.id === "modal") closeModal();
  });

  setupAdminButton();
  setupPackageForm();

  await loadSettings();
  await refreshAll();

  console.log("TAHINI TOPUP BD loaded");
});
