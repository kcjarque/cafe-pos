'use client';

import { useState } from 'react';
import Modal from './Modal';
import Icon, { CupIcon } from './Icon';
import ProductPhoto from './ProductPhoto';
import { money } from '../lib/client';

export default function OptionsModal({ product, settings, onClose, onAdd, initialSelections, addLabel = 'Add to order' }) {
  const groups = product.options || [];
  const [sel, setSel] = useState(() =>
    groups.map((g, i) => {
      const v = initialSelections?.[i];
      return Number.isInteger(v) && g.choices[v] ? v : 0;
    })
  );
  const [qty, setQty] = useState(1);

  const choices = groups.map((g, i) => g.choices[sel[i] || 0]);
  const unit = product.price_cents + choices.reduce((a, c) => a + (c.price_delta_cents || 0), 0);
  const remembered = Boolean(initialSelections && initialSelections.some((v) => v > 0));

  return (
    <Modal
      title={product.name}
      hideTitle
      onClose={onClose}
      size="md"
      className="opt-dlg"
      initialFocus=".opt-add"
      footer={
        <div className="opt-foot">
          <div className="stepper stepper-lg" role="group" aria-label="Quantity">
            <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Decrease quantity" disabled={qty <= 1}>
              <Icon name="minus" size={20} />
            </button>
            <output aria-live="polite">{qty}</output>
            <button type="button" onClick={() => setQty((q) => Math.min(99, q + 1))} aria-label="Increase quantity">
              <Icon name="plus" size={20} />
            </button>
          </div>
          <button type="button" className="btn btn-primary btn-xl opt-add" onClick={() => onAdd(sel, qty)}>
            <span>{addLabel}</span>
            <span className="btn-amount tnum">{money(unit * qty, settings)}</span>
          </button>
        </div>
      }
    >
      <div className="opt-hero">
        <ProductPhoto name={product.name} className="opt-photo" eager />
        <div className="opt-hero-text">
          <h2 className="opt-name" aria-hidden="true">{product.name}</h2>
          {product.description && <p className="opt-desc">{product.description}</p>}
          <p className="opt-base tnum">{money(product.price_cents, settings)}</p>
        </div>
      </div>

      {remembered && (
        <p className="opt-remembered">
          <Icon name="restore" size={16} /> Last choice preselected
        </p>
      )}

      {groups.map((g, gi) => {
        const isSize = /size/i.test(g.name);
        return (
          <fieldset key={`${g.name}-${gi}`} className="opt-group">
            <legend className="opt-legend">{g.name}</legend>
            <div className={isSize ? 'opt-sizes' : 'opt-chips'}>
              {g.choices.map((c, ci) => {
                const active = sel[gi] === ci;
                return (
                  <button
                    type="button"
                    key={`${c.label}-${ci}`}
                    className={`${isSize ? 'opt-size' : 'opt-chip'} ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setSel((s) => s.map((v, i) => (i === gi ? ci : v)))}
                  >
                    {isSize && <CupIcon scale={g.choices.length > 1 ? ci / (g.choices.length - 1) : 0} />}
                    <span className="opt-label">{c.label}</span>
                    <span className="opt-delta tnum">
                      {c.price_delta_cents ? `+${money(c.price_delta_cents, settings)}` : 'Included'}
                    </span>
                    {active && !isSize && <Icon name="check" size={16} className="opt-tick" />}
                  </button>
                );
              })}
            </div>
          </fieldset>
        );
      })}
    </Modal>
  );
}
