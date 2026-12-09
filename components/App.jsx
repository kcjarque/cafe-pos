'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import OptionsModal from './OptionsModal';
import Icon from './Icon';
import ProductPhoto from './ProductPhoto';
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

const METHOD_NAME = { cash: 'Cash', card: 'Card', other: 'Other' };
const METHOD_ICON = { cash: 'cash', card: 'card', other: 'other' };

function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function prettyDate(dateStr) {
  const today = localDateStr();
  if (dateStr === today) return 'Today';
  if (dateStr === shiftDate(today, -1)) return 'Yesterday';
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function longToday() {
  return new Date().toLocaleDateString('en-PH', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Manila',
  });
}

function itemCount(lines) {
  return lines.reduce((a, l) => a + l.quantity, 0);
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// ── App ───────────────────────────────────────────────────────────────

export default function App() {
  const [signedIn, setSignedIn] = useState(null);
  const [defaultPin, setDefaultPin] = useState(false);
  const [cafeName, setCafeName] = useState(FALLBACK_SETTINGS.cafe_name);
  const [boot, setBoot] = useState('loading');
  const [bootError, setBootError] = useState('');
  const [view, setView] = useState('order');
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [cart, setCart] = useState([]);
  const [optionsTarget, setOptionsTarget] = useState(null);
  const [lastChoices, setLastChoices] = useState({});
  const [noteTarget, setNoteTarget] = useState(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [openOrders, setOpenOrders] = useState(0);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cafe-pos-cart:v2');
      if (saved) setCart(JSON.parse(saved));
      const choices = localStorage.getItem('cafe-pos-last-choices:v1');
      if (choices) setLastChoices(JSON.parse(choices));
    } catch {
      /* ignore corrupt storage */
    }
    getJson('/api/auth/session')
      .then((session) => {
        setDefaultPin(session.admin_pin_is_default);
        if (session.cafe_name) setCafeName(session.cafe_name);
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

  const refreshOpenCount = useCallback(() => {
    getJson(`/api/summary?date=${localDateStr()}`)
      .then((d) => setOpenOrders(d.open_count || 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!signedIn || boot !== 'ready') return undefined;
    refreshOpenCount();
    const id = setInterval(refreshOpenCount, 20000);
    return () => clearInterval(id);
  }, [signedIn, boot, refreshOpenCount]);

  useEffect(() => {
    try {
      localStorage.setItem('cafe-pos-cart:v2', JSON.stringify(cart));
    } catch {
      /* storage full or unavailable */
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem('cafe-pos-last-choices:v1', JSON.stringify(lastChoices));
    } catch {
      /* ignore */
    }
  }, [lastChoices]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3200);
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
      const next = { ...FALLBACK_SETTINGS, ...settingsData.settings };
      setSettings(next);
      setCafeName(next.cafe_name);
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
    setToast({ msg, type, id: Date.now() });
  }

  function addToCart(product, selections, quantity) {
    const chosen = (product.options || []).map((g, i) => g.choices[selections[i] ?? 0]).filter(Boolean);
    const delta = chosen.reduce((a, c) => a + (c.price_delta_cents || 0), 0);
    const label = chosen.map((c) => c.label).join(' · ');
    const key = `${product.id}|${(selections || []).join(',')}`;
    const qty = Math.max(1, quantity || 1);
    if (product.options && product.options.length) {
      setLastChoices((prev) => ({ ...prev, [product.id]: selections }));
    }
    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: Math.min(99, l.quantity + qty) } : l));
      }
      if (prev.length >= 50) {
        showToast('An order can hold up to 50 lines', 'err');
        return prev;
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
        .map((l) => (l.key === key ? { ...l, quantity: Math.min(99, l.quantity + delta) } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  function removeLine(key) {
    setCart((prev) => prev.filter((l) => l.key !== key));
  }

  function saveLineNote(key, note) {
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, note: note.trim() || null } : l)));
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
    setCart([]);
    return order;
  }

  if (signedIn === null || (signedIn && boot === 'loading')) {
    return <Splash />;
  }

  if (!signedIn) {
    return <SignInScreen cafeName={cafeName} defaultPin={defaultPin} onSignIn={signIn} />;
  }

  if (boot === 'error') {
    return (
      <div className="center-page">
        <div className="state-card">
          <span className="state-icon state-icon-err">
            <Icon name="alert" size={26} />
          </span>
          <h1>The register could not load</h1>
          <p>{bootError || 'Check that the counter laptop is on and connected, then try again.'}</p>
          <button className="btn btn-primary btn-lg" onClick={loadData}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const liveTotals = computeTotals(cart, settings);

  return (
    <div className="pos">
      <Rail view={view} onNavigate={setView} settings={settings} onSignOut={signOut} openCount={openOrders} />

      <main className="pos-main" id="main">
        {defaultPin && view !== 'settings' && (
          <div className="pin-banner" role="note">
            <Icon name="lock" size={18} />
            <span>
              <strong>Default PIN in use.</strong> Anyone who knows 1234 can open this register.
            </span>
            <button className="btn btn-sm btn-warn" onClick={() => setView('settings')}>
              Set a PIN
            </button>
          </div>
        )}

        {view === 'order' && (
          <OrderScreen
            categories={categories}
            products={products}
            settings={settings}
            cart={cart}
            totals={liveTotals}
            onChangeQty={changeQty}
            onRemove={removeLine}
            onNote={(line) => setNoteTarget(line)}
            onClear={() => {
              setCart([]);
              showToast('Order cleared');
            }}
            onOpenOptions={setOptionsTarget}
            onQuickAdd={(p) => addToCart(p, [], 1)}
            onCharge={() => setPaymentOpen(true)}
          />
        )}
        {view === 'history' && (
          <OrdersScreen settings={settings} showToast={showToast} onChanged={refreshOpenCount} />
        )}
        {view === 'summary' && <TodayScreen settings={settings} onOpenOrders={() => setView('history')} />}
        {view === 'menu' && (
          <MenuAdmin settings={settings} showToast={showToast} onChanged={reloadMenu} />
        )}
        {view === 'settings' && (
          <SettingsScreen
            settings={settings}
            defaultPin={defaultPin}
            showToast={showToast}
            onSaved={(next, stillDefault) => {
              const merged = { ...FALLBACK_SETTINGS, ...next };
              setSettings(merged);
              setCafeName(merged.cafe_name);
              setDefaultPin(stillDefault);
            }}
          />
        )}
      </main>

      {optionsTarget && (
        <OptionsModal
          product={optionsTarget}
          settings={settings}
          initialSelections={lastChoices[optionsTarget.id]}
          onClose={() => setOptionsTarget(null)}
          onAdd={(choices, qty) => {
            addToCart(optionsTarget, choices, qty);
            setOptionsTarget(null);
          }}
        />
      )}

      {noteTarget && (
        <NoteSheet
          line={noteTarget}
          onClose={() => setNoteTarget(null)}
          onSave={(note) => {
            saveLineNote(noteTarget.key, note);
            setNoteTarget(null);
          }}
        />
      )}

      {paymentOpen && (
        <PaymentModal
          settings={settings}
          total={liveTotals.total}
          count={itemCount(cart)}
          onClose={() => setPaymentOpen(false)}
          onConfirm={handleConfirmPayment}
        />
      )}

      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={`toast ${toast.type === 'err' ? 'toast-err' : ''}`}>
            <Icon name={toast.type === 'err' ? 'alert' : 'check'} size={18} />
            <span>{toast.msg}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Splash() {
  return (
    <div className="center-page splash" aria-busy="true">
      <img src="/brand/bosslabs-cafe-mark.svg" alt="" width="64" height="64" className="splash-logo" />
      <span className="sr-only">Loading the register</span>
    </div>
  );
}

// ── Navigation rail ───────────────────────────────────────────────────

const NAV_ITEMS = [
  ['order', 'Order', 'order'],
  ['history', 'Orders', 'receipt'],
  ['summary', 'Today', 'chart'],
  ['menu', 'Menu', 'menu'],
  ['settings', 'Settings', 'settings'],
];

function Rail({ view, onNavigate, settings, onSignOut, openCount }) {
  return (
    <nav className="rail" aria-label="Register">
      <div className="rail-brand" title={settings.cafe_name}>
        <img src="/brand/bosslabs-cafe-tile.svg" alt={settings.cafe_name} width="40" height="40" />
      </div>
      <ul className="rail-list">
        {NAV_ITEMS.map(([key, label, icon]) => (
          <li key={key}>
            <button
              className={`rail-item ${view === key ? 'is-active' : ''}`}
              aria-current={view === key ? 'page' : undefined}
              onClick={() => onNavigate(key)}
            >
              <span className="rail-icon">
                <Icon name={icon} size={22} />
                {key === 'history' && openCount > 0 && (
                  <span className="rail-badge" aria-label={`${openCount} pickup orders waiting`}>
                    {openCount}
                  </span>
                )}
              </span>
              <span className="rail-label">{label}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="rail-foot">
        <a className="rail-item rail-item-sm" href="/" target="_blank" rel="noreferrer">
          <span className="rail-icon">
            <Icon name="store" size={20} />
          </span>
          <span className="rail-label">Store</span>
        </a>
        <button className="rail-item rail-item-sm" onClick={onSignOut}>
          <span className="rail-icon">
            <Icon name="lock" size={20} />
          </span>
          <span className="rail-label">Lock</span>
        </button>
      </div>
    </nav>
  );
}

// ── Sign in ───────────────────────────────────────────────────────────

const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

function SignInScreen({ cafeName, defaultPin, onSignIn }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);

  const submit = useCallback(
    async (value) => {
      const code = value ?? pin;
      if (busy || code.length < 4) return;
      setBusy(true);
      setError('');
      try {
        await onSignIn(code);
      } catch (err) {
        setError(err.status === 429 ? err.message : err.message || 'That PIN did not match. Try again.');
        setPin('');
        setShake((s) => s + 1);
        setBusy(false);
      }
    },
    [busy, pin, onSignIn]
  );

  const press = useCallback(
    (key) => {
      if (busy) return;
      setError('');
      if (key === 'back') setPin((p) => p.slice(0, -1));
      else if (key === 'clear') setPin('');
      else setPin((p) => (p.length < 6 ? p + key : p));
    },
    [busy]
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Escape') press('clear');
      else if (e.key === 'Enter') submit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, submit]);

  return (
    <div className="signin">
      <section className="signin-brand" aria-hidden="true">
        <div className="signin-photo" />
        <div className="signin-brand-copy">
          <img src="/brand/bosslabs-cafe-mark.svg" alt="" width="56" height="56" />
          <p className="signin-cafe">{cafeName}</p>
          <p className="signin-date">{longToday()}</p>
        </div>
      </section>

      <section className="signin-panel">
        <form
          className="signin-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <img className="signin-mark-mobile" src="/brand/bosslabs-cafe-mark.svg" alt="" width="48" height="48" />
          <h1 className="signin-title">Unlock register</h1>
          <p className="signin-sub">Enter your staff PIN</p>

          <div
            key={shake}
            className={`pin-dots ${shake ? 'is-shake' : ''}`}
            role="img"
            aria-label={`${pin.length} of up to 6 digits entered`}
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className={`pin-dot ${i < pin.length ? 'is-on' : ''} ${i >= 4 ? 'is-opt' : ''}`} />
            ))}
          </div>

          <p className={`signin-msg ${error ? 'is-err' : ''}`} role="alert">
            {error || (defaultPin ? 'First time? The default PIN is 1234 — change it in Settings.' : ' ')}
          </p>

          <div className="pinpad">
            {PAD_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                className={`pin-key ${k === 'clear' || k === 'back' ? 'pin-key-fn' : ''}`}
                onClick={() => press(k)}
                aria-label={k === 'back' ? 'Delete last digit' : k === 'clear' ? 'Clear PIN' : k}
              >
                {k === 'back' ? <Icon name="delete" size={24} /> : k === 'clear' ? 'Clear' : k}
              </button>
            ))}
          </div>

          <button className="btn btn-primary btn-xl btn-block" type="submit" disabled={busy || pin.length < 4}>
            {busy ? 'Unlocking…' : 'Unlock'}
          </button>
          <a className="signin-link" href="/">
            Go to the customer storefront
          </a>
        </form>
      </section>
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
  const [activeCat, setActiveCat] = useState('all');
  const [query, setQuery] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [bumped, setBumped] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (activeCat === 'all' || categories.some((c) => c.id === activeCat)) return;
    setActiveCat('all');
  }, [categories, activeCat]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && !document.querySelector('.dlg')) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const catOrder = new Map(categories.map((c, i) => [c.id, i]));
    return products
      .filter((p) => (q ? p.name.toLowerCase().includes(q) : activeCat === 'all' || p.category_id === activeCat))
      .sort((a, b) => (catOrder.get(a.category_id) ?? 0) - (catOrder.get(b.category_id) ?? 0));
  }, [products, categories, activeCat, q]);

  const inCart = useMemo(() => {
    const m = new Map();
    cart.forEach((l) => m.set(l.product_id, (m.get(l.product_id) || 0) + l.quantity));
    return m;
  }, [cart]);

  const count = itemCount(cart);

  function tap(p) {
    if (!p.available) return;
    if (p.options && p.options.length) onOpenOptions(p);
    else {
      onQuickAdd(p);
      setBumped(p.id);
      setTimeout(() => setBumped((b) => (b === p.id ? null : b)), 380);
    }
  }

  return (
    <div className="order">
      <section className="order-menu" aria-label="Menu">
        <header className="order-head">
          <label className="search">
            <Icon name="search" size={20} />
            <span className="sr-only">Search menu</span>
            <input
              ref={searchRef}
              type="search"
              placeholder="Search drinks and food"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
            {query && (
              <button className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">
                <Icon name="close" size={16} />
              </button>
            )}
          </label>
        </header>

        <div className="tabs" role="tablist" aria-label="Categories">
          {[{ id: 'all', name: 'All' }, ...categories].map((c) => {
            const n = c.id === 'all' ? products.length : products.filter((p) => p.category_id === c.id).length;
            const active = !q && activeCat === c.id;
            return (
              <button
                key={c.id}
                role="tab"
                aria-selected={active}
                className={`tab ${active ? 'is-active' : ''}`}
                onClick={() => {
                  setQuery('');
                  setActiveCat(c.id);
                }}
              >
                {c.name}
                <span className="tab-count">{n}</span>
              </button>
            );
          })}
        </div>

        <div className="tiles">
          {visible.map((p) => {
            const n = inCart.get(p.id) || 0;
            const hasOpts = p.options && p.options.length > 0;
            return (
              <button
                key={p.id}
                className={`tile ${p.available ? '' : 'is-soldout'} ${n ? 'is-incart' : ''} ${bumped === p.id ? 'is-bump' : ''}`}
                onClick={() => tap(p)}
                disabled={!p.available}
                aria-label={`${p.name}, ${money(p.price_cents, settings)}${hasOpts ? ', has options' : ''}${
                  p.available ? '' : ', sold out'
                }${n ? `, ${n} in order` : ''}`}
              >
                <ProductPhoto name={p.name} className="tile-photo" />
                {n > 0 && <span className="tile-count tnum">{n}</span>}
                {!p.available && <span className="tile-soldout">Sold out</span>}
                <span className="tile-body">
                  <span className="tile-name">{p.name}</span>
                  <span className="tile-meta">
                    <span className="tile-price tnum">{money(p.price_cents, settings)}</span>
                    {hasOpts && <span className="tile-opts">{p.options.map((g) => g.name).join(' · ')}</span>}
                  </span>
                </span>
              </button>
            );
          })}
          {!visible.length && (
            <div className="empty empty-wide">
              <span className="empty-icon">
                <Icon name="search" size={24} />
              </span>
              <p className="empty-title">{q ? `Nothing matches “${query}”` : 'No products in this category'}</p>
              <p className="empty-text">
                {q ? 'Check the spelling, or clear the search to see everything.' : 'Add products in Menu.'}
              </p>
              {q && (
                <button className="btn btn-secondary" onClick={() => setQuery('')}>
                  Clear search
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      <aside className={`ticket ${sheetOpen ? 'is-open' : ''}`} aria-label="Current order">
        <button className="ticket-scrim" aria-label="Close order" onClick={() => setSheetOpen(false)} tabIndex={-1} />
        <div className="ticket-panel">
          <header className="ticket-head">
            <div>
              <h2 className="ticket-title">Current order</h2>
              <p className="ticket-sub">{count ? plural(count, 'item') : 'Walk-in · new order'}</p>
            </div>
            <div className="ticket-head-actions">
              {cart.length > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={onClear}>
                  <Icon name="trash" size={18} />
                  Clear
                </button>
              )}
              <button className="icon-btn ticket-close" onClick={() => setSheetOpen(false)} aria-label="Close order">
                <Icon name="chevronDown" size={22} />
              </button>
            </div>
          </header>

          <div className="ticket-lines">
            {cart.length === 0 && (
              <div className="empty">
                <span className="empty-icon">
                  <Icon name="order" size={26} />
                </span>
                <p className="empty-title">No items yet</p>
                <p className="empty-text">Tap a drink or pastry to start the order.</p>
              </div>
            )}
            <ul>
              {cart.map((l) => (
                <li key={l.key} className="line">
                  <div className="line-main">
                    <span className="line-name">
                      {l.product_name}
                      {l.quantity > 1 && <span className="line-x tnum"> ×{l.quantity}</span>}
                    </span>
                    <span className="line-total tnum">{money(lineTotal(l), settings)}</span>
                  </div>
                  {l.options_label && <p className="line-opts">{l.options_label}</p>}
                  {l.note && (
                    <p className="line-note">
                      <Icon name="note" size={14} />
                      {l.note}
                    </p>
                  )}
                  <div className="line-actions">
                    <div className="stepper" role="group" aria-label={`Quantity of ${l.product_name}`}>
                      <button onClick={() => onChangeQty(l.key, -1)} aria-label={l.quantity === 1 ? `Remove ${l.product_name}` : 'Decrease'}>
                        <Icon name={l.quantity === 1 ? 'trash' : 'minus'} size={18} />
                      </button>
                      <output className="tnum">{l.quantity}</output>
                      <button onClick={() => onChangeQty(l.key, 1)} aria-label="Increase">
                        <Icon name="plus" size={18} />
                      </button>
                    </div>
                    <span className="line-unit tnum">{money(l.unit_price_cents, settings)} each</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => onNote(l)}>
                      <Icon name="note" size={17} />
                      {l.note ? 'Edit note' : 'Note'}
                    </button>
                    <button className="icon-btn icon-btn-danger" onClick={() => onRemove(l.key)} aria-label={`Remove ${l.product_name}`}>
                      <Icon name="close" size={18} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <footer className="ticket-foot">
            <dl className="totals">
              <div>
                <dt>Subtotal</dt>
                <dd className="tnum">{money(totals.subtotal, settings)}</dd>
              </div>
              {(Number(settings.tax_rate) > 0 || totals.tax > 0) && (
                <div>
                  <dt>
                    Tax {settings.prices_include_tax ? 'included' : ''} ({Number(settings.tax_rate)}%)
                  </dt>
                  <dd className="tnum">{money(totals.tax, settings)}</dd>
                </div>
              )}
              <div className="totals-grand">
                <dt>Total</dt>
                <dd className="tnum">{money(totals.total, settings)}</dd>
              </div>
            </dl>
            <button
              className="btn btn-primary btn-charge"
              disabled={!cart.length}
              onClick={() => {
                setSheetOpen(false);
                onCharge();
              }}
            >
              {cart.length ? (
                <>
                  <span>Charge</span>
                  <span className="tnum">{money(totals.total, settings)}</span>
                </>
              ) : (
                'Add items to charge'
              )}
            </button>
          </footer>
        </div>
      </aside>

      {count > 0 && (
        <button className="reviewbar" onClick={() => setSheetOpen(true)}>
          <span className="reviewbar-count tnum">{count}</span>
          <span className="reviewbar-label">Review order</span>
          <span className="reviewbar-total tnum">{money(totals.total, settings)}</span>
        </button>
      )}
    </div>
  );
}

// ── Note sheet ────────────────────────────────────────────────────────

const NOTE_PRESETS = ['Extra hot', 'Less ice', 'No ice', 'Less sweet', 'No sugar', 'Extra shot', 'For here', 'To go'];

function NoteSheet({ line, onClose, onSave }) {
  const [note, setNote] = useState(line.note || '');
  const parts = note
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  function togglePreset(p) {
    const has = parts.some((x) => x.toLowerCase() === p.toLowerCase());
    const next = has ? parts.filter((x) => x.toLowerCase() !== p.toLowerCase()) : [...parts, p];
    setNote(next.join(', ').slice(0, 120));
  }

  return (
    <Modal
      title={`Note for ${line.product_name}`}
      subtitle={line.options_label || 'Shows on the receipt and the barista ticket'}
      onClose={onClose}
      size="sm"
      footer={
        <div className="foot-row">
          {line.note && (
            <button className="btn btn-ghost btn-danger-text" onClick={() => onSave('')}>
              Remove note
            </button>
          )}
          <span className="spacer" />
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => onSave(note)}>
            Save note
          </button>
        </div>
      }
    >
      <div className="chips">
        {NOTE_PRESETS.map((p) => {
          const on = parts.some((x) => x.toLowerCase() === p.toLowerCase());
          return (
            <button key={p} className={`chip ${on ? 'is-active' : ''}`} aria-pressed={on} onClick={() => togglePreset(p)}>
              {on && <Icon name="check" size={16} />}
              {p}
            </button>
          );
        })}
      </div>
      <label className="field">
        <span className="field-label">Custom note</span>
        <textarea
          className="input textarea"
          rows={3}
          maxLength={120}
          value={note}
          data-autofocus
          placeholder="e.g. Oat milk on the side"
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onSave(note);
            }
          }}
        />
        <span className="field-hint tnum">{note.length}/120</span>
      </label>
    </Modal>
  );
}

