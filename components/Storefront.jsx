'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import OptionsModal from './OptionsModal';
import Icon from './Icon';
import ProductPhoto from './ProductPhoto';
import { FALLBACK_SETTINGS, computeTotals, getJson, money, orderNo, postJson } from '../lib/client';

const PICKUP_OPTIONS = [
  ['ASAP (~10 min)', 'ASAP', '~10 min'],
  ['15 minutes', '15 min', ''],
  ['20 minutes', '20 min', ''],
  ['30 minutes', '30 min', ''],
];

// Posted hours (Asia/Manila). Keep in sync with the Visit section.
const HOURS = {
  weekday: { open: 7 * 60, close: 17 * 60, label: 'Monday – Friday', text: '7:00 AM – 5:00 PM' },
  weekend: { open: 8 * 60, close: 16 * 60, label: 'Saturday – Sunday', text: '8:00 AM – 4:00 PM' },
};

function fmtMinutes(m) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

function manilaNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = get('weekday');
  const minutes = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  return { day, minutes, weekend: day === 'Sat' || day === 'Sun' };
}

function openStatus() {
  const now = manilaNow();
  const today = now.weekend ? HOURS.weekend : HOURS.weekday;
  if (now.minutes < today.open) return { open: false, text: `Opens today at ${fmtMinutes(today.open)}`, weekend: now.weekend };
  if (now.minutes < today.close) return { open: true, text: `Open now · until ${fmtMinutes(today.close)}`, weekend: now.weekend };
  const tomorrowWeekend = now.day === 'Fri' || now.day === 'Sat';
  const next = tomorrowWeekend ? HOURS.weekend : HOURS.weekday;
  return { open: false, text: `Closed now · opens ${fmtMinutes(next.open)} tomorrow`, weekend: now.weekend };
}

function selectedChoices(product, selections) {
  return (product.options || []).map((g, i) => g.choices[selections[i] ?? 0]).filter(Boolean);
}

function lineKey(product, selections) {
  return `${product.id}|${(selections || []).join(',')}`;
}

