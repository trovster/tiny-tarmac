# Tiny Tarmac artwork

The tagline is **Mind the lamppost.** and the brand background is `#26272d` (the page, splash, theme colour and icons).

Everything below is generated from the game's own code:

```sh
npm run dev          # in one terminal
npm run artwork      # in another (ARTWORK_URL=... if the server is not on :5173)
```

It needs Chrome (or Playwright's headless Chromium; set `CHROME_BIN` to point elsewhere) and, for the launch images, Python with Pillow (`pip install pillow`). Run it again after changing the logo, the truck or the look of the town.

- **Logo:** `public/assets/ui/logo.webp`, drawn from `src/ui/logo.ts`. The title screen uses the same source directly. The splash in `index.html` shows it with a loading bar underneath; if the logo's shape changes, update the `aspect-ratio` there.
- **App icons:** `favicon-32.png`, `apple-touch-icon.png` (180 × 180), `icon-192.png` and `icon-512.png` in `public/assets/ui/`. The truck from the logo, square and full-bleed, because iOS and Android round the corners themselves.
- **Social card:** `public/assets/img/og-image.jpg` (1200 × 630). A capture of the running game, staged by `scripts/artwork.mjs`: a full truck clips a lamppost and loses a box, to the right of the logo. If the map changes, the script may need a different lamppost.
- **iOS launch images:** `scripts/startup-images.py` draws the logo at every iPhone and iPad size, and prints the matching tags for `index.html`. They are not committed; the deploy workflow makes them before the build.

Interface icons are [Hugeicons](https://hugeicons.com) (`@hugeicons/core-free-icons`, MIT), turned into inline SVG by `src/game/icons.ts`.
