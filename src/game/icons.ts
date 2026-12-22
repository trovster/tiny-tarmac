import { ArrowDown02Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUp02Icon, HandIcon, PauseIcon, PlayIcon, RefreshIcon, VolumeHighIcon, VolumeMute02Icon } from '@hugeicons/core-free-icons'

type Icon = readonly (readonly [string, { readonly [key: string]: string | number }])[]
/** Hugeicons are `[tag, attributes][]` trees: render one to an inline SVG string that inherits `currentColor` and the font size. */
const svg = (icon: Icon) =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" aria-hidden="true" focusable="false">${icon
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${v}"`).join(' ')}/>`)
    .join('')}</svg>`

export const icons = {
  pause: svg(PauseIcon), play: svg(PlayIcon), sound: svg(VolumeHighIcon), muted: svg(VolumeMute02Icon), reset: svg(RefreshIcon),
  left: svg(ArrowLeft01Icon), right: svg(ArrowRight01Icon), up: svg(ArrowUp02Icon), down: svg(ArrowDown02Icon), handbrake: svg(HandIcon),
  star: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.5l-5.8 3.1 1.1-6.4-4.7-4.6 6.5-.9z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" d="M7 11V8a5 5 0 0 1 10 0v3"/><rect x="4" y="10.5" width="16" height="11" rx="2" fill="currentColor"/></svg>',
  box: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="#b98a57" d="M2 4h20v17H2z"/><path fill="#ffbe3d" d="M9.7 4h4.6v17H9.7z"/><path fill="#8d6238" d="M2 4h20v2.5H2z" opacity=".5"/></svg>',
  present: '<svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="#2a8f52" d="M2 8h20v14H2z"/><path fill="#df3b30" d="M10 8h4v14h-4zM12 8 4 8.5V1zM12 8l8 .5V1z"/></svg>',
}
