/**
 * Julian 10.12.2026 (new bar with the input row): scrolling down slides the input row behind the bar, scrolling up
 * brings it back. Screens report their scroll offset here; the bar reads whether the row is tucked away.
 */
import { useSyncExternalStore } from 'react';

let tucked = false;
let last = 0;
let turn = 0;
const subs = new Set<() => void>();
const set = (v: boolean) => { if (v === tucked) return; tucked = v; subs.forEach((l) => l()); };

/** A screen scrolled to `y`. Tucks after 24 px down past the top, opens again after 16 px up or near the top. */
export function noteScroll(y: number) {
  const dy = y - last;
  if (Math.sign(dy) !== Math.sign(last - turn) && dy !== 0) turn = last;
  last = y;
  if (y < 24) { set(false); return; }
  if (y - turn > 24) set(true);
  else if (turn - y > 16) set(false);
}

/** Bring the row back (a tab switch, Memo tapped). */
export function openRow() { last = 0; turn = 0; set(false); }

export function useRowTucked() {
  return useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => tucked, () => tucked);
}
