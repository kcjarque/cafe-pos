// Menu photos live in /public/menu/menu-<slug>.jpg. Most specific rules first.
const PHOTO_RULES = [
  [/almond croissant/, 'almondcroissant'],
  [/flat white/, 'flatwhite'],
  [/mocha/, 'mocha'],
  [/cold brew/, 'coldbrew'],
  [/matcha/, 'matcha'],
  [/chai/, 'chai'],
  [/tea/, 'tea'],
  [/latte/, 'latte'],
  [/cappuccino/, 'cappuccino'],
  [/americano/, 'americano'],
  [/espresso/, 'espresso'],
  [/croissant/, 'croissant'],
  [/banana/, 'bananabread'],
  [/bagel/, 'bagel'],
  [/avocado/, 'avocadotoast'],
  [/burrito/, 'burrito'],
];

// Used when a newer photo (e.g. flatwhite) has not been generated yet.
const FALLBACK = {
  almondcroissant: 'croissant',
  flatwhite: 'latte',
};

export function photoSlug(name) {
  const lower = String(name || '').toLowerCase();
  const match = PHOTO_RULES.find(([pattern]) => pattern.test(lower));
  return match ? match[1] : null;
}

export function photoFor(name) {
  const slug = photoSlug(name);
  return slug ? `/menu/menu-${slug}.jpg` : null;
}

export function fallbackPhotoFor(name) {
  const slug = photoSlug(name);
  const fb = slug && FALLBACK[slug];
  return fb ? `/menu/menu-${fb}.jpg` : null;
}
