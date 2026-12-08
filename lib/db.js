import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

const SETTING_DEFAULTS = {
  cafe_name: 'BossLabs Café',
  receipt_header: '',
  receipt_footer: 'Thank you!',
  currency_symbol: '₱',
  currency_code: 'PHP',
  tax_rate: 0,
  prices_include_tax: false,
  store_open: true,
  admin_pin_hash: sha256('1234'),
};

const SCHEMA = `
create table if not exists categories (
  id integer primary key autoincrement,
  name text not null unique,
  sort_order integer not null default 0,
  archived integer not null default 0
);

create table if not exists products (
  id integer primary key autoincrement,
  category_id integer not null references categories(id),
  name text not null,
  description text default '',
  price_cents integer not null check (price_cents >= 0),
  options text not null default '[]',
  available integer not null default 1,
  archived integer not null default 0
);

create table if not exists orders (
  id integer primary key autoincrement,
  order_number integer not null,
  business_date text not null,
  created_at text not null,
  status text not null default 'paid' check (status in ('open', 'paid', 'voided')),
  channel text not null default 'pos' check (channel in ('pos', 'online')),
  customer_name text,
  pickup_time text,
  subtotal_cents integer not null,
  tax_cents integer not null,
  total_cents integer not null,
  payment_method text check (payment_method in ('cash', 'card', 'other')),
  cash_tendered_cents integer,
  change_cents integer,
  note text,
  ready_at text,
  public_token text,
  client_id text,
  unique (business_date, order_number)
);

create table if not exists order_items (
  id integer primary key autoincrement,
  order_id integer not null references orders(id) on delete cascade,
  product_id integer references products(id),
  product_name text not null,
  options_label text,
  unit_price_cents integer not null,
  quantity integer not null check (quantity > 0),
  note text,
  line_total_cents integer not null
);

create table if not exists settings (
  key text primary key,
  value text not null
);
`;

const INDEXES = `
create unique index if not exists orders_public_token_idx on orders(public_token);
create unique index if not exists orders_client_idx on orders(channel, client_id);
create index if not exists orders_date_idx on orders(business_date, order_number);
create index if not exists order_items_order_idx on order_items(order_id);
create index if not exists order_items_product_idx on order_items(product_id);
create index if not exists products_category_idx on products(category_id);
`;

const SEED = [
  ['Coffee', 'Espresso', 'Double shot with a rich crema.', 9000, [], 1],
  ['Coffee', 'Americano', 'Espresso lengthened with hot water.', 11000, 'SIZE', 2],
  ['Coffee', 'Latte', 'Silky steamed milk over a double shot.', 15000, 'SIZE_MILK', 3],
  ['Coffee', 'Cappuccino', 'Equal parts espresso, milk, and foam.', 15000, 'SIZE_MILK', 4],
  ['Coffee', 'Flat White', 'Ristretto base with velvety microfoam.', 16000, 'SIZE_MILK', 5],
  ['Coffee', 'Mocha', 'Espresso, dark chocolate, steamed milk.', 17000, 'SIZE_MILK', 6],
  ['Coffee', 'Cold Brew', 'Steeped 18 hours, served over ice.', 16000, 'SIZE_BIG', 7],
  ['Tea', 'Hot Tea', 'Loose-leaf selection, brewed to order.', 8000, 'SIZE', 8],
  ['Tea', 'Chai Latte', 'Spiced black tea with steamed milk.', 15000, 'SIZE_MILK', 9],
  ['Tea', 'Matcha Latte', 'Ceremonial matcha whisked with milk.', 17000, 'SIZE_MILK', 10],
  ['Food', 'Croissant', 'Butter-laminated, baked at dawn.', 11000, [], 11],
  ['Food', 'Almond Croissant', 'Filled with almond cream, toasted.', 13000, [], 12],
  ['Food', 'Banana Bread', 'Toasted, with cultured butter.', 12000, [], 13],
  ['Food', 'Bagel with Cream Cheese', 'Everything bagel, whipped cream cheese.', 15000, [], 14],
  ['Food', 'Avocado Toast', 'Sourdough, smashed avocado, chili flakes.', 28000, [], 15],
  ['Food', 'Breakfast Burrito', 'Eggs, cheddar, potato, salsa.', 32000, [], 16],
];

