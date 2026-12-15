/**
 * Memo as a half sheet over the page (Julian 19.11., built 23.11.; brand 28.11. after the Amie split view in the
 * handover, section 7): the nav moves up and becomes the line between page and talk. Its tabs still switch the page
 * above, the conversation stays below; the page stays scrollable and tappable while Memo works. Pull the line up and
 * it becomes the full Chat; pull it down, tap the open tab again or press back and it closes. The entries are the Chat tab's own.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, ScrollView, PanResponder, Keyboard, Platform, useWindowDimensions } from 'react-native';
import { GestureDetector, type NativeGesture, type PanGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, type SharedValue, useSharedValue, useAnimatedStyle, withTiming, Easing, runOnJS } from 'react-native-reanimated';
import { router, usePathname } from 'expo-router';
import Txt from './ui/Txt';
import LineIcon, { type LineName } from './ui/LineIcon';
import MemoMic from './buddy/MemoMic';
import { buddyTalk } from '../lib/buddy';
import PressScale from './ui/PressScale';
import { tokens } from '../theme';
import { useFeed } from '../lib/feed';
import { getFamily, myRole } from '../lib/sync';
import { short, TODAY } from '../lib/dates';
import { haptics } from '../lib/haptics';
import { tx } from '../i18n/lang';
import { setBarMode } from '../lib/navStyle';
import { Thinking, dayOf, Entry, OnInk } from './ChatCards';
import { useTyping, useKeyboardInset } from '../lib/keyboard';
import { getSeenAt, useStufe } from '../lib/ebene';
import { usePersons } from './ui/Person';

const SHOWN = 20;
const OUT = Easing.bezier(0.23, 1, 0.32, 1);
const TABS: { name: string; icon: LineName; label: () => string }[] = [
  { name: 'kalender', icon: 'cal', label: () => tx('Kalender', 'Calendar') },
  { name: 'jahr', icon: 'year', label: () => tx('Erstes Jahr', 'First year') },
  { name: 'listen', icon: 'list', label: () => tx('Listen', 'Lists') },
  { name: 'einstellungen', icon: 'person', label: () => tx('Profil', 'Profile') },
];

/** Where the sheet starts, from the top: half the screen at rest, two thirds tall while typing. */
const HALF = 0.46;
const TWO_THIRDS = 0.33;
const TALL = 0.08;

