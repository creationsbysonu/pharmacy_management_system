const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const license = require("./license");

let db;

function open(directory) {
  db = new DatabaseSync(path.join(directory, "pharmacia.db"));
  db.exec("pragma journal_mode = WAL");
  db.exec("pragma foreign_keys = ON");
  db.exec(`
    create table if not exists settings (
      key text primary key,
      value text not null
    );
    create table if not exists medicines (
      id integer primary key autoincrement,
      name text not null,
      category text,
      batch text,
      quantity integer not null default 0 check (quantity >= 0),
      price real not null default 0 check (price >= 0),
      cost real not null default 0 check (cost >= 0),
      expiry text,
      rack text,
      created_at text not null default (datetime('now'))
    );
    create table if not exists customers (
      id integer primary key autoincrement,
      name text not null,
      phone text,
      email text,
      address text,
      created_at text not null default (datetime('now'))
    );
    create table if not exists suppliers (
      id integer primary key autoincrement,
      name text not null,
      phone text,
      email text,
      address text,
      created_at text not null default (datetime('now'))
    );
    create table if not exists purchases (
      id integer primary key autoincrement,
      medicine_id integer not null references medicines(id) on delete cascade,
      supplier_id integer references suppliers(id) on delete set null,
      qty integer not null check (qty > 0),
      cost real not null default 0,
      date text not null,
      created_at text not null default (datetime('now'))
    );
    create table if not exists sales (
      id integer primary key autoincrement,
      customer_id integer references customers(id) on delete set null,
      total real not null default 0,
      created_at text not null default (datetime('now'))
    );
    create table if not exists sale_items (
      id integer primary key autoincrement,
      sale_id integer not null references sales(id) on delete cascade,
      medicine_id integer references medicines(id) on delete set null,
      name text not null,
      qty integer not null check (qty > 0),
      price real not null default 0,
      subtotal real not null default 0
    );
  `);
  return db;
}

function status() {
  return license.getStatus(db);
}

function needActive() {
  const s = status();
  if (!s.active) {
    throw new Error(
      "Your 7-day free trial has ended. Enter a license key to continue.",
    );
  }
  return s;
}

function transaction(work) {
  db.exec("begin immediate");
  try {
    const result = work();
    db.exec("commit");
    return result;
  } catch (error) {
    db.exec("rollback");
    throw error;
  }
}

function clean(value) {
  return String(value ?? "").trim();
}

