const NS = 'tt'

export interface Best { time: number; stars: boolean[] }
export type Steering = 'buttons' | 'stick'

function read<T>(key: string, fallback: T, valid: (v: T) => boolean): T {
  try {
    const v = localStorage.getItem(`${NS}:${key}`), value = v === null ? fallback : JSON.parse(v) as T
    return valid(value) ? value : fallback
  } catch { return fallback }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(`${NS}:${key}`, JSON.stringify(value)) } catch { /* private mode or full: nothing to save to */ }
}

export const loadBest = (id: string) => read<Best | null>(`best:${id}`, null, v => v === null || Number.isFinite(v?.time) && Array.isArray(v.stars) && v.stars.length === 3)
/** Records a finished shift: the fastest time, and every star ever earned. Returns the new best, and whether the time was a record. */
export function saveShift(id: string, time: number, stars: boolean[]) {
  const old = loadBest(id), best = { time: Math.min(old?.time ?? Infinity, time), stars: stars.map((s, i) => s || !!old?.stars[i]) }
  write(`best:${id}`, best)
  return { best, record: !!old && time < old.time }
}
export const loadMuted = () => read('muted', false, v => typeof v === 'boolean')
export const saveMuted = (on: boolean) => write('muted', on)
export const loadSteering = () => read<Steering>('steering', 'buttons', v => v === 'buttons' || v === 'stick')
export const saveSteering = (s: Steering) => write('steering', s)
