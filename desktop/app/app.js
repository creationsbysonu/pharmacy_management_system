const $ = (selector) => document.querySelector(selector);
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
  ));
const money = (value) => `₹${Number(value || 0).toFixed(2)}`;
const todayISO = () => new Date().toISOString().slice(0, 10);
const dateLabel = (value) => {
  if (!value) return "—";
  const date = new Date(String(value).includes("T") ? value : `${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
};

const state = {
  status: null,
  tab: "dashboard",
  cart: [],
  pharmacyName: "My Pharmacy",
  medicines: [],
  editingMedicine: null,
  editingCustomer: null,
  editingSupplier: null,
  started: false,
};

let toastTimer;

function toast(message, isError = false) {
  const node = $("#toast");
  node.textContent = message;
  node.className = `toast${isError ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add("hidden"), 3200);
}

async function raw(method, payload) {
  if (!window.pharmacia) throw new Error("This screen is only available in the desktop app.");
  return window.pharmacia.call(method, payload);
}

async function api(method, payload) {
  const response = await raw(method, payload);
  if (!response || !response.ok) {
    const message = response?.error || "Something went wrong.";
    if (/trial has ended|license/i.test(message)) refreshStatus();
    throw new Error(message);
  }
  return response.data;
}

async function refreshStatus() {
  const response = await raw("status");
  if (response.ok) state.status = response.data;
  updateStatus();
  if (state.status && !state.status.active) showGate();
  return state.status;
}

function updateStatus() {
  const status = state.status;
  const pill = $("#status-pill");
  if (!status) return;
  if (status.licensed) {
    pill.textContent = `Licensed · ${status.licensee}`;
    pill.title = status.expires ? `Valid until ${status.expires}` : "Lifetime license";
    pill.className = "pill";
  } else {
    pill.textContent = `Trial · ${status.trialDaysLeft} day${status.trialDaysLeft === 1 ? "" : "s"} left`;
    pill.className = `pill${status.trialDaysLeft <= 2 ? " warn" : ""}`;
  }
}

function showGate() {
  $("#gate").classList.remove("hidden");
  $("#app").classList.add("hidden");
  const status = state.status;
  const message = $("#gate-message");
  if (status?.error) message.textContent = status.error;
  else message.textContent = "Your 7-day free trial has ended. Enter a license key to keep using the app.";
  $("#gate-error").classList.add("hidden");
  $("#gate-key").focus();
}

function enterApp() {
  $("#gate").classList.add("hidden");
  $("#app").classList.remove("hidden");
  if (!state.started) {
    state.started = true;
    bindNav();
  }
  renderTab(state.tab);
}

function bindNav() {
  $("#nav").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-tab]");
    if (!button) return;
    state.tab = button.dataset.tab;
    state.editingMedicine = null;
    state.editingCustomer = null;
    state.editingSupplier = null;
    renderTab(state.tab);
  });
}

function setActiveNav(tab) {
  document.querySelectorAll("#nav button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === tab);
  });
}

