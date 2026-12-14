/**
 * Memo at work, in the white pill of the bar (Julian 14.12.: "Ja die Animation übernehmen und für uns anwenden",
 * then "Yeah" to the picture of the eleven states). While a state plays, his eyes step aside and the pill shows
 * what he is doing: listening bars, a thinking look, a light over dots while he searches or finds the day, a dot
 * hopping over lines while he reads a picture, ticks while he plans, a dot that leaps to the partner, a clock
 * hand, drifting eyes offline, a ring that breaks when something did not work, and a check when it is done.
 * Loops run while the work runs; results play once. Drawn in pill coordinates (84 x 44), transform and opacity only.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { View, Platform, type ViewStyle } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withRepeat, withTiming, cancelAnimation, Easing, useReducedMotion } from 'react-native-reanimated';
import { useBuddy, voiceLevel } from '../../lib/buddy';
import { useVeil } from '../Veil';
import { useMascot } from '../../lib/mascot';
import type { MorphKind } from './morphs';

export type Arbeit = 'listen' | 'think' | 'search' | 'read' | 'plan' | 'termin' | 'send' | 'remind' | 'offline' | 'fail' | 'done';
const LOOPS: Arbeit[] = ['listen', 'think', 'search', 'read', 'plan', 'offline'];
const INK = '#14302F';
const CYCLE = 2400;
/** A result plays the middle of its cycle once (from just before it starts to just after it ends), then his face comes back. */
const SHOT_FROM = 0.12, SHOT_TO = 0.9, SHOT = Math.round((SHOT_TO - SHOT_FROM) * CYCLE);

/** What a result becomes in the pill. A plain ^^ and a removal stay his own face. */
const SHOTS: Partial<Record<MorphKind, Arbeit>> = {
  termin: 'termin', sonne: 'termin', kuchen: 'termin', koffer: 'termin', pfeil: 'termin',
  korb: 'plan', haken: 'done', familie: 'done', herz: 'done',
  glocke: 'remind', uhr: 'remind', flieger: 'send', umschlag: 'send',
  lupe: 'search', konflikt: 'fail', offline: 'offline',
};

/** Which kind of thinking: a picture or a link is read, a place is searched, a list is planned. */
function denkArt(said: string | undefined, line: string | undefined): Arbeit {
  const s = `${said ?? ''} ${line ?? ''}`;
  if (/(Vom Bild|Von den Bildern|From the picture|lese das Rezept|Reading the recipe)/i.test(s)) return 'read';
  if (/\b(wo ist|wo gibt|in der nähe|adresse|weg zu|where is|nearby|address|directions)\b/i.test(s)) return 'search';
  if (/\b(liste|einkauf|aufgabe|packliste|plan(e|en)?|list|shopping|tasks?|todo)\b/i.test(s)) return 'plan';
  return 'think';
}

/** Web knows when the network is gone; on the phone there is no such signal in the app yet. */
function useOffline() {
  const [off, setOff] = useState(() => Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const on = () => setOff(false), offF = () => setOff(true);
    window.addEventListener('online', on); window.addEventListener('offline', offF);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', offF); };
  }, []);
  return off;
}

