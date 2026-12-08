'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import OptionsModal from './OptionsModal';
import {
  FALLBACK_SETTINGS,
  computeTotals,
  getJson,
  money,
  orderNo,
  postJson,
} from '../lib/client';

const PICKUP_OPTIONS = ['ASAP (~10 min)', '15 minutes', '20 minutes', '30 minutes'];

const CRAFT_ROWS = [
  {
    title: 'Roasted weekly',
    text: 'Single-origin beans, rested seven days, ground to order for every cup.',
  },
  {
    title: 'Baked at dawn',
    text: 'Croissants and cookies come out of the oven before the doors open.',
  },
  {
    title: 'Ten-minute pickup',
    text: 'Order ahead and we start the moment it lands. Pay at the counter.',
  },
];

const PHOTO_RULES = [
  [/mocha/, 'mocha'],
  [/cold brew/, 'coldbrew'],
  [/matcha/, 'matcha'],
  [/chai/, 'chai'],
  [/tea/, 'tea'],
  [/flat white|latte/, 'latte'],
  [/cappuccino/, 'cappuccino'],
  [/americano/, 'americano'],
  [/espresso/, 'espresso'],
  [/croissant/, 'croissant'],
  [/banana/, 'bananabread'],
  [/bagel/, 'bagel'],
  [/avocado/, 'avocadotoast'],
  [/burrito/, 'burrito'],
];

function photoFor(product) {
  const name = product.name.toLowerCase();
  const match = PHOTO_RULES.find(([pattern]) => pattern.test(name));
  return `/menu/menu-${match ? match[1] : 'latte'}.jpg`;
}

function selectedChoices(product, selections) {
  return (product.options || []).map((g, i) => g.choices[selections[i] ?? 0]).filter(Boolean);
}

function brandParts(name) {
  const trimmed = (name || '').trim();
  const match = /^(.+?)\s+(caf[eé])$/i.exec(trimmed);
  if (!match) return { lead: trimmed, tail: '' };
  return { lead: match[1], tail: trimmed.slice(match[1].length) };
}

function lineKey(product, selections) {
  return `${product.id}|${(selections || []).join(',')}`;
}

