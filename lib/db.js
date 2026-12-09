import crypto from 'node:crypto';
import pg from 'pg';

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
  id serial primary key,
  name text not null unique,
  sort_order integer not null default 0,
  archived integer not null default 0
);

create table if not exists products (
  id serial primary key,
  category_id integer not null references categories(id),
  name text not null,
  description text default '',
  price_cents integer not null check (price_cents >= 0),
  options text not null default '[]',
  available integer not null default 1,
  archived integer not null default 0
);

create table if not exists orders (
  id serial primary key,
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
  id serial primary key,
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
  ['Coffee', 'Espresso', 'Double shot with a rich crema.', 9000, 'NONE'],
  ['Coffee', 'Americano', 'Espresso lengthened with hot water.', 11000, 'SIZE'],
  ['Coffee', 'Latte', 'Silky steamed milk over a double shot.', 15000, 'SIZE_MILK'],
  ['Coffee', 'Cappuccino', 'Equal parts espresso, milk, and foam.', 15000, 'SIZE_MILK'],
  ['Coffee', 'Flat White', 'Ristretto base with velvety microfoam.', 16000, 'SIZE_MILK'],
  ['Coffee', 'Mocha', 'Espresso, dark chocolate, steamed milk.', 17000, 'SIZE_MILK'],
  ['Coffee', 'Cold Brew', 'Steeped 18 hours, served over ice.', 16000, 'SIZE_BIG'],
  ['Tea', 'Hot Tea', 'Loose-leaf selection, brewed to order.', 8000, 'SIZE'],
  ['Tea', 'Chai Latte', 'Spiced black tea with steamed milk.', 15000, 'SIZE_MILK'],
  ['Tea', 'Matcha Latte', 'Ceremonial matcha whisked with milk.', 17000, 'SIZE_MILK'],
  ['Food', 'Croissant', 'Butter-laminated, baked at dawn.', 11000, 'NONE'],
  ['Food', 'Almond Croissant', 'Filled with almond cream, toasted.', 13000, 'NONE'],
  ['Food', 'Banana Bread', 'Toasted, with cultured butter.', 12000, 'NONE'],
  ['Food', 'Bagel with Cream Cheese', 'Everything bagel, whipped cream cheese.', 15000, 'NONE'],
  ['Food', 'Avocado Toast', 'Sourdough, smashed avocado, chili flakes.', 28000, 'NONE'],
  ['Food', 'Breakfast Burrito', 'Eggs, cheddar, potato, salsa.', 32000, 'NONE'],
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

function connectionString() {
  const url = process.env.DATABASE_URL;
  if (url) return url;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL is not set');
  }
  return 'postgresql://localhost/cafe_pos_dev';
}

function getPool() {
  if (!globalThis.__cafePosPool) {
    const { Pool } = pg;
    const url = connectionString();
    // Hosted Postgres presents a self-signed certificate; local dev needs no TLS.
    const local = /localhost|127\.0\.0\.1/.test(url);
    const pool = new Pool({
      connectionString: url,
      max: 5,
      ssl: local ? false : { rejectUnauthorized: false },
    });
    pool.on('error', (err) => {
      console.error('Postgres pool error:', err.message);
    });
    globalThis.__cafePosPool = pool;
  }
  return globalThis.__cafePosPool;
}

async function seed(db) {
  const settingsCount = await db.query('select count(*)::int as n from settings');
  if (settingsCount.rows[0].n === 0) {
    const entries = Object.entries(SETTING_DEFAULTS);
    const values = entries.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ');
    await db.query(
      `insert into settings (key, value) values ${values} on conflict (key) do nothing`,
      entries.flatMap(([key, value]) => [key, JSON.stringify(value)])
    );
  }

  await db.query(
    "insert into categories (name, sort_order) values ('Coffee', 1), ('Tea', 2), ('Food', 3) on conflict (name) do nothing"
  );

  const productCount = await db.query('select count(*)::int as n from products');
  if (productCount.rows[0].n === 0) {
    const cats = await db.query('select id, name from categories');
    const catId = Object.fromEntries(cats.rows.map((row) => [row.name, row.id]));
    for (const [cat, name, description, price, opts] of SEED) {
      await db.query(
        'insert into products (category_id, name, description, price_cents, options) values ($1, $2, $3, $4, $5)',
        [catId[cat], name, description, price, JSON.stringify(OPTION_SETS[opts] || [])]
      );
    }
  }
}