function scrollToId(id) {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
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
  const [pickup, setPickup] = useState(PICKUP_OPTIONS[0][0]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [nameError, setNameError] = useState('');
  const [placed, setPlaced] = useState(null);
  const [added, setAdded] = useState(null);
  const [hours, setHours] = useState(null);
  const checkoutId = useRef(null);
  const nameRef = useRef(null);

  useEffect(() => {
    checkoutId.current = crypto.randomUUID();
    try {
      const saved = localStorage.getItem('cafe-store-cart:v3');
      if (saved) setCart(JSON.parse(saved));
      const savedName = localStorage.getItem('cafe-store-name:v1');
      if (savedName) setName(savedName);
    } catch {
      /* ignore corrupt cart */
    }
    setHours(openStatus());
    const id = setInterval(() => setHours(openStatus()), 60000);
    load();
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('cafe-store-cart:v3', JSON.stringify(cart));
    } catch {
      /* ignore */
    }
  }, [cart]);

  useEffect(() => {
    if (!added) return undefined;
    const t = setTimeout(() => setAdded(null), 2600);
    return () => clearTimeout(t);
  }, [added]);

  async function load() {
    setBoot('loading');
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

  const visible = useMemo(() => products.filter((p) => p.category_id === activeCat), [products, activeCat]);
  const inBag = useMemo(() => {
    const m = new Map();
    cart.forEach((l) => m.set(l.product_id, (m.get(l.product_id) || 0) + l.quantity));
    return m;
  }, [cart]);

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
        return prev.map((l) => (l.key === key ? { ...l, quantity: Math.min(99, l.quantity + quantity) } : l));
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
    setAdded({ name: product.name, qty: quantity, id: Date.now() });
  }

  function changeQty(key, delta) {
    setCart((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: Math.min(99, l.quantity + delta) } : l))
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
      setNameError('Add the name we should call out at pickup.');
      nameRef.current?.focus();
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
      try {
        localStorage.setItem('cafe-store-name:v1', name.trim());
      } catch {
        /* ignore */
      }
      setPlaced({ ...order, token });
      setCart([]);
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
      <div className="sf sf-splash" aria-busy="true">
        <img src="/brand/bosslabs-cafe-mark.svg" alt="" width="64" height="64" />
        <span className="sr-only">Loading the menu</span>
      </div>
    );
  }

  if (boot === 'error') {
    return (
      <div className="sf sf-splash">
        <div className="sf-state">
          <img src="/brand/bosslabs-cafe-mark.svg" alt="" width="56" height="56" />
          <h1>We couldn’t load the menu</h1>
          <p>{bootError || 'Check your connection and try again.'}</p>
          <button className="sf-btn sf-btn-primary" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const ordering = storeOpen;

  return (
    <div className="sf">
      <a className="sf-skip" href="#menu">
        Skip to menu
      </a>

      <div className={`sf-announce ${ordering ? '' : 'is-paused'}`}>
        <span className="sf-wrap sf-announce-in">
          {ordering ? (
            <>
              <span className={`sf-dot ${hours?.open ? 'is-open' : ''}`} aria-hidden="true" />
              <span>
                <strong>{hours?.text || 'Order ahead for pickup'}</strong>
                <span className="sf-announce-extra"> · Order ahead, pay at the counter</span>
              </span>
            </>
          ) : (
            <span>
              <strong>Online ordering is paused.</strong> Browse the menu and order at the counter.
            </span>
          )}
        </span>
      </div>

      <header className="sf-header">
        <div className="sf-wrap sf-header-in">
          <a className="sf-brand" href="/" aria-label={`${settings.cafe_name} home`}>
            <img src="/brand/bosslabs-cafe-mark.svg" alt="" width="40" height="40" />
            <span className="sf-brand-name">{settings.cafe_name}</span>
          </a>
          <nav className="sf-nav" aria-label="Main">
            <a href="#menu">Menu</a>
            <a href="#story">Our craft</a>
            <a href="#visit">Visit</a>
          </nav>
          <button className="sf-bagbtn" onClick={() => setCartOpen(true)} aria-label={`Open bag, ${count} items, ${money(totals.total, settings)}`}>
            <Icon name="bag" size={20} />
            <span className="sf-bagbtn-label">Bag</span>
            {count > 0 && (
              <>
                <span className="sf-bagbtn-count tnum">{count}</span>
                <span className="sf-bagbtn-total tnum">{money(totals.total, settings)}</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main>
        <section className="sf-hero" aria-labelledby="hero-h">
          <div className="sf-wrap sf-hero-grid">
            <div className="sf-hero-copy">
              <p className="sf-hero-kicker">Coffee &amp; bakery · pickup in about 10 minutes</p>
              <h1 id="hero-h" className="sf-h1">
                Your daily ritual, ready when you are
              </h1>
              <p className="sf-lede">
                Small-batch coffee and pastries baked at dawn. Order ahead, skip the line, and pay at the counter when
                you pick up.
              </p>
              <div className="sf-hero-ctas">
                <button className="sf-btn sf-btn-primary sf-btn-lg" onClick={() => scrollToId('menu')}>
                  {ordering ? 'Start a pickup order' : 'Browse the menu'}
                </button>
                <button className="sf-btn sf-btn-ghost sf-btn-lg" onClick={() => scrollToId('visit')}>
                  Hours &amp; location
                </button>
              </div>
              <ul className="sf-trust">
                <li>
                  <Icon name="clock" size={18} /> Ready in ~10 min
                </li>
                <li>
                  <Icon name="cash" size={18} /> Pay at pickup
                </li>
                <li>
                  <Icon name="sparkle" size={18} /> Oat, almond &amp; soy milk
                </li>
              </ul>
            </div>

            <div className="sf-hero-media">
              <span className="sf-arch-frame" aria-hidden="true" />
              <div className="sf-arch">
                <img src="/hero.jpg" alt="Barista pouring latte art at the espresso bar" width="1100" height="1375" />
              </div>
              <div className="sf-hero-card" aria-hidden="true">
                <span className="sf-hero-card-icon">
                  <Icon name="bag" size={20} />
                </span>
                <span>
                  <strong>Order ahead</strong>
                  <small>Skip the line, pay at pickup</small>
                </span>
              </div>
            </div>
          </div>
        </section>

        <section id="menu" className="sf-menu" aria-labelledby="menu-h">
          <div className="sf-wrap">
            <div className="sf-section-head">
              <h2 id="menu-h" className="sf-h2">
                Order ahead
              </h2>
              <p className="sf-section-note">
                {ordering ? 'Pickup only · pay at the counter' : 'Ordering is paused — menu for browsing'}
              </p>
            </div>
          </div>

          <div className="sf-catbar">
            <div className="sf-wrap">
              <div className="sf-tabs" role="tablist" aria-label="Menu categories">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    role="tab"
                    aria-selected={c.id === activeCat}
                    className={`sf-tab ${c.id === activeCat ? 'is-active' : ''}`}
                    onClick={() => setActiveCat(c.id)}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="sf-wrap">
            <div className="sf-grid" role="tabpanel">
              {visible.map((p) => {
                const n = inBag.get(p.id) || 0;
                const hasOpts = p.options && p.options.length > 0;
                return (
                  <article key={p.id} className={`sf-card ${p.available ? '' : 'is-soldout'}`}>
                    <button
                      className="sf-card-hit"
                      disabled={!p.available || !ordering}
                      onClick={() => (hasOpts ? setOptionsTarget(p) : add(p, [], 1))}
                      aria-label={`Add ${p.name}, ${money(p.price_cents, settings)}${hasOpts ? ', choose options' : ''}`}
                    />
                    <div className="sf-card-media">
                      <ProductPhoto name={p.name} className="sf-card-photo" />
                      {!p.available && <span className="sf-soldout">Sold out today</span>}
                      {n > 0 && <span className="sf-inbag tnum">{n} in bag</span>}
                    </div>
                    <div className="sf-card-body">
                      <h3 className="sf-card-name">{p.name}</h3>
                      {p.description && <p className="sf-card-desc">{p.description}</p>}
                      <div className="sf-card-foot">
                        <span className="sf-price tnum">
                          {hasOpts && <small>from </small>}
                          {money(p.price_cents, settings)}
                        </span>
                        {ordering && p.available && (
                          <span className="sf-add" aria-hidden="true">
                            <Icon name="plus" size={18} strokeWidth={2.2} />
                            {hasOpts ? 'Customize' : 'Add'}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
              {!visible.length && (
                <p className="sf-empty-cat">Nothing in this category right now — check back tomorrow morning.</p>
              )}
            </div>
          </div>
        </section>

        <section id="story" className="sf-story" aria-labelledby="story-h">
          <div className="sf-wrap sf-story-grid">
            <div className="sf-story-media">
              <img src="/craft.jpg" alt="A latte and a butter croissant on a linen napkin" width="1536" height="1024" loading="lazy" />
            </div>
            <div className="sf-story-copy">
              <h2 id="story-h" className="sf-h2">
                Small batch, unhurried
              </h2>
              <p className="sf-body">
                We keep the menu short on purpose. Beans roasted in small batches, milk steamed to order, pastries out of
                the oven before the doors open. Nothing sits under a lamp.
              </p>
              <ul className="sf-points">
                <li>
                  <strong>Roasted in small batches</strong>
                  <span>Rested, then ground to order for every cup.</span>
                </li>
                <li>
                  <strong>Baked at dawn</strong>
                  <span>Croissants and loaves come out of the oven before we open.</span>
                </li>
                <li>
                  <strong>Ten-minute pickup</strong>
                  <span>Order ahead and we start the moment it lands.</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section id="visit" className="sf-visit" aria-labelledby="visit-h">
          <div className="sf-wrap">
            <div className="sf-section-head">
              <h2 id="visit-h" className="sf-h2">
                Come say good morning
              </h2>
              <p className="sf-section-note">Last orders 15 minutes before close</p>
            </div>
            <div className="sf-visit-grid">
              <div className="sf-visit-card">
                <span className="sf-visit-icon">
                  <Icon name="clock" size={22} />
                </span>
                <h3>Hours</h3>
                <dl className="sf-hours">
                  {[HOURS.weekday, HOURS.weekend].map((h) => {
                    const isToday = hours && (h === HOURS.weekend) === hours.weekend;
                    return (
                      <div key={h.label} className={isToday ? 'is-today' : ''}>
                        <dt>
                          {h.label}
                          {isToday && <span className="sf-today">Today</span>}
                        </dt>
                        <dd className="tnum">{h.text}</dd>
                      </div>
                    );
                  })}
                </dl>
                <p className="sf-visit-note">Busiest 7:30–9:00 AM. Order ahead if you’re in a rush.</p>
              </div>
              <div className="sf-visit-card">
                <span className="sf-visit-icon">
                  <Icon name="pin" size={22} />
                </span>
                <h3>Find us</h3>
                <p className="sf-address">
                  123 Example Street
                  <br />
                  Your City
                </p>
                <p className="sf-visit-note">Pickup at the counter — just give your name or order number.</p>
              </div>
              <div className="sf-visit-photo">
                <img src="/visit.jpg" alt="" loading="lazy" onError={(e) => (e.currentTarget.src = '/craft.jpg')} />
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="sf-footer">
        <div className="sf-wrap">
          <div className="sf-footer-grid">
            <div>
              <div className="sf-footer-brand">
                <img src="/brand/bosslabs-cafe-mark-cream.svg" alt="" width="36" height="36" />
                <span>{settings.cafe_name}</span>
              </div>
              <p className="sf-footer-tag">Small-batch coffee and baked goods for the neighborhood, made fresh every morning.</p>
            </div>
            <div className="sf-footer-col">
              <p className="sf-footer-label">Menu</p>
              <a href="#menu">Order ahead</a>
              <a href="#story">Our craft</a>
              <a href="#visit">Hours &amp; location</a>
            </div>
            <div className="sf-footer-col">
              <p className="sf-footer-label">Visit</p>
              <span>123 Example Street</span>
              <span>Mon–Fri 7 AM–5 PM</span>
              <span>Sat–Sun 8 AM–4 PM</span>
            </div>
          </div>
          <div className="sf-footer-bottom">
            <span>© {new Date().getFullYear()} {settings.cafe_name}</span>
            <a href="/pos">Staff sign-in</a>
          </div>
        </div>
      </footer>

      {count > 0 && !cartOpen && (
        <button className="sf-bagbar" onClick={() => setCartOpen(true)}>
          <span className="sf-bagbar-count tnum">{count}</span>
          <span className="sf-bagbar-label">View bag</span>
          <span className="sf-bagbar-total tnum">{money(totals.total, settings)}</span>
        </button>
      )}

      <div className="sf-added-region" role="status" aria-live="polite">
        {added && (
          <div key={added.id} className="sf-added">
            <Icon name="check" size={18} />
            <span>
              {added.qty > 1 ? `${added.qty}× ` : ''}
              {added.name} added
            </span>
            <button onClick={() => setCartOpen(true)}>View bag</button>
          </div>
        )}
      </div>

      {optionsTarget && (
        <OptionsModal
          product={optionsTarget}
          settings={settings}
          addLabel="Add to bag"
          onClose={() => setOptionsTarget(null)}
          onAdd={(choices, qty) => {
            add(optionsTarget, choices, qty);
            setOptionsTarget(null);
          }}
        />
      )}

      {cartOpen && (
        <Modal
          variant="drawer"
          title="Your bag"
          subtitle={count ? `${count} item${count === 1 ? '' : 's'} · pickup at the counter` : 'Pickup at the counter'}
          onClose={() => setCartOpen(false)}
          className="sf-bag"
          footer={
            cart.length > 0 ? (
              <div className="sf-bag-foot">
                {checkoutError && (
                  <p className="form-error" role="alert">
                    <Icon name="alert" size={18} />
                    {checkoutError}
                  </p>
                )}
                <button className="sf-btn sf-btn-primary sf-btn-xl sf-place" onClick={placeOrder} disabled={submitting || !ordering}>
                  {!ordering ? (
                    'Online ordering is paused'
                  ) : submitting ? (
                    'Placing your order…'
                  ) : (
                    <>
                      <span>Place pickup order</span>
                      <span className="tnum">{money(totals.total, settings)}</span>
                    </>
                  )}
                </button>
                <p className="sf-paynote">
                  <Icon name="lock" size={15} />
                  {ordering ? 'Nothing is charged now. Pay at the counter when you pick up.' : 'Come by the counter — we’re open for walk-ins.'}
                </p>
              </div>
            ) : null
          }
        >
          {cart.length === 0 ? (
            <div className="sf-bag-empty">
              <span className="sf-bag-empty-icon">
                <Icon name="bag" size={28} />
              </span>
              <p className="sf-bag-empty-title">Your bag is empty</p>
              <p>Pick something from the menu — we’ll have it ready in about ten minutes.</p>
              <button
                className="sf-btn sf-btn-primary"
                onClick={() => {
                  setCartOpen(false);
                  setTimeout(() => scrollToId('menu'), 50);
                }}
              >
                Browse the menu
              </button>
            </div>
          ) : (
            <>
              <ul className="sf-lines">
                {cart.map((l) => (
                  <li key={l.key} className="sf-line">
                    <ProductPhoto name={l.product_name} className="sf-line-photo" />
                    <div className="sf-line-main">
                      <div className="sf-line-top">
                        <span className="sf-line-name">{l.product_name}</span>
                        <span className="sf-line-price tnum">{money(l.unit_price_cents * l.quantity, settings)}</span>
                      </div>
                      {l.options_label && <p className="sf-line-opts">{l.options_label}</p>}
                      <div className="stepper" role="group" aria-label={`Quantity of ${l.product_name}`}>
                        <button onClick={() => changeQty(l.key, -1)} aria-label={l.quantity === 1 ? `Remove ${l.product_name}` : 'Decrease'}>
                          <Icon name={l.quantity === 1 ? 'trash' : 'minus'} size={18} />
                        </button>
                        <output className="tnum">{l.quantity}</output>
                        <button onClick={() => changeQty(l.key, 1)} aria-label="Increase">
                          <Icon name="plus" size={18} />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="sf-checkout">
                <h3 className="sf-checkout-title">Pickup details</h3>
                <label className="field">
                  <span className="field-label">Name for pickup</span>
                  <input
                    ref={nameRef}
                    className={`input ${nameError ? 'is-invalid' : ''}`}
                    value={name}
                    autoComplete="given-name"
                    placeholder="e.g. Jamie"
                    maxLength={60}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameError('');
                    }}
                  />
                  {nameError && <span className="field-error">{nameError}</span>}
                </label>

                <fieldset className="sf-pickup">
                  <legend className="field-label">Pickup time</legend>
                  <div className="sf-pickup-opts">
                    {PICKUP_OPTIONS.map(([value, label, sub]) => (
                      <button
                        type="button"
                        key={value}
                        className={`sf-pickup-opt ${pickup === value ? 'is-active' : ''}`}
                        aria-pressed={pickup === value}
                        onClick={() => setPickup(value)}
                      >
                        <strong>{label}</strong>
                        {sub && <small>{sub}</small>}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <label className="field">
                  <span className="field-label">
                    Note for the barista <span className="field-opt">optional</span>
                  </span>
                  <input
                    className="input"
                    value={note}
                    maxLength={300}
                    placeholder="e.g. Extra hot, no sugar"
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>

                <dl className="totals sf-totals">
                  <div>
                    <dt>Subtotal</dt>
                    <dd className="tnum">{money(totals.subtotal, settings)}</dd>
                  </div>
                  {Number(settings.tax_rate) > 0 && (
                    <div>
                      <dt>Tax{settings.prices_include_tax ? ' (included)' : ''}</dt>
                      <dd className="tnum">{money(totals.tax, settings)}</dd>
                    </div>
                  )}
                  <div className="totals-grand">
                    <dt>Total at pickup</dt>
                    <dd className="tnum">{money(totals.total, settings)}</dd>
                  </div>
                </dl>
              </div>
            </>
          )}
        </Modal>
      )}

      {placed && (
        <Modal title="Order received" hideTitle onClose={() => setPlaced(null)} size="sm" initialFocus=".sf-confirm-cta">
          <div className="sf-confirm">
            <span className="sf-confirm-check" aria-hidden="true">
              <Icon name="check" size={32} strokeWidth={2.4} />
            </span>
            <p className="sf-confirm-kicker">Order received</p>
            <p className="sf-confirm-no tnum">{orderNo(placed.order_number)}</p>
            <p className="sf-confirm-text">
              Thanks, {placed.customer_name}! We’re starting on it now. Pickup: <strong>{placed.pickup_time}</strong>.
            </p>
            <div className="sf-confirm-pay">
              <span>Pay at the counter</span>
              <strong className="tnum">{money(placed.total_cents, settings)}</strong>
            </div>
            {placed.token && (
              <a className="sf-btn sf-btn-primary sf-btn-lg sf-confirm-cta" href={`/order/${placed.token}`}>
                Track your order
              </a>
            )}
            {placed.token && <p className="sf-confirm-hint">The tracking page updates by itself when your order is ready.</p>}
            <button className="sf-btn sf-btn-ghost" onClick={() => setPlaced(null)}>
              Back to the menu
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
