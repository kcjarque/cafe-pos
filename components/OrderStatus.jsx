'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  FALLBACK_SETTINGS,
  getJson,
  money,
  orderNo,
  timeStr,
} from '../lib/client';

function headlineFor(order) {
  if (order.status === 'voided') {
    return {
      title: 'Order cancelled',
      body: 'This order was cancelled and nothing was charged. Order again, or ask us at the counter.',
    };
  }
  if (order.status === 'paid') {
    return {
      title: 'Picked up — thank you',
      body: 'Enjoy your coffee. We will have the espresso machine warm tomorrow.',
    };
  }
  if (order.ready_at) {
    return {
      title: 'Ready for pickup',
      body: 'Come to the counter and give your name or order number.',
    };
  }
  return {
    title: 'We are making your order',
    body: 'Give us about ten minutes. This page updates by itself as soon as it is ready.',
  };
}

export default function OrderStatus({ token }) {
  const [order, setOrder] = useState(null);
  const [settings, setSettings] = useState(FALLBACK_SETTINGS);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');
  const [checkedAt, setCheckedAt] = useState(null);

  const load = useCallback(async () => {
    try {
      const [data, settingsData] = await Promise.all([
        getJson(`/api/store/orders/${encodeURIComponent(token)}`),
        getJson('/api/settings').catch(() => null),
      ]);
      setOrder(data.order);
      if (settingsData) setSettings({ ...FALLBACK_SETTINGS, ...settingsData.settings });
      setState('ready');
      setCheckedAt(new Date());
    } catch (err) {
      setError(err.message);
      setState((prev) => (prev === 'ready' ? 'ready' : 'error'));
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

  if (state === 'loading') {
    return (
      <div className="sf sf-order-page">
        <div className="sf-order-wrap">
          <p className="sf-order-loading">Looking up your order…</p>
        </div>
      </div>
    );
  }

  if (state === 'error' || !order) {
    return (
      <div className="sf sf-order-page">
        <div className="sf-order-wrap">
          <div className="sf-order-card">
            <h1 className="sf-order-h1">We could not find that order</h1>
            <p className="sf-order-body">
              {error || 'The link may have expired or been mistyped. Ask us at the counter and we will look it up by name.'}
            </p>
            <a className="sf-btn sf-btn-primary" href="/">
              Back to the menu
            </a>
          </div>
        </div>
      </div>
    );
  }

  const headline = headlineFor(order);
  const paid = order.status === 'paid';
  const voided = order.status === 'voided';
  const ready = Boolean(order.ready_at);

  return (
    <div className="sf sf-order-page">
      <header className="sf-order-top">
        <a className="sf-order-brand" href="/">
          {settings.cafe_name}
        </a>
        <a className="sf-link" href="/">
          Menu
        </a>
      </header>

      <main className="sf-order-wrap">
        <div className="sf-order-card">
          <div className="sf-order-meta">
            <span className="sf-order-no">{orderNo(order.order_number)}</span>
            {!voided && <span className="sf-order-pickup">Pickup {order.pickup_time}</span>}
          </div>

          <h1 className="sf-order-h1">{headline.title}</h1>
          <p className="sf-order-body">{headline.body}</p>

          {!voided && (
            <ol className="sf-steps">
              <li className="done">
                <span className="sf-step-dot" aria-hidden="true" />
                <span>
                  Order received
                  <small>{timeStr(order.created_at)}</small>
                </span>
              </li>
              <li className={ready || paid ? 'done' : 'active'}>
                <span className="sf-step-dot" aria-hidden="true" />
                <span>
                  {ready || paid ? 'Ready for pickup' : 'Being prepared'}
                  <small>
                    {ready_atText(order, ready, paid)}
                  </small>
                </span>
              </li>
              <li className={paid ? 'done' : ''}>
                <span className="sf-step-dot" aria-hidden="true" />
                <span>
                  Picked up
                  <small>{paid ? 'Paid at the counter' : 'Pay at the counter'}</small>
                </span>
              </li>
            </ol>
          )}

          <div className="sf-order-items">
            {order.items.map((it) => (
              <div className="sf-order-line" key={`${it.product_name}-${it.options_label}-${it.quantity}`}>
                <span>
                  {it.quantity}× {it.product_name}
                  {it.options_label && <em>{it.options_label}</em>}
                </span>
                <span className="tnum">{money(it.line_total_cents, settings)}</span>
              </div>
            ))}
            <div className="sf-order-total">
              <span>Total</span>
              <span className="tnum">{money(order.total_cents, settings)}</span>
            </div>
          </div>

          {!voided && !paid && (
            <p className="sf-order-note">
              Pay at the counter when you collect. We will hold your order under the name{' '}
              <strong>{order.customer_name}</strong>.
            </p>
          )}

          <a className="sf-btn sf-btn-primary sf-order-cta" href="/">
            {voided ? 'Order again' : 'Back to the menu'}
          </a>
        </div>

        {!voided && (
          <p className="sf-order-foot">
            Updates automatically{checkedAt ? ` · Checked ${timeStr(checkedAt.toISOString())}` : ''}
          </p>
        )}
      </main>
    </div>
  );
}

function ready_atText(order, ready, paid) {
  if (paid) return 'Collected and paid';
  if (ready && order.ready_at) return `Ready since ${timeStr(order.ready_at)}`;
  return 'Usually about ten minutes';
}