async function initDb() {
  if (!globalThis.__cafePosInit) {
    globalThis.__cafePosInit = (async () => {
      const client = await getPool().connect();
      try {
        await client.query('begin');
        // Serialize schema + seed across concurrent cold starts.
        await client.query("select pg_advisory_xact_lock(hashtext('cafe_pos_init'))");
        await client.query(SCHEMA);
        await client.query(INDEXES);
        await seed(client);
        await client.query('commit');
      } catch (err) {
        await client.query('rollback').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    })().catch((err) => {
      globalThis.__cafePosInit = null;
      throw err;
    });
  }
  return globalThis.__cafePosInit;
}

async function query(text, params = []) {
  await initDb();
  return getPool().query(text, params);
}

// Business dates are always Philippine time, regardless of where the server runs.
export function todayStr(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(d);
}

// ── Settings ──────────────────────────────────────────────────────────

export async function getSettings() {
  const { rows } = await query('select key, value from settings');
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

export async function saveSetting(key, value) {
  await query(
    'insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value',
    [key, JSON.stringify(value)]
  );
}

export async function verifyPin(pin) {
  const settings = await getSettings();
  return typeof pin === 'string' && sha256(pin) === settings.admin_pin_hash;
}

export async function isDefaultPin() {
  const settings = await getSettings();
  return settings.admin_pin_hash === sha256('1234');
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

export async function listMenu(all) {
  const [cats, prods] = await Promise.all([
    query(
      all
        ? 'select * from categories order by sort_order, id'
        : 'select * from categories where archived = 0 order by sort_order, id'
    ),
    query(all ? 'select * from products order by name' : 'select * from products where archived = 0 order by name'),
  ]);
  return { categories: cats.rows.map(mapCategory), products: prods.rows.map(mapProduct) };
}

export async function categoryExists(id) {
  const { rowCount } = await query('select 1 from categories where id = $1', [id]);
  return rowCount > 0;
}

export async function createCategory({ name, sort_order }) {
  const { rows } = await query('insert into categories (name, sort_order) values ($1, $2) returning *', [
    name,
    sort_order || 0,
  ]);
  return mapCategory(rows[0]);
}

export async function updateCategory(id, patch) {
  const fields = [];
  const values = [];
  const add = (col, val) => {
    values.push(val);
    fields.push(`${col} = $${values.length}`);
  };
  if (patch.name !== undefined) add('name', patch.name);
  if (patch.sort_order !== undefined) add('sort_order', patch.sort_order);
  if (patch.archived !== undefined) add('archived', patch.archived ? 1 : 0);
  if (!fields.length) throw new ApiError('Nothing to update');
  values.push(id);
  const { rows, rowCount } = await query(
    `update categories set ${fields.join(', ')} where id = $${values.length} returning *`,
    values
  );
  if (!rowCount) throw new ApiError('Category not found', 404);
  return mapCategory(rows[0]);
}

export async function createProduct(p) {
  const { rows } = await query(
    `insert into products (category_id, name, description, price_cents, options, available)
     values ($1, $2, $3, $4, $5, $6) returning *`,
    [
      p.category_id,
      p.name,
      p.description || '',
      p.price_cents,
      JSON.stringify(p.options || []),
      p.available === false ? 0 : 1,
    ]
  );
  return mapProduct(rows[0]);
}

export async function updateProduct(id, patch) {
  const fields = [];
  const values = [];
  const add = (col, val) => {
    values.push(val);
    fields.push(`${col} = $${values.length}`);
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
  const { rows, rowCount } = await query(
    `update products set ${fields.join(', ')} where id = $${values.length} returning *`,
    values
  );
  if (!rowCount) throw new ApiError('Product not found', 404);
  return mapProduct(rows[0]);
}

// ── Orders ────────────────────────────────────────────────────────────

function mapOrder(row) {
  return {
    ...row,
    cash_tendered_cents: row.cash_tendered_cents === null ? null : Number(row.cash_tendered_cents),
    change_cents: row.change_cents === null ? null : Number(row.change_cents),
  };
}

async function orderItems(orderId) {
  const { rows } = await query('select * from order_items where order_id = $1 order by id', [orderId]);
  return rows;
}

async function itemsByOrder(orderIds) {
  const grouped = new Map();
  if (!orderIds.length) return grouped;
  const { rows } = await query('select * from order_items where order_id = any($1::int[]) order by id', [orderIds]);
  for (const it of rows) {
    const list = grouped.get(it.order_id) || [];
    list.push(it);
    grouped.set(it.order_id, list);
  }
  return grouped;
}

export async function getOrder(id) {
  const { rows } = await query('select * from orders where id = $1', [id]);
  if (!rows.length) return null;
  return { ...mapOrder(rows[0]), items: await orderItems(id) };
}

export async function listOrders(date) {
  const { rows } = await query('select * from orders where business_date = $1 order by order_number desc', [date]);
  const grouped = await itemsByOrder(rows.map((row) => row.id));
  return rows.map((row) => ({ ...mapOrder(row), items: grouped.get(row.id) || [] }));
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

export async function createOrder({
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
  const settings = await getSettings();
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

  const existingForClient = async () => {
    if (!clientId) return null;
    const { rows } = await query('select id from orders where channel = $1 and client_id = $2', [channel, clientId]);
    return rows.length ? getOrder(rows[0].id) : null;
  };
  // Idempotency: a retried online checkout must not create a second order.
  const existing = await existingForClient();
  if (existing) return existing;

  const createdAt = new Date().toISOString();
  const publicToken = status === 'open' ? crypto.randomBytes(16).toString('base64url') : null;

  await initDb();
  const client = await getPool().connect();
  try {
    await client.query('begin');
    // One lock per business date so concurrent orders can't grab the same number.
    await client.query('select pg_advisory_xact_lock(hashtext($1))', [businessDate]);
    const nextRes = await client.query(
      'select coalesce(max(order_number), 0) + 1 as n from orders where business_date = $1',
      [businessDate]
    );
    const next = Number(nextRes.rows[0].n);
    const inserted = await client.query(
      `insert into orders (order_number, business_date, created_at, status, channel, customer_name, pickup_time,
        subtotal_cents, tax_cents, total_cents, payment_method, cash_tendered_cents, change_cents, note,
        public_token, client_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       returning id`,
      [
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
        clientId,
      ]
    );
    const orderId = inserted.rows[0].id;
    for (const it of items) {
      await client.query(
        `insert into order_items (order_id, product_id, product_name, options_label, unit_price_cents, quantity, note, line_total_cents)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          orderId,
          it.product_id,
          it.product_name,
          it.options_label,
          it.unit_price_cents,
          it.quantity,
          it.note,
          it.unit_price_cents * it.quantity,
        ]
      );
    }
    await client.query('commit');
    return getOrder(orderId);
  } catch (err) {
    await client.query('rollback').catch(() => {});
    const raced = await existingForClient();
    if (raced) return raced;
    throw err;
  } finally {
    client.release();
  }
}

export async function markOrderReady(id) {
  const { rowCount } = await query(
    "update orders set ready_at = $1 where id = $2 and status = 'open' and ready_at is null",
    [new Date().toISOString(), id]
  );
  if (!rowCount) {
    const { rows } = await query('select status, ready_at from orders where id = $1', [id]);
    if (!rows.length) throw new ApiError('Order not found', 404);
    if (rows[0].ready_at) throw new ApiError('Order is already marked ready');
    throw new ApiError('Only open orders can be marked ready');
  }
  return getOrder(id);
}

export async function getPublicOrder(token) {
  if (!token || typeof token !== 'string' || token.length > 64) return null;
  const { rows } = await query('select * from orders where public_token = $1', [token]);
  if (!rows.length) return null;
  const row = rows[0];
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
    items: (await orderItems(row.id)).map((it) => ({
      product_name: it.product_name,
      options_label: it.options_label,
      quantity: it.quantity,
      line_total_cents: it.line_total_cents,
    })),
  };
}

export async function payOrder(id, { method, cashTendered }) {
  const { rows } = await query('select * from orders where id = $1', [id]);
  if (!rows.length) throw new ApiError('Order not found', 404);
  const row = rows[0];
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

  await query(
    `update orders set status = 'paid', payment_method = $1, cash_tendered_cents = $2, change_cents = $3 where id = $4`,
    [method, tendered, change, id]
  );

  return getOrder(id);
}

export async function voidOrder(id) {
  const { rowCount } = await query("update orders set status = 'voided' where id = $1 and status != 'voided'", [id]);
  if (!rowCount) throw new ApiError('Order not found or already voided', 404);
}

export async function getSummary(date) {
  const { rows } = await query(
    "select id, total_cents, payment_method from orders where business_date = $1 and status = 'paid'",
    [date]
  );
  const openRes = await query(
    "select count(*)::int as n from orders where business_date = $1 and status = 'open'",
    [date]
  );
  const openCount = openRes.rows[0].n;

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
    const { rows: items } = await query(
      'select product_name, quantity, line_total_cents from order_items where order_id = any($1::int[])',
      [rows.map((o) => o.id)]
    );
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
