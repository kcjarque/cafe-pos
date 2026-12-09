'use client';

import { useEffect, useId, useRef } from 'react';
import Icon from './Icon';

let openCount = 0;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible dialog.
 * variant: 'center' (sheet on phones) | 'drawer' (slides from the right, sheet on phones)
 * size: 'sm' | 'md' | 'lg'
 * onClose undefined → dialog cannot be dismissed (e.g. while saving).
 */
export default function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  variant = 'center',
  size = 'md',
  hideTitle = false,
  className = '',
  initialFocus,
}) {
  const ref = useRef(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement;
    const node = ref.current;
    const target =
      (initialFocus && node?.querySelector(initialFocus)) ||
      node?.querySelector('[data-autofocus]') ||
      node;
    target?.focus({ preventScroll: true });

    const onKey = (e) => {
      if (e.key === 'Escape' && closeRef.current) {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === 'Tab' && node) {
        const items = [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    node?.addEventListener('keydown', onKey);
    openCount += 1;
    document.body.classList.add('no-scroll');
    return () => {
      node?.removeEventListener('keydown', onKey);
      openCount -= 1;
      if (openCount <= 0) document.body.classList.remove('no-scroll');
      if (previous && typeof previous.focus === 'function') previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className={`dlg-layer dlg-layer-${variant}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div
        ref={ref}
        className={`dlg dlg-${variant} dlg-${size} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <span className="dlg-grabber" aria-hidden="true" />
        <div className={`dlg-head ${hideTitle ? 'dlg-head-bare' : ''}`}>
          <div className="dlg-titles">
            <h2 id={titleId} className={hideTitle ? 'sr-only' : 'dlg-title'}>
              {title}
            </h2>
            {subtitle && !hideTitle && <p className="dlg-sub">{subtitle}</p>}
          </div>
          {onClose && (
            <button type="button" className="icon-btn dlg-close" onClick={onClose} aria-label="Close">
              <Icon name="close" size={20} />
            </button>
          )}
        </div>
        <div className="dlg-body">{children}</div>
        {footer && <div className="dlg-foot">{footer}</div>}
      </div>
    </div>
  );
}