function setHeader(title) {
  $("#page-title").textContent = title;
  $("#pharmacy-line").textContent = `${state.pharmacyName} · Local database`;
  $("#today").textContent = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

async function renderTab(tab) {
  setActiveNav(tab);
  try {
    if (tab === "dashboard") await renderDashboard();
    else if (tab === "pos") await renderPos();
    else if (tab === "inventory") await renderInventory();
    else if (tab === "purchases") await renderPurchases();
    else if (tab === "customers") await renderCustomers();
    else if (tab === "suppliers") await renderSuppliers();
    else if (tab === "reports") await renderReports();
    else await renderSettings();
  } catch (error) {
    toast(error.message || "Could not load this page.", true);
  }
}

function rowMessage(cols, text) {
  return `<tr><td colspan="${cols}" class="empty">${esc(text)}</td></tr>`;
}

/* ------------------------------------------------------------------ Dashboard */
async function renderDashboard() {
  const data = await api("dashboard");
  state.pharmacyName = data.pharmacyName;
  setHeader("Dashboard");
  const cards = [
    ["Stock value", money(data.stockValue)],
    ["Medicines", data.medicineCount],
    ["Today's sales", `${money(data.todaySalesTotal)} (${data.todaySalesCount})`],
    ["Low stock", data.lowStockCount],
    ["Expiring in 90 days", data.expiringCount],
  ];
  const recent = data.recentSales.length
    ? data.recentSales
        .map(
          (sale) => `<tr>
            <td>#${sale.id}</td><td>${esc(sale.customer)}</td>
            <td class="right">${money(sale.total)}</td>
            <td class="muted">${esc(dateLabel(sale.created_at))}</td>
          </tr>`,
        )
        .join("")
    : rowMessage(4, "No sales recorded yet.");
  const low = data.lowStock.length
    ? data.lowStock
        .map(
          (med) => `<tr>
            <td>${esc(med.name)}</td><td>${esc(med.rack || "—")}</td>
            <td class="right ${med.quantity <= 0 ? "expiry-bad" : "expiry-warn"}">${med.quantity}</td>
          </tr>`,
        )
        .join("")
    : rowMessage(3, "Stock levels look healthy.");
  const expiring = data.expiringSoon.length
    ? data.expiringSoon
        .map(
          (med) => `<tr>
            <td>${esc(med.name)}</td><td>${esc(dateLabel(med.expiry))}</td>
            <td class="right ${med.days_left < 0 ? "expiry-bad" : "expiry-warn"}">
              ${med.days_left < 0 ? "Expired" : `${med.days_left} days`}
            </td>
          </tr>`,
        )
        .join("")
    : rowMessage(3, "Nothing expiring in the next 90 days.");

  $("#view").innerHTML = `
    <div class="cards">
      ${cards
        .map(([label, value]) => `<div class="card"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div></div>`)
        .join("")}
    </div>
    <div class="grid-2">
      <div class="card">
        <h3>Recent sales</h3>
        <table><thead><tr><th>Sale</th><th>Customer</th><th class="right">Total</th><th>Date</th></tr></thead>
        <tbody>${recent}</tbody></table>
      </div>
      <div class="card">
        <h3>Low stock</h3>
        <table><thead><tr><th>Medicine</th><th>Rack</th><th class="right">Qty</th></tr></thead>
        <tbody>${low}</tbody></table>
      </div>
      <div class="card">
        <h3>Expiry watch</h3>
        <table><thead><tr><th>Medicine</th><th>Expiry</th><th class="right">Left</th></tr></thead>
        <tbody>${expiring}</tbody></table>
      </div>
    </div>`;
}

/* -------------------------------------------------------------------- POS */
async function renderPos() {
  setHeader("Point of Sale");
  const [medicines, customers] = await Promise.all([api("listMedicines"), api("listCustomers")]);
  state.posMedicines = medicines;
  state.posCustomers = customers;
  drawPos();
}

function drawPos() {
  const inStock = state.posMedicines.filter((med) => med.quantity > 0);
  const total = state.cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const cartRows = state.cart.length
    ? state.cart
        .map(
          (item, index) => `<tr>
            <td>${esc(item.name)}</td>
            <td class="right">${item.qty}</td>
            <td class="right">${money(item.price)}</td>
            <td class="right">${money(item.price * item.qty)}</td>
            <td class="right"><button class="btn small danger" data-remove="${index}">Remove</button></td>
          </tr>`,
        )
        .join("")
    : rowMessage(5, "Cart is empty. Add a medicine to start a sale.");

  $("#view").innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3>New sale</h3>
        <form id="pos-add" class="form-grid">
          <div class="field" style="grid-column: span 2">
            <label for="pos-med">Medicine</label>
            <select id="pos-med" required>
              <option value="">Choose a medicine</option>
              ${inStock
                .map(
                  (med) =>
                    `<option value="${med.id}">${esc(med.name)} · ${med.quantity} in stock · ${money(med.price)}</option>`,
                )
                .join("")}
            </select>
          </div>
          <div class="field">
            <label for="pos-qty">Quantity</label>
            <input id="pos-qty" type="number" min="1" value="1" required />
          </div>
          <button type="submit" class="btn">Add to cart</button>
        </form>
        <table style="margin-top: 12px">
          <thead><tr><th>Medicine</th><th class="right">Qty</th><th class="right">Price</th><th class="right">Subtotal</th><th></th></tr></thead>
          <tbody>${cartRows}</tbody>
        </table>
        <div class="toolbar" style="margin-top: 14px">
          <div class="field" style="min-width: 200px">
            <label for="pos-customer">Customer</label>
            <select id="pos-customer">
              <option value="">Walk-in customer</option>
              ${state.posCustomers.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="cart-total">
          <span>Total</span>
          <span>${money(total)}</span>
        </div>
        <div class="actions" style="justify-content: flex-end">
          <button id="pos-clear" class="btn" ${state.cart.length ? "" : "disabled"}>Clear</button>
          <button id="pos-complete" class="btn primary" ${state.cart.length ? "" : "disabled"}>Complete sale</button>
        </div>
      </div>
      <div class="card">
        <h3>Quick guide</h3>
        <p class="muted">1. Pick a medicine and quantity, then press <strong>Add to cart</strong>.</p>
        <p class="muted">2. Choose a customer if you want to keep the sale linked to them.</p>
        <p class="muted">3. Press <strong>Complete sale</strong>. Stock is reduced and the sale is saved locally.</p>
      </div>
    </div>`;

  $("#pos-add").addEventListener("submit", (event) => {
    event.preventDefault();
    const medId = Number($("#pos-med").value);
    const qty = Number($("#pos-qty").value);
    const med = state.posMedicines.find((item) => item.id === medId);
    if (!med) return toast("Choose a medicine.", true);
    if (!Number.isFinite(qty) || qty <= 0) return toast("Enter a valid quantity.", true);
    const existing = state.cart.find((item) => item.medicineId === medId);
    const newQty = (existing?.qty || 0) + qty;
    if (newQty > med.quantity) return toast(`Only ${med.quantity} in stock for ${med.name}.`, true);
    if (existing) existing.qty = newQty;
    else state.cart.push({ medicineId: med.id, name: med.name, price: Number(med.price), qty });
    drawPos();
  });

  $("#view").onclick = async (event) => {
    const remove = event.target.closest("[data-remove]");
    if (remove) {
      state.cart.splice(Number(remove.dataset.remove), 1);
      drawPos();
      return;
    }
    if (event.target.closest("#pos-clear")) {
      state.cart = [];
      drawPos();
      return;
    }
    if (event.target.closest("#pos-complete")) {
      const customerId = Number($("#pos-customer").value) || null;
      try {
        const sale = await api("createSale", {
          customerId,
          items: state.cart.map((item) => ({ medicineId: item.medicineId, qty: item.qty })),
        });
        state.cart = [];
        toast(`Sale #${sale.id} saved — ${money(sale.total)}`);
        await refreshStatus();
        await renderPos();
      } catch (error) {
        toast(error.message, true);
      }
    }
  };
}