export default function MemoVerlauf({ foot, onClose }: { foot: number; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const feed = useFeed();
  const path = usePathname();
  const me = getFamily() ? myRole() : 'J';
  const scroller = useRef<ScrollView>(null);
  // In from below, the same way it goes back (MOTION.md: one place, one path). Transform and opacity only.
  const y = useSharedValue(40);
  const a = useSharedValue(0);
  useEffect(() => { y.value = withTiming(0, { duration: 260, easing: OUT }); a.value = withTiming(1, { duration: 200, easing: OUT }); }, []);
  const style = useAnimatedStyle(() => ({ opacity: a.value, transform: [{ translateY: y.value }] }));
  // Julian 28.11.: with the keyboard up the half sheet left room for one bubble. While typing it rides up and takes
  // two thirds of the screen; it goes back to half when the keys go. The keyboard itself moves the page, so this
  // follows it in the same beat (one value, no overshoot).
  const focus = useTyping();
  const kb = useKeyboardInset();
  const keys = focus && (Platform.OS === 'web' || kb > 0);
  // Pulled up (Julian 28.11.: "swipe it all the way or at least 90 %"), the sheet holds almost the whole screen.
  const [tall, setTall] = useState(false);
  const tallR = useRef(false);
  tallR.current = tall;
  const topV = useSharedValue(Math.round(height * HALF));
  useEffect(() => { topV.value = withTiming(Math.round(height * (tall ? TALL : keys ? TWO_THIRDS : HALF)), { duration: 240, easing: OUT }); }, [keys, tall, height]);
  const topStyle = useAnimatedStyle(() => ({ top: topV.value }));
  const close = () => onClose();
  // The whole Chat has its own field above the nav, so the sheet's open input is let go on the way.
  const go = (name: string) => { haptics.select(); if (name === 'chat') { Keyboard.dismiss(); setBarMode('rest'); } router.navigate(('/' + name) as any); };
  // The line goes with the finger: down far or fast closes, up far or fast opens the whole Chat.
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => { y.value = g.dy > 0 ? g.dy : Math.max(-60, g.dy * 0.5); },
    onPanResponderRelease: (_, g) => {
      // Down: a tall sheet steps back to half, a half one closes. Up: it grows to almost the whole screen.
      if ((g.dy > 90 || g.vy > 0.8) && tallR.current) { haptics.select(); setTall(false); y.value = withTiming(0, { duration: 200, easing: OUT }); }
      else if (g.dy > 90 || g.vy > 0.8) { y.value = withTiming(height, { duration: 220, easing: OUT }, () => runOnJS(close)()); }
      else if (g.dy < -70 || g.vy < -0.8) { haptics.select(); setTall(true); y.value = withTiming(0, { duration: 200, easing: OUT }); }
      else y.value = withTiming(0, { duration: 200, easing: OUT });
    },
  })).current;
  const shown = feed.slice(-SHOWN).filter((f) => !(f.answer && feed.some((x) => x.id === f.answer!.ask)));
  const here = TABS.find((t) => path.startsWith('/' + t.name))?.name;
  const slot = (t: typeof TABS[number]) => {
    const on = t.name === here;
    return (
      <PressScale key={t.name} scale={0.94} accessibilityRole="tab" accessibilityLabel={t.label()} accessibilityState={{ selected: on }}
        onPress={() => { if (on) close(); else go(t.name); }} style={{ flex: 1, height: 52, alignItems: 'center', justifyContent: 'center' }}>
        <LineIcon name={t.icon} size={23} color={on ? '#FFFFFF' : 'rgba(255,255,255,0.5)'} stroke={on ? 2 : undefined} />
        {on ? <View style={{ position: 'absolute', bottom: 4, width: 4, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' }} /> : null}
      </PressScale>
    );
  };
  let lastDay = '';
  return (
    <Animated.View exiting={FadeOut.duration(150)} style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, /* opaque: Android has no backdrop blur (Julian 24.11. 23:12) */ backgroundColor: tokens.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, boxShadow: `0 -1px 0 ${tokens.groupLine}, 0 -8px 24px rgba(20,48,47,0.08)` } as any, topStyle, style]}>
      {/* The nav, moved up: the same dark row as the bar below (Julian 10.12.: icons without words, Memo a white pill),
          now the line between the page and the talk (the draft "Memo halbes Blatt", 27.11.). */}
      <View {...pan.panHandlers} style={{ paddingHorizontal: 6, paddingTop: 6, paddingBottom: 4, backgroundColor: '#14302F', borderTopLeftRadius: 22, borderTopRightRadius: 22 }}>
        <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', marginBottom: 2 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 52 }}>
          {slot(TABS[0])}{slot(TABS[1])}
          <View style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ width: 84, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
              <MemoMic below box={40} size={40 / 0.8} color="#FFFFFF" eye="#14302F" ground="#FFFFFF" onPress={() => buddyTalk()} label={tx('Mit Memo sprechen', 'Talk to Memo')} />
            </View>
          </View>
          {slot(TABS[2])}{slot(TABS[3])}
        </View>
      </View>
      <ScrollView ref={scroller} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 18, paddingTop: 10, paddingBottom: foot + 14, gap: 20 }}>
        {shown.length ? shown.map((f) => {
          const d = dayOf(f.at);
          const head = d !== lastDay ? (lastDay = d, d === TODAY ? tx('Heute', 'Today') : short(d)) : null;
          return (
            <React.Fragment key={f.id}>
              {head ? <Txt size={12.5} line={16} weight={600} color={tokens.mute} style={{ alignSelf: 'center' }}>{head}</Txt> : null}
              <Entry f={f} mine={f.by === me} me={me} answer={f.ask ? feed.find((x) => x.answer?.ask === f.id) : undefined} />
            </React.Fragment>
          );
        }) : (
          <Txt size={15} line={21} color={tokens.sub} style={{ alignSelf: 'center', textAlign: 'center', paddingHorizontal: 20 }}>{tx('Sag oder schreib Memo, was ansteht.', 'Tell or type Memo what’s coming up.')}</Txt>
        )}
        <Thinking by={me} />
      </ScrollView>
    </Animated.View>
  );
}

