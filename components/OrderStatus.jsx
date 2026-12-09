'use client';

import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import { FALLBACK_SETTINGS, getJson, money, orderNo, timeStr } from '../lib/client';

function headlineFor(order) {
  if (order.status === 'voided') {
    return {
      title: 'Order cancelled',
      body: 'This order was cancelled and nothing was charged. Order again, or ask us at the counter.',
    };
  }
  if (order.status === 'paid') {
    return {
      title: 'Picked up — enjoy!',
      body: 'Thanks for ordering ahead. See you tomorrow morning.',
    };
  }
  if (order.ready_at) {
    return {
      title: 'Your order is ready',
      body: 'Come to the pickup counter and give your name or order number.',
    };
  }
  return {
    title: 'We’re making your order',
    body: 'Usually about ten minutes. This page updates by itself when it’s ready.',
  };
}

export default function OrderStatus({ token }) {
  const [order, setOrder] = useState(null);
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [checkedAt, setCheckedAt] = useState(null);
  const [stale, setStale] = useState(false);

  const load = useCallback(async () => {
    try {
      const [data, settingsData] = await Promise.all([
        getJson(`/api/store/orders/${encodeURIComponent(token)}`),
        getJson('/api/settings').catch(() => null),
      ]);
      setOrder(data.order);
      if (settingsData) setSettings({ ...FALLBACK_SETTINGS, ...settingsData.settings });
      setState('ready');
      setStale(false);
      setCheckedAt(new Date());
    } catch (err) {
      setError(err.message);
      setState((prev) => {
        if (prev === 'ready') {
          setStale(true);
          return 'ready';
        }
        return 'error';
      });
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!order || order.status === 'paid' || order.status === 'voided') return undefined;
    const id = setInterval(load, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [order, load]);

  const header = (
    <header className="sf-ot-top">
      <a className="sf-brand" href="/">
        <img src="/brand/bosslabs-cafe-mark.svg" alt="" width="36" height="36" />
        <span className="sf-brand-name">{settings.cafe_name}</span>
      </a>
      <a className="sf-btn sf-btn-ghost sf-btn-sm" href="/">
        Menu
      </a>
    </header>
  );

  if (state === 'loading') {
    return (
      <div className="sf sf-ot">
        {header}
        <main className="sf-ot-wrap" aria-busy="true">
          <div className="sf-ot-card sf-ot-skel">
            <span className="skel" style={{ width: 120, height: 18 }} />
            <span className="skel" style={{ width: '70%', height: 36 }} />
            <span className="skel" style={{ width: '90%', height: 16 }} />
            <span className="sr-only">Looking up your order…</span>
          </div>
        </main>
      </div>
    );
  }

  if (state === 'error' || !order) {
    return (
      <div className="sf sf-ot">
        {header}
        <main className="sf-ot-wrap">
          <div className="sf-ot-card sf-ot-center">
            <span className="sf-ot-badge sf-ot-badge-err">
              <Icon name="alert" size={28} />
            </span>
            <h1 className="sf-ot-h1">We couldn’t find that order</h1>
            <p className="sf-ot-body">
              {error || 'The link may have expired or been mistyped.'} Ask us at the counter and we’ll look it up by name.
            </p>
            <a className="sf-btn sf-btn-primary sf-btn-lg" href="/">
              Back to the menu
            </a>
          </div>
        </main>
      </div>
    );
  }

  const headline = headlineFor(order);
  const paid = order.status === 'paid';
  const voided = order.status === 'voided';
  const ready = Boolean(order.ready_at) || paid;
  const doneCount = paid ? 3 : ready ? 2 : 1;

  const steps = [
    { label: 'Received', sub: timeStr(order.created_at) },
    { label: ready ? 'Ready' : 'Preparing', sub: order.ready_at ? `since ${timeStr(order.ready_at)}` : 'about 10 min' },
    { label: 'Picked up', sub: paid ? 'Paid at counter' : 'Pay at counter' },
  ];

  return (
    <div className={`sf sf-ot ${ready && !paid ? 'is-ready' : ''}`}>
      {header}
      <main className="sf-ot-wrap">
        <div className="sf-ot-card">
          {ready && !paid && !voided && (
            <div className="sf-ot-photo">
              <img src="/order-ready.png" alt="" onError={(e) => (e.currentTarget.parentElement.style.display = 'none')} />
            </div>
          )}

          <div className="sf-ot-meta">
            <span className="sf-ot-no tnum">{orderNo(order.order_number)}</span>
            {!voided && (
              <span className="sf-ot-pickup">
                <Icon name="clock" size={16} />
                Pickup {order.pickup_time}
              </span>
            )}
          </div>

          <div aria-live="polite">
            <h1 className={`sf-ot-h1 ${voided ? 'is-void' : ready && !paid ? 'is-ready' : ''}`}>{headline.title}</h1>
            <p className="sf-ot-body">{headline.body}</p>
          </div>

          {!voided && (
            <ol className="sf-track" aria-label="Order progress">
              {steps.map((s, i) => {
                const n = i + 1;
                const done = n <= doneCount;
                const active = n === doneCount + 1;
                return (
                  <li key={s.label} className={done ? 'is-done' : active ? 'is-active' : ''} aria-current={active ? 'step' : undefined}>
                    <span className="sf-track-dot" aria-hidden="true">
                      {done ? <Icon name="check" size={16} strokeWidth={2.6} /> : n}
                    </span>
                    <span className="sf-track-label">{s.label}</span>
                    <span className="sf-track-sub tnum">{s.sub}</span>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="sf-ot-items">
            <p className="sf-ot-items-title">Your order</p>
            {order.items.map((it, i) => (
              <div className="sf-ot-line" key={`${it.product_name}-${i}`}>
                <span>
                  <span className="tnum sf-ot-qty">{it.quantity}×</span> {it.product_name}
                  {it.options_label && <em>{it.options_label}</em>}
                </span>
                <span className="tnum">{money(it.line_total_cents, settings)}</span>
              </div>
            ))}
            <div className="sf-ot-total">
              <span>{paid ? 'Paid' : voided ? 'Total' : 'Total at pickup'}</span>
              <span className="tnum">{money(order.total_cents, settings)}</span>
            </div>
          </div>

          {!voided && !paid && (
            <p className="sf-ot-note">
              <Icon name="user" size={18} />
              <span>
                We’ll hold it under <strong>{order.customer_name}</strong>. Pay at the counter when you collect.
              </span>
            </p>
          )}

          <a className={`sf-btn ${voided || paid ? 'sf-btn-primary' : 'sf-btn-ghost'} sf-btn-lg sf-ot-cta`} href="/">
            {voided || paid ? 'Order again' : 'Back to the menu'}
          </a>
        </div>

        {!voided && !paid && (
          <p className="sf-ot-foot">
            {stale ? (
              <>
                <Icon name="alert" size={14} /> Can’t reach the cafe right now — retrying…
              </>
            ) : (
              <>
                <span className="sf-dot is-open" aria-hidden="true" /> Live · checked {checkedAt ? timeStr(checkedAt.toISOString()) : 'just now'}
              </>
            )}
          </p>
        )}
      </main>
    </div>
  );
}
