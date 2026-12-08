# Photo prompts — BossLabs Café redesign

Paste each prompt into Qoder's image generator. Save each result with the exact
filename shown — the redesigned app picks them up automatically. Until a file
exists, the app falls back to the current photo, so nothing breaks.

---

## A. Menu photos (16) — one consistent studio set

Big chains (Starbucks, Tim Hortons) shoot every product the same way: same
background, same angle, same scale. That consistency is what makes a menu grid
look premium. The current photos are lovely lifestyle shots, but each has
different props and lighting, which reads busy at POS tile size.

**Size:** 1024 × 1024 (square) · **Format:** JPG · **Save to:** `cafe-pos/public/menu/`

Every menu prompt = the subject line below + this shared style block (paste the
whole thing each time):

> **STYLE BLOCK:** Premium coffee-chain menu photograph. Single product, centered,
> shot at a 30-degree three-quarter angle from slightly above. Seamless soft
> lavender-grey studio background (#ECEBF7) with a faint lighter glow behind the
> subject and a gentle floor gradient, no visible horizon line. Soft diffused key
> light from the upper left, subtle fill, natural soft contact shadow under the
> product. The product fills about 60% of the frame width with even empty space
> on all sides. No props, no hands, no text, no logos, no garnish beyond what is
> described. Tack-sharp, true-to-life color, appetizing, clean and modern.
> Square 1:1.

| File | Subject line (put before the style block) |
|---|---|
| `menu-americano.jpg` | A hot americano in a matte off-white ceramic cup on a matching saucer, dark crema with a thin golden rim. |
| `menu-cappuccino.jpg` | A cappuccino in a matte off-white ceramic cup on a matching saucer, tall dome of glossy milk foam with a light cocoa-brown ring. |
| `menu-coldbrew.jpg` | Cold brew coffee in a tall clear glass over large clear ice cubes, deep amber-brown, light condensation on the glass. |
| `menu-espresso.jpg` | A single espresso in a small matte off-white demitasse cup on a small saucer, thick hazelnut crema. |
| `menu-flatwhite.jpg` | A flat white in a smaller matte off-white ceramic cup on a saucer, thin glossy microfoam with a small tulip latte-art pattern. |
| `menu-latte.jpg` | A latte in a wide matte off-white ceramic cup on a saucer, rosetta latte art, silky microfoam. |
| `menu-mocha.jpg` | A mocha in a matte off-white ceramic cup on a saucer, chocolate-brown surface with a heart of milk foam and a light dusting of cocoa. |
| `menu-tea.jpg` | Hot black tea in a clear glass cup with a handle on a matte off-white saucer, clear copper-amber color, a few loose tea leaves on the saucer. |
| `menu-chai.jpg` | A chai latte in a matte off-white ceramic cup on a saucer, warm caramel-beige foam dusted with cinnamon, one star anise on the saucer. |
| `menu-matcha.jpg` | A matcha latte in a matte off-white ceramic cup on a saucer, vivid jade-green surface with a white rosetta latte art. |
| `menu-croissant.jpg` | One butter croissant on a round matte off-white plate, deep golden laminated layers, a few flakes on the plate. |
| `menu-almondcroissant.jpg` | One almond croissant on a round matte off-white plate, topped with toasted sliced almonds and a dusting of powdered sugar. |
| `menu-bananabread.jpg` | Two thick slices of toasted banana bread on a round matte off-white plate, with a small pat of butter melting on top. |
| `menu-bagel.jpg` | An everything bagel sliced open on a round matte off-white plate, thick swirl of whipped cream cheese, sesame and poppy seeds visible. |
| `menu-avocadotoast.jpg` | Avocado toast on thick sourdough on a round matte off-white plate, smashed avocado, red chili flakes, flaky salt. |
| `menu-burrito.jpg` | A breakfast burrito cut in half on a round matte off-white plate, cross-section showing scrambled egg, cheddar, potato and salsa, small ramekin of salsa beside it. |

---

## B. Brand photos (5) — lifestyle, warm, the "brand moments"

Shared style for these five (paste after each subject):

> **BRAND STYLE:** Editorial lifestyle photograph for a premium neighborhood
> coffee bar. Warm natural morning light, calm and uncluttered, light oak wood,
> off-white ceramics, a hint of soft periwinkle-blue (#4E51E8) in the
> environment (a wall, an apron, or a cup sleeve) as the only strong color.
> Shallow depth of field, true-to-life color, no text, no logos, no signage.

| File | Size | Where it appears | Subject |
|---|---|---|---|
| `public/hero.png` | 1792 × 1024 | Storefront top banner (text sits on the **left half** — keep the left 45% calm and softly out of focus) | A barista in a periwinkle-blue apron pouring latte art into an off-white cup at a light oak espresso bar, subject on the right third of the frame, softly blurred café interior on the left. |
| `public/craft.png` | 1536 × 1024 | "Small batch, unhurried" story section | Overhead close-up of hands shaping croissant dough on a floured oak bench next to a tray of freshly baked golden croissants, early-morning window light. |
| `public/visit.png` | 1536 × 1024 | "Come say good morning" visit section | Interior of a bright small café in the morning: light oak counter, a periwinkle-blue tiled wall behind the espresso machine, two stools, plants, nobody facing the camera. |
| `public/pos-signin.png` | 1024 × 1536 (portrait) | Left panel of the staff sign-in screen on iPad | Close-up of a café counter at opening time: a stack of off-white cups, a portafilter resting on a folded towel, soft light, calm and quiet, mostly empty space at the top for overlay text. |
| `public/order-ready.png` | 1024 × 1024 | Order-tracking page when the order is ready | A takeaway paper cup with a periwinkle-blue sleeve and a paper bag waiting on a light oak pickup counter, warm light, café softly blurred behind. |

---

## Tips

- Generate the **menu set in one session** and reuse the exact same style block —
  consistency matters more than any single shot.
- If a result has text/logos on cups, regenerate; the app overlays nothing on
  product photos, so stray text will show.
- Drop the files in and refresh — no code change needed.