// ── Payment ───────────────────────────────────────────────────────────

function suggestTenders(totalCents) {
  const pesos = Math.ceil(totalCents / 100);
  const ups = [50, 100, 500, 1000].map((step) => Math.ceil(pesos / step) * step);
  const bills = [100, 200, 500, 1000];
  const all = [...new Set([...ups, ...bills])].filter((v) => v * 100 > totalCents).sort((a, b) => a - b);
  return all.slice(0, 4).map((v) => v * 100);
}

const CASH_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'back'];

function PayPanel({ total, settings, onSubmit, onCancel }) {
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);

  const tenderedCents = Math.round((parseFloat(tendered) || 0) * 100);
  const change = tenderedCents - total;
  const cashOk = tenderedCents >= total && tendered !== '';
  const ready = method !== 'cash' || cashOk;
  const tenders = useMemo(() => suggestTenders(total), [total]);

  function key(k) {
    setError('');
    setTendered((t) => {
      if (k === 'back') return t.slice(0, -1);
      const next = `${t}${k}`.replace(/^0+(?=\d)/, '');
      if (next.replace('.', '').length > 7) return t;
      return next;
    });
  }

  async function submit() {
    if (lock.current || submitting) return;
    if (method === 'cash' && !cashOk) {
      setError(`Cash received must be at least ${money(total, settings)}.`);
      return;
    }
    lock.current = true;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit({
        payment_method: method,
        cash_tendered_cents: method === 'cash' ? tenderedCents : undefined,
      });
    } catch (err) {
      setError(err.message || 'The payment could not be saved. Try again.');
      setSubmitting(false);
      // Brief cooldown prevents an accidental double tap from firing twice.
      setTimeout(() => {
        lock.current = false;
      }, 600);
    }
  }

  const confirmText =
    method === 'cash'
      ? cashOk
        ? `Confirm cash · change ${money(change, settings)}`
        : `Enter at least ${money(total, settings)}`
      : method === 'card'
        ? `Card approved · record ${money(total, settings)}`
        : `Record ${money(total, settings)} as other`;

  return (
    <div className="pay">
      <div className="pay-total">
        <span className="pay-total-label">Amount due</span>
        <span className="pay-total-value tnum">{money(total, settings)}</span>
      </div>

      <div className="segmented" role="radiogroup" aria-label="Payment method">
        {['cash', 'card', 'other'].map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={method === m}
            className={`seg ${method === m ? 'is-active' : ''}`}
            onClick={() => {
              setMethod(m);
              setError('');
            }}
            disabled={submitting}
          >
            <Icon name={METHOD_ICON[m]} size={22} />
            {m === 'card' ? 'Card terminal' : METHOD_NAME[m]}
          </button>
        ))}
      </div>

      {method === 'cash' && (
        <div className="cash">
          <div className="cash-display">
            <label className="cash-field">
              <span className="cash-field-label">Cash received</span>
              <span className="cash-field-input">
                <span className="cash-sym">{settings.currency_symbol || '₱'}</span>
                <input
                  inputMode="none"
                  className="tnum"
                  value={tendered}
                  placeholder="0"
                  aria-label="Cash received"
                  onChange={(e) => {
                    setError('');
                    setTendered(e.target.value.replace(/[^\d.]/g, ''));
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  data-autofocus
                />
              </span>
            </label>
            <div className={`cash-change ${cashOk ? 'is-ok' : ''}`} aria-live="polite">
              <span className="cash-field-label">Change due</span>
              <span className="cash-change-value tnum">{cashOk ? money(change, settings) : '—'}</span>
            </div>
          </div>

          <div className="tenders">
            <button className={`tender ${tenderedCents === total ? 'is-active' : ''}`} onClick={() => setTendered((total / 100).toFixed(2).replace(/\.00$/, ''))}>
              Exact
            </button>
            {tenders.map((c) => (
              <button
                key={c}
                className={`tender tnum ${tenderedCents === c ? 'is-active' : ''}`}
                onClick={() => setTendered(String(c / 100))}
              >
                {money(c, settings)}
              </button>
            ))}
          </div>

          <div className="cashpad" aria-label="Keypad">
            {CASH_KEYS.map((k) => (
              <button key={k} className="cashpad-key tnum" onClick={() => key(k)} aria-label={k === 'back' ? 'Delete' : k}>
                {k === 'back' ? <Icon name="delete" size={22} /> : k}
              </button>
            ))}
          </div>
        </div>
      )}

      {method === 'card' && (
        <div className="pay-instruct">
          <span className="pay-instruct-icon">
            <Icon name="card" size={28} />
          </span>
          <div>
            <p className="pay-instruct-title">Charge {money(total, settings)} on the card terminal</p>
            <p className="pay-instruct-text">Wait for “Approved” on the terminal, then record it here. Nothing is charged by this app.</p>
          </div>
        </div>
      )}
      {method === 'other' && (
        <div className="pay-instruct">
          <span className="pay-instruct-icon">
            <Icon name="other" size={28} />
          </span>
          <div>
            <p className="pay-instruct-title">GCash, bank transfer, or comp</p>
            <p className="pay-instruct-text">Check the transfer has landed before recording. Counted under “Other” in Today.</p>
          </div>
        </div>
      )}

      {error && (
        <p className="form-error" role="alert">
          <Icon name="alert" size={18} />
          {error}
        </p>
      )}

      <div className="pay-actions">
        <button className="btn btn-secondary btn-xl" onClick={onCancel} disabled={submitting}>
          Back
        </button>
        <button
          className={`btn btn-xl ${ready ? 'btn-primary' : 'btn-muted'} pay-confirm`}
          onClick={submit}
          aria-disabled={!ready || submitting}
          disabled={submitting}
        >
          {submitting ? 'Saving…' : confirmText}
        </button>
      </div>
    </div>
  );
}

