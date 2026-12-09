'use client';

import { useState } from 'react';
import { fallbackPhotoFor, photoFor } from '../lib/photos';

// Product image with graceful fallbacks: generated photo → older photo → initial monogram.
export default function ProductPhoto({ name, className = '', eager = false }) {
  const primary = photoFor(name);
  const [src, setSrc] = useState(primary);
  const [failed, setFailed] = useState(!primary);

  if (failed || !src) {
    return (
      <span className={`photo photo-mono ${className}`} aria-hidden="true">
        {String(name || '?').trim().charAt(0).toUpperCase()}
      </span>
    );
  }

  return (
    <span className={`photo ${className}`}>
      <img
        src={src}
        alt=""
        width="400"
        height="400"
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        draggable="false"
        onError={() => {
          const fb = fallbackPhotoFor(name);
          if (fb && src !== fb) setSrc(fb);
          else setFailed(true);
        }}
      />
    </span>
  );
}