/* ---------------------------------------------------------------- Inventory */
async function renderInventory() {
  setHeader("Inventory");
  state.medicines = await api("listMedicines");
  drawInventory();
}

function drawInventory() {
  const editing = state.editingMedicine;
  const rows = state.medicines.length
    ? state.medicines
        .map(
          (med) => `<tr data-name="${esc(`${med.name} ${med.category || ""} ${med.batch || ""}`.toLowerCase())}">
            <td><strong>${esc(med.name)}</strong><br><span class="muted small">${esc(med.category || "—")}${med.batch ? ` · ${esc(med.batch)}` : ""}</span></td>
            <td>${esc(med.rack || "—")}</td>
            <td class="right">${med.quantity}</td>
            <td class="right">${money(med.price)}</td>
            <td>${esc(dateLabel(med.expiry))}</td>
            <td class="right">
              <button class="btn small" data-edit-med="${med.id}">Edit</button>
              <button class="btn small danger" data-del-med="${med.id}">Delete</button>
            </td>
          </tr>`,
        )
        .join("")
    : rowMessage(6, "No medicines yet. Add your first medicine above.");

  $("#view").innerHTML = `
    <div class="card">
      <h3>${editing ? `Edit medicine #${editing.id}` : "Add medicine"}</h3>
      <form id="med-form" class="form-grid">
        <input type="hidden" id="med-id" value="${editing?.id || ""}" />
        <div class="field"><label>Name</label><input id="med-name" required value="${esc(editing?.name || "")}" /></div>
        <div class="field"><label>Category</label><input id="med-category" value="${esc(editing?.category || "")}" /></div>
        <div class="field"><label>Batch</label><input id="med-batch" value="${esc(editing?.batch || "")}" /></div>
        <div class="field"><label>Expiry</label><input id="med-expiry" type="date" value="${esc(editing?.expiry || "")}" /></div>
        <div class="field"><label>Quantity</label><input id="med-qty" type="number" min="0" value="${editing ? editing.quantity : 0}" /></div>
        <div class="field"><label>Price (₹)</label><input id="med-price" type="number" min="0" step="0.01" value="${editing ? editing.price : 0}" /></div>
        <div class="field"><label>Cost (₹)</label><input id="med-cost" type="number" min="0" step="0.01" value="${editing ? editing.cost : 0}" /></div>
        <div class="field"><label>Rack</label><input id="med-rack" value="${esc(editing?.rack || "")}" /></div>
        <div class="actions">
          <button type="submit" class="btn primary">${editing ? "Save changes" : "Add medicine"}</button>
          ${editing ? `<button type="button" id="med-cancel" class="btn">Cancel</button>` : ""}
        </div>
      </form>
    </div>
    <div class="card">
      <div class="toolbar">
        <h3>Medicines (${state.medicines.length})</h3>
        <input id="med-filter" class="search" placeholder="Search name, category or batch" />
      </div>
      <table>
        <thead><tr><th>Medicine</th><th>Rack</th><th class="right">Stock</th><th class="right">Price</th><th>Expiry</th><th></th></tr></thead>
        <tbody id="med-rows">${rows}</tbody>
      </table>
    </div>`;

  const filterRows = () => {
    const query = $("#med-filter").value.trim().toLowerCase();
    document.querySelectorAll("#med-rows tr").forEach((row) => {
      row.style.display = !query || (row.dataset.name || "").includes(query) ? "" : "none";
    });
  };
  $("#med-filter").addEventListener("input", filterRows);

  $("#med-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("saveMedicine", {
        id: Number($("#med-id").value) || undefined,
        name: $("#med-name").value,
        category: $("#med-category").value,
        batch: $("#med-batch").value,
        expiry: $("#med-expiry").value,
        quantity: Number($("#med-qty").value),
        price: Number($("#med-price").value),
        cost: Number($("#med-cost").value),
        rack: $("#med-rack").value,
      });
      state.editingMedicine = null;
      toast("Medicine saved.");
      await renderInventory();
    } catch (error) {
      toast(error.message, true);
    }
  });

  $("#med-cancel")?.addEventListener("click", () => {
    state.editingMedicine = null;
    drawInventory();
  });

  $("#view").onclick = async (event) => {
    const edit = event.target.closest("[data-edit-med]");
    if (edit) {
      state.editingMedicine = state.medicines.find((med) => med.id === Number(edit.dataset.editMed));
      drawInventory();
      window.scrollTo(0, 0);
      return;
    }
    const del = event.target.closest("[data-del-med]");
    if (del) {
      const med = state.medicines.find((item) => item.id === Number(del.dataset.delMed));
      if (!med || !confirm(`Delete ${med.name}? This cannot be undone.`)) return;
      try {
        await api("deleteMedicine", { id: med.id });
        toast("Medicine deleted.");
        await renderInventory();
      } catch (error) {
        toast(error.message, true);
      }
    }
  };
}

/* ---------------------------------------------------------------- Purchases */
async function renderPurchases() {
  setHeader("Purchases");
  const [medicines, suppliers, purchases] = await Promise.all([
    api("listMedicines"),
    api("listSuppliers"),
    api("listPurchases"),
  ]);
  state.medicines = medicines;
  const rows = purchases.length
    ? purchases
        .map(
          (purchase) => `<tr>
            <td>#${purchase.id}</td>
            <td>${esc(dateLabel(purchase.date))}</td>
            <td>${esc(purchase.medicine)}</td>
            <td>${esc(purchase.supplier)}</td>
            <td class="right">${purchase.qty}</td>
            <td class="right">${money(purchase.cost)}</td>
            <td class="right"><button class="btn small danger" data-del-purchase="${purchase.id}">Delete</button></td>
          </tr>`,
        )
        .join("")
    : rowMessage(7, "No purchases recorded yet.");

  $("#view").innerHTML = `
    <div class="card">
      <h3>Record a purchase</h3>
      <form id="purchase-form" class="form-grid">
        <div class="field"><label>Medicine</label>
          <select id="purchase-med" required>
            <option value="">Choose</option>
            ${medicines.map((med) => `<option value="${med.id}">${esc(med.name)} (${med.quantity})</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>Supplier</label>
          <select id="purchase-sup">
            <option value="">None</option>
            ${suppliers.map((sup) => `<option value="${sup.id}">${esc(sup.name)}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>Quantity</label><input id="purchase-qty" type="number" min="1" required /></div>
        <div class="field"><label>Total cost (₹)</label><input id="purchase-cost" type="number" min="0" step="0.01" value="0" /></div>
        <div class="field"><label>Date</label><input id="purchase-date" type="date" value="${todayISO()}" /></div>
        <button type="submit" class="btn primary">Add purchase</button>
      </form>
      <p class="muted small">Adding a purchase increases the stock of that medicine. Deleting a purchase removes the added stock.</p>
    </div>
    <div class="card">
      <h3>Purchase history</h3>
      <table>
        <thead><tr><th>ID</th><th>Date</th><th>Medicine</th><th>Supplier</th><th class="right">Qty</th><th class="right">Cost</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;

  $("#purchase-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("createPurchase", {
        medicineId: Number($("#purchase-med").value),
        supplierId: Number($("#purchase-sup").value) || null,
        qty: Number($("#purchase-qty").value),
        cost: Number($("#purchase-cost").value),
        date: $("#purchase-date").value,
      });
      toast("Purchase recorded and stock updated.");
      await renderPurchases();
    } catch (error) {
      toast(error.message, true);
    }
  });

  $("#view").onclick = async (event) => {
    const del = event.target.closest("[data-del-purchase]");
    if (!del) return;
    if (!confirm("Delete this purchase and remove its stock?")) return;
    try {
      await api("deletePurchase", { id: Number(del.dataset.delPurchase) });
      toast("Purchase deleted.");
      await renderPurchases();
    } catch (error) {
      toast(error.message, true);
    }
  };
}