function PaymentModal({ settings, total: initialTotal, count, onClose, onConfirm }) {
  const [total] = useState(initialTotal);
  const [order, setOrder] = useState(null);

  if (order) {
    return (
      <Modal title={`Order ${orderNo(order.order_number)} paid`} hideTitle onClose={onClose} size="lg" initialFocus=".success-new">
        <PaidSuccess order={order} settings={settings} onDone={onClose} />
      </Modal>
    );
  }

  return (
    <Modal title="Take payment" subtitle={`${plural(count, 'item')} · walk-in`} onClose={onClose} size="md" className="pay-dlg">
      <PayPanel
        total={total}
        settings={settings}
        onCancel={onClose}
        onSubmit={async (extra) => {
          const o = await onConfirm(extra);
          setOrder(o);
        }}
      />
    </Modal>
  );
}

function PaidSuccess({ order, settings, onDone, doneLabel = 'New order' }) {
  const cash = order.payment_method === 'cash';
  return (
    <div className="success">
      <div className="success-main">
        <span className="success-check">
          <Icon name="check" size={34} strokeWidth={2.4} />
        </span>
        <p className="success-kicker">Paid · {METHOD_NAME[order.payment_method] || 'Paid'}</p>
        <h2 className="success-title tnum">Order {orderNo(order.order_number)}</h2>
        {cash ? (
          <div className="success-change">
            <span>Give change</span>
            <strong className="tnum">{money(order.change_cents, settings)}</strong>
            <small className="tnum">
              from {money(order.cash_tendered_cents, settings)} cash for {money(order.total_cents, settings)}
            </small>
          </div>
        ) : (
          <div className="success-change success-change-quiet">
            <span>Total recorded</span>
            <strong className="tnum">{money(order.total_cents, settings)}</strong>
          </div>
        )}
        <div className="success-actions">
          <button className="btn btn-secondary btn-xl" onClick={() => window.print()}>
            <Icon name="printer" size={20} />
            Print receipt
          </button>
          <button className="btn btn-primary btn-xl success-new" onClick={onDone}>
            {doneLabel}
          </button>
        </div>
      </div>
      <div className="success-receipt">
        <Receipt order={order} settings={settings} />
      </div>
    </div>
  );
}

