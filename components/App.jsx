'use client';

import { useEffect, useMemo, useState } from 'react';
import Modal from './Modal';
import OptionsModal from './OptionsModal';
import {
  FALLBACK_SETTINGS,
  METHOD_LABEL,
  computeTotals,
  getJson,
  lineTotal,
  localDateStr,
  money,
  orderNo,
  postJson,
  putJson,
  timeStr,
} from '../lib/client';

// ── App ───────────────────────────────────────────────────────────────

export default function App() {
  const [signedIn, setSignedIn] = useState(null);
  const [defaultPin, setDefaultPin] = useState(false);
  const [boot, setBoot] = useState('loading');
  const [bootError, setBootError] = useState('');
  const [view, setView] = useState('order');
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [cart, setCart] = useState([]);
  const [optionsTarget, setOptionsTarget] = useState(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState(null);
  const [openOrders, setOpenOrders] = useState(0);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cafe-pos-cart:v2');
      if (saved) setCart(JSON.parse(saved));
    } catch {
      /* ignore corrupt cart */
    }
    getJson('/api/auth/session')
      .then((session) => {
        setDefaultPin(session.admin_pin_is_default);
        if (session.authenticated) {
          setSignedIn(true);
          loadData();
        } else {
          setSignedIn(false);
        }
      })
      .catch(() => setSignedIn(false));
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setSignedIn(false);
    window.addEventListener('cafe-unauthorized', onUnauthorized);
    return () => window.removeEventListener('cafe-unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    if (!signedIn || boot !== 'ready') return undefined;
    let alive = true;
    const check = () => {
      getJson(`/api/summary?date=${localDateStr()}`)
        .then((d) => {
          if (alive) setOpenOrders(d.open_count || 0);
        })
        .catch(() => {});
    };
    check();
    const id = setInterval(check, 20000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [signedIn, boot]);

  useEffect(() => {
    try {
      localStorage.setItem('cafe-pos-cart:v2', JSON.stringify(cart));
    } catch {
      /* storage full or unavailable */
    }
  }, [cart]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  async function signIn(pin) {
    const res = await postJson('/api/auth/login', { pin });
    setDefaultPin(res.admin_pin_is_default);
    setSignedIn(true);
    setBoot('loading');
    await loadData();
  }

  async function signOut() {
    try {
      await postJson('/api/auth/logout', {});
    } catch {
      /* already signed out */
    }
    setSignedIn(false);
    setView('order');
  }

  async function loadData() {
    try {
      const [menuData, settingsData, session] = await Promise.all([
        getJson('/api/menu'),
        getJson('/api/settings'),
        getJson('/api/auth/session'),
      ]);
      setCategories(menuData.categories);
      setProducts(menuData.products);
      setSettings({ ...FALLBACK_SETTINGS, ...settingsData.settings });
      setDefaultPin(session.admin_pin_is_default);
      setBoot('ready');
    } catch (err) {
      setBootError(err.message);
      setBoot('error');
    }
  }

  async function reloadMenu() {
    try {
      const menuData = await getJson('/api/menu');
      setCategories(menuData.categories);
      setProducts(menuData.products);
    } catch {
      /* menus refreshed on next boot */
    }
  }

  function showToast(msg, type = 'ok') {
    setToast({ msg, type });
  }

  function addToCart(product, selections, quantity) {
    const chosen = (product.options || [])
      .map((g, i) => g.choices[selections[i] ?? 0])
      .filter(Boolean);
    const delta = chosen.reduce((a, c) => a + (c.price_delta_cents || 0), 0);
    const label = chosen.map((c) => c.label).join(' · ');
    const key = `${product.id}|${(selections || []).join(',')}`;
    const qty = Math.max(1, quantity || 1);
    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: l.quantity + qty } : l));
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
          quantity: qty,
          note: null,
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

  function removeLine(key) {
    setCart((prev) => prev.filter((l) => l.key !== key));
  }

  function setLineNote(key) {
    const line = cart.find((l) => l.key === key);
    const note = window.prompt('Note for this item', line?.note || '');
    if (note === null) return;
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, note: note.trim() || null } : l)));
  }

  function navigate(nextView) {
    setView(nextView);
  }

  async function handleConfirmPayment(extra) {
    const { order } = await postJson('/api/orders', {
      items: cart.map((l) => ({
        product_id: l.product_id,
        selections: l.selections,
        quantity: l.quantity,
        note: l.note,
      })),
      ...extra,
    });
    setReceiptOrder(order);
    setCart([]);
    setPaymentOpen(false);
  }

  if (signedIn === null) {
    return (
      <div className="splash">
        <div className="splash-mark">Cafe POS</div>
      </div>
    );
  }

  if (!signedIn) {
    return <SignInScreen cafeName={settings.cafe_name} defaultPin={defaultPin} onSignIn={signIn} />;
  }

  if (boot === 'loading') {
    return (
      <div className="splash">
        <div className="splash-mark">Cafe POS</div>
      </div>
    );
  }

  if (boot === 'error') {
    return (
      <div className="setup-wrap">
        <div className="setup-card">
          <h1>Could not load data</h1>
          <p className="error-text">{bootError}</p>
          <button className="btn btn-primary" onClick={loadData}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const liveTotals = computeTotals(cart, settings);

  return (
    <div className="app-shell">
      <TopBar view={view} onNavigate={navigate} settings={settings} onSignOut={signOut} openCount={openOrders} />

      {defaultPin && (
        <div className="pin-warning">
          <span>This POS is still on the default PIN 1234.</span>
          <button className="link-btn" onClick={() => setView('settings')}>
            Change it in Settings
          </button>
        </div>
      )}

      <main className="main">
        {view === 'order' && (
          <OrderScreen
            categories={categories}
            products={products}
            settings={settings}
            cart={cart}
            totals={liveTotals}
            onChangeQty={changeQty}
            onRemove={removeLine}
            onNote={setLineNote}
            onClear={() => setCart([])}
            onOpenOptions={setOptionsTarget}
            onQuickAdd={(p) => addToCart(p, [], 1)}
            onCharge={() => setPaymentOpen(true)}
          />
        )}
        {view === 'history' && <HistoryScreen settings={settings} showToast={showToast} />}
        {view === 'summary' && <SummaryScreen settings={settings} />}
        {view === 'menu' && (
          <MenuAdmin
            categories={categories}
            products={products}
            settings={settings}
            showToast={showToast}
            onChanged={reloadMenu}
          />
        )}
        {view === 'settings' && (
          <SettingsScreen
            settings={settings}
            defaultPin={defaultPin}
            showToast={showToast}
            onSaved={(next, stillDefault) => {
              setSettings({ ...FALLBACK_SETTINGS, ...next });
              setDefaultPin(stillDefault);
            }}
          />
        )}
      </main>

      {optionsTarget && (
        <OptionsModal
          product={optionsTarget}
          settings={settings}
          onClose={() => setOptionsTarget(null)}
          onAdd={(choices, qty) => {
            addToCart(optionsTarget, choices, qty);
            setOptionsTarget(null);
          }}
        />
      )}

      {paymentOpen && (
        <PaymentModal
          settings={settings}
          total={liveTotals.total}
          onClose={() => setPaymentOpen(false)}
          onConfirm={handleConfirmPayment}
        />
      )}

      {receiptOrder && (
        <Modal title="Receipt" onClose={() => setReceiptOrder(null)}>
          <Receipt order={receiptOrder} settings={settings} />
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => window.print()}>
              Print
            </button>
            <button className="btn btn-primary" onClick={() => setReceiptOrder(null)}>
              Done
            </button>
          </div>
        </Modal>
      )}

      {toast && <div className={`toast ${toast.type === 'err' ? 'toast-err' : ''}`}>{toast.msg}</div>}
    </div>
  );
}