/* ---------------------------------------------------------------- Customers */
async function renderCustomers() {
  setHeader("Customers");
  const customers = await api("listCustomers");
  state.customers = customers;
  drawCustomers();
}

function drawCustomers() {
  const editing = state.editingCustomer;
  const rows = state.customers.length
    ? state.customers
        .map(
          (customer) => `<tr>
            <td>${esc(customer.name)}</td><td>${esc(customer.phone || "—")}</td>
            <td>${esc(customer.email || "—")}</td><td>${esc(customer.address || "—")}</td>
            <td class="right">
              <button class="btn small" data-edit-customer="${customer.id}">Edit</button>
              <button class="btn small danger" data-del-customer="${customer.id}">Delete</button>
            </td>
          </tr>`,
        )
        .join("")
    : rowMessage(5, "No customers yet.");
  $("#view").innerHTML = `
    <div class="card">
      <h3>${editing ? `Edit customer #${editing.id}` : "Add customer"}</h3>
      <form id="customer-form" class="form-grid">
        <input type="hidden" id="customer-id" value="${editing?.id || ""}" />
        <div class="field"><label>Name</label><input id="customer-name" required value="${esc(editing?.name || "")}" /></div>
        <div class="field"><label>Phone</label><input id="customer-phone" value="${esc(editing?.phone || "")}" /></div>
        <div class="field"><label>Email</label><input id="customer-email" type="email" value="${esc(editing?.email || "")}" /></div>
        <div class="field"><label>Address</label><input id="customer-address" value="${esc(editing?.address || "")}" /></div>
        <div class="actions">
          <button type="submit" class="btn primary">${editing ? "Save changes" : "Add customer"}</button>
          ${editing ? `<button type="button" id="customer-cancel" class="btn">Cancel</button>` : ""}
        </div>
      </form>
    </div>
    <div class="card">
      <h3>Customers (${state.customers.length})</h3>
      <table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>`;

  $("#customer-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("saveCustomer", {
        id: Number($("#customer-id").value) || undefined,
        name: $("#customer-name").value,
        phone: $("#customer-phone").value,
        email: $("#customer-email").value,
        address: $("#customer-address").value,
      });
      state.editingCustomer = null;
      toast("Customer saved.");
      await renderCustomers();
    } catch (error) {
      toast(error.message, true);
    }
  });
  $("#customer-cancel")?.addEventListener("click", () => {
    state.editingCustomer = null;
    drawCustomers();
  });
  $("#view").onclick = async (event) => {
    const edit = event.target.closest("[data-edit-customer]");
    if (edit) {
      state.editingCustomer = state.customers.find((c) => c.id === Number(edit.dataset.editCustomer));
      drawCustomers();
      window.scrollTo(0, 0);
      return;
    }
    const del = event.target.closest("[data-del-customer]");
    if (!del) return;
    if (!confirm("Delete this customer?")) return;
    try {
      await api("deleteCustomer", { id: Number(del.dataset.delCustomer) });
      toast("Customer deleted.");
      await renderCustomers();
    } catch (error) {
      toast(error.message, true);
    }
  };
}

/* ---------------------------------------------------------------- Suppliers */
async function renderSuppliers() {
  setHeader("Suppliers");
  const suppliers = await api("listSuppliers");
  state.suppliers = suppliers;
  drawSuppliers();
}

function drawSuppliers() {
  const editing = state.editingSupplier;
  const rows = state.suppliers.length
    ? state.suppliers
        .map(
          (sup) => `<tr>
            <td>${esc(sup.name)}</td><td>${esc(sup.phone || "—")}</td><td>${esc(sup.email || "—")}</td>
            <td>${esc(sup.address || "—")}</td>
            <td class="right">
              <button class="btn small" data-edit-supplier="${sup.id}">Edit</button>
              <button class="btn small danger" data-del-supplier="${sup.id}">Delete</button>
            </td>
          </tr>`,
        )
        .join("")
    : rowMessage(5, "No suppliers yet.");
  $("#view").innerHTML = `
    <div class="card">
      <h3>${editing ? `Edit supplier #${editing.id}` : "Add supplier"}</h3>
      <form id="supplier-form" class="form-grid">
        <input type="hidden" id="supplier-id" value="${editing?.id || ""}" />
        <div class="field"><label>Name</label><input id="supplier-name" required value="${esc(editing?.name || "")}" /></div>
        <div class="field"><label>Phone</label><input id="supplier-phone" value="${esc(editing?.phone || "")}" /></div>
        <div class="field"><label>Email</label><input id="supplier-email" type="email" value="${esc(editing?.email || "")}" /></div>
        <div class="field"><label>Address</label><input id="supplier-address" value="${esc(editing?.address || "")}" /></div>
        <div class="actions">
          <button type="submit" class="btn primary">${editing ? "Save changes" : "Add supplier"}</button>
          ${editing ? `<button type="button" id="supplier-cancel" class="btn">Cancel</button>` : ""}
        </div>
      </form>
    </div>
    <div class="card">
      <h3>Suppliers (${state.suppliers.length})</h3>
      <table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table>
    </div>`;

  $("#supplier-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("saveSupplier", {
        id: Number($("#supplier-id").value) || undefined,
        name: $("#supplier-name").value,
        phone: $("#supplier-phone").value,
        email: $("#supplier-email").value,
        address: $("#supplier-address").value,
      });
      state.editingSupplier = null;
      toast("Supplier saved.");
      await renderSuppliers();
    } catch (error) {
      toast(error.message, true);
    }
  });
  $("#supplier-cancel")?.addEventListener("click", () => {
    state.editingSupplier = null;
    drawSuppliers();
  });
  $("#view").onclick = async (event) => {
    const edit = event.target.closest("[data-edit-supplier]");
    if (edit) {
      state.editingSupplier = state.suppliers.find((s) => s.id === Number(edit.dataset.editSupplier));
      drawSuppliers();
      window.scrollTo(0, 0);
      return;
    }
    const del = event.target.closest("[data-del-supplier]");
    if (!del) return;
    if (!confirm("Delete this supplier?")) return;
    try {
      await api("deleteSupplier", { id: Number(del.dataset.delSupplier) });
      toast("Supplier deleted.");
      await renderSuppliers();
    } catch (error) {
      toast(error.message, true);
    }
  };
}

/* ------------------------------------------------------------------ Reports */
async function renderReports() {
  setHeader("Reports");
  const [dashboard, sales, medicines] = await Promise.all([
    api("dashboard"),
    api("listSales"),
    api("listMedicines"),
  ]);
  const salesRows = sales.length
    ? sales
        .map(
          (sale) => `<tr>
            <td>#${sale.id}</td><td>${esc(dateLabel(sale.created_at))}</td>
            <td>${esc(sale.customer)}</td><td class="right">${sale.items}</td>
            <td class="right">${money(sale.total)}</td>
          </tr>`,
        )
        .join("")
    : rowMessage(5, "No sales yet.");
  const expiryRows = medicines
    .filter((med) => med.expiry)
    .sort((a, b) => String(a.expiry).localeCompare(String(b.expiry)))
    .map(
      (med) => `<tr>
        <td>${esc(med.name)}</td><td>${esc(dateLabel(med.expiry))}</td>
        <td class="right">${med.quantity}</td><td class="right">${money(med.quantity * med.cost)}</td>
      </tr>`,
    )
    .join("") || rowMessage(4, "No expiry dates recorded.");

  $("#view").innerHTML = `
    <div class="cards">
      <div class="card"><div class="label">Total sales</div><div class="value">${money(dashboard.totalSalesTotal)}</div><div class="muted small">${dashboard.totalSalesCount} invoices</div></div>
      <div class="card"><div class="label">Stock value</div><div class="value">${money(dashboard.stockValue)}</div><div class="muted small">${dashboard.medicineCount} medicines</div></div>
      <div class="card"><div class="label">Low stock</div><div class="value">${dashboard.lowStockCount}</div><div class="muted small">${dashboard.outOfStockCount} out of stock</div></div>
      <div class="card"><div class="label">Expiring soon</div><div class="value">${dashboard.expiringCount}</div><div class="muted small">within 90 days</div></div>
    </div>
    <div class="card">
      <h3>Sales history</h3>
      <table><thead><tr><th>Sale</th><th>Date</th><th>Customer</th><th class="right">Items</th><th class="right">Total</th></tr></thead>
      <tbody>${salesRows}</tbody></table>
    </div>
    <div class="card">
      <h3>Stock by expiry</h3>
      <table><thead><tr><th>Medicine</th><th>Expiry</th><th class="right">Stock</th><th class="right">Cost value</th></tr></thead>
      <tbody>${expiryRows}</tbody></table>
    </div>`;
}

/* ----------------------------------------------------------------- Settings */
async function renderSettings() {
  setHeader("Settings & License");
  const data = await api("dashboard");
  state.pharmacyName = data.pharmacyName;
  const status = state.status;
  const licenseInfo = status?.licensed
    ? `<p><strong>Licensed to:</strong> ${esc(status.licensee)}</p>
       <p><strong>Plan:</strong> ${esc(status.plan)}</p>
       <p><strong>Expires:</strong> ${status.expires ? esc(dateLabel(status.expires)) : "Lifetime"}</p>`
    : `<p><strong>Trial:</strong> ${status?.trialDaysLeft ?? 0} day${status?.trialDaysLeft === 1 ? "" : "s"} left</p>
       <p class="muted small">After the trial ends, enter a license key to keep using the app.</p>`;

  $("#view").innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3>Pharmacy details</h3>
        <form id="pharmacy-form" class="stack">
          <div class="field"><label>Pharmacy name</label><input id="pharmacy-name" required value="${esc(data.pharmacyName)}" /></div>
          <button type="submit" class="btn primary">Save</button>
        </form>
      </div>
      <div class="card">
        <h3>License</h3>
        ${licenseInfo}
        ${
          status?.licensed
            ? ""
            : `<form id="license-form" class="stack">
                <div class="field"><label>License key</label><textarea id="license-key" rows="3" required placeholder="Paste your license key"></textarea></div>
                <button type="submit" class="btn primary">Activate license</button>
              </form>`
        }
        <p class="muted small">License checks happen on this computer. The app works without internet.</p>
      </div>
      <div class="card">
        <h3>Offline data</h3>
        <p class="muted">All records are stored in a local SQLite database on this computer.</p>
        <p class="muted small">Location: the app's data folder (<code>pharmacia.db</code>). Back up this file to keep a copy of your data.</p>
      </div>
    </div>`;

  $("#pharmacy-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("savePharmacyName", { name: $("#pharmacy-name").value });
      state.pharmacyName = $("#pharmacy-name").value.trim();
      setHeader("Settings & License");
      toast("Pharmacy name saved.");
    } catch (error) {
      toast(error.message, true);
    }
  });

  $("#license-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const result = await api("activate", { key: $("#license-key").value });
      if (result.ok) {
        state.status = result.status;
        updateStatus();
        toast("License activated. Thank you!");
        await renderSettings();
      } else {
        toast(result.error || "That license key is not valid.", true);
      }
    } catch (error) {
      toast(error.message, true);
    }
  });
}

/* --------------------------------------------------------------------- Init */
async function init() {
  const gateForm = $("#gate-form");
  gateForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorNode = $("#gate-error");
    errorNode.classList.add("hidden");
    try {
      const response = await raw("activate", { key: $("#gate-key").value });
      if (!response.ok) throw new Error(response.error || "Could not activate.");
      if (!response.data.ok) throw new Error(response.data.error || "That license key is not valid.");
      state.status = response.data.status;
      updateStatus();
      if (state.status?.active) enterApp();
    } catch (error) {
      errorNode.textContent = error.message || "That license key is not valid.";
      errorNode.classList.remove("hidden");
    }
  });

  try {
    const response = await raw("status");
    if (!response.ok) throw new Error(response.error || "Could not start the database.");
    state.status = response.data;
  } catch (error) {
    $("#gate").classList.remove("hidden");
    $("#gate-message").textContent = error.message || "Could not start the app.";
    gateForm.classList.add("hidden");
    return;
  }

  updateStatus();
  if (!state.status.active) showGate();
  else enterApp();
}

window.addEventListener("DOMContentLoaded", init);