export default function Storefront() {
  const [boot, setBoot] = useState('loading');
  const [bootError, setBootError] = useState('');
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [activeCat, setActiveCat] = useState(null);
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [optionsTarget, setOptionsTarget] = useState(null);
  const [name, setName] = useState('');
  const [pickup, setPickup] = useState(PICKUP_OPTIONS[0]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [placed, setPlaced] = useState(null);
  const checkoutId = useRef(crypto.randomUUID());

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cafe-store-cart:v3');
      if (saved) setCart(JSON.parse(saved));
    } catch {
      /* ignore corrupt cart */
    }
    load();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('cafe-store-cart:v3', JSON.stringify(cart));
    } catch {
      /* ignore */
    }
  }, [cart]);

  async function load() {
    try {
      const [menuData, settingsData] = await Promise.all([getJson('/api/menu'), getJson('/api/settings')]);
      setCategories(menuData.categories);
      setProducts(menuData.products);
      setActiveCat((prev) => prev ?? menuData.categories[0]?.id ?? null);
      setSettings({ ...FALLBACK_SETTINGS, ...settingsData.settings });
      setBoot('ready');
    } catch (err) {
      setBootError(err.message);
      setBoot('error');
    }
  }

  const visible = useMemo(
    () => products.filter((p) => p.category_id === activeCat),
    [products, activeCat]
  );

  const catIndex = (id) => categories.findIndex((c) => c.id === id);
  const count = cart.reduce((a, l) => a + l.quantity, 0);
  const totals = computeTotals(cart, settings);
  const storeOpen = settings.store_open !== false;

  function add(product, selections, qty) {
    const chosen = selectedChoices(product, selections);
    const delta = chosen.reduce((a, c) => a + (c.price_delta_cents || 0), 0);
    const label = chosen.map((c) => c.label).join(' · ');
    const key = lineKey(product, selections);
    const quantity = Math.max(1, qty || 1);
    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + quantity } : l));
      }
      return [
        ...prev,
        {
          key,
          product_id: product.id,
          product_name: product.name,
          options_label: label || null,
          selections: selections || [],
          unit_price_cents: product.price_cents + delta,
          quantity,
        },
      ];
    });
  }

  function changeQty(key, delta) {
    setCart((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  async function placeOrder() {
    if (submitting) return;
    if (!storeOpen) {
      setCheckoutError('Online ordering is paused right now — please order at the counter.');
      return;
    }
    if (!name.trim()) {
      setCheckoutError('Please add a name for pickup.');
      return;
    }
    setSubmitting(true);
    setCheckoutError('');
    try {
      const { order, token } = await postJson('/api/store/orders', {
        items: cart.map((l) => ({
          product_id: l.product_id,
          selections: l.selections,
          quantity: l.quantity,
        })),
        customer_name: name.trim(),
        pickup_time: pickup,
        note: note.trim() || undefined,
        client_id: checkoutId.current,
      });
      setPlaced({ ...order, token });
      setCart([]);
      setName('');
      setNote('');
      setCartOpen(false);
      checkoutId.current = crypto.randomUUID();
    } catch (err) {
      setCheckoutError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (boot === 'loading') {
    return (
      <div className="splash">
        <div className="splash-mark">
          <img className="splash-logo" src="/brand/bosslabs-cafe-mark.svg" alt="" width="60" height="60" />
          <span>{settings.cafe_name}</span>
        </div>
      </div>
    );
  }

  if (boot === 'error') {
    return (
      <div className="setup-wrap">
        <div className="setup-card">
          <h1>We could not load the menu</h1>
          <p className="error-text">{bootError}</p>
          <button className="btn btn-primary" onClick={load}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const brand = brandParts(settings.cafe_name);

  return (
    <div className="sf">
      <div className={`sf-announce ${storeOpen ? '' : 'sf-announce-closed'}`}>
        {storeOpen ? (
          <span>
            <strong>Pickup orders</strong> ready in about 10 minutes
            <span className="sf-announce-extra"> · Order ahead, pay at the counter</span>
          </span>
        ) : (
          <span>
            <strong>Online ordering is paused</strong> — you can still browse the menu and visit us
            at the counter
          </span>
        )}
      </div>

      <header className="sf-header">
        <a className="sf-brand" href="/" aria-label={`${settings.cafe_name} home`}>
          <img className="sf-brand-mark" src="/brand/bosslabs-cafe-mark.svg" alt="" width="38" height="38" />
          <span className="sf-brand-text">
            <span className="sf-brand-name">
              {brand.lead}
              {brand.tail && <span className="sf-brand-cafe">{brand.tail}</span>}
            </span>
            <span className="sf-brand-sub">Coffee &amp; bakery</span>
          </span>
        </a>
        <nav className="sf-nav" aria-label="Main">
          <a href="#menu">Menu</a>
          <a href="#craft">Our craft</a>
          <a href="#visit">Visit</a>
          <a className="sf-pos" href="/pos">
            Staff POS
          </a>
          <button
            className="sf-cartbtn"
            onClick={() => setCartOpen(true)}
            aria-label={`Open bag, ${count} items`}
          >
            Bag
            {count > 0 && <span className="sf-cartcount">{count}</span>}
          </button>
        </nav>
      </header>

      <section className="sf-hero">
        <div className="sf-wrap sf-hero-grid">
          <div className="sf-hero-copy">
            <h1 className="sf-h1">Your daily ritual, ready when you are</h1>
            <p className="sf-lede">
              Small-batch coffee, pastries straight from the oven, and pickup orders ready in
              minutes. Order ahead, skip the queue, pay at the counter.
            </p>
            <div className="sf-hero-ctas">
              <a className="sf-btn sf-btn-primary" href="#menu">
                Order for pickup
              </a>
              <a className="sf-link" href="#visit">
                Find the cafe
              </a>
            </div>
            <ul className="sf-trust">
              <li>Roasted weekly</li>
              <li>Oat &amp; almond milk</li>
              <li>Pay at pickup</li>
            </ul>
          </div>

          <div className="sf-hero-media">
            <div className="sf-arch-frame" aria-hidden="true" />
            <div className="sf-arch">
              <img src="/hero.png" alt="Barista pouring latte art at the espresso bar" />
            </div>
            <span className="sf-chip sf-chip-top">
              <span className="sf-live" aria-hidden="true" />
              {storeOpen ? 'Open today · until 17:00' : 'Closed for online orders'}
            </span>
            <div className="sf-hero-note">
              <span className="sf-note-eyebrow">Today's pour</span>
              <span className="sf-note-name">Ethiopia Guji · washed</span>
            </div>
          </div>
        </div>
      </section>

      <section className="sf-bench" aria-label="The cafe at a glance">
        <div className="sf-wrap sf-bench-grid">
          {[
            ['07:00', 'Doors open, first pour of the day'],
            ['18h', 'Cold brew steeped low and slow'],
            ['10 min', 'Typical pickup after you order'],
          ].map(([num, label]) => (
            <div className="sf-bench-cell" key={num}>
              <span className="sf-bench-num">{num}</span>
              <span className="sf-bench-label">{label}</span>
            </div>
          ))}
        </div>
      </section>

      <section id="menu" className="sf-section">
        <div className="sf-wrap">
          <div className="sf-section-head">
            <div>
              <h2 className="sf-h2">Made for your morning</h2>
            </div>
            <p className="sf-section-note">Pickup only · pay at the counter</p>
          </div>

          <div className="sf-tabs" role="tablist" aria-label="Menu categories">
            {categories.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={c.id === activeCat}
                className={`sf-tab ${c.id === activeCat ? 'active' : ''}`}
                onClick={() => setActiveCat(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>

          <div className="sf-grid">
            {visible.map((p) => (
              <article key={p.id} className="sf-card">
                <div className={`sf-card-media sf-hue-${Math.max(0, catIndex(p.category_id)) % 4}`}>
                  <img
                    src={photoFor(p)}
                    alt=""
                    width="800"
                    height="800"
                    loading="lazy"
                    decoding="async"
                  />
                  {!p.available && <span className="sf-soldout-tag">Sold out</span>}
                </div>
                <div className="sf-card-body">
                  <h3 className="sf-card-name">{p.name}</h3>
                  <p className="sf-card-desc">{p.description}</p>
                  <div className="sf-card-foot">
                    <span className="sf-price tnum">{money(p.price_cents, settings)}</span>
                    <button
                      className="sf-add"
                      disabled={!p.available}
                      aria-label={`Add ${p.name} to bag`}
                      onClick={() => {
                        if (p.options && p.options.length) setOptionsTarget(p);
                        else add(p, [], 1);
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="craft" className="sf-craft sf-section">
        <div className="sf-wrap sf-craft-grid">
          <div className="sf-craft-media">
            <img src="/craft.png" alt="A latte and butter croissant on a linen napkin" />
            <span className="sf-craft-caption">Baked at dawn, every day</span>
          </div>
          <div className="sf-craft-copy">
            <h2 className="sf-h2">Small batch, unhurried</h2>
            <p className="sf-body-copy">
              We keep the menu short on purpose. Beans roasted in small batches every week, milk
              steamed to order, pastries out of the oven before the doors open. Nothing sits under
              a lamp.
            </p>
            <ul className="sf-rows">
              {CRAFT_ROWS.map((row) => (
                <li key={row.title}>
                  <span className="sf-row-title">{row.title}</span>
                  <span className="sf-row-text">{row.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="visit" className="sf-visit sf-section">
        <div className="sf-wrap">
          <div className="sf-section-head">
            <div>
              <h2 className="sf-h2">Come say good morning</h2>
            </div>
            <p className="sf-section-note">Last orders 15 minutes before close</p>
          </div>

          <div className="sf-visit-grid">
            <div className="sf-visit-card">
              <span className="sf-eyebrow">Hours</span>
              <h3>Open daily</h3>
              <div className="sf-hours">
                <div className="sf-hours-row">
                  <span>Monday – Friday</span>
                  <span>7:00 – 17:00</span>
                </div>
                <div className="sf-hours-row">
                  <span>Saturday – Sunday</span>
                  <span>8:00 – 16:00</span>
                </div>
              </div>
              <p className="sf-hours-note">
                Mornings are busiest 7:30–9:00. Order ahead if you are in a rush.
              </p>
            </div>

            <div className="sf-visit-card">
              <span className="sf-eyebrow">Find us</span>
              <h3>Your neighbourhood coffee bar</h3>
              <p className="sf-address">
                123 Example Street
                <br />
                Your City
              </p>
              <span className="sf-visit-tag">Pickup at the counter</span>
              <p className="sf-hours-note">
                Give us your name or order number — no app, no queue ticket needed.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="sf-footer">
        <div className="sf-wrap">
          <div className="sf-footer-grid">
            <div>
              <span className="sf-footer-name">{settings.cafe_name}</span>
              <p className="sf-footer-tag">
                Small-batch coffee and baked goods for the neighbourhood, made fresh every morning.
              </p>
            </div>
            <div className="sf-footer-col">
              <div className="sf-footer-label">Menu</div>
              <a href="#menu">Coffee &amp; tea</a>
              <a href="#menu">Pastries</a>
              <a href="#craft">Our craft</a>
            </div>
            <div className="sf-footer-col">
              <div className="sf-footer-label">Visit</div>
              <span>123 Example Street</span>
              <span>Mon–Fri 7:00–17:00</span>
              <span>Sat–Sun 8:00–16:00</span>
            </div>
            <div className="sf-footer-col">
              <div className="sf-footer-label">For staff</div>
              <a href="/pos">Staff POS</a>
              <span>Pickup only</span>
              <span>Pay at the counter</span>
            </div>
          </div>
          <div className="sf-footer-bottom">
            <span>© 2026 {settings.cafe_name}</span>
            <span>Brewed &amp; baked daily.</span>
          </div>
        </div>
      </footer>

      {optionsTarget && (
        <OptionsModal
          product={optionsTarget}
          settings={settings}
          onClose={() => setOptionsTarget(null)}
          onAdd={(choices, qty) => {
            add(optionsTarget, choices, qty);
            setOptionsTarget(null);
          }}
        />
      )}

      <div className={`sf-cart-overlay ${cartOpen ? 'open' : ''}`} aria-hidden={!cartOpen}>
        <button className="sf-backdrop" aria-label="Close bag" onClick={() => setCartOpen(false)} />
        <aside className="sf-drawer" aria-label="Your bag">
          <div className="sf-drawer-head">
            <div>
              <h2 className="sf-drawer-title">Pickup bag</h2>
            </div>
            <button className="sf-close" onClick={() => setCartOpen(false)} aria-label="Close bag">
              ✕
            </button>
          </div>

          <div className="sf-lines">
            {cart.length === 0 && (
              <div className="sf-empty">
                <div className="sf-empty-title">Nothing in the bag yet</div>
                Pick something from the menu — we will have it ready in about ten minutes.
                <button
                  className="sf-btn sf-btn-primary sf-empty-cta"
                  onClick={() => {
                    setCartOpen(false);
                    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    document.getElementById('menu')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
                  }}
                >
                  Browse the menu
                </button>
              </div>
            )}
            {cart.map((l) => (
              <div key={l.key} className="sf-line">
                <div className="sf-line-top">
                  <span className="sf-line-name">{l.product_name}</span>
                  <span className="sf-line-price tnum">
                    {money(l.unit_price_cents * l.quantity, settings)}
                  </span>
                </div>
                {l.options_label && <div className="sf-line-opts">{l.options_label}</div>}
                <div className="sf-line-actions">
                  <div className="qty">
                    <button className="qty-btn" onClick={() => changeQty(l.key, -1)} aria-label="Decrease">
                      −
                    </button>
                    <span className="qty-val">{l.quantity}</span>
                    <button className="qty-btn" onClick={() => changeQty(l.key, 1)} aria-label="Increase">
                      +
                    </button>
                  </div>
                  <button className="link-btn link-danger" onClick={() => changeQty(l.key, -l.quantity)}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          {cart.length > 0 && (
            <div className="sf-checkout">
              <label className="label">
                Name for pickup
                <input
                  className="input"
                  value={name}
                  placeholder="e.g. Jamie"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="label">
                Pickup time
                <select className="input input-select" value={pickup} onChange={(e) => setPickup(e.target.value)}>
                  {PICKUP_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="label">
                Note for the counter (optional)
                <input
                  className="input"
                  value={note}
                  maxLength={300}
                  placeholder="e.g. no sugar, extra hot"
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>

                <div className="sf-totals">
                  <div className="tot-row">
                    <span>Subtotal</span>
                    <span>{money(totals.subtotal, settings)}</span>
                  </div>
                  {settings.tax_rate > 0 && (
                    <div className="tot-row">
                      <span>Tax{settings.prices_include_tax ? ' (included)' : ''}</span>
                      <span>{money(totals.tax, settings)}</span>
                    </div>
                  )}
                  <div className="tot-row tot-total">
                    <span>Total</span>
                    <span>{money(totals.total, settings)}</span>
                  </div>
                </div>

              {checkoutError && <p className="error-text">{checkoutError}</p>}

              <button
                className="sf-btn sf-btn-primary sf-place"
                onClick={placeOrder}
                disabled={submitting || !storeOpen}
              >
                {!storeOpen
                  ? 'Online ordering is paused'
                  : submitting
                    ? 'Placing order…'
                    : `Place pickup order · ${money(totals.total, settings)}`}
              </button>
              <p className="sf-paynote">
                {storeOpen
                  ? 'No online payment — pay at the counter when you pick up.'
                  : 'Come by the counter to order — we are open for walk-ins.'}
              </p>
            </div>
          )}
        </aside>
      </div>

      {placed && (
        <Modal title="Order received" onClose={() => setPlaced(null)}>
          <div className="sf-confirm">
            <div className="sf-confirm-check" aria-hidden="true">
              ✓
            </div>
            <div className="sf-confirm-no">{orderNo(placed.order_number)}</div>
            <p>
              Thanks {placed.customer_name} — your order is in the queue. Pickup:{' '}
              <strong>{placed.pickup_time}</strong>.
            </p>
            <p className="sf-paynote">
              Total {money(placed.total_cents, settings)} — pay at the counter when you collect.
            </p>
            {placed.token && (
              <>
                <a className="sf-btn sf-btn-primary" href={`/order/${placed.token}`}>
                  Track your order
                </a>
                <p className="sf-trackhint">
                  Keep this link — the page updates as soon as your order is ready.
                </p>
              </>
            )}
            <button className="sf-backlink" onClick={() => setPlaced(null)}>
              Back to the menu
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