// ── Receipt ───────────────────────────────────────────────────────────

function Receipt({ order, settings, preview = false }) {
  const rate = Number(settings.tax_rate) || 0;
  const headerLines = String(settings.receipt_header || '').split('\n').filter(Boolean);
  const footerLines = String(settings.receipt_footer || '').split('\n').filter(Boolean);

  return (
    <div className={`receipt ${preview ? 'receipt-preview' : ''}`}>
      <div className="r-center r-strong">{settings.cafe_name}</div>
      {headerLines.map((l, i) => (
        <div key={i} className="r-center">
          {l}
        </div>
      ))}
      <div className="r-div" />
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
      <div className="r-div" />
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
      <div className="r-div" />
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
      <div className="r-div" />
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
      <div className="r-div" />
      {footerLines.map((l, i) => (
        <div key={i} className="r-center">
          {l}
        </div>
      ))}
      {order.status === 'voided' && <div className="r-center r-void">VOIDED</div>}
    </div>
  );
}

// ── Orders (history) ──────────────────────────────────────────────────

function statusInfo(o) {
  if (o.status === 'voided') return { label: 'Voided', cls: 'st-void' };
  if (o.status === 'paid') return { label: METHOD_NAME[o.payment_method] || 'Paid', cls: 'st-paid', icon: METHOD_ICON[o.payment_method] };
  if (o.ready_at) return { label: 'Ready', cls: 'st-ready' };
  return { label: 'Preparing', cls: 'st-open' };
}

function DateStepper({ date, onChange }) {
  const today = localDateStr();
  return (
    <div className="datestep">
      <button className="icon-btn" onClick={() => onChange(shiftDate(date, -1))} aria-label="Previous day">
        <Icon name="chevronLeft" size={20} />
      </button>
      <label className="datestep-label">
        <span>{prettyDate(date)}</span>
        <input
          type="date"
          value={date}
          max={today}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          aria-label="Pick a date"
        />
      </label>
      <button
        className="icon-btn"
        onClick={() => onChange(shiftDate(date, 1))}
        aria-label="Next day"
        disabled={date >= today}
      >
        <Icon name="chevronRight" size={20} />
      </button>
    </div>
  );
}