// ── Chrome ────────────────────────────────────────────────────────────

const NAV_ITEMS = [
  ['order', 'Order'],
  ['history', 'History'],
  ['summary', 'Today'],
  ['menu', 'Menu'],
  ['settings', 'Settings'],
];

function TopBar({ view, onNavigate, settings, onSignOut, openCount }) {
  return (
    <header className="topbar">
      <div className="brand">
        <img className="brand-mark" src="/brand/bosslabs-cafe-mark.svg" alt="" width="30" height="30" />
        <span className="brand-text">
          <span className="brand-name">{settings.cafe_name}</span>
          <span className="brand-sub">Cafe POS</span>
        </span>
      </div>
      <nav className="nav">
        {NAV_ITEMS.map(([key, label]) => (
          <button
            key={key}
            className={`nav-btn ${view === key ? 'active' : ''}`}
            onClick={() => onNavigate(key)}
          >
            {label}
            {key === 'history' && openCount > 0 && <span className="nav-badge">{openCount}</span>}
          </button>
        ))}
        <a className="nav-btn nav-link" href="/">
          Storefront
        </a>
        <button className="nav-btn" onClick={onSignOut}>
          Sign out
        </button>
      </nav>
      <div className="topbar-right">{localDateStr()}</div>
    </header>
  );
}

