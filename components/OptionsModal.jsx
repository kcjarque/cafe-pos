'use client';

import { useState } from 'react';
import Modal from './Modal';
import { money } from '../lib/client';

export default function OptionsModal({ product, settings, onClose, onAdd }) {
  const groups = product.options || [];
  const [sel, setSel] = useState(() => groups.map(() => 0));
  const [qty, setQty] = useState(1);

  const choices = groups.map((g, i) => g.choices[sel[i] || 0]);
  const unit = product.price_cents + choices.reduce((a, c) => a + (c.price_delta_cents || 0), 0);

  return (
    <Modal title={product.name} onClose={onClose}>
      {groups.map((g, gi) => (
        <div key={g.name} className="opt-group">
          <div className="opt-title">{g.name}</div>
          <div className="opt-choices">
            {g.choices.map((c, ci) => (
              <button
                key={c.label}
                className={`opt-choice ${sel[gi] === ci ? 'active' : ''}`}
                onClick={() => setSel((s) => s.map((v, i) => (i === gi ? ci : v)))}
              >
                <span>{c.label}</span>
                <span>{c.price_delta_cents ? `+${money(c.price_delta_cents, settings)}` : 'Included'}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="opt-footer">
        <div className="qty qty-lg">
          <button className="qty-btn" onClick={() => setQty((q) => Math.max(1, q - 1))}>
            −
          </button>
          <span className="qty-val">{qty}</span>
          <button className="qty-btn" onClick={() => setQty((q) => q + 1)}>
            +
          </button>
        </div>
        <button className="btn btn-primary" onClick={() => onAdd(sel, qty)}>
          Add · {money(unit * qty, settings)}
        </button>
      </div>
    </Modal>
  );
}