function OrdersScreen({ settings, showToast, onChanged }) {
  const [date, setDate] = useState(localDateStr());
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [detailId, setDetailId] = useState(null);
  const [settleOrder, setSettleOrder] = useState(null);
  const [confirmVoid, setConfirmVoid] = useState(null);
  const [status, setStatus] = useState('all');
  const [method, setMethod] = useState('all');
  const [busyId, setBusyId] = useState(null);

  const isToday = date === localDateStr();

  useEffect(() => {
    let alive = true;
    setError('');
    if (!orders.length) setLoading(true);
    getJson(`/api/orders?date=${date}`)
      .then((data) => {
        if (alive) setOrders(data.orders);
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

  useEffect(() => {
    if (!isToday) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), 20000);
    return () => clearInterval(id);
  }, [isToday]);

  function refresh() {
    setTick((t) => t + 1);
    onChanged();
  }

  async function voidOrder(order) {
    try {
      await postJson(`/api/orders/${order.id}/void`, {});
      showToast(order.status === 'open' ? `Order ${orderNo(order.order_number)} cancelled` : `Order ${orderNo(order.order_number)} voided`);
      setConfirmVoid(null);
      setDetailId(null);
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function markReady(order) {
    if (busyId) return;
    setBusyId(order.id);
    try {
      await postJson(`/api/orders/${order.id}/ready`, {});
      showToast(`${order.customer_name || orderNo(order.order_number)} — marked ready`);
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    } finally {
      setBusyId(null);
    }
  }

  const queue = orders
    .filter((o) => o.status === 'open')
    .sort((a, b) => Number(Boolean(a.ready_at)) - Number(Boolean(b.ready_at)) || a.order_number - b.order_number);
  const closed = orders
    .filter((o) => o.status !== 'open')
    .filter((o) => status === 'all' || o.status === status)
    .filter((o) => method === 'all' || (o.status === 'paid' && o.payment_method === method) || (o.status === 'voided' && o.payment_method === method))
    .sort((a, b) => b.order_number - a.order_number);
  const detail = orders.find((o) => o.id === detailId) || null;
  const paidCount = orders.filter((o) => o.status === 'paid').length;
  const voidCount = orders.filter((o) => o.status === 'voided').length;

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <h1 className="screen-title">Orders</h1>
          <p className="screen-sub">
            {loading ? 'Loading…' : `${plural(orders.length, 'order')}${queue.length ? ` · ${queue.length} awaiting pickup` : ''}`}
          </p>
        </div>
        <DateStepper date={date} onChange={setDate} />
      </header>

      {error && (
        <div className="banner banner-err" role="alert">
          <Icon name="alert" size={18} />
          <span>{error}</span>
          <button className="btn btn-sm btn-secondary" onClick={() => setTick((t) => t + 1)}>
            Retry
          </button>
        </div>
      )}

      {queue.length > 0 && (
        <section className="queue" aria-labelledby="queue-h">
          <div className="section-head">
            <h2 id="queue-h" className="section-title">
              Pickup queue
              <span className="count-pill tnum">{queue.length}</span>
            </h2>
            <p className="section-note">Online orders · pay at the counter</p>
          </div>
          <div className="queue-grid">
            {queue.map((o) => {
              const ready = Boolean(o.ready_at);
              return (
                <article key={o.id} className={`qcard ${ready ? 'is-ready' : ''}`}>
                  <button className="qcard-hit" onClick={() => setDetailId(o.id)} aria-label={`Open order ${orderNo(o.order_number)}`} />
                  <header className="qcard-head">
                    <div>
                      <p className="qcard-name">{o.customer_name || 'Guest'}</p>
                      <p className="qcard-meta tnum">
                        {orderNo(o.order_number)} · placed {timeStr(o.created_at)}
                      </p>
                    </div>
                    <span className={`status ${ready ? 'st-ready' : 'st-open'}`}>{ready ? 'Ready' : 'Preparing'}</span>
                  </header>
                  <p className="qcard-pickup">
                    <Icon name="clock" size={16} />
                    Pickup {o.pickup_time || 'ASAP'}
                  </p>
                  <ul className="qcard-items">
                    {o.items.map((it, i) => (
                      <li key={i}>
                        <span className="tnum">{it.quantity}×</span> {it.product_name}
                        {it.options_label && <em> · {it.options_label}</em>}
                      </li>
                    ))}
                  </ul>
                  {o.note && <p className="qcard-note">“{o.note}”</p>}
                  <footer className="qcard-foot">
                    {!ready && (
                      <button className="btn btn-secondary" onClick={() => markReady(o)} disabled={busyId === o.id}>
                        <Icon name="check" size={18} />
                        Mark ready
                      </button>
                    )}
                    <button className="btn btn-primary" onClick={() => setSettleOrder(o)}>
                      Collect <span className="tnum">{money(o.total_cents, settings)}</span>
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section aria-labelledby="done-h">
        <div className="section-head section-head-filters">
          <h2 id="done-h" className="section-title">
            {queue.length ? 'Completed' : 'All orders'}
          </h2>
          <div className="filters">
            <div className="chips chips-tight" role="group" aria-label="Status">
              {[
                ['all', 'All'],
                ['paid', `Paid · ${paidCount}`],
                ['voided', `Voided · ${voidCount}`],
              ].map(([k, label]) => (
                <button key={k} className={`chip ${status === k ? 'is-active' : ''}`} aria-pressed={status === k} onClick={() => setStatus(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="chips chips-tight" role="group" aria-label="Payment method">
              {['all', 'cash', 'card', 'other'].map((m) => (
                <button key={m} className={`chip ${method === m ? 'is-active' : ''}`} aria-pressed={method === m} onClick={() => setMethod(m)}>
                  {m !== 'all' && <Icon name={METHOD_ICON[m]} size={16} />}
                  {m === 'all' ? 'Any method' : METHOD_NAME[m]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && !orders.length ? (
          <div className="rows">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="row row-skel" />
            ))}
          </div>
        ) : closed.length === 0 ? (
          <div className="empty empty-card">
            <span className="empty-icon">
              <Icon name="receipt" size={24} />
            </span>
            <p className="empty-title">
              {orders.length === 0 ? `No orders ${isToday ? 'yet today' : 'on this day'}` : 'No orders match these filters'}
            </p>
            <p className="empty-text">
              {orders.length === 0
                ? isToday
                  ? 'Paid orders appear here as soon as you ring them up.'
                  : 'Pick another day with the arrows above.'
                : 'Try “All” and “Any method”.'}
            </p>
          </div>
        ) : (
          <ul className="rows">
            {closed.map((o) => {
              const st = statusInfo(o);
              return (
                <li key={o.id}>
                  <button className={`row ${o.status === 'voided' ? 'is-void' : ''}`} onClick={() => setDetailId(o.id)}>
                    <span className="row-no tnum">{orderNo(o.order_number)}</span>
                    <span className="row-main">
                      <span className="row-items">{o.items.map((i) => `${i.quantity}× ${i.product_name}`).join(', ')}</span>
                      <span className="row-meta">
                        {timeStr(o.created_at)}
                        {o.channel === 'online' ? ` · Online · ${o.customer_name || 'Guest'}` : ' · Counter'}
                      </span>
                    </span>
                    <span className={`status ${st.cls}`}>
                      {st.icon && <Icon name={st.icon} size={15} />}
                      {st.label}
                    </span>
                    <span className="row-total tnum">{money(o.total_cents, settings)}</span>
                    <Icon name="chevronRight" size={18} className="row-chev" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {detail && (
        <Modal
          variant="drawer"
          title={`Order ${orderNo(detail.order_number)}`}
          subtitle={`${timeStr(detail.created_at)} · ${detail.channel === 'online' ? `Online pickup · ${detail.customer_name || 'Guest'}` : 'Counter'}`}
          onClose={() => setDetailId(null)}
          footer={
            <div className="foot-row foot-row-wrap">
              {detail.status !== 'voided' && (
                <button className="btn btn-ghost btn-danger-text" onClick={() => setConfirmVoid(detail)}>
                  {detail.status === 'open' ? 'Cancel order' : 'Void order'}
                </button>
              )}
              <span className="spacer" />
              {detail.status !== 'voided' && (
                <button className="btn btn-secondary" onClick={() => window.print()}>
                  <Icon name="printer" size={18} />
                  Print
                </button>
              )}
              {detail.status === 'open' && !detail.ready_at && (
                <button className="btn btn-secondary" onClick={() => markReady(detail)} disabled={busyId === detail.id}>
                  Mark ready
                </button>
              )}
              {detail.status === 'open' && (
                <button className="btn btn-primary" onClick={() => setSettleOrder(detail)}>
                  Collect {money(detail.total_cents, settings)}
                </button>
              )}
            </div>
          }
        >
          <div className="detail-status">
            <span className={`status status-lg ${statusInfo(detail).cls}`}>
              {statusInfo(detail).icon && <Icon name={statusInfo(detail).icon} size={16} />}
              {detail.status === 'paid' ? `Paid · ${METHOD_NAME[detail.payment_method]}` : statusInfo(detail).label}
            </span>
            {detail.status === 'voided' && <p className="detail-note">Excluded from revenue. Voided orders are not reprinted.</p>}
            {detail.status === 'open' && (
              <p className="detail-note">
                Pickup {detail.pickup_time || 'ASAP'}
                {detail.ready_at ? ` · ready since ${timeStr(detail.ready_at)}` : ''}
              </p>
            )}
          </div>
          <Receipt order={detail} settings={settings} preview />
        </Modal>
      )}

      {confirmVoid && (
        <ConfirmDialog
          title={confirmVoid.status === 'open' ? `Cancel order ${orderNo(confirmVoid.order_number)}?` : `Void order ${orderNo(confirmVoid.order_number)}?`}
          body={
            confirmVoid.status === 'open'
              ? `${confirmVoid.customer_name || 'The customer'}'s pickup order will be cancelled. Their tracking page will show it as cancelled.`
              : `${money(confirmVoid.total_cents, settings)} ${METHOD_NAME[confirmVoid.payment_method]?.toLowerCase() || ''} will be removed from today's totals. The order stays in history, marked voided. This can't be undone.`
          }
          confirmLabel={confirmVoid.status === 'open' ? 'Cancel order' : `Void ${money(confirmVoid.total_cents, settings)}`}
          cancelLabel={confirmVoid.status === 'open' ? 'Keep order' : 'Keep order'}
          onCancel={() => setConfirmVoid(null)}
          onConfirm={() => voidOrder(confirmVoid)}
        />
      )}

      {settleOrder && (
        <SettleModal
          order={settleOrder}
          settings={settings}
          onClose={() => setSettleOrder(null)}
          onPaid={() => {
            setSettleOrder(null);
            setDetailId(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function ConfirmDialog({ title, body, confirmLabel, cancelLabel = 'Cancel', onCancel, onConfirm }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={title}
      onClose={busy ? undefined : onCancel}
      size="sm"
      className="confirm-dlg"
      initialFocus=".confirm-cancel"
      footer={
        <div className="foot-row">
          <span className="spacer" />
          <button className="btn btn-secondary confirm-cancel" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            className="btn btn-danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onConfirm();
              setBusy(false);
            }}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      }
    >
      <p className="confirm-body">{body}</p>
    </Modal>
  );
}

function SettleModal({ order, settings, onClose, onPaid }) {
  const [paid, setPaid] = useState(null);

  if (paid) {
    return (
      <Modal title={`Order ${orderNo(order.order_number)} paid`} hideTitle onClose={onPaid} size="lg" initialFocus=".success-new">
        <PaidSuccess order={paid} settings={settings} onDone={onPaid} doneLabel="Done" />
      </Modal>
    );
  }

  return (
    <Modal
      title={`Collect from ${order.customer_name || 'customer'}`}
      subtitle={`${orderNo(order.order_number)} · online pickup · ${order.pickup_time || 'ASAP'}`}
      onClose={onClose}
      size="md"
      className="pay-dlg"
    >
      <PayPanel
        total={order.total_cents}
        settings={settings}
        onCancel={onClose}
        onSubmit={async (extra) => {
          const res = await postJson(`/api/orders/${order.id}/pay`, extra);
          const tendered = extra.cash_tendered_cents;
          setPaid(
            res.order || {
              ...order,
              status: 'paid',
              payment_method: extra.payment_method,
              cash_tendered_cents: tendered ?? null,
              change_cents: tendered != null ? tendered - order.total_cents : null,
            }
          );
        }}
      />
    </Modal>
  );
}

// ── Today ─────────────────────────────────────────────────────────────

function Delta({ now, before, money: isMoney, settings }) {
  if (before == null) return null;
  if (!before && !now) return <span className="delta">Same as the day before</span>;
  if (!before) return <span className="delta delta-up">First sales vs none the day before</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  return (
    <span className={`delta ${pct === 0 ? '' : up ? 'delta-up' : 'delta-down'}`}>
      {pct === 0 ? 'Level' : `${up ? '▲' : '▼'} ${Math.abs(pct)}%`} vs{' '}
      {isMoney ? money(before, settings) : before} the day before
    </span>
  );
}

function TodayScreen({ settings, onOpenOrders }) {
  const [date, setDate] = useState(localDateStr());
  const [data, setData] = useState(null);
  const [prev, setPrev] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setError('');
    setData(null);
    setPrev(null);
    getJson(`/api/summary?date=${date}`)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(err.message));
    getJson(`/api/summary?date=${shiftDate(date, -1)}`)
      .then((d) => alive && setPrev(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [date, tick]);

  const methods = ['cash', 'card', 'other'];
  const maxTop = data?.top_items?.length ? Math.max(...data.top_items.map((t) => t.quantity)) : 1;

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <h1 className="screen-title">{date === localDateStr() ? 'Today' : prettyDate(date)}</h1>
          <p className="screen-sub">Sales excluding voided orders</p>
        </div>
        <DateStepper date={date} onChange={setDate} />
      </header>

      {error && (
        <div className="banner banner-err" role="alert">
          <Icon name="alert" size={18} />
          <span>{error}</span>
          <button className="btn btn-sm btn-secondary" onClick={() => setTick((t) => t + 1)}>
            Retry
          </button>
        </div>
      )}

      {data && data.open_count > 0 && (
        <div className="banner banner-warn">
          <Icon name="clock" size={18} />
          <span>
            <strong>{plural(data.open_count, 'pickup order')}</strong> still waiting for payment — not counted yet.
          </span>
          <button className="btn btn-sm btn-secondary" onClick={onOpenOrders}>
            Open queue
          </button>
        </div>
      )}

      {!data && !error && (
        <div className="kpis">
          <div className="kpi-hero skel" />
          <div className="kpi skel" />
          <div className="kpi skel" />
        </div>
      )}

      {data && (
        <>
          <div className="kpis">
            <section className="kpi-hero" aria-label="Revenue">
              <p className="kpi-label">Revenue</p>
              <p className="kpi-hero-value tnum">{money(data.revenue_cents, settings)}</p>
              <Delta now={data.revenue_cents} before={prev?.revenue_cents} money settings={settings} />
            </section>
            <section className="kpi">
              <p className="kpi-label">Orders</p>
              <p className="kpi-value tnum">{data.order_count}</p>
              <Delta now={data.order_count} before={prev?.order_count} />
            </section>
            <section className="kpi">
              <p className="kpi-label">Average order</p>
              <p className="kpi-value tnum">{money(data.avg_order_cents, settings)}</p>
              <Delta now={data.avg_order_cents} before={prev?.avg_order_cents} money settings={settings} />
            </section>
          </div>

          <div className="today-grid">
            <section className="panel">
              <h2 className="panel-title">Cash drawer</h2>
              <div className="drawer-callout">
                <span className="drawer-icon">
                  <Icon name="cash" size={26} />
                </span>
                <div>
                  <p className="drawer-value tnum">{money(data.by_method.cash.revenue_cents, settings)}</p>
                  <p className="drawer-text">
                    Expected from {plural(data.by_method.cash.count, 'cash order')}, plus your opening float.
                  </p>
                </div>
              </div>

              <h3 className="panel-sub">By payment method</h3>
              <ul className="methods">
                {methods.map((m) => {
                  const row = data.by_method[m];
                  const share = data.revenue_cents ? Math.round((row.revenue_cents / data.revenue_cents) * 100) : 0;
                  return (
                    <li key={m} className="method">
                      <span className={`method-icon m-${m}`}>
                        <Icon name={METHOD_ICON[m]} size={18} />
                      </span>
                      <span className="method-name">
                        {METHOD_NAME[m]}
                        <small className="tnum">{plural(row.count, 'order')}</small>
                      </span>
                      <span className="method-bar" aria-hidden="true">
                        <span className={`method-fill m-${m}`} style={{ width: `${share}%` }} />
                      </span>
                      <span className="method-amt tnum">
                        {money(row.revenue_cents, settings)}
                        <small>{share}%</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="panel">
              <h2 className="panel-title">Top items</h2>
              {data.top_items.length === 0 ? (
                <div className="empty">
                  <span className="empty-icon">
                    <Icon name="chart" size={24} />
                  </span>
                  <p className="empty-title">No sales yet</p>
                  <p className="empty-text">Best sellers will rank here as orders come in.</p>
                </div>
              ) : (
                <ol className="top">
                  {data.top_items.map((it, i) => (
                    <li key={it.name} className="top-item">
                      <span className="top-rank tnum">{i + 1}</span>
                      <ProductPhoto name={it.name} className="top-photo" />
                      <span className="top-main">
                        <span className="top-name">{it.name}</span>
                        <span className="top-bar" aria-hidden="true">
                          <span style={{ width: `${Math.max(6, (it.quantity / maxTop) * 100)}%` }} />
                        </span>
                      </span>
                      <span className="top-nums">
                        <span className="tnum">{it.quantity} sold</span>
                        <small className="tnum">{money(it.revenue_cents, settings)}</small>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

// ── Menu admin ────────────────────────────────────────────────────────

function MenuAdmin({ settings, showToast, onChanged }) {
  const [allCats, setAllCats] = useState([]);
  const [allProds, setAllProds] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [filterCat, setFilterCat] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState(null); // { product } | { product: null }
  const [catDialog, setCatDialog] = useState(null); // { cat } | { cat: null }
  const [tick, setTick] = useState(0);
  const [pending, setPending] = useState({});

  useEffect(() => {
    let alive = true;
    getJson('/api/menu?all=1')
      .then((data) => {
        if (!alive) return;
        setAllCats([...data.categories].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id));
        setAllProds(data.products);
        setLoaded(true);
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

  async function patchProduct(prod, patch, okMsg) {
    setPending((p) => ({ ...p, [prod.id]: true }));
    setAllProds((list) => list.map((x) => (x.id === prod.id ? { ...x, ...patch } : x)));
    try {
      await putJson(`/api/products/${prod.id}`, { product: patch });
      if (okMsg) showToast(okMsg);
      refresh();
    } catch (err) {
      setAllProds((list) => list.map((x) => (x.id === prod.id ? prod : x)));
      showToast(err.message, 'err');
    } finally {
      setPending((p) => ({ ...p, [prod.id]: false }));
    }
  }

  async function toggleCategoryArchive(cat) {
    try {
      await putJson(`/api/categories/${cat.id}`, { archived: !cat.archived });
      showToast(cat.archived ? `${cat.name} restored` : `${cat.name} archived`);
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function moveCategory(index, dir) {
    const list = [...allCats];
    const j = index + dir;
    if (j < 0 || j >= list.length) return;
    [list[index], list[j]] = [list[j], list[index]];
    setAllCats(list);
    try {
      await Promise.all(list.map((c, i) => putJson(`/api/categories/${c.id}`, { sort_order: i + 1 })));
      refresh();
    } catch (err) {
      showToast(err.message, 'err');
      refresh();
    }
  }

  const catName = (id) => allCats.find((c) => c.id === id)?.name || '—';
  const q = query.trim().toLowerCase();
  const shown = allProds
    .filter((p) => filterCat === 'all' || p.category_id === filterCat)
    .filter((p) => showArchived || !p.archived)
    .filter((p) => !q || p.name.toLowerCase().includes(q))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
  const archivedCount = allProds.filter((p) => p.archived).length;
  const soldOutCount = allProds.filter((p) => !p.archived && !p.available).length;

  return (
    <div className="screen">
      <header className="screen-head">
        <div>
          <h1 className="screen-title">Menu</h1>
          <p className="screen-sub">
            {plural(allProds.filter((p) => !p.archived).length, 'product')} on sale
            {soldOutCount ? ` · ${soldOutCount} sold out` : ''}
          </p>
        </div>
        <button className="btn btn-primary btn-lg" onClick={() => setEditor({ product: null })} disabled={!allCats.length}>
          <Icon name="plus" size={20} />
          Add product
        </button>
      </header>

      <div className="menu-layout">
        <section className="panel cats" aria-labelledby="cats-h">
          <div className="panel-head">
            <h2 id="cats-h" className="panel-title">
              Categories
            </h2>
            <button className="btn btn-ghost btn-sm" onClick={() => setCatDialog({ cat: null })}>
              <Icon name="plus" size={18} />
              New
            </button>
          </div>
          <ul className="cat-list">
            <li>
              <button className={`cat-row ${filterCat === 'all' ? 'is-active' : ''}`} onClick={() => setFilterCat('all')}>
                <span className="cat-name">All products</span>
                <span className="cat-count tnum">{allProds.filter((p) => !p.archived).length}</span>
              </button>
            </li>
            {allCats.map((c, i) => (
              <li key={c.id} className={`cat-item ${c.archived ? 'is-archived' : ''}`}>
                <button className={`cat-row ${filterCat === c.id ? 'is-active' : ''}`} onClick={() => setFilterCat(c.id)}>
                  <span className="cat-name">
                    {c.name}
                    {c.archived && <span className="tag">Archived</span>}
                  </span>
                  <span className="cat-count tnum">
                    {allProds.filter((p) => p.category_id === c.id && !p.archived).length}
                  </span>
                </button>
                <div className="cat-tools">
                  <button className="icon-btn icon-btn-sm" onClick={() => moveCategory(i, -1)} disabled={i === 0} aria-label={`Move ${c.name} up`}>
                    <Icon name="chevronLeft" size={16} className="rot90" />
                  </button>
                  <button
                    className="icon-btn icon-btn-sm"
                    onClick={() => moveCategory(i, 1)}
                    disabled={i === allCats.length - 1}
                    aria-label={`Move ${c.name} down`}
                  >
                    <Icon name="chevronRight" size={16} className="rot90" />
                  </button>
                  <button className="icon-btn icon-btn-sm" onClick={() => setCatDialog({ cat: c })} aria-label={`Rename ${c.name}`}>
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    className="icon-btn icon-btn-sm"
                    onClick={() => toggleCategoryArchive(c)}
                    aria-label={c.archived ? `Restore ${c.name}` : `Archive ${c.name}`}
                    title={c.archived ? 'Restore' : 'Archive'}
                  >
                    <Icon name={c.archived ? 'restore' : 'archive'} size={16} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p className="panel-foot-note">Order here sets the tab order on the register and storefront.</p>
        </section>

        <section className="panel prods" aria-labelledby="prods-h">
          <div className="panel-head panel-head-wrap">
            <h2 id="prods-h" className="panel-title">
              {filterCat === 'all' ? 'All products' : catName(filterCat)}
            </h2>
            <div className="prod-tools">
              <label className="search search-sm">
                <Icon name="search" size={18} />
                <span className="sr-only">Search products</span>
                <input type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              {archivedCount > 0 && (
                <label className="switch-label">
                  <Switch checked={showArchived} onChange={setShowArchived} label="Show archived" />
                  <span>Archived ({archivedCount})</span>
                </label>
              )}
            </div>
          </div>

          {!loaded ? (
            <div className="rows">
              {[0, 1, 2].map((i) => (
                <div key={i} className="row row-skel" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <div className="empty">
              <span className="empty-icon">
                <Icon name="menu" size={24} />
              </span>
              <p className="empty-title">{q ? 'No products match' : 'No products here yet'}</p>
              <p className="empty-text">{q ? 'Try a shorter search.' : 'Add the first one — it shows on the register right away.'}</p>
              {!q && (
                <button className="btn btn-primary" onClick={() => setEditor({ product: null })}>
                  Add product
                </button>
              )}
            </div>
          ) : (
            <ul className="prod-list">
              {shown.map((p) => (
                <li key={p.id} className={`prod ${p.archived ? 'is-archived' : ''} ${!p.available && !p.archived ? 'is-soldout' : ''}`}>
                  <ProductPhoto name={p.name} className="prod-photo" />
                  <button className="prod-main" onClick={() => setEditor({ product: p })}>
                    <span className="prod-name">
                      {p.name}
                      {p.archived && <span className="tag">Archived</span>}
                    </span>
                    <span className="prod-desc">{p.description || <em>No description</em>}</span>
                    <span className="prod-meta">
                      {catName(p.category_id)}
                      {p.options?.length ? ` · ${p.options.map((g) => g.name).join(', ')}` : ''}
                    </span>
                  </button>
                  <span className="prod-price tnum">{money(p.price_cents, settings)}</span>
                  {!p.archived ? (
                    <label className="prod-avail">
                      <Switch
                        checked={p.available}
                        disabled={pending[p.id]}
                        onChange={(v) => patchProduct(p, { available: v }, v ? `${p.name} back on sale` : `${p.name} marked sold out`)}
                        label={`${p.name} available`}
                      />
                      <span className={p.available ? 'avail-on' : 'avail-off'}>{p.available ? 'On sale' : 'Sold out'}</span>
                    </label>
                  ) : (
                    <button className="btn btn-secondary btn-sm" onClick={() => patchProduct(p, { archived: false }, `${p.name} restored`)}>
                      <Icon name="restore" size={16} />
                      Restore
                    </button>
                  )}
                  <button className="icon-btn" onClick={() => setEditor({ product: p })} aria-label={`Edit ${p.name}`}>
                    <Icon name="edit" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {editor && (
        <ProductEditor
          product={editor.product}
          categories={allCats.filter((c) => !c.archived || c.id === editor.product?.category_id)}
          defaultCategory={filterCat === 'all' ? undefined : filterCat}
          settings={settings}
          showToast={showToast}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            refresh();
          }}
        />
      )}

      {catDialog && (
        <CategoryDialog
          cat={catDialog.cat}
          showToast={showToast}
          onClose={() => setCatDialog(null)}
          onSaved={() => {
            setCatDialog(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="switch-thumb" />
    </button>
  );
}

function CategoryDialog({ cat, showToast, onClose, onSaved }) {
  const [name, setName] = useState(cat?.name || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(e) {
    e?.preventDefault();
    if (saving) return;
    const value = name.trim();
    if (!value) {
      setError('Give the category a name, e.g. Pastries.');
      return;
    }
    setSaving(true);
    try {
      if (cat) await putJson(`/api/categories/${cat.id}`, { name: value });
      else await postJson('/api/categories', { name: value });
      showToast(cat ? 'Category renamed' : `${value} added`);
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={cat ? `Rename ${cat.name}` : 'New category'}
      onClose={saving ? undefined : onClose}
      size="sm"
      footer={
        <div className="foot-row">
          <span className="spacer" />
          <button className="btn btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : cat ? 'Save name' : 'Add category'}
          </button>
        </div>
      }
    >
      <form onSubmit={save}>
        <label className="field">
          <span className="field-label">Category name</span>
          <input
            className={`input ${error ? 'is-invalid' : ''}`}
            value={name}
            maxLength={40}
            data-autofocus
            placeholder="e.g. Pastries"
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
          />
          {error && <span className="field-error">{error}</span>}
        </label>
      </form>
    </Modal>
  );
}

const OPTION_PRESETS = [
  {
    label: 'Size',
    group: { name: 'Size', choices: [{ label: 'Regular', price_delta_cents: 0 }, { label: 'Large', price_delta_cents: 3000 }] },
  },
  {
    label: 'Milk',
    group: {
      name: 'Milk',
      choices: [
        { label: 'Whole', price_delta_cents: 0 },
        { label: 'Oat', price_delta_cents: 3000 },
        { label: 'Almond', price_delta_cents: 3000 },
        { label: 'Soy', price_delta_cents: 2000 },
      ],
    },
  },
  {
    label: 'Temperature',
    group: { name: 'Temperature', choices: [{ label: 'Hot', price_delta_cents: 0 }, { label: 'Iced', price_delta_cents: 1000 }] },
  },
  {
    label: 'Sweetness',
    group: {
      name: 'Sweetness',
      choices: [
        { label: 'Regular', price_delta_cents: 0 },
        { label: 'Less sweet', price_delta_cents: 0 },
        { label: 'No sugar', price_delta_cents: 0 },
      ],
    },
  },
];

function centsToInput(c) {
  return c ? (c / 100).toFixed(2).replace(/\.00$/, '') : '';
}

function ProductEditor({ product, categories, defaultCategory, settings, showToast, onClose, onSaved }) {
  const [name, setName] = useState(product?.name || '');
  const [description, setDescription] = useState(product?.description || '');
  const [price, setPrice] = useState(product ? centsToInput(product.price_cents) || '0' : '');
  const [categoryId, setCategoryId] = useState(product?.category_id || defaultCategory || categories[0]?.id || '');
  const [available, setAvailable] = useState(product ? product.available : true);
  const [groups, setGroups] = useState(() =>
    (product?.options || []).map((g) => ({
      name: g.name,
      choices: g.choices.map((c) => ({ label: c.label, price: centsToInput(c.price_delta_cents) })),
    }))
  );
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const sym = settings.currency_symbol || '₱';

  function updateGroup(gi, patch) {
    setGroups((gs) => gs.map((g, i) => (i === gi ? { ...g, ...patch } : g)));
  }
  function updateChoice(gi, ci, patch) {
    setGroups((gs) =>
      gs.map((g, i) => (i === gi ? { ...g, choices: g.choices.map((c, j) => (j === ci ? { ...c, ...patch } : c)) } : g))
    );
  }

  function validate() {
    const e = {};
    if (!name.trim()) e.name = 'Enter a product name.';
    const cents = Math.round(parseFloat(price) * 100);
    if (price === '' || !Number.isFinite(cents) || cents < 0) e.price = 'Enter a price, e.g. 150.';
    if (!categoryId) e.category = 'Pick a category.';
    groups.forEach((g, gi) => {
      if (!g.name.trim()) e[`g${gi}`] = 'Name this option group, e.g. Size.';
      else if (!g.choices.some((c) => c.label.trim())) e[`g${gi}`] = 'Add at least one choice.';
    });
    return e;
  }

  async function save() {
    if (saving) return;
    const e = validate();
    setErrors(e);
    setServerError('');
    if (Object.keys(e).length) return;

    const options = groups
      .map((g) => ({
        name: g.name.trim(),
        choices: g.choices
          .filter((c) => c.label.trim())
          .map((c) => ({ label: c.label.trim(), price_delta_cents: Math.max(0, Math.round((parseFloat(c.price) || 0) * 100)) })),
      }))
      .filter((g) => g.choices.length);

    const payload = {
      product: {
        name: name.trim(),
        description: description.trim(),
        price_cents: Math.round(parseFloat(price) * 100),
        category_id: Number(categoryId),
        options,
        available,
      },
    };

    setSaving(true);
    try {
      if (product) await putJson(`/api/products/${product.id}`, payload);
      else await postJson('/api/products', payload);
      showToast(product ? `${payload.product.name} saved` : `${payload.product.name} added to the menu`);
      onSaved();
    } catch (err) {
      setServerError(err.message);
      setSaving(false);
    }
  }

  async function archive() {
    setSaving(true);
    try {
      await putJson(`/api/products/${product.id}`, { product: { archived: !product.archived } });
      showToast(product.archived ? `${product.name} restored` : `${product.name} archived`);
      onSaved();
    } catch (err) {
      setServerError(err.message);
      setSaving(false);
    }
  }

  const basePreview = Math.round((parseFloat(price) || 0) * 100);

  return (
    <Modal
      variant="drawer"
      size="lg"
      title={product ? `Edit ${product.name}` : 'New product'}
      subtitle={product ? 'Changes apply to new orders. Past receipts keep their original prices.' : 'Shows on the register and storefront once saved.'}
      onClose={saving ? undefined : onClose}
      footer={
        <div className="foot-row">
          {product && (
            <button className="btn btn-ghost btn-danger-text" onClick={() => (product.archived ? archive() : setConfirmArchive(true))} disabled={saving}>
              <Icon name={product.archived ? 'restore' : 'archive'} size={18} />
              {product.archived ? 'Restore' : 'Archive'}
            </button>
          )}
          <span className="spacer" />
          <button className="btn btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : product ? 'Save changes' : 'Add product'}
          </button>
        </div>
      }
    >
      {Object.keys(errors).length > 0 && (
        <div className="banner banner-err" role="alert">
          <Icon name="alert" size={18} />
          <span>Fix the highlighted fields to save.</span>
        </div>
      )}
      {serverError && (
        <div className="banner banner-err" role="alert">
          <Icon name="alert" size={18} />
          <span>{serverError}</span>
        </div>
      )}

      <div className="editor-top">
        <ProductPhoto name={name || 'New'} className="editor-photo" />
        <div className="form-grid">
          <label className="field span-2">
            <span className="field-label">Name</span>
            <input
              className={`input ${errors.name ? 'is-invalid' : ''}`}
              value={name}
              maxLength={80}
              data-autofocus
              placeholder="e.g. Spanish Latte"
              onChange={(e) => setName(e.target.value)}
            />
            {errors.name && <span className="field-error">{errors.name}</span>}
          </label>
          <label className="field">
            <span className="field-label">Price</span>
            <span className={`input-affix ${errors.price ? 'is-invalid' : ''}`}>
              <span className="affix">{sym}</span>
              <input inputMode="decimal" value={price} placeholder="150" onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))} />
            </span>
            {errors.price && <span className="field-error">{errors.price}</span>}
          </label>
          <label className="field">
            <span className="field-label">Category</span>
            <select
              className={`input select ${errors.category ? 'is-invalid' : ''}`}
              value={categoryId}
              onChange={(e) => setCategoryId(Number(e.target.value))}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {errors.category && <span className="field-error">{errors.category}</span>}
          </label>
          <label className="field span-2">
            <span className="field-label">
              Description <span className="field-opt">optional · shown on the storefront</span>
            </span>
            <textarea
              className="input textarea"
              rows={2}
              maxLength={200}
              value={description}
              placeholder="e.g. Espresso, condensed milk, and steamed milk."
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
      </div>

      <div className="setting-row">
        <div>
          <p className="setting-title">Available for sale</p>
          <p className="setting-text">Turn off when it runs out. It stays on the menu, marked sold out.</p>
        </div>
        <Switch checked={available} onChange={setAvailable} label="Available for sale" />
      </div>

      <div className="opted">
        <div className="opted-head">
          <div>
            <h3 className="panel-sub">Options</h3>
            <p className="setting-text">Customers pick exactly one choice per group. The first choice is the default.</p>
          </div>
        </div>

        {groups.map((g, gi) => (
          <div key={gi} className={`opted-group ${errors[`g${gi}`] ? 'is-invalid' : ''}`}>
            <div className="opted-group-head">
              <label className="field field-inline">
                <span className="sr-only">Option group name</span>
                <input
                  className="input input-strong"
                  value={g.name}
                  placeholder="Group name, e.g. Size"
                  maxLength={40}
                  onChange={(e) => updateGroup(gi, { name: e.target.value })}
                />
              </label>
              <button
                className="icon-btn icon-btn-danger"
                onClick={() => setGroups((gs) => gs.filter((_, i) => i !== gi))}
                aria-label={`Remove ${g.name || 'option group'}`}
              >
                <Icon name="trash" size={18} />
              </button>
            </div>
            {errors[`g${gi}`] && <span className="field-error">{errors[`g${gi}`]}</span>}
            <ul className="opted-choices">
              {g.choices.map((c, ci) => (
                <li key={ci} className="opted-choice">
                  <span className="opted-default">{ci === 0 ? 'Default' : ''}</span>
                  <input
                    className="input"
                    value={c.label}
                    placeholder="Choice, e.g. Large"
                    maxLength={40}
                    aria-label="Choice name"
                    onChange={(e) => updateChoice(gi, ci, { label: e.target.value })}
                  />
                  <span className="input-affix input-affix-sm">
                    <span className="affix">+{sym}</span>
                    <input
                      inputMode="decimal"
                      value={c.price}
                      placeholder="0"
                      aria-label="Extra charge"
                      onChange={(e) => updateChoice(gi, ci, { price: e.target.value.replace(/[^\d.]/g, '') })}
                    />
                  </span>
                  <span className="opted-total tnum">
                    {money(basePreview + Math.round((parseFloat(c.price) || 0) * 100), settings)}
                  </span>
                  <button
                    className="icon-btn icon-btn-sm"
                    onClick={() => updateGroup(gi, { choices: g.choices.filter((_, j) => j !== ci) })}
                    aria-label="Remove choice"
                    disabled={g.choices.length <= 1}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </li>
              ))}
            </ul>
            <button className="btn btn-ghost btn-sm" onClick={() => updateGroup(gi, { choices: [...g.choices, { label: '', price: '' }] })}>
              <Icon name="plus" size={16} />
              Add choice
            </button>
          </div>
        ))}

        <div className="opted-add">
          <span className="opted-add-label">Add a group:</span>
          {OPTION_PRESETS.filter((p) => !groups.some((g) => g.name.toLowerCase() === p.group.name.toLowerCase())).map((p) => (
            <button
              key={p.label}
              className="chip"
              onClick={() =>
                setGroups((gs) => [
                  ...gs,
                  { name: p.group.name, choices: p.group.choices.map((c) => ({ label: c.label, price: centsToInput(c.price_delta_cents) })) },
                ])
              }
            >
              <Icon name="plus" size={14} />
              {p.label}
            </button>
          ))}
          <button className="chip chip-dashed" onClick={() => setGroups((gs) => [...gs, { name: '', choices: [{ label: '', price: '' }] }])}>
            <Icon name="plus" size={14} />
            Custom
          </button>
        </div>
      </div>

      {confirmArchive && (
        <ConfirmDialog
          title={`Archive ${product.name}?`}
          body="It disappears from the register and storefront. Past orders and receipts keep it. You can restore it any time."
          confirmLabel="Archive product"
          onCancel={() => setConfirmArchive(false)}
          onConfirm={async () => {
            setConfirmArchive(false);
            await archive();
          }}
        />
      )}
    </Modal>
  );
}

// ── Settings ──────────────────────────────────────────────────────────

const SAMPLE_ORDER = {
  order_number: 42,
  created_at: new Date().toISOString(),
  channel: 'counter',
  status: 'paid',
  items: [
    { quantity: 1, product_name: 'Flat White', options_label: 'Large · Oat', line_total_cents: 22000 },
    { quantity: 2, product_name: 'Croissant', options_label: null, line_total_cents: 22000 },
  ],
  subtotal_cents: 44000,
  tax_cents: 0,
  total_cents: 44000,
  payment_method: 'cash',
  cash_tendered_cents: 50000,
  change_cents: 6000,
};

function SettingsScreen({ settings, defaultPin, showToast, onSaved }) {
  const initial = useMemo(
    () => ({
      cafe_name: settings.cafe_name || '',
      receipt_header: settings.receipt_header || '',
      receipt_footer: settings.receipt_footer || '',
      currency_symbol: settings.currency_symbol || '₱',
      currency_code: settings.currency_code || 'PHP',
      tax_rate: settings.tax_rate ?? 0,
      prices_include_tax: Boolean(settings.prices_include_tax),
      store_open: settings.store_open !== false,
    }),
    [settings]
  );
  const [form, setForm] = useState(initial);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');

  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || newPin !== '' || confirmPin !== '';

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    if (saving) return;
    const e = {};
    const rate = Number(form.tax_rate);
    if (!form.cafe_name.trim()) e.cafe_name = 'Enter the cafe name shown on receipts.';
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) e.tax_rate = 'Use a number from 0 to 100.';
    if (newPin && (newPin.length < 4 || newPin.length > 6)) e.pin = 'Use 4 to 6 digits.';
    else if (newPin && newPin !== confirmPin) e.confirm = 'The two PINs don’t match.';
    if (String(form.receipt_header).split('\n').length > 2) e.receipt_header = 'Keep the header to 2 lines.';
    if (String(form.receipt_footer).split('\n').length > 2) e.receipt_footer = 'Keep the footer to 2 lines.';
    setErrors(e);
    setServerError('');
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      const res = await putJson('/api/settings', {
        settings: { ...form, tax_rate: rate },
        new_pin: newPin || undefined,
      });
      onSaved(res.settings, res.admin_pin_is_default);
      setNewPin('');
      setConfirmPin('');
      showToast(newPin ? 'Settings saved · new PIN active' : 'Settings saved');
    } catch (err) {
      setServerError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const previewSettings = { ...settings, ...form, tax_rate: Number(form.tax_rate) || 0 };

  return (
    <div className="screen screen-settings">
      <header className="screen-head">
        <div>
          <h1 className="screen-title">Settings</h1>
          <p className="screen-sub">Cafe details, receipts, tax, online orders and the staff PIN</p>
        </div>
      </header>

      {defaultPin && (
        <div className="banner banner-warn">
          <Icon name="lock" size={18} />
          <span>
            <strong>Still on the default PIN 1234.</strong> Set your own in Security below so only staff can open the register.
          </span>
        </div>
      )}

      <div className="settings-layout">
        <div className="settings-main">
          <section className="panel">
            <h2 className="panel-title">Online ordering</h2>
            <div className="setting-row">
              <div>
                <p className="setting-title">
                  Accepting pickup orders
                  <span className={`status ${form.store_open ? 'st-ready' : 'st-void'}`}>{form.store_open ? 'Open' : 'Paused'}</span>
                </p>
                <p className="setting-text">
                  {form.store_open
                    ? 'Customers can order ahead on the storefront.'
                    : 'The storefront menu stays visible but ordering is paused.'}
                </p>
              </div>
              <Switch checked={form.store_open} onChange={(v) => set('store_open', v)} label="Accepting online pickup orders" />
            </div>
          </section>

          <section className="panel">
            <h2 className="panel-title">Cafe & receipt</h2>
            <div className="form-grid">
              <label className="field span-2">
                <span className="field-label">Cafe name</span>
                <input
                  className={`input ${errors.cafe_name ? 'is-invalid' : ''}`}
                  value={form.cafe_name}
                  onChange={(e) => set('cafe_name', e.target.value)}
                />
                {errors.cafe_name && <span className="field-error">{errors.cafe_name}</span>}
              </label>
              <label className="field span-2">
                <span className="field-label">
                  Receipt header <span className="field-opt">up to 2 lines</span>
                </span>
                <textarea
                  className={`input textarea ${errors.receipt_header ? 'is-invalid' : ''}`}
                  rows={2}
                  value={form.receipt_header}
                  placeholder={'e.g. 12 Katipunan Ave, Quezon City\nTIN 000-000-000'}
                  onChange={(e) => set('receipt_header', e.target.value)}
                />
                {errors.receipt_header && <span className="field-error">{errors.receipt_header}</span>}
              </label>
              <label className="field span-2">
                <span className="field-label">
                  Receipt footer <span className="field-opt">up to 2 lines</span>
                </span>
                <textarea
                  className={`input textarea ${errors.receipt_footer ? 'is-invalid' : ''}`}
                  rows={2}
                  value={form.receipt_footer}
                  placeholder="e.g. Salamat! See you tomorrow."
                  onChange={(e) => set('receipt_footer', e.target.value)}
                />
                {errors.receipt_footer && <span className="field-error">{errors.receipt_footer}</span>}
              </label>
            </div>
          </section>

          <section className="panel">
            <h2 className="panel-title">Tax & currency</h2>
            <div className="form-grid form-grid-3">
              <label className="field">
                <span className="field-label">Tax rate</span>
                <span className={`input-affix input-affix-end ${errors.tax_rate ? 'is-invalid' : ''}`}>
                  <input inputMode="decimal" value={form.tax_rate} onChange={(e) => set('tax_rate', e.target.value)} />
                  <span className="affix">%</span>
                </span>
                {errors.tax_rate && <span className="field-error">{errors.tax_rate}</span>}
              </label>
              <label className="field">
                <span className="field-label">Currency symbol</span>
                <input className="input" value={form.currency_symbol} maxLength={4} onChange={(e) => set('currency_symbol', e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">Currency code</span>
                <input className="input" value={form.currency_code} maxLength={3} onChange={(e) => set('currency_code', e.target.value.toUpperCase())} />
              </label>
            </div>
            <div className="setting-row">
              <div>
                <p className="setting-title">Menu prices already include tax</p>
                <p className="setting-text">
                  {form.prices_include_tax
                    ? 'Tax is shown as “included” and the total equals the menu price (VAT-inclusive).'
                    : 'Tax is added on top of menu prices at checkout.'}
                </p>
              </div>
              <Switch checked={form.prices_include_tax} onChange={(v) => set('prices_include_tax', v)} label="Menu prices already include tax" />
            </div>
          </section>

          <section className="panel">
            <h2 className="panel-title">Security</h2>
            <div className="form-grid">
              <label className="field">
                <span className="field-label">New staff PIN</span>
                <input
                  className={`input input-pin ${errors.pin ? 'is-invalid' : ''}`}
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  placeholder="4–6 digits"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                />
                {errors.pin && <span className="field-error">{errors.pin}</span>}
              </label>
              <label className="field">
                <span className="field-label">Confirm new PIN</span>
                <input
                  className={`input input-pin ${errors.confirm ? 'is-invalid' : ''}`}
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={6}
                  placeholder="Type it again"
                  value={confirmPin}
                  disabled={!newPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                />
                {errors.confirm && <span className="field-error">{errors.confirm}</span>}
              </label>
            </div>
            <p className="setting-text">Leave blank to keep the current PIN. Changing it signs out every other device.</p>
          </section>
        </div>

        <aside className="settings-aside" aria-label="Receipt preview">
          <p className="aside-label">Receipt preview</p>
          <div className="paper">
            <Receipt order={SAMPLE_ORDER} settings={previewSettings} preview />
          </div>
          <p className="aside-note">Sample order. Prints at 80 mm on any receipt printer with an OS or AirPrint driver.</p>
        </aside>
      </div>

      <div className={`savebar ${dirty ? 'is-dirty' : ''}`} aria-hidden={!dirty}>
        <span className="savebar-text">
          {serverError ? (
            <span className="savebar-err">
              <Icon name="alert" size={18} /> {serverError}
            </span>
          ) : Object.keys(errors).length ? (
            <span className="savebar-err">
              <Icon name="alert" size={18} /> Fix the highlighted fields
            </span>
          ) : (
            'You have unsaved changes'
          )}
        </span>
        <button
          className="btn btn-secondary"
          tabIndex={dirty ? 0 : -1}
          onClick={() => {
            setForm(initial);
            setNewPin('');
            setConfirmPin('');
            setErrors({});
            setServerError('');
          }}
          disabled={saving}
        >
          Discard
        </button>
        <button className="btn btn-primary" onClick={save} disabled={saving} tabIndex={dirty ? 0 : -1}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}