const OPTION_SETS = {
  NONE: [],
  SIZE: [{ name: 'Size', choices: [
    { label: 'Regular', price_delta_cents: 0 },
    { label: 'Large', price_delta_cents: 3000 },
  ] }],
  SIZE_BIG: [{ name: 'Size', choices: [
    { label: 'Regular', price_delta_cents: 0 },
    { label: 'Large', price_delta_cents: 4000 },
  ] }],
  SIZE_MILK: [
    { name: 'Size', choices: [
      { label: 'Regular', price_delta_cents: 0 },
      { label: 'Large', price_delta_cents: 3000 },
    ] },
    { name: 'Milk', choices: [
      { label: 'Whole', price_delta_cents: 0 },
      { label: 'Oat', price_delta_cents: 3000 },
      { label: 'Almond', price_delta_cents: 3000 },
      { label: 'Soy', price_delta_cents: 2000 },
    ] },
  ],
};

function seed(db) {
  const settingsCount = db.prepare('select count(*) as n from settings').get().n;
  if (Number(settingsCount) === 0) {
    const insert = db.prepare('insert into settings (key, value) values (?, ?)');
    for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
      insert.run(key, JSON.stringify(value));
    }
  }

  const catInsert = db.prepare('insert or ignore into categories (name, sort_order) values (?, ?)');
  catInsert.run('Coffee', 1);
  catInsert.run('Tea', 2);
  catInsert.run('Food', 3);

  const productCount = db.prepare('select count(*) as n from products').get().n;
  if (Number(productCount) === 0) {
    const catId = (name) => db.prepare('select id from categories where name = ?').get(name).id;
    const insert = db.prepare(
      'insert into products (category_id, name, description, price_cents, options) values (?, ?, ?, ?, ?)'
    );
    for (const [cat, name, description, price, opts, order] of SEED) {
      insert.run(Number(catId(cat)), name, description, price, JSON.stringify(OPTION_SETS[opts] || []));
    }
  }
}