function number(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function getPharmacyName() {
  const row = db.prepare("select value from settings where key = 'pharmacy_name'").get();
  return row?.value || "My Pharmacy";
}

function dashboard() {
  const today = new Date().toISOString().slice(0, 10);
  const medicines = db.prepare("select count(*) as c, coalesce(sum(quantity * price), 0) as v from medicines").get();
  const low = db.prepare("select count(*) as c from medicines where quantity > 0 and quantity <= 10").get();
  const out = db.prepare("select count(*) as c from medicines where quantity <= 0").get();
  const expiring = db
    .prepare(
      `select count(*) as c from medicines
       where expiry is not null and expiry <> '' and date(expiry) <= date('now', '+90 days')`,
    )
    .get();
  const todaySales = db
    .prepare("select count(*) as c, coalesce(sum(total), 0) as v from sales where date(created_at) = ?")
    .get(today);
  const allSales = db.prepare("select count(*) as c, coalesce(sum(total), 0) as v from sales").get();
  const recentSales = db
    .prepare(
      `select s.id, s.total, s.created_at, coalesce(c.name, 'Walk-in') as customer
       from sales s left join customers c on c.id = s.customer_id
       order by s.id desc limit 8`,
    )
    .all();
  const lowStock = db
    .prepare("select id, name, quantity, rack from medicines where quantity <= 10 order by quantity asc limit 8")
    .all();
  // Batches live on medicines (one expiry per medicine record) in this local app.
  const expiryList = db
    .prepare(
      `select id, name, quantity, expiry, cast(julianday(expiry) - julianday('now') as integer) as days_left
       from medicines
       where expiry is not null and expiry <> '' and date(expiry) <= date('now', '+90 days')
       order by date(expiry) asc limit 8`,
    )
    .all();

  return {
    pharmacyName: getPharmacyName(),
    medicineCount: medicines.c,
    stockValue: medicines.v,
    lowStockCount: low.c,
    outOfStockCount: out.c,
    expiringCount: expiring.c,
    todaySalesCount: todaySales.c,
    todaySalesTotal: todaySales.v,
    totalSalesCount: allSales.c,
    totalSalesTotal: allSales.v,
    recentSales,
    lowStock,
    expiringSoon: expiryList,
  };
}

function listMedicines(payload) {
  const q = clean(typeof payload === "string" ? payload : payload?.search);
  if (!q) return db.prepare("select * from medicines order by name collate nocase").all();
  const like = `%${q}%`;
  return db
    .prepare(
      `select * from medicines
       where name like ? collate nocase or category like ? collate nocase or batch like ? collate nocase
       order by name collate nocase`,
    )
    .all(like, like, like);
}

function saveMedicine(input) {
  needActive();
  const id = Number(input?.id) || 0;
  const name = clean(input?.name);
  if (!name) throw new Error("Medicine name is required.");
  const quantity = Math.trunc(number(input?.quantity));
  const price = number(input?.price);
  const cost = number(input?.cost);
  if (quantity < 0) throw new Error("Quantity cannot be negative.");
  if (price < 0 || cost < 0) throw new Error("Price and cost cannot be negative.");
  const values = [
    name,
    clean(input?.category) || null,
    clean(input?.batch) || null,
    quantity,
    price,
    cost,
    clean(input?.expiry) || null,
    clean(input?.rack) || null,
  ];
  if (id > 0) {
    db.prepare(
      `update medicines set name=?, category=?, batch=?, quantity=?, price=?, cost=?, expiry=?, rack=? where id=?`,
    ).run(...values, id);
    return { id };
  }
  const result = db
    .prepare(
      `insert into medicines (name, category, batch, quantity, price, cost, expiry, rack)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(...values);
  return { id: Number(result.lastInsertRowid) };
}

function deleteMedicine(id) {
  needActive();
  db.prepare("delete from medicines where id = ?").run(Number(id));
  return { ok: true };
}

function listCustomers(payload) {
  const q = clean(typeof payload === "string" ? payload : payload?.search);
  if (!q) return db.prepare("select * from customers order by name collate nocase").all();
  const like = `%${q}%`;
  return db
    .prepare(
      `select * from customers where name like ? collate nocase or phone like ? or email like ? collate nocase
       order by name collate nocase`,
    )
    .all(like, like, like);
}

function saveCustomer(input) {
  needActive();
  const id = Number(input?.id) || 0;
  const name = clean(input?.name);
  if (!name) throw new Error("Customer name is required.");
  const values = [name, clean(input?.phone) || null, clean(input?.email) || null, clean(input?.address) || null];
  if (id > 0) {
    db.prepare("update customers set name=?, phone=?, email=?, address=? where id=?").run(...values, id);
    return { id };
  }
  const result = db.prepare("insert into customers (name, phone, email, address) values (?, ?, ?, ?)").run(...values);
  return { id: Number(result.lastInsertRowid) };
}

function deleteCustomer(id) {
  needActive();
  db.prepare("delete from customers where id = ?").run(Number(id));
  return { ok: true };
}

function listSuppliers() {
  return db.prepare("select * from suppliers order by name collate nocase").all();
}

function saveSupplier(input) {
  needActive();
  const id = Number(input?.id) || 0;
  const name = clean(input?.name);
  if (!name) throw new Error("Supplier name is required.");
  const values = [name, clean(input?.phone) || null, clean(input?.email) || null, clean(input?.address) || null];
  if (id > 0) {
    db.prepare("update suppliers set name=?, phone=?, email=?, address=? where id=?").run(...values, id);
    return { id };
  }
  const result = db.prepare("insert into suppliers (name, phone, email, address) values (?, ?, ?, ?)").run(...values);
  return { id: Number(result.lastInsertRowid) };
}

function deleteSupplier(id) {
  needActive();
  db.prepare("delete from suppliers where id = ?").run(Number(id));
  return { ok: true };
}

function listPurchases() {
  return db
    .prepare(
      `select p.id, p.qty, p.cost, p.date, p.medicine_id, p.supplier_id,
              m.name as medicine, coalesce(s.name, '—') as supplier
       from purchases p
       join medicines m on m.id = p.medicine_id
       left join suppliers s on s.id = p.supplier_id
       order by p.id desc limit 200`,
    )
    .all();
}

function createPurchase(input) {
  needActive();
  const medicineId = Number(input?.medicineId);
  const supplierId = Number(input?.supplierId) || null;
  const qty = Math.trunc(number(input?.qty));
  const cost = number(input?.cost);
  const date = clean(input?.date) || new Date().toISOString().slice(0, 10);
  if (!medicineId || !db.prepare("select id from medicines where id = ?").get(medicineId)) {
    throw new Error("Choose a medicine.");
  }
  if (qty <= 0) throw new Error("Quantity must be greater than zero.");
  if (cost < 0) throw new Error("Cost cannot be negative.");
  return transaction(() => {
    const result = db
      .prepare("insert into purchases (medicine_id, supplier_id, qty, cost, date) values (?, ?, ?, ?, ?)")
      .run(medicineId, supplierId, qty, cost, date);
    db.prepare("update medicines set quantity = quantity + ? where id = ?").run(qty, medicineId);
    return { id: Number(result.lastInsertRowid) };
  });
}

function deletePurchase(id) {
  needActive();
  const purchaseId = Number(id);
  return transaction(() => {
    const row = db.prepare("select medicine_id, qty from purchases where id = ?").get(purchaseId);
    if (!row) throw new Error("Purchase not found.");
    const med = db.prepare("select quantity, name from medicines where id = ?").get(row.medicine_id);
    if (!med) throw new Error("The medicine for this purchase no longer exists.");
    if (med.quantity < row.qty) {
      throw new Error(`Cannot delete: ${med.name} already sold some of this batch.`);
    }
    db.prepare("update medicines set quantity = quantity - ? where id = ?").run(row.qty, row.medicine_id);
    db.prepare("delete from purchases where id = ?").run(purchaseId);
    return { ok: true };
  });
}

function createSale(input) {
  needActive();
  const customerId = Number(input?.customerId) || null;
  const items = Array.isArray(input?.items) ? input.items : [];
  if (items.length === 0) throw new Error("Add at least one medicine.");
  if (items.length > 100) throw new Error("Too many items in one sale.");

  return transaction(() => {
    const lines = [];
    let total = 0;
    for (const item of items) {
      const medicineId = Number(item?.medicineId);
      const qty = Math.trunc(number(item?.qty));
      if (!medicineId || qty <= 0) throw new Error("Invalid sale item.");
      const med = db.prepare("select id, name, quantity, price from medicines where id = ?").get(medicineId);
      if (!med) throw new Error("A selected medicine no longer exists.");
      if (med.quantity < qty) throw new Error(`Not enough stock for ${med.name}.`);
      const subtotal = Math.round(med.price * qty * 100) / 100;
      lines.push({ medicineId, name: med.name, qty, price: med.price, subtotal });
      total += subtotal;
    }
    const sale = db.prepare("insert into sales (customer_id, total) values (?, ?)").run(customerId, total);
    const saleId = Number(sale.lastInsertRowid);
    for (const line of lines) {
      db.prepare(
        "insert into sale_items (sale_id, medicine_id, name, qty, price, subtotal) values (?, ?, ?, ?, ?, ?)",
      ).run(saleId, line.medicineId, line.name, line.qty, line.price, line.subtotal);
      db.prepare("update medicines set quantity = quantity - ? where id = ?").run(line.qty, line.medicineId);
    }
    return { id: saleId, total, items: lines };
  });
}

function listSales() {
  return db
    .prepare(
      `select s.id, s.total, s.created_at, coalesce(c.name, 'Walk-in') as customer,
              (select count(*) from sale_items i where i.sale_id = s.id) as items
       from sales s left join customers c on c.id = s.customer_id
       order by s.id desc limit 200`,
    )
    .all();
}

function savePharmacyName(name) {
  needActive();
  const value = clean(name);
  if (!value) throw new Error("Pharmacy name is required.");
  db.prepare(
    "insert into settings (key, value) values ('pharmacy_name', ?) on conflict(key) do update set value = excluded.value",
  ).run(value);
  return { ok: true };
}

const handlers = {
  status,
  activate: (payload) => license.activate(db, payload?.key),
  dashboard,
  listMedicines,
  saveMedicine,
  deleteMedicine,
  listCustomers,
  saveCustomer,
  deleteCustomer,
  listSuppliers,
  saveSupplier,
  deleteSupplier,
  listPurchases,
  createPurchase,
  deletePurchase,
  createSale,
  listSales,
  savePharmacyName,
};

async function handle(method, payload) {
  if (!Object.prototype.hasOwnProperty.call(handlers, method)) {
    throw new Error("Unknown action.");
  }
  return handlers[method](payload);
}

module.exports = { open, handle, status };