/** The state to show now: listening first, then a result that just landed, then the work that runs, then offline. */
export function useArbeit(hearing: boolean): { a: Arbeit | null; n: number } {
  const b = useBuddy();
  const veil = useVeil();
  const offline = useOffline();
  const [shot, setShot] = useState<{ a: Arbeit; n: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fire = (a: Arbeit) => {
    if (timer.current) clearTimeout(timer.current);
    setShot((p) => ({ a, n: (p?.n ?? 0) + 1 }));
    timer.current = setTimeout(() => setShot(null), SHOT - 120);
  };
  const joy0 = useRef(b.joy), sad0 = useRef(b.sad);
  useEffect(() => { if (b.joy !== joy0.current) { joy0.current = b.joy; const a = b.joyKind ? SHOTS[b.joyKind] : undefined; if (a) fire(a); } }, [b.joy]);
  useEffect(() => { if (b.sad !== sad0.current) { sad0.current = b.sad; fire('fail'); } }, [b.sad]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const n = shot?.n ?? 0;
  if (b.listening || hearing) return { a: 'listen', n };
  if (shot) return { a: shot.a, n };
  if (veil.phase === 'think' || b.thinking) return { a: denkArt(veil.said, veil.lines?.[veil.lines.length - 1]), n };
  return { a: offline ? 'offline' : null, n };
}

// Easing as worklets: out (cubic-bezier .23,1,.32,1 near enough), in-out for moves on screen, in for falling.
const eo = (p: number) => { 'worklet'; return 1 - Math.pow(1 - p, 4); };
const io = (p: number) => { 'worklet'; return p < 0.5 ? 8 * p * p * p * p : 1 - Math.pow(-2 * p + 2, 4) / 2; };
const ei = (p: number) => { 'worklet'; return p * p * p; };
const lin = (p: number) => { 'worklet'; return p; };
/** Keyframes: at[i] (0..1 of a cycle) holds v[i], eased between. */
const kf = (t: number, at: number[], v: number[], e: (p: number) => number = lin) => {
  'worklet';
  if (t <= at[0]) return v[0];
  for (let i = 1; i < at.length; i++) if (t <= at[i]) return v[i - 1] + (v[i] - v[i - 1]) * e((t - at[i - 1]) / (at[i] - at[i - 1]));
  return v[v.length - 1];
};

const T = createContext<SharedValue<number> | null>(null);
/** One drawn piece: a box in pill coordinates and how it moves over the cycle. */
function P({ s, f }: { s: ViewStyle; f?: (t: number) => any }) {
  const t = useContext(T)!;
  const st = useAnimatedStyle(() => (f ? f(t.value) : {}));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute' }, s, st]} />;
}
const dot = (cx: number, cy: number, r: number, o = 1): ViewStyle => ({ left: cx - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: INK, opacity: o });
const ring = (cx: number, cy: number, r: number, w: number): ViewStyle => ({ left: cx - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: r, borderWidth: w, borderColor: INK });
const bar = (x: number, y: number, w: number, h: number, o = 1): ViewStyle => ({ left: x, top: y, width: w, height: h, borderRadius: Math.min(w, h) / 2, backgroundColor: INK, opacity: o });
const EYE_L = bar(33.5, 17.5, 5, 9), EYE_R = bar(45.5, 17.5, 5, 9);

function Listen() {
  return <>{[0, 1, 2, 3, 4].map((i) => (
    <P key={i} s={bar(29.5 + i * 6, 13, 3, 18)} f={(t) => {
      'worklet';
      const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * (t * 4 - i * 0.2));
      const lv = Math.min(1, voiceLevel.value * 1.6);
      return { transform: [{ scaleY: 0.3 + 0.7 * w * (0.55 + 0.45 * lv) }] };
    }} />
  ))}</>;
}
function Think() {
  return <>
    <P s={dot(42, 22, 17)} f={(t) => { 'worklet'; const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * t); return { opacity: 0.08 + 0.1 * w, transform: [{ scale: 0.92 + 0.14 * w }] }; }} />
    {[EYE_L, EYE_R].map((e, i) => <P key={i} s={e} f={(t) => { 'worklet'; const k = kf(t, [0, 0.3, 0.7, 1], [0, 1, 1, 0], io); return { transform: [{ translateX: 2.4 * k }, { translateY: -2.2 * k }] }; }} />)}
  </>;
}
function Search() {
  const grid = [0, 1, 2, 3, 4].flatMap((c) => [0, 1, 2].map((r) => <P key={`${c}${r}`} s={dot(30 + c * 6, 14 + r * 8, 1.3, 0.22)} />));
  return <>
    {grid}
    <P s={dot(36, 14, 2.4)} f={(t) => { 'worklet'; const at = [0, 0.18, 0.3, 0.42, 0.54, 0.66, 1]; return { transform: [{ translateX: kf(t, at, [0, 0, 12, 12, -6, 6, 6], io) }, { translateY: kf(t, at, [0, 0, 0, 8, 8, 0, 0], io) }] }; }} />
    <P s={ring(42, 14, 4.6, 1.6)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.64, 0.72, 0.8, 0.88], [0, 1, 1, 0]), transform: [{ scale: kf(t, [0.64, 0.72], [0.6, 1], eo) }] }; }} />
  </>;
}
function Read() {
  const at = [0, 0.18, 0.26, 0.32, 0.4, 0.46, 0.54, 0.6, 0.66, 0.74, 1];
  return <>
    <P s={bar(30, 15, 24, 2.4)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.3, 0.4, 0.8, 0.88], [0.18, 1, 1, 0.18]) }; }} />
    <P s={bar(30, 21, 24, 2.4)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.6, 0.7, 0.8, 0.88], [0.18, 1, 1, 0.18]) }; }} />
    <P s={bar(30, 27, 15, 2.4, 0.18)} />
    <P s={dot(31, 12, 2)} f={(t) => { 'worklet'; return { transform: [{ translateX: kf(t, at, [0, 0, 8, 12, 20, 24, 0, 8, 12, 20, 20]) }, { translateY: kf(t, at, [0, 0, -3, 0, -3, 0, 6, 3, 6, 6, 6]) }] }; }} />
  </>;
}
function Plan() {
  return <>{[0, 1, 2].map((r) => (
    <React.Fragment key={r}>
      <P s={ring(33, 14 + r * 8, 2.6, 1.4)} />
      <P s={dot(33, 14 + r * 8, 2.6)} f={(t) => { 'worklet'; const a = 0.24 + r * 0.16; return { opacity: kf(t, [a, a + 0.08, 0.8, 0.88], [0, 1, 1, 0], eo), transform: [{ scale: kf(t, [a, a + 0.08], [0.4, 1], eo) }] }; }} />
      <P s={bar(39, 13 + r * 8, 15, 2.2, 0.25)} />
    </React.Fragment>
  ))}</>;
}
function Termin() {
  const grid = [0, 1, 2, 3].flatMap((c) => [0, 1, 2].map((r) => <P key={`${c}${r}`} s={dot(33 + c * 6, 14 + r * 6, 1.3, 0.22)} />));
  const at = [0, 0.18, 0.28, 0.38, 0.48, 0.58, 1];
  return <>
    {grid}
    <P s={dot(33, 14, 2.2)} f={(t) => { 'worklet'; return { transform: [{ translateX: kf(t, at, [0, 0, 12, 6, 18, 12, 12], io) }, { translateY: kf(t, at, [0, 0, 0, 6, 6, 12, 12], io) }] }; }} />
    <P s={ring(45, 26, 4.2, 1.5)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.58, 0.66, 0.8, 0.88], [0, 1, 1, 0]), transform: [{ scale: kf(t, [0.58, 0.66], [0.5, 1], eo) }] }; }} />
  </>;
}
function Send() {
  // The dashed arc of the picture as three small dots that light up behind the leap.
  const trail = [[36, 15.5], [42, 13.2], [48, 15.5]];
  return <>
    <P s={ring(32, 22, 5, 1.5)} />
    <P s={ring(52, 22, 5, 1.5)} f={(t) => { 'worklet'; return { transform: [{ scale: kf(t, [0.48, 0.54, 0.62], [1, 1.2, 1], eo) }] }; }} />
    {trail.map(([x, y], i) => <P key={i} s={dot(x, y, 0.9)} f={(t) => { 'worklet'; const a = 0.24 + i * 0.06; return { opacity: kf(t, [a, a + 0.06, 0.5], [0, 0.4, 0]) }; }} />)}
    <P s={dot(32, 22, 2.2)} f={(t) => { 'worklet'; const at = [0, 0.2, 0.35, 0.5, 1]; return { transform: [{ translateX: kf(t, at, [0, 0, 9, 20, 20], io) }, { translateY: kf(t, at, [0, 0, -9, 0, 0], io) }] }; }} />
  </>;
}
function Remind() {
  return <>
    {[...Array(12)].map((_, i) => { const a = (i * Math.PI) / 6; return <P key={i} s={dot(42 + Math.sin(a) * 11, 22 - Math.cos(a) * 11, 1.2, i <= 4 ? 0.9 : 0.22)} />; })}
    <HandFill />
    <P s={dot(42, 22, 1.8)} />
  </>;
}
/** The clock hand turns about the centre: a box twice its length, centred there, drawn only in its upper half. */
function HandFill() {
  const t = useContext(T)!;
  const st = useAnimatedStyle(() => ({ transform: [{ rotate: `${kf(t.value, [0.18, 0.7], [0, 120], io)}deg` }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 41.2, top: 13, width: 1.6, height: 18 }, st]}>
      <View style={{ width: 1.6, height: 9, borderRadius: 0.8, backgroundColor: INK }} />
    </Animated.View>
  );
}
function Offline() {
  const drift = (dx: number, dy: number, o0: number) => (t: number) => {
    'worklet';
    const at = [0.14, 0.6, 0.8, 0.92];
    return { opacity: kf(t, at, [o0, 0.35, 0.35, o0], io), transform: [{ translateX: kf(t, at, [0, dx, dx, 0], io) }, { translateY: kf(t, at, [0, dy, dy, 0], io) }] };
  };
  return <>
    <P s={EYE_L} f={drift(-9, -5, 1)} />
    <P s={EYE_R} f={drift(10, 4, 1)} />
    <P s={dot(42, 22, 1.6)} f={drift(-4, 8, 0)} />
    <P s={dot(42, 22, 1.6)} f={drift(6, -8, 0)} />
  </>;
}
function Fail() {
  // Quarter arcs: a circle with only its top border, turned to where the piece sits on the ring.
  const arc = (rot: number): ViewStyle => ({ left: 34, top: 14, width: 16, height: 16, borderRadius: 8, borderWidth: 1.6, borderColor: 'transparent', borderTopColor: INK, transform: [{ rotate: `${rot}deg` }] });
  const fall = (rot: number, dx: number, dy: number, dr: number, a: number) => (t: number) => {
    'worklet';
    return { opacity: kf(t, [0.1, 0.18, a + 0.34, a + 0.4], [0, 1, 1, 0]), transform: [{ translateX: kf(t, [a, a + 0.34], [0, dx], ei) }, { translateY: kf(t, [a, a + 0.34], [0, dy], ei) }, { rotate: `${rot + kf(t, [a, a + 0.34], [0, dr], ei)}deg` }] };
  };
  return <>
    <P s={ring(42, 22, 8, 1.6)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.1, 0.18, 0.22, 0.26], [0, 1, 1, 0]) }; }} />
    <P s={arc(-45)} f={fall(-45, -3, 9, -40, 0.2)} />
    <P s={arc(80)} f={fall(80, 4, 10, 50, 0.24)} />
    <P s={bar(34, 28, 16, 2.2)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.58, 0.68, 0.82, 0.9], [0, 1, 1, 0]), transform: [{ scaleX: kf(t, [0.58, 0.68], [0.2, 1], eo) }] }; }} />
  </>;
}
function Done() {
  return <>
    <P s={ring(42, 22, 9, 1.2)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.26, 0.3, 0.52], [0, 0.6, 0]), transform: [{ scale: kf(t, [0.26, 0.52], [0.6, 1.7], eo) }] }; }} />
    {[...Array(8)].map((_, i) => { const a = (i * Math.PI) / 4, x = Math.cos(a) * 15, y = Math.sin(a) * 15; return (
      <P key={i} s={dot(42, 22, 1.1)} f={(t) => { 'worklet'; const k = kf(t, [0.26, 0.52], [0, 1], eo); return { opacity: kf(t, [0.26, 0.32, 0.52], [0, 1, 0]), transform: [{ translateX: x * k }, { translateY: y * k }, { scale: 0.4 + 0.6 * k }] }; }} />
    ); })}
    <P s={dot(42, 22, 8)} f={(t) => { 'worklet'; return { opacity: kf(t, [0.16, 0.28, 0.8, 0.88], [0, 1, 1, 0], eo), transform: [{ scale: kf(t, [0.16, 0.28], [0.7, 1], eo) }] }; }} />
    <Check />
  </>;
}
/** The white check on the disc: two strokes, grown in after the disc lands. */
function Check() {
  const t = useContext(T)!;
  const st = useAnimatedStyle(() => ({ opacity: kf(t.value, [0.3, 0.44, 0.8, 0.88], [0, 1, 1, 0], eo), transform: [{ scale: kf(t.value, [0.3, 0.44], [0.8, 1], eo) }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 34, top: 14, width: 16, height: 16 }, st]}>
      <View style={{ position: 'absolute', left: 3.2, top: 9.6, width: 5, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF', transform: [{ rotate: '45deg' }] }} />
      <View style={{ position: 'absolute', left: 5.6, top: 7.4, width: 8.6, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF', transform: [{ rotate: '-48deg' }] }} />
    </Animated.View>
  );
}

const DRAW: Record<Arbeit, () => React.JSX.Element> = { listen: Listen, think: Think, search: Search, read: Read, plan: Plan, termin: Termin, send: Send, remind: Remind, offline: Offline, fail: Fail, done: Done };

/**
 * The overlay. `vis` goes 0..1 as a state comes and goes; the bar fades Memo's own face by it, so there is
 * never his face and a state at once. Off with reduced motion and for the plain mic look.
 */
export default function MemoArbeit({ hearing, vis }: { hearing: boolean; vis: SharedValue<number> }) {
  const reduced = useReducedMotion();
  const minimal = useMascot() === 'minimal';
  const want = useArbeit(hearing);
  const a = reduced || minimal ? null : want.a;
  // The last state stays drawn while it fades out.
  const [shown, setShown] = useState<Arbeit | null>(a);
  const [key, setKey] = useState(0);
  const t = useSharedValue(0);
  useEffect(() => {
    if (a) {
      // A new state, or the same result again (two Termine in a row): start it over.
      setShown(a); setKey((k) => k + 1);
      vis.value = withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) });
    } else {
      vis.value = withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) });
      const id = setTimeout(() => setShown(null), 200);
      return () => clearTimeout(id);
    }
  }, [a, want.n]);
  useEffect(() => {
    cancelAnimation(t);
    const loop = !!shown && LOOPS.includes(shown);
    t.value = loop || !shown ? 0 : SHOT_FROM;
    if (!shown) return;
    t.value = loop
      ? withRepeat(withTiming(1, { duration: CYCLE, easing: Easing.linear }), -1, false)
      : withTiming(SHOT_TO, { duration: SHOT, easing: Easing.linear });
    return () => cancelAnimation(t);
  }, [shown, key]);
  const st = useAnimatedStyle(() => ({ opacity: vis.value, transform: [{ scale: 0.96 + 0.04 * vis.value }] }));
  if (!shown) return null;
  const Draw = DRAW[shown];
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', left: 0, top: 0, width: 84, height: 44 }, st]}>
      <T.Provider value={t}><Draw key={key} /></T.Provider>
    </Animated.View>
  );
}