function ensureColumn(db, table, column, ddl) {
  const cols = db.prepare(`pragma table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) db.exec(`alter table ${table} add column ${ddl}`);
}

function init() {
  const dir = path.join(process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'cafe-pos.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Migrate databases created before order tracking existed.
  ensureColumn(db, 'orders', 'ready_at', 'ready_at text');
  ensureColumn(db, 'orders', 'public_token', 'public_token text');
  ensureColumn(db, 'orders', 'client_id', 'client_id text');
  db.exec(INDEXES);
  seed(db);
  return db;
}

export function getDb() {
  if (!globalThis.__cafePosDb) globalThis.__cafePosDb = init();
  return globalThis.__cafePosDb;
}

// Business dates are always Philippine time, regardless of where the server runs.
export function todayStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(d);
}

// ── Settings ──────────────────────────────────────────────────────────

export function getSettings() {
  const db = getDb();
  const rows = db.prepare('select key, value from settings').all();
  const out = { ...SETTING_DEFAULTS };
  for (const row of rows) {
    try {
      out[row.key] = JSON.parse(row.value);
    } catch {
      /* keep default on bad JSON */
    }
  }
  return out;
}

export function saveSetting(key, value) {
  const db = getDb();
  db.prepare(
    'insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value'
  ).run(key, JSON.stringify(value));
}

export function verifyPin(pin) {
  const settings = getSettings();
  return typeof pin === 'string' && sha256(pin) === settings.admin_pin_hash;
}

export function isDefaultPin() {
  return getSettings().admin_pin_hash === sha256('1234');
}

export function publicSettings(settings) {
  const { admin_pin_hash, ...rest } = settings;
  return { ...rest, admin_pin_set: Boolean(admin_pin_hash) };
}

// ── Menu ──────────────────────────────────────────────────────────────

function mapProduct(row) {
  let options = [];
  try {
    options = JSON.parse(row.options || '[]');
  } catch {
    options = [];
  }
  return { ...row, options, available: Boolean(row.available), archived: Boolean(row.archived) };
}

function mapCategory(row) {
  return { ...row, archived: Boolean(row.archived) };
}

export function listMenu(all) {
  const db = getDb();
  const cats = all
    ? db.prepare('select * from categories order by sort_order, id').all()
    : db.prepare('select * from categories where archived = 0 order by sort_order, id').all();
  const prods = all
    ? db.prepare('select * from products order by name').all()
    : db.prepare('select * from products where archived = 0 order by name').all();
  return { categories: cats.map(mapCategory), products: prods.map(mapProduct) };
}

export function createCategory({ name, sort_order }) {
  const db = getDb();
  const res = db.prepare('insert into categories (name, sort_order) values (?, ?)').run(name, sort_order || 0);
  return mapCategory(db.prepare('select * from categories where id = ?').get(Number(res.lastInsertRowid)));
}

export function updateCategory(id, patch) {
  const db = getDb();
  const fields = [];
  const values = [];
  if (patch.name !== undefined) {
    fields.push('name = ?');
    values.push(patch.name);
  }
  if (patch.sort_order !== undefined) {
    fields.push('sort_order = ?');
    values.push(patch.sort_order);
  }
  if (patch.archived !== undefined) {
    fields.push('archived = ?');
    values.push(patch.archived ? 1 : 0);
  }
  if (!fields.length) throw new ApiError('Nothing to update');
  values.push(id);
  const res = db.prepare(`update categories set ${fields.join(', ')} where id = ?`).run(...values);
  if (!res.changes) throw new ApiError('Category not found', 404);
  return mapCategory(db.prepare('select * from categories where id = ?').get(id));
}

export function createProduct(p) {
  const db = getDb();
  const res = db
    .prepare(
      'insert into products (category_id, name, description, price_cents, options, available) values (?, ?, ?, ?, ?, ?)'
    )
    .run(p.category_id, p.name, p.description || '', p.price_cents, JSON.stringify(p.options || []), p.available === false ? 0 : 1);
  return mapProduct(db.prepare('select * from products where id = ?').get(Number(res.lastInsertRowid)));
}

export function updateProduct(id, patch) {
  const db = getDb();
  const fields = [];
  const values = [];
  const add = (col, val) => {
    fields.push(`${col} = ?`);
    values.push(val);
  };
  if (patch.category_id !== undefined) add('category_id', patch.category_id);
  if (patch.name !== undefined) add('name', patch.name);
  if (patch.description !== undefined) add('description', patch.description);
  if (patch.price_cents !== undefined) add('price_cents', patch.price_cents);
  if (patch.options !== undefined) add('options', JSON.stringify(patch.options));
  if (patch.available !== undefined) add('available', patch.available ? 1 : 0);
  if (patch.archived !== undefined) add('archived', patch.archived ? 1 : 0);
  if (!fields.length) throw new ApiError('Nothing to update');
  values.push(id);
  const res = db.prepare(`update products set ${fields.join(', ')} where id = ?`).run(...values);
  if (!res.changes) throw new ApiError('Product not found', 404);
  return mapProduct(db.prepare('select * from products where id = ?').get(id));
}

// ── Orders ────────────────────────────────────────────────────────────

function mapOrder(row) {
  return {
    ...row,
    cash_tendered_cents: row.cash_tendered_cents === null ? null : Number(row.cash_tendered_cents),
    change_cents: row.change_cents === null ? null : Number(row.change_cents),
  };
}

function orderItems(orderId) {
  const db = getDb();
  return db.prepare('select * from order_items where order_id = ? order by id').all(orderId);
}

export function getOrder(id) {
  const db = getDb();
  const row = db.prepare('select * from orders where id = ?').get(id);
  if (!row) return null;
  return { ...mapOrder(row), items: orderItems(id) };
}

export function listOrders(date) {
  const db = getDb();
  const rows = db
    .prepare('select * from orders where business_date = ? order by order_number desc')
    .all(date);
  return rows.map((row) => ({ ...mapOrder(row), items: orderItems(row.id) }));
}

function computeTotalsFromItems(items, settings) {
  const subtotal = items.reduce((sum, it) => sum + it.unit_price_cents * it.quantity, 0);
  const rate = Number(settings.tax_rate) || 0;
  if (settings.prices_include_tax) {
    const tax = rate > 0 ? Math.round((subtotal * rate) / (100 + rate)) : 0;
    return { subtotal: subtotal - tax, tax, total: subtotal };
  }
  const tax = Math.round((subtotal * rate) / 100);
  return { subtotal, tax, total: subtotal + tax };
}

export function createOrder({
  items,
  method = null,
  cashTendered = null,
  businessDate,
  channel = 'pos',
  customerName = null,
  pickupTime = null,
  note = null,
  status = 'paid',
  clientId = null,
}) {
  const db = getDb();
  const settings = getSettings();
  const totals = computeTotalsFromItems(items, settings);

  let change = null;
  if (status === 'paid') {
    if (!['cash', 'card', 'other'].includes(method)) throw new ApiError('Invalid payment method');
    if (method === 'cash') {
      const tendered = Number(cashTendered);
      if (!Number.isFinite(tendered) || tendered < totals.total) {
        throw new ApiError('Cash tendered is less than the total');
      }
      change = tendered - totals.total;
      cashTendered = tendered;
    } else {
      cashTendered = null;
    }
  } else {
    method = null;
    cashTendered = null;
  }

  const existingForClient = () => {
    if (!clientId) return null;
    const row = db.prepare('select id from orders where channel = ? and client_id = ?').get(channel, clientId);
    return row ? getOrder(row.id) : null;
  };
  // Idempotency: a retried online checkout must not create a second order.
  const existing = existingForClient();
  if (existing) return existing;

  const createdAt = new Date().toISOString();
  const publicToken = status === 'open' ? crypto.randomBytes(16).toString('base64url') : null;

  db.exec('BEGIN IMMEDIATE');
  try {
    const next = Number(
      db.prepare('select coalesce(max(order_number), 0) + 1 as n from orders where business_date = ?').get(businessDate).n
    );
    const res = db
      .prepare(
        `insert into orders (order_number, business_date, created_at, status, channel, customer_name, pickup_time,
          subtotal_cents, tax_cents, total_cents, payment_method, cash_tendered_cents, change_cents, note,
          public_token, client_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        next,
        businessDate,
        createdAt,
        status,
        channel,
        customerName,
        pickupTime,
        totals.subtotal,
        totals.tax,
        totals.total,
        method,
        cashTendered,
        change,
        note,
        publicToken,
        clientId
      );
    const orderId = Number(res.lastInsertRowid);
    const insertItem = db.prepare(
      `insert into order_items (order_id, product_id, product_name, options_label, unit_price_cents, quantity, note, line_total_cents)
       values (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const it of items) {
      insertItem.run(
        orderId,
        it.product_id,
        it.product_name,
        it.options_label,
        it.unit_price_cents,
        it.quantity,
        it.note,
        it.unit_price_cents * it.quantity
      );
    }
    db.exec('COMMIT');
    return getOrder(orderId);
  } catch (err) {
    db.exec('ROLLBACK');
    const raced = existingForClient();
    if (raced) return raced;
    throw err;
  }
}

export function markOrderReady(id) {
  const db = getDb();
  const res = db
    .prepare("update orders set ready_at = ? where id = ? and status = 'open' and ready_at is null")
    .run(new Date().toISOString(), id);
  if (!res.changes) {
    const row = db.prepare('select status, ready_at from orders where id = ?').get(id);
    if (!row) throw new ApiError('Order not found', 404);
    if (row.ready_at) throw new ApiError('Order is already marked ready');
    throw new ApiError('Only open orders can be marked ready');
  }
  return getOrder(id);
}

export function getPublicOrder(token) {
  if (!token || typeof token !== 'string' || token.length > 64) return null;
  const db = getDb();
  const row = db.prepare('select * from orders where public_token = ?').get(token);
  if (!row) return null;
  return {
    order_number: row.order_number,
    status: row.status,
    created_at: row.created_at,
    ready_at: row.ready_at,
    pickup_time: row.pickup_time,
    customer_name: row.customer_name,
    subtotal_cents: row.subtotal_cents,
    tax_cents: row.tax_cents,
    total_cents: row.total_cents,
    payment_method: row.payment_method,
    items: orderItems(row.id).map((it) => ({
      product_name: it.product_name,
      options_label: it.options_label,
      quantity: it.quantity,
      line_total_cents: it.line_total_cents,
    })),
  };
}

export function payOrder(id, { method, cashTendered }) {
  const db = getDb();
  const row = db.prepare('select * from orders where id = ?').get(id);
  if (!row) throw new ApiError('Order not found', 404);
  if (row.status !== 'open') throw new ApiError('Order is not open');
  if (!['cash', 'card', 'other'].includes(method)) throw new ApiError('Invalid payment method');

  let change = null;
  let tendered = null;
  if (method === 'cash') {
    tendered = Number(cashTendered);
    if (!Number.isFinite(tendered) || tendered < row.total_cents) {
      throw new ApiError('Cash tendered is less than the total');
    }
    change = tendered - row.total_cents;
  }

  db.prepare(
    `update orders set status = 'paid', payment_method = ?, cash_tendered_cents = ?, change_cents = ? where id = ?`
  ).run(method, tendered, change, id);

  return getOrder(id);
}

export function voidOrder(id) {
  const db = getDb();
  const res = db
    .prepare("update orders set status = 'voided' where id = ? and status != 'voided'")
    .run(id);
  if (!res.changes) throw new ApiError('Order not found or already voided', 404);
}

export function getSummary(date) {
  const db = getDb();
  const rows = db
    .prepare("select id, total_cents, payment_method from orders where business_date = ? and status = 'paid'")
    .all(date);
  const openCount = Number(
    db.prepare("select count(*) as n from orders where business_date = ? and status = 'open'").get(date).n
  );

  const revenue = rows.reduce((sum, o) => sum + Number(o.total_cents), 0);
  const byMethod = {
    cash: { count: 0, revenue_cents: 0 },
    card: { count: 0, revenue_cents: 0 },
    other: { count: 0, revenue_cents: 0 },
  };
  for (const o of rows) {
    if (byMethod[o.payment_method]) {
      byMethod[o.payment_method].count += 1;
      byMethod[o.payment_method].revenue_cents += Number(o.total_cents);
    }
  }

  let topItems = [];
  if (rows.length) {
    const placeholders = rows.map(() => '?').join(',');
    const items = db
      .prepare(
        `select product_name, quantity, line_total_cents from order_items where order_id in (${placeholders})`
      )
      .all(...rows.map((o) => o.id));
    const grouped = {};
    for (const it of items) {
      const g = (grouped[it.product_name] = grouped[it.product_name] || {
        name: it.product_name,
        quantity: 0,
        revenue_cents: 0,
      });
      g.quantity += Number(it.quantity);
      g.revenue_cents += Number(it.line_total_cents);
    }
    topItems = Object.values(grouped)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);
  }

  return {
    date,
    revenue_cents: revenue,
    order_count: rows.length,
    avg_order_cents: rows.length ? Math.round(revenue / rows.length) : 0,
    open_count: openCount,
    by_method: byMethod,
    top_items: topItems,
  };
}