/** A fine line in the writer's colour before what came while the chat was closed. */
function NeuLinie({ color }: { color: string }) {
  return (
    <Animated.View entering={FadeIn.duration(200)} accessibilityRole="text" accessibilityLabel={tx('Neue Nachrichten', 'New messages')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: -6 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: color, opacity: 0.7 }} />
      <Txt size={12} line={16} weight={600} color={color}>{tx('Neu', 'New')}</Txt>
      <View style={{ flex: 1, height: 1, backgroundColor: color, opacity: 0.7 }} />
    </Animated.View>
  );
}

/**
 * Julian 13.12. (two layers): the chat lives in the dark area under the white content. The same entries as the sheet,
 * on ink: day lines and the empty line in light grey. No head, no ground of its own; the dark area is the ground.
 */
/** The two layer nav pulls on the messages too: its Pan runs beside the list's own scrolling. */
function Wrap({ native, pull, children }: { native?: NativeGesture; pull?: PanGesture; children: React.ReactElement }) {
  if (!native || !pull) return children;
  return <GestureDetector gesture={pull}><GestureDetector gesture={native}>{children}</GestureDetector></GestureDetector>;
}

export function ChatVerlauf({ padBottom = 12, native, pull, atTop, scroll = true }: { padBottom?: number; native?: NativeGesture; pull?: PanGesture; atTop?: SharedValue<number>; scroll?: boolean }) {
  const feed = useFeed();
  const me = getFamily() ? myRole() : 'J';
  const scroller = useRef<ScrollView>(null);
  const shown = feed.slice(-SHOWN).filter((f) => !(f.answer && feed.some((x) => x.id === f.answer!.ask)));
  // "Neu" (Julian 15.12.): where the entries start that came while the chat was closed. Fixed when it opens, gone when it closes.
  const stufe = useStufe();
  const persons = usePersons();
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => { setSince(stufe === 0 ? null : (s) => s ?? getSeenAt()); }, [stufe]);
  const firstNew = since == null ? undefined : shown.find((f) => Date.parse(f.at) > since && f.by !== me)?.id;
  let lastDay = '';
  return (
    <OnInk.Provider value>
    <Wrap native={native} pull={pull}>
    <ScrollView ref={scroller} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
      scrollEnabled={scroll} scrollEventThrottle={16} onScroll={(e) => { if (atTop) atTop.value = e.nativeEvent.contentOffset.y <= 2 ? 1 : 0; }}
      style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 16, paddingTop: 8, paddingBottom: padBottom, gap: 18 }}>
      {shown.length ? shown.map((f) => {
        const d = dayOf(f.at);
        const head = d !== lastDay ? (lastDay = d, d === TODAY ? tx('Heute', 'Today') : short(d)) : null;
        return (
          <React.Fragment key={f.id}>
            {head ? <Txt size={12.5} line={16} weight={600} color="rgba(255,255,255,0.5)" style={{ alignSelf: 'center' }}>{head}</Txt> : null}
            {f.id === firstNew ? <NeuLinie color={persons[f.by]?.tint ?? '#F4A340'} /> : null}
            <Entry f={f} mine={f.by === me} me={me} answer={f.ask ? feed.find((x) => x.answer?.ask === f.id) : undefined} />
          </React.Fragment>
        );
      }) : (
        <Txt size={15} line={21} color="rgba(255,255,255,0.6)" style={{ alignSelf: 'center', textAlign: 'center', paddingHorizontal: 20 }}>{tx('Sag oder schreib Memo, was ansteht.', 'Tell or type Memo what’s coming up.')}</Txt>
      )}
      <Thinking by={me} />
    </ScrollView>
    </Wrap>
    </OnInk.Provider>
  );
}
