/** The truck seen from the side, about 250 × 175, wheels on y = 175. */
export const TRUCK = `
  <g stroke="#1d1e23" stroke-width="7" stroke-linejoin="round">
    <g transform="rotate(-7 80 100)">
      <path fill="#c4915a" d="M18 72h62v48H18z"/><path fill="#b27f4b" d="M82 72h62v48H82z"/><path fill="#c4915a" d="M30 28h52v44H30z"/><path fill="#b27f4b" d="M84 32h46v40H84z"/><path fill="#d09c63" d="M56-8h42v36H56z"/>
      <path stroke="none" fill="#ffbe3d" d="M44 75h11v42H44zM108 75h11v42h-11zM51 31h10v38H51zM102 35h9v34h-9zM73-5h9v30h-9z"/>
    </g>
    <path fill="#df3b30" d="M4 118h148V52q0-12 12-12h38q12 0 18 10l22 40q4 7 4 16v38H4z"/>
    <path fill="#9fd0d8" d="M174 58h24q7 0 10 6l14 26h-48z"/>
    <path fill="#fff" stroke-width="5" d="M234 108h12v16h-12z"/><path fill="none" stroke-width="5" d="M8 131h142"/>
    <circle cx="48" cy="148" r="24" fill="#2f3138"/><circle cx="196" cy="148" r="24" fill="#2f3138"/><circle cx="48" cy="148" r="8" fill="#f3ead6"/><circle cx="196" cy="148" r="8" fill="#f3ead6"/>
  </g>`
/** A lamppost bent over by something large, standing on y = 0. */
export const LAMPPOST = `
  <path fill="none" stroke="#1d1e23" stroke-width="25" stroke-linecap="round" stroke-linejoin="round" d="M0 0q-4-70 14-104t78-26"/>
  <path fill="none" stroke="#7b8594" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" d="M0 0q-4-70 14-104t78-26"/>
  <path fill="#ffbe3d" stroke="#1d1e23" stroke-width="7" stroke-linejoin="round" d="m76-104 12-34 40 14-12 34z"/>`

/** The tagline, and again with a narrower outline: the wide one alone leaves see-through specks inside letters like o. */
const outlined = (text: string) => text + text.replace('stroke-width="14"', 'stroke-width="7"')
/** The title lockup: road-sign slabs, the truck, and what it has just done to a lamppost. */
export const LOGO = `<svg class="logo-art" viewBox="0 -20 1000 540" role="img" aria-label="Tiny Tarmac">
  <g transform="rotate(-3 500 250)">
    <g fill="#fff" stroke="#fff" stroke-width="34" stroke-linejoin="round"><path d="M78 66h432l-22 146H56zM52 200h922l-34 224H18z"/><g transform="translate(560 27)"><path d="M2 40 30-12h70l54 50 50-2 46 66v60H4z"/></g><path d="M868 196l-6-60 20-54 70-6 34 20-8 40-50 60z"/></g>
    <path fill="#26272d" d="M78 66h432l-22 146H56zM52 200h922l-34 224H18z"/>
    <path fill="#34353d" d="M66 372h880l-8 52H18l4-24z"/>
    <g fill="#f3ead6"><path d="M66 392h70l-2 12H64zM186 392h70l-2 12h-70zM306 392h70l-2 12h-70zM426 392h70l-2 12h-70zM546 392h70l-2 12h-70zM666 392h70l-2 12h-70zM786 392h70l-2 12h-70z"/></g>
    <g font-family="Barlow, sans-serif" font-weight="900" font-style="italic">
      <text x="92" y="190" font-size="156" fill="#ffbe3d" textLength="372" lengthAdjust="spacingAndGlyphs">TINY</text>
      <text x="58" y="364" font-size="216" fill="#fff" textLength="872" lengthAdjust="spacingAndGlyphs">TARMAC</text>
    </g>
    <g transform="translate(562 26)">${TRUCK}</g>
    <g transform="translate(872 200) scale(.9)">${LAMPPOST}</g>
    ${outlined(`<text x="500" y="488" text-anchor="middle" font-family="Barlow, sans-serif" font-weight="900" font-style="italic" font-size="45" fill="#fff" stroke="#26272d" stroke-width="14" stroke-linejoin="round" paint-order="stroke">Mind the lamppost.</text>`)}
  </g></svg>`