function SignInScreen({ cafeName, defaultPin, onSignIn }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (busy || !pin) return;
    setBusy(true);
    setError('');
    try {
      await onSignIn(pin);
    } catch (err) {
      setError(err.message);
      setPin('');
      setBusy(false);
    }
  }

  return (
    <div className="setup-wrap">
      <form className="setup-card signin-card" onSubmit={submit}>
        <img className="signin-mark" src="/brand/bosslabs-cafe-mark.svg" alt="" width="48" height="48" />
        <span className="signin-kicker">{cafeName}</span>
        <h1>Staff sign-in</h1>
        <p className="muted">Enter the staff PIN to open the register.</p>
        <label className="label">
          PIN
          <input
            className="input signin-input"
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            autoFocus
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
        </label>
        {error && <p className="error-text">{error}</p>}
        {defaultPin && (
          <p className="muted small-note">
            Still on the default PIN 1234. Change it in Settings once you are in.
          </p>
        )}
        <button className="btn btn-primary" type="submit" disabled={busy || pin.length < 4}>
          {busy ? 'Signing in…' : 'Open register'}
        </button>
        <a className="signin-link" href="/">
          Back to storefront
        </a>
      </form>
    </div>
  );
}

// ── Order screen ──────────────────────────────────────────────────────

function OrderScreen({
  categories,
  products,
  settings,
  cart,
  totals,
  onChangeQty,
  onRemove,
  onNote,
  onClear,
  onOpenOptions,
  onQuickAdd,
  onCharge,
}) {
  const [activeCat, setActiveCat] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);

  useEffect(() => {
    if (activeCat && categories.some((c) => c.id === activeCat)) return;
    setActiveCat(categories[0]?.id ?? null);
  }, [categories, activeCat]);

  const visible = useMemo(
    () => products.filter((p) => p.category_id === activeCat),
    [products, activeCat]
  );

  const count = cart.reduce((a, l) => a + l.quantity, 0);

  return (
    <div className="order-layout">
      <section className="menu-pane">
        <div className="cat-tabs">
          {categories.map((c) => (
            <button
              key={c.id}
              className={`cat-tab ${c.id === activeCat ? 'active' : ''}`}
              onClick={() => setActiveCat(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className="product-grid">
          {visible.map((p) => (
            <button
              key={p.id}
              className={`product-tile ${p.available ? '' : 'unavailable'}`}
              onClick={() => {
                if (!p.available) return;
                if (p.options && p.options.length) onOpenOptions(p);
                else onQuickAdd(p);
              }}
            >
              <span className="pt-name">{p.name}</span>
              <span className="pt-price">{money(p.price_cents, settings)}</span>
              {p.options && p.options.length > 0 && <span className="pt-opt">Options</span>}
              {!p.available && <span className="pt-opt">Unavailable</span>}
            </button>
          ))}
          {!visible.length && <p className="muted">No products in this category.</p>}
        </div>
      </section>

      <aside className={`cart-pane ${cartOpen ? 'open' : ''}`}>
        <div className="cart-head">
          <h2>Current order</h2>
          <div className="cart-head-actions">
            {cart.length > 0 && (
              <button className="link-btn" onClick={onClear}>
                Clear
              </button>
            )}
            <button className="icon-btn cart-close" onClick={() => setCartOpen(false)}>
              Close
            </button>
          </div>
        </div>

        <div className="cart-lines">
          {cart.length === 0 && <div className="empty-cart">Tap items to start an order.</div>}
          {cart.map((l) => (
            <div key={l.key} className="cart-line">
              <div className="cl-top">
                <span className="cl-name">{l.product_name}</span>
                <span className="cl-total">{money(lineTotal(l), settings)}</span>
              </div>
              {l.options_label && <div className="cl-opts">{l.options_label}</div>}
              {l.note && <div className="cl-note">Note: {l.note}</div>}
              <div className="cl-actions">
                <div className="qty">
                  <button className="qty-btn" onClick={() => onChangeQty(l.key, -1)} aria-label="Decrease">
                    −
                  </button>
                  <span className="qty-val">{l.quantity}</span>
                  <button className="qty-btn" onClick={() => onChangeQty(l.key, 1)} aria-label="Increase">
                    +
                  </button>
                </div>
                <button className="link-btn" onClick={() => onNote(l.key)}>
                  Note
                </button>
                <button className="link-btn link-danger" onClick={() => onRemove(l.key)}>
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="cart-totals">
          <div className="tot-row">
            <span>Subtotal</span>
            <span>{money(totals.subtotal, settings)}</span>
          </div>
          <div className="tot-row">
            <span>Tax{settings.prices_include_tax ? ' (included)' : ''}</span>
            <span>{money(totals.tax, settings)}</span>
          </div>
          <div className="tot-row tot-total">
            <span>Total</span>
            <span>{money(totals.total, settings)}</span>
          </div>
          <button
            className="btn btn-primary charge-btn"
            disabled={!cart.length}
            onClick={() => {
              setCartOpen(false);
              onCharge();
            }}
          >
            Charge {cart.length ? money(totals.total, settings) : ''}
          </button>
        </div>
      </aside>

      <button className="mobile-cartbar" onClick={() => setCartOpen(true)}>
        <span>{count ? `${count} item${count > 1 ? 's' : ''}` : 'Cart empty'}</span>
        <span>{money(totals.total, settings)} · View cart</span>
      </button>
    </div>
  );
}

// ── Payment ───────────────────────────────────────────────────────────

function PaymentModal({ settings, total, onClose, onConfirm }) {
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const tenderedCents = Math.round((parseFloat(tendered) || 0) * 100);
  const change = tenderedCents - total;

  async function submit() {
    if (submitting) return;
    if (method === 'cash' && tenderedCents < total) {
      setError('Cash tendered is less than the total.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onConfirm({
        payment_method: method,
        cash_tendered_cents: method === 'cash' ? tenderedCents : undefined,
      });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <Modal title={`Charge ${money(total, settings)}`} onClose={submitting ? undefined : onClose}>
      <div className="pay-methods">
        {['cash', 'card', 'other'].map((m) => (
          <button
            key={m}
            className={`pay-method ${method === m ? 'active' : ''}`}
            onClick={() => setMethod(m)}
          >
            {m === 'cash' ? 'Cash' : m === 'card' ? 'Card terminal' : 'Other'}
          </button>
        ))}
      </div>

      {method === 'cash' && (
        <div className="cash-block">
          <label className="label" htmlFor="tendered">
            Cash received
          </label>
          <input
            id="tendered"
            className="input cash-input"
            inputMode="decimal"
            placeholder="0.00"
            value={tendered}
            onChange={(e) => setTendered(e.target.value)}
            autoFocus
          />
          <div className="quick-tenders">
            <button className="btn btn-ghost btn-sm" onClick={() => setTendered((total / 100).toFixed(2))}>
              Exact
            </button>
            {[10000, 20000, 50000, 100000]
              .filter((c) => c >= total)
              .map((c) => (
                <button key={c} className="btn btn-ghost btn-sm" onClick={() => setTendered((c / 100).toFixed(2))}>
                  {money(c, settings)}
                </button>
              ))}
          </div>
          {tenderedCents >= total && tendered !== '' && (
            <div className="change-due">
              <span>Change due</span>
              <span>{money(change, settings)}</span>
            </div>
          )}
        </div>
      )}

      {method === 'card' && (
        <p className="muted">Take payment on the card terminal, then confirm below.</p>
      )}
      {method === 'other' && (
        <p className="muted">Record this sale without a cash or card terminal payment.</p>
      )}

      {error && <p className="error-text">{error}</p>}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={submit}
          disabled={submitting || (method === 'cash' && tenderedCents < total)}
        >
          {submitting ? 'Saving…' : 'Confirm payment'}
        </button>
      </div>
    </Modal>
  );
}

// ── Receipt ───────────────────────────────────────────────────────────

function Receipt({ order, settings }) {
  const rate = Number(settings.tax_rate) || 0;
  const headerLines = String(settings.receipt_header || '').split('\n').filter(Boolean);
  const footerLines = String(settings.receipt_footer || '').split('\n').filter(Boolean);

  return (
    <div className="receipt">
      <div className="r-center r-strong">{settings.cafe_name}</div>
      {headerLines.map((l, i) => (
        <div key={i} className="r-center">
          {l}
        </div>
      ))}
      <div className="r-div">{'-'.repeat(38)}</div>
      <div className="r-row">
        <span>Order {orderNo(order.order_number)}</span>
        <span>{timeStr(order.created_at)}</span>
      </div>
      {order.channel === 'online' && (
        <div className="r-row">
          <span>Pickup: {order.pickup_time || 'ASAP'}</span>
          <span>{order.customer_name}</span>
        </div>
      )}
      <div className="r-div">{'-'.repeat(38)}</div>
      {order.items.map((it, i) => (
        <div key={i}>
          <div className="r-row">
            <span>
              {it.quantity}x {it.product_name}
            </span>
            <span>{money(it.line_total_cents, settings)}</span>
          </div>
          {it.options_label && <div className="r-sub">{it.options_label}</div>}
          {it.note && <div className="r-sub">Note: {it.note}</div>}
        </div>
      ))}
      <div className="r-div">{'-'.repeat(38)}</div>
      <div className="r-row">
        <span>Subtotal</span>
        <span>{money(order.subtotal_cents, settings)}</span>
      </div>
      <div className="r-row">
        <span>
          Tax{settings.prices_include_tax ? ' included' : ''}
          {rate ? ` (${rate}%)` : ''}
        </span>
        <span>{money(order.tax_cents, settings)}</span>
      </div>
      <div className="r-row r-strong">
        <span>TOTAL</span>
        <span>{money(order.total_cents, settings)}</span>
      </div>
      <div className="r-div">{'-'.repeat(38)}</div>
      {order.payment_method ? (
        <>
          <div className="r-row">
            <span>Paid: {METHOD_LABEL[order.payment_method] || order.payment_method}</span>
            <span>{order.payment_method === 'cash' ? money(order.cash_tendered_cents, settings) : ''}</span>
          </div>
          {order.payment_method === 'cash' && (
            <div className="r-row">
              <span>Change</span>
              <span>{money(order.change_cents, settings)}</span>
            </div>
          )}
        </>
      ) : (
        <div className="r-center r-strong">PAY AT PICKUP</div>
      )}
      <div className="r-div">{'-'.repeat(38)}</div>
      {footerLines.map((l, i) => (
        <div key={i} className="r-center">
          {l}
        </div>
      ))}
      {order.status === 'voided' && <div className="r-center r-void">VOIDED</div>}
    </div>
  );
}

// ── History ───────────────────────────────────────────────────────────

function statusRank(o) {
  if (o.status === 'open') return 0;
  if (o.status === 'paid') return 1;
  return 2;
}

function statusBadge(o) {
  if (o.status === 'voided') return { label: 'VOIDED', cls: 'badge-void' };
  if (o.status === 'paid') return { label: METHOD_LABEL[o.payment_method] || 'PAID', cls: 'badge-paid' };
  if (o.ready_at) return { label: 'READY', cls: 'badge-ready' };
  return { label: 'OPEN', cls: 'badge-open' };
}

function HistoryScreen({ settings, showToast }) {
  const [date, setDate] = useState(localDateStr());
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [detail, setDetail] = useState(null);
  const [settleOrder, setSettleOrder] = useState(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    getJson(`/api/orders?date=${date}`)
      .then((data) => {
        if (alive) setOrders([...data.orders].sort((a, b) => statusRank(a) - statusRank(b) || b.order_number - a.order_number));
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [date, tick]);

  async function voidOrder(order) {
    try {
      await postJson(`/api/orders/${order.id}/void`, {});
      showToast(`Order ${orderNo(order.order_number)} voided`);
      setDetail(null);
      setTick((t) => t + 1);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function markReady(order) {
    try {
      await postJson(`/api/orders/${order.id}/ready`, {});
      showToast(`Order ${orderNo(order.order_number)} is ready for pickup`);
      setDetail(null);
      setTick((t) => t + 1);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  const openCount = orders.filter((o) => o.status === 'open').length;

  return (
    <div className="screen">
      <div className="screen-head">
        <h2>History</h2>
        <input className="input input-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      {openCount > 0 && (
        <p className="open-note">
          {openCount} pickup order{openCount > 1 ? 's' : ''} waiting for payment — settle at the counter.
        </p>
      )}

      {loading && <p className="muted">Loading…</p>}
      {error && <p className="error-text">{error}</p>}
      {!loading && !error && orders.length === 0 && <p className="muted">No orders for this day.</p>}

      <div className="list-rows">
        {orders.map((o) => {
          const badge = statusBadge(o);
          return (
            <button key={o.id} className="order-row" onClick={() => setDetail(o)}>
              <div className="or-main">
                <span className="or-no">
                  {orderNo(o.order_number)}
                  {o.channel === 'online' && <span className="online-tag">Online pickup</span>}
                </span>
                <span className="muted">
                  {timeStr(o.created_at)}
                  {o.channel === 'online' && o.customer_name
                    ? ` · ${o.customer_name} · Pickup ${o.pickup_time || 'ASAP'}`
                    : ''}
                  {o.status === 'open' && o.ready_at ? ' · Ready' : ''}
                </span>
                <span className="or-items">{o.items.map((i) => `${i.quantity}× ${i.product_name}`).join(', ')}</span>
              </div>
              <div className="or-side">
                <span className={`badge ${badge.cls}`}>{badge.label}</span>
                <span className="or-total">{money(o.total_cents, settings)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {detail && (
        <Modal title={`Order ${orderNo(detail.order_number)}`} onClose={() => setDetail(null)}>
          <Receipt order={detail} settings={settings} />
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => window.print()}>
              Print
            </button>
            {detail.status === 'open' && (
              <button className="btn btn-danger" onClick={() => voidOrder(detail)}>
                Cancel order
              </button>
            )}
            {detail.status === 'paid' && (
              <button className="btn btn-danger" onClick={() => voidOrder(detail)}>
                Void order
              </button>
            )}
            {detail.status === 'open' && !detail.ready_at && (
              <button className="btn btn-ghost" onClick={() => markReady(detail)}>
                Mark ready
              </button>
            )}
            {detail.status === 'open' && (
              <button className="btn btn-primary" onClick={() => setSettleOrder(detail)}>
                Collect payment
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => setDetail(null)}>
              Close
            </button>
          </div>
        </Modal>
      )}

      {settleOrder && (
        <SettleModal
          order={settleOrder}
          settings={settings}
          onClose={() => setSettleOrder(null)}
          onPaid={() => {
            setSettleOrder(null);
            setDetail(null);
            setTick((t) => t + 1);
            showToast('Payment collected');
          }}
        />
      )}
    </div>
  );
}

function SettleModal({ order, settings, onClose, onPaid }) {
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const tenderedCents = Math.round((parseFloat(tendered) || 0) * 100);
  const change = tenderedCents - order.total_cents;

  async function submit() {
    if (submitting) return;
    if (method === 'cash' && tenderedCents < order.total_cents) {
      setError('Cash tendered is less than the total.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await postJson(`/api/orders/${order.id}/pay`, {
        payment_method: method,
        cash_tendered_cents: method === 'cash' ? tenderedCents : undefined,
      });
      onPaid();
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <Modal title={`Collect ${money(order.total_cents, settings)}`} onClose={submitting ? undefined : onClose}>
      <p className="muted">
        Online pickup order for {order.customer_name} · {order.pickup_time || 'ASAP'}
      </p>
      <div className="pay-methods">
        {['cash', 'card', 'other'].map((m) => (
          <button key={m} className={`pay-method ${method === m ? 'active' : ''}`} onClick={() => setMethod(m)}>
            {m === 'cash' ? 'Cash' : m === 'card' ? 'Card terminal' : 'Other'}
          </button>
        ))}
      </div>

      {method === 'cash' && (
        <div className="cash-block">
          <label className="label" htmlFor="settle-tendered">
            Cash received
          </label>
          <input
            id="settle-tendered"
            className="input cash-input"
            inputMode="decimal"
            placeholder="0.00"
            value={tendered}
            onChange={(e) => setTendered(e.target.value)}
            autoFocus
          />
          <div className="quick-tenders">
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => setTendered((order.total_cents / 100).toFixed(2))}
            >
              Exact
            </button>
            {[10000, 20000, 50000, 100000]
              .filter((c) => c >= order.total_cents)
              .map((c) => (
                <button key={c} className="btn btn-ghost btn-sm" onClick={() => setTendered((c / 100).toFixed(2))}>
                  {money(c, settings)}
                </button>
              ))}
          </div>
          {tenderedCents >= order.total_cents && tendered !== '' && (
            <div className="change-due">
              <span>Change due</span>
              <span>{money(change, settings)}</span>
            </div>
          )}
        </div>
      )}

      {error && <p className="error-text">{error}</p>}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={submit}
          disabled={submitting || (method === 'cash' && tenderedCents < order.total_cents)}
        >
          {submitting ? 'Saving…' : 'Confirm payment'}
        </button>
      </div>
    </Modal>
  );
}

// ── Summary ───────────────────────────────────────────────────────────

function SummaryScreen({ settings }) {
  const [date, setDate] = useState(localDateStr());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    getJson(`/api/summary?date=${date}`)
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [date]);

  return (
    <div className="screen">
      <div className="screen-head">
        <h2>Today</h2>
        <input className="input input-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      {data && data.open_count > 0 && (
        <p className="open-note">
          {data.open_count} online pickup order{data.open_count > 1 ? 's' : ''} awaiting payment — settle
          in History.
        </p>
      )}

      {error && <p className="error-text">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}

      {data && (
        <>
          <div className="summary-grid">
            <div className="stat-card">
              <div className="stat-value">{money(data.revenue_cents, settings)}</div>
              <div className="stat-label">Revenue</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{data.order_count}</div>
              <div className="stat-label">Orders</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{money(data.avg_order_cents, settings)}</div>
              <div className="stat-label">Average order</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{money(data.by_method.cash.revenue_cents, settings)}</div>
              <div className="stat-label">Cash expected in drawer</div>
            </div>
          </div>

          <h3>By payment method</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Method</th>
                <th>Orders</th>
                <th>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {['cash', 'card', 'other'].map((m) => (
                <tr key={m}>
                  <td>{METHOD_LABEL[m]}</td>
                  <td>{data.by_method[m].count}</td>
                  <td>{money(data.by_method[m].revenue_cents, settings)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>Top items</h3>
          {data.top_items.length === 0 && <p className="muted">No sales recorded yet.</p>}
          <div className="top-list">
            {data.top_items.map((it) => (
              <div key={it.name} className="top-row">
                <span>{it.name}</span>
                <span className="muted">{it.quantity} sold</span>
                <span>{money(it.revenue_cents, settings)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Menu admin ────────────────────────────────────────────────────────

function MenuAdmin({ categories, products, settings, showToast, onChanged }) {
  const [allCats, setAllCats] = useState([]);
  const [allProds, setAllProds] = useState([]);
  const [filterCat, setFilterCat] = useState('all');
  const [newCat, setNewCat] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editProduct, setEditProduct] = useState(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    getJson('/api/menu?all=1')
      .then((data) => {
        if (alive) {
          setAllCats(data.categories);
          setAllProds(data.products);
        }
      })
      .catch((err) => showToast(err.message, 'err'));
    return () => {
      alive = false;
    };
  }, [tick]);

  function refresh() {
    setTick((t) => t + 1);
    onChanged();
  }

  async function addCategory() {
    if (!newCat.trim()) return;
    try {
      await postJson('/api/categories', { name: newCat.trim() });
      setNewCat('');
      showToast('Category added');
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function renameCategory(cat) {
    const name = window.prompt('Category name', cat.name);
    if (!name || name === cat.name) return;
    try {
      await putJson(`/api/categories/${cat.id}`, { name });
      showToast('Category renamed');
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function toggleCategoryArchive(cat) {
    try {
      await putJson(`/api/categories/${cat.id}`, { archived: !cat.archived });
      showToast(cat.archived ? 'Category restored' : 'Category archived');
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function toggleAvailable(prod) {
    try {
      await putJson(`/api/products/${prod.id}`, { available: !prod.available });
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function toggleProductArchive(prod) {
    try {
      await putJson(`/api/products/${prod.id}`, { archived: !prod.archived });
      showToast(prod.archived ? 'Product restored' : 'Product archived');
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  const catName = (id) => allCats.find((c) => c.id === id)?.name || '—';
  const shown = allProds.filter((p) => filterCat === 'all' || p.category_id === Number(filterCat));

  return (
    <div className="screen">
      <div className="screen-head">
        <h2>Menu</h2>
        <button
          className="btn btn-primary"
          onClick={() => {
            setEditProduct(null);
            setFormOpen(true);
          }}
        >
          Add product
        </button>
      </div>

      <section className="admin-section">
        <h3>Categories</h3>
        <div className="cat-admin-list">
          {allCats.map((c) => (
            <div key={c.id} className={`cat-admin ${c.archived ? 'archived' : ''}`}>
              <span>{c.name}</span>
              <span className="muted">{c.archived ? 'archived' : ''}</span>
              <button className="link-btn" onClick={() => renameCategory(c)}>
                Rename
              </button>
              <button className="link-btn" onClick={() => toggleCategoryArchive(c)}>
                {c.archived ? 'Restore' : 'Archive'}
              </button>
            </div>
          ))}
        </div>
        <div className="inline-form">
          <input
            className="input"
            placeholder="New category name"
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addCategory()}
          />
          <button className="btn btn-ghost" onClick={addCategory}>
            Add
          </button>
        </div>
      </section>

      <section className="admin-section">
        <div className="screen-head">
          <h3>Products</h3>
          <select className="input input-select" value={filterCat} onChange={(e) => setFilterCat(e.target.value)}>
            <option value="all">All categories</option>
            {allCats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <table className="table product-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Category</th>
              <th>Price</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className={p.archived ? 'row-archived' : ''}>
                <td>{p.name}</td>
                <td>{catName(p.category_id)}</td>
                <td>{money(p.price_cents, settings)}</td>
                <td>
                  {p.archived ? 'Archived' : p.available ? 'Available' : 'Unavailable'}
                </td>
                <td className="row-actions">
                  <button
                    className="link-btn"
                    onClick={() => {
                      setEditProduct(p);
                      setFormOpen(true);
                    }}
                  >
                    Edit
                  </button>
                  {!p.archived && (
                    <button className="link-btn" onClick={() => toggleAvailable(p)}>
                      {p.available ? 'Mark unavailable' : 'Mark available'}
                    </button>
                  )}
                  <button className="link-btn link-danger" onClick={() => toggleProductArchive(p)}>
                    {p.archived ? 'Restore' : 'Archive'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {formOpen && (
        <ProductFormModal
          product={editProduct}
          categories={allCats}
          showToast={showToast}
          onClose={() => setFormOpen(false)}
          onSaved={() => {
            setFormOpen(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function ProductFormModal({ product, categories, showToast, onClose, onSaved }) {
  const [name, setName] = useState(product?.name || '');
  const [price, setPrice] = useState(product ? (product.price_cents / 100).toFixed(2) : '');
  const [categoryId, setCategoryId] = useState(product?.category_id || categories[0]?.id || '');
  const [available, setAvailable] = useState(product ? product.available : true);
  const [optionsText, setOptionsText] = useState(
    product ? JSON.stringify(product.options || [], null, 2) : '[]'
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    if (saving) return;
    setError('');
    const cents = Math.round((parseFloat(price) || 0) * 100);
    if (!name.trim()) {
      setError('Name is required.');
      return;
    }
    if (!categoryId) {
      setError('Pick a category.');
      return;
    }
    let options;
    try {
      options = JSON.parse(optionsText || '[]');
      if (!Array.isArray(options)) throw new Error('Options must be a JSON array.');
    } catch (err) {
      setError(`Options JSON invalid: ${err.message}`);
      return;
    }

    const payload = {
      product: {
        name: name.trim(),
        price_cents: cents,
        category_id: Number(categoryId),
        options,
        available,
      },
    };

    setSaving(true);
    try {
      if (product) await putJson(`/api/products/${product.id}`, payload);
      else await postJson('/api/products', payload);
      showToast(product ? 'Product updated' : 'Product added');
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal title={product ? 'Edit product' : 'Add product'} onClose={saving ? undefined : onClose}>
      <div className="form-grid">
        <label className="label">
          Name
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="label">
          Price
          <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="label">
          Category
          <select className="input input-select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="label checkbox-label">
          <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
          Available for sale
        </label>
        <label className="label full-span">
          Options (JSON)
          <textarea
            className="input textarea"
            rows={7}
            value={optionsText}
            onChange={(e) => setOptionsText(e.target.value)}
            placeholder='[{"name":"Size","choices":[{"label":"Regular","price_delta_cents":0},{"label":"Large","price_delta_cents":50}]}]'
          />
        </label>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save product'}
        </button>
      </div>
    </Modal>
  );
}

// ── Settings ──────────────────────────────────────────────────────────

function SettingsScreen({ settings, defaultPin, showToast, onSaved }) {
  const [form, setForm] = useState({
    cafe_name: settings.cafe_name || '',
    receipt_header: settings.receipt_header || '',
    receipt_footer: settings.receipt_footer || '',
    currency_symbol: settings.currency_symbol || '₱',
    currency_code: settings.currency_code || 'PHP',
    tax_rate: settings.tax_rate ?? 0,
    prices_include_tax: Boolean(settings.prices_include_tax),
    store_open: settings.store_open !== false,
  });
  const [newPin, setNewPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    if (saving) return;
    const rate = Number(form.tax_rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      setError('Tax rate must be between 0 and 100.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await putJson('/api/settings', {
        settings: { ...form, tax_rate: rate },
        new_pin: newPin || undefined,
      });
      onSaved(res.settings, res.admin_pin_is_default);
      setNewPin('');
      showToast('Settings saved');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="screen screen-narrow">
      <div className="screen-head">
        <h2>Settings</h2>
      </div>

      {defaultPin && (
        <div className="pin-warning-inline">
          This register is still using the default PIN 1234. Set your own PIN below so only staff
          can open it.
        </div>
      )}

      <div className="form-grid">
        <label className="label">
          Cafe name
          <input className="input" value={form.cafe_name} onChange={(e) => set('cafe_name', e.target.value)} />
        </label>
        <label className="label">
          Currency symbol
          <input className="input" value={form.currency_symbol} onChange={(e) => set('currency_symbol', e.target.value)} />
        </label>
        <label className="label">
          Currency code
          <input className="input" value={form.currency_code} onChange={(e) => set('currency_code', e.target.value)} />
        </label>
        <label className="label">
          Tax rate (%)
          <input
            className="input"
            inputMode="decimal"
            value={form.tax_rate}
            onChange={(e) => set('tax_rate', e.target.value)}
          />
        </label>
        <label className="label full-span">
          Receipt header (up to 2 lines)
          <textarea
            className="input textarea"
            rows={2}
            value={form.receipt_header}
            onChange={(e) => set('receipt_header', e.target.value)}
          />
        </label>
        <label className="label full-span">
          Receipt footer (up to 2 lines)
          <textarea
            className="input textarea"
            rows={2}
            value={form.receipt_footer}
            onChange={(e) => set('receipt_footer', e.target.value)}
          />
        </label>
        <label className="label checkbox-label full-span">
          <input
            type="checkbox"
            checked={form.prices_include_tax}
            onChange={(e) => set('prices_include_tax', e.target.checked)}
          />
          Menu prices already include tax
        </label>
        <label className="label checkbox-label full-span">
          <input
            type="checkbox"
            checked={form.store_open}
            onChange={(e) => set('store_open', e.target.checked)}
          />
          Accepting online pickup orders
        </label>
        <label className="label">
          New admin PIN (optional)
          <input
            className="input"
            inputMode="numeric"
            placeholder="4–6 digits"
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
          />
        </label>
      </div>
      <p className="muted small-note">Changing the PIN signs out any other device that is still open.</p>

      {error && <p className="error-text">{error}</p>}

      <button className="btn btn-primary" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save settings'}
      </button>
    </div>
  );
}
