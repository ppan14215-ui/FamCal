/**
 * Julian 13.12.2026 ("zwei Ebenen"): the white content above, the dark area below to pull up. Three stages:
 *   0  collapsed: only the tabs and Memo, no field (the default)
 *   1  half: the chat field shows above the tabs
 *   2  full: the chat lives in the dark area, about a quarter of the white stays
 * The dark area pushes the white card's edge up, it never lies over it as a sheet. The tabs stay at the bottom.
 */
import { useSyncExternalStore } from 'react';
import { makeMutable } from 'react-native-reanimated';

/** 0 to 1 while the dark area rises from closed to the field (follows the finger); the Dock's field rides on it. */
export const fieldIn = makeMutable(0);

export type Stufe = 0 | 1 | 2;
let stufe: Stufe = 0;
const subs = new Set<() => void>();
export function setStufe(v: Stufe) { if (v !== stufe) { stufe = v; subs.forEach((l) => l()); } }
export const getStufe = () => stufe;
export const useStufe = () => useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => stufe, () => stufe);

/**
 * When the chat was last in view (Julian 15.12., "Neu" line from the colderoshay videos). What arrives while the
 * dark area is closed is new; the chat marks where it starts until it is closed again.
 */
let seenAt = Date.now();
subs.add(() => { if (stufe === 0) seenAt = Date.now(); });
export const getSeenAt = () => seenAt;
