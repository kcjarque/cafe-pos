import { ApiError, listMenu } from './db';

export function sanitizeOptions(options) {
  if (!Array.isArray(options)) return [];
  return options
    .filter((g) => g && typeof g.name === 'string' && Array.isArray(g.choices))
    .map((g) => ({
      name: String(g.name).slice(0, 40),
      choices: g.choices
        .filter((c) => c && typeof c.label === 'string')
        .map((c) => ({
          label: String(c.label).slice(0, 40),
          price_delta_cents: Math.max(0, parseInt(c.price_delta_cents, 10) || 0),
        })),
    }))
    .filter((g) => g.choices.length > 0);
}

const MAX_LINES = 50;
const MAX_QTY = 99;

// Prices and names always come from the menu table, never from the request.
// Clients send { product_id, quantity, selections, note } where selections is
// the chosen index for each option group, in menu order.
export async function resolveOrderItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new ApiError('Order has no items');
  if (rawItems.length > MAX_LINES) throw new ApiError('Too many items in one order');

  const menu = await listMenu(true);
  const products = new Map(menu.products.map((p) => [p.id, p]));
  const archivedCats = new Set(menu.categories.filter((c) => c.archived).map((c) => c.id));

  return rawItems.map((raw) => {
    const product = products.get(Number(raw.product_id));
    if (!product || product.archived || archivedCats.has(product.category_id)) {
      throw new ApiError('An item in your order is no longer on the menu. Please refresh.', 409);
    }
    if (!product.available) throw new ApiError(`${product.name} is sold out right now`, 409);

    const quantity = Math.trunc(Number(raw.quantity ?? 1));
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
      throw new ApiError('Invalid item quantity');
    }

    const groups = Array.isArray(product.options) ? product.options : [];
    const rawSelections = Array.isArray(raw.selections) ? raw.selections : [];
    let delta = 0;
    const labels = [];
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i];
      const index = rawSelections[i] === undefined ? 0 : Math.trunc(Number(rawSelections[i]));
      const choice = group.choices[index];
      if (!Number.isInteger(index) || !choice) {
        throw new ApiError(`Choose a valid ${group.name} for ${product.name}`);
      }
      delta += Number(choice.price_delta_cents) || 0;
      labels.push(choice.label);
    }

    const note = raw.note ? String(raw.note).trim().slice(0, 120) || null : null;

    return {
      product_id: product.id,
      product_name: product.name,
      options_label: labels.length ? labels.join(' · ') : null,
      unit_price_cents: product.price_cents + delta,
      quantity,
      note,
    };
  });
}
