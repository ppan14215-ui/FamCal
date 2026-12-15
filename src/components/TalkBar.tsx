/**
 * Sprechen oder schreiben (Pivot 26.10., überall seit 27.10.): one field at
 * the bottom of every screen, with plus (photo and more), text and mic like a
 * chat app. The mic
 * uses the phone's own speech recognition in the app and the browser's on
 * the web; in the testlink that is blocked, so it says an example sentence
 * and marks it as one.
 * Like the Claude app the field grows upwards with the text, up to four
 * lines, then scrolls inside (Julian 27.10.).
 */
import React, { useEffect, useRef, useState } from 'react';
import { voiceLevel, setBuddy, dockIn, dockOut } from '../lib/buddy';
import { View, TextInput, Platform, Image } from 'react-native';
import Txt from './ui/Txt';
import LineIcon from './ui/LineIcon';
import PressScale from './ui/PressScale';
import VoiceBars from './VoiceBars';
import VoiceRing from './VoiceRing';
import VoiceWaves from './VoiceWaves';
import { useMicStyle } from '../lib/micStyle';
import Animated, { useSharedValue, withTiming, LinearTransition, FadeIn, FadeOut, Easing } from 'react-native-reanimated';
// Julian 04.11.: the input moves between its states like the Claude app (ease-out, under 300 ms).
const MORPH = LinearTransition.duration(240).easing(Easing.bezier(0.23, 1, 0.32, 1));
const SHOW = FadeIn.duration(180);
const HIDE = FadeOut.duration(120);
import { tokens, fonts, blend } from '../theme';
import { haptics } from '../lib/haptics';
import { setTyping } from '../lib/keyboard';
import { LIVE } from '../lib/live';
import { usePrefill, takeFill } from '../lib/simple';
import { tx } from '../i18n/lang';
import { toast } from '../state/store';
import { hearInCloud, cloudOn, cloudCapped, cloudWhy, lastHear } from '../lib/hoeren';
import { liveEarsReady, startLiveEars } from '../lib/liveEars';
import { reportNote } from '../lib/sentry';
import { track } from '../lib/analytics';
import { speechLocale, speechLang } from '../lib/speechLang';
import { setSpeak, getSpeak, speakHandlers } from '../lib/speak';
import MemoMic from './buddy/MemoMic';
import Pin from './buddy/Pin';
import { useMascot } from '../lib/mascot';
import { usePics, dropPic, takePics, addPic } from '../lib/attach';
import { useVeil } from './Veil';
import { readLines, canRead, pickImage } from '../lib/screenshot';

/** The cloud ears' day cap is said once per app launch. */
let toldCap = false;
/** The last listen request a bar acted on, shared by every bar (only one Dock), so a remount never replays it. */
let handledListen = 0;

// Phones and tablets: Enter on the screen keyboard adds a line.
const TOUCH = Platform.OS !== 'web' || (typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);

/**
 * Julian 31.10. 12:55: "Start und Stop sollten per Klick vom User gestartet und gestoppt werden wie bei Claude".
 * A tap starts, a second tap stops; no pause detection any more (it kept cutting sentences off).
 * Only a long safety cap ends a recording nobody stops, so a forgotten mic cannot run on.
 */
const MAX_MS = 3 * 60000;
/** How long a stopped recording may take to hand over its file before the app goes on without it. */
const FILE_WAIT_MS = 4000;
// Android ends on silence by itself unless told to wait; give it the same cap.
const ANDROID_SILENCE_MS = MAX_MS;

const LINE = 22;
const PAD = 11;

// A long hint stays on one line and ends in dots instead of growing the field.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const css = document.createElement('style');
  css.textContent = 'textarea[aria-label="Was steht an?"]::placeholder,textarea[aria-label="What\'s on?"]::placeholder{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';
  document.head.appendChild(css);
}

// A real soft shadow on Android too (Julian 30.10.: "sehr flach"); elevation alone draws a hard grey edge.
const lift = { boxShadow: '0 10px 28px rgba(22,35,42,0.14), 0 2px 6px rgba(22,35,42,0.06)' } as any;

type Props = {
  /** voice: the text came from the mic, so a follow-up may listen again. */
  onSend: (text: string, how?: { voice?: boolean }) => void;
  /** Opens Foto, Termin, Aufgabe, Entwurf. */
  onPlus?: () => void;
  /** The two layer field (Julian 15.12.): a paperclip for a photo where the plus is not. */
  clip?: boolean;
  /** What the mic says in the testlink, one after the other. */
  spoken: string[];
  placeholder?: string;
  /** A new value above 0 starts listening as if the mic was tapped, e.g. after the card asks a follow-up. */
  listenKey?: number;
  /** Changing it puts the cursor in the field ("Anders …" on a card, Julian 29.10.). */
  focusKey?: number;
  /** On the tabs (Julian 28.10.): a clear way back. The × sits on the left, the + moves next to the mic. */
  onClose?: () => void;
  /**
   * Like Claude and ChatGPT (Julian 29.10.: "klare Trennung"): plus on the left,
   * the text, a grey mic, and a send arrow only once there is text.
   */
  split?: boolean;
  /** Julian 04.11.: laid out like the Claude app input, text on top, plus left, mic and send right. */
  card?: boolean;
  /** Julian 04.11.: sits inside the dark one bar at rest; turns into the light block once you type. */
  dark?: boolean;
  /** Called when the field is left empty and nothing is listening (one bar folds back to its icon). */
  onIdle?: () => void;
  /** Called when the mic starts or text arrives (one bar: the input takes the whole width). */
  onBusy?: () => void;
  /** Julian 08.11.: speaking turns the bar into the Sprechkarte (SpeakCard in the Dock) instead of a wave in the field. */
  speakCard?: boolean;
  /**
   * Klar (Julian 13.11.): the card that grows out of Memo, for typing. Since 16.11. dark like the Sprechkarte, with Memo
   * in the same place ("immer im schwarzen Feld bleiben"): the words on top; below Memo, a hint, plus and send.
   */
  klar?: boolean;
  /** Klar off the tabs (Termin ändern): with nothing in it and no cursor the card is one slim dark line. */
  slim?: boolean;
  /** Julian 19.11. ("it closes all the time"): the field stays open when it loses focus; only a tap beside it, the back key or sending puts it away. */
  keepOpen?: boolean;
  /** Inside Memo's history sheet (Julian 23.11.): a light row, plus, a pale pill to type in, the mic and send. */
  sheet?: boolean;
  /** Julian 13.12. (two layers): the same row on the dark area under the white content. */
  ink?: boolean;
};

// Listeners of the last recording, shared by every TalkBar: the phone has one recognizer, and a bar that was swapped
// for a new one (the onboarding makes a new one per sentence) must not leave its listeners on it (Julian 05.11. 23:28).
const lastSubs = { current: [] as { remove: () => void }[] };
/** Counts recordings, so a timer or event of an older recording never touches the one running now (Julian 11.11.). */
let recSeq = 0;

export default function TalkBar({ onSend, onPlus, clip, spoken, listenKey, focusKey, onClose, split, card, dark, onIdle, onBusy, speakCard, klar, slim, keepOpen, sheet, ink, placeholder = tx('Sag oder schreib, was ansteht …', 'Say or type what\'s coming up …') }: Props) {
  const [text, setText] = useState('');
  const pics = usePics();
  const veil = useVeil();
  const [listening, setListening] = useState(false);
  const textRef = useRef(''); textRef.current = text;
  const listeningRef = useRef(false); listeningRef.current = listening;
  // Memo grows and wobbles with the voice while the mic is on (Julian 07.11.).
  useEffect(() => { if (listening) { setBuddy({ listening: true }); return () => setBuddy({ listening: false }); } }, [listening]);
  // Memo reads along while you type (Julian 08.11. 23:49).
  useEffect(() => { setBuddy({ typed: text.length }); }, [text.length]);
  useEffect(() => () => setBuddy({ typed: 0 }), []);
  const listenAt = useRef(0);
  /** How loud the voice is right now, 0 to 1; drives the bars in the mic. */
  const level = voiceLevel;
  const micStyle = useMicStyle();
  const [demo, setDemo] = useState(false);
  // Klar writes a little larger, on the dark card.
  const LN = sheet ? 20 : klar ? 24 : LINE;
  const MIN_H = LN + PAD * 2;
  // The two layer field grows to two lines, then scrolls inside (Julian 15.12.).
  const MAX_H = LN * (sheet && ink ? 2 : 4) + PAD * 2;
  const [boxH, setBoxH] = useState(MIN_H);
  const [focused, setFocused] = useState(false);
  const minimal = useMascot() === 'minimal';
  // Klar off the tabs: Memo lives in this field (at the end of the line, or in the open card), so the floating one stays away.
  useEffect(() => { if (!klar || !slim) return; dockIn(); return () => { dockOut(); }; }, [klar, slim]);
  const field = useRef<TextInput>(null);
  const blurT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const turn = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** Ends listening on the phone early: a second tap on the orb sends what was heard. */
  const stopNative = useRef<(() => void) | null>(null);
  /** Tapping into the field while the mic listens switches to typing (Julian 28.10.): what was heard stays, nothing is sent. */
  const toKeys = useRef<(() => void) | null>(null);
  const typed = useRef(false);
  /** The field holds spoken text; sending it counts as voice, so a follow-up may listen again. */
  const spokenText = useRef(false);
  /** ElevenLabs is writing the sentence down. */
  const [writing, setWriting] = useState(false);
  // Julian 31.10. 15:42: that grey guess was the phone's English and jumped to German at the end. With the cloud ears on
  // the field shows only a wave while listening (like Claude); the text appears once, correct.
  const [wavy, setWavy] = useState(false);
  // A bar that goes away while it still listens frees the recognizer, so the next bar starts on an idle one.
  useEffect(() => () => { timers.current.forEach(clearTimeout); clearTimeout(blurT.current); setTyping(false); if (listeningRef.current) toKeys.current?.(); }, []);

  // On the web the textarea never shrinks by itself, so measure it fresh.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const n = field.current as any;
    if (!n?.style) return;
    if (!text) return setBoxH(MIN_H);
    const was = n.style.height;
    n.style.height = '0px';
    const sh = n.scrollHeight;
    n.style.height = was;
    setBoxH(Math.min(MAX_H, Math.max(MIN_H, sh)));
  }, [text]);

  const send = (t = text, voice = spokenText.current) => {
    const q = t.trim();
    if (pics.length) return void sendWithPics(q, voice);
    if (!q) return;
    spokenText.current = false;
    setText('');
    haptics.tap();
    if (voice) onSend(q, { voice: true }); else onSend(q);
  };

  // Pictures go with the words like in the Claude app (Julian 11.11.). The phone reads each one; only that text
  // (numbers like an IBAN already cut out) goes along, the picture itself stays on the phone.
  const sendWithPics = async (q: string, voice: boolean) => {
    const all = takePics();
    spokenText.current = false;
    setText('');
    haptics.tap();
    const read = (await Promise.all(all.map((p) => readLines(p.uri).catch(() => [] as string[])))).map((l) => l.join(' / ')).filter(Boolean);
    if (!read.length && !q) { toast(tx('Auf dem Bild konnte ich keinen Text lesen.', "I couldn't read any text in the picture."), undefined, { kind: 'warn' }); return; }
    const from = read.length ? `${read.length > 1 ? tx('Von den Bildern', 'From the pictures') : tx('Vom Bild', 'From the picture')}: ${read.join(' // ')}` : '';
    const msg = [q, from].filter(Boolean).join('\n\n').slice(0, 2500);
    if (voice) onSend(msg, { voice: true }); else onSend(msg);
  };

  // Types the sentence letter by letter, as if it were heard, then sends it.
  const say = (sentence: string) => {
    setDemo(true);
    stopNative.current = () => { timers.current.forEach(clearTimeout); setDemo(false); setListening(false); setText(''); };
    let i = 0;
    const step = () => {
      i += 2;
      // The words a moment back count as understood (dark), the newest ones are still a guess (grey).
      if (speakCard) { const upto = sentence.slice(0, i); const cut = Math.max(0, upto.lastIndexOf(' ', i - 12)); setSpeak({ live: { sure: upto.slice(0, cut).trim(), part: upto.slice(cut).trim(), n: i } }); }
      else setText(sentence.slice(0, i));
      if (i < sentence.length) timers.current.push(setTimeout(step, 45));
      else timers.current.push(setTimeout(() => { setListening(false); setDemo(false); land(sentence); }, 500));
    };
    timers.current.push(setTimeout(step, 700));
  };

  // Julian 31.10.: spoken words never send by themselves. They land in the field, correct, and only Senden sends.
  // Julian 01.11.: like Claude, a send button next to the check while recording. It finishes and sends what was heard.
  const sendAfter = useRef(false);
  /** The Sprechkarte holds the spoken sentence until Senden (or Ändern hands it to the field). */
  const held = useRef(false);
  /** "Aa" in the Sprechkarte (klar): the words that land next go into the field and the keyboard comes up; nothing is sent. */
  const keysNext = useRef(false);
  const land = (t: string) => {
    if (keysNext.current) {
      keysNext.current = false; sendAfter.current = false; held.current = false;
      // The keyboard is already up (keys below): the spoken words go in front of what was typed in the meantime.
      const typedNow = textRef.current.trim();
      setText(typedNow ? `${t.trim()} ${typedNow}` : t.trim()); spokenText.current = true;
      onBusy?.();
      setTimeout(() => field.current?.focus(), 60);
      return;
    }
    // A question in the card may take the answer itself (a time for "Um wie viel Uhr?").
    const a = speakCard ? getSpeak().ask : null;
    if (a?.onSpoken && t.trim() && a.onSpoken(t.trim())) { sendAfter.current = false; held.current = false; setText(''); return; }
    if (sendAfter.current && t.trim()) { sendAfter.current = false; held.current = false; send(t, true); return; }
    sendAfter.current = false;
    setText(t.trim()); spokenText.current = true;
    if (speakCard) held.current = true;
  };
  // "Aa" with nothing heard: the recording is over and no words landed, so the keyboard comes up on the empty field.
  useEffect(() => {
    if (listening || writing || !keysNext.current) return;
    const t = setTimeout(() => { if (!keysNext.current) return; keysNext.current = false; onBusy?.(); field.current?.focus(); }, 80);
    return () => clearTimeout(t);
  }, [listening, writing]);
  // Julian 24.11. (a song went out as messages): every send button only stops while listening; what was heard waits to be seen.
  const finishAndSend = () => { if (!listening) return send(); listen(); };

  // The Sprechkarte shows what happens: listening, writing it down, the sentence ready to send.
  useEffect(() => {
    if (!speakCard) return;
    const ph = getSpeak().phase;
    // "Aa" was tapped: the card steps aside at once, the field and the keyboard take over while the words are still written down.
    if (keysNext.current && !listening) { if (ph !== 'idle') setSpeak({ phase: 'idle', text: '', live: null }); return; }
    if (listening) setSpeak({ phase: 'listen', text: '', live: null });
    else if (writing) setSpeak({ phase: 'write' });
    else if (held.current && text.trim()) setSpeak({ phase: 'text', text: text.trim() });
    else if (ph === 'listen' || ph === 'write' || ph === 'text') setSpeak({ phase: 'idle', text: '' });
  }, [listening, writing, text, speakCard]);
  useEffect(() => () => { if (speakCard) setSpeak({ phase: 'idle', text: '', ask: null }); }, [speakCard]);

  // One bar: speaking or text makes the input the whole bar; a mic that stops with nothing said folds it back.
  const busy = listening || !!text || pics.length > 0;
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current === busy) return;
    wasBusy.current = busy;
    if (busy) onBusy?.();
    // Julian 14.11.: "switching from voice to text does not work reliable". Stopping the mic made the bar idle for a
    // moment, it folded back to the nav, and the keyboard then opened on a hidden field (or not at all).
    else if (onIdle && !field.current?.isFocused() && !keysNext.current) onIdle();
  }, [busy]);
  const listen = () => {
    if (listening) { haptics.tap(); stopNative.current?.(); return; }
    typed.current = false;
    sendAfter.current = false;
    keysNext.current = false;
    haptics.select();
    setListening(true);
    listenAt.current = Date.now();
    track('voice_started', { screen: 'talkbar' });
    const sentence = spoken[turn.current++ % spoken.length];
    if (Platform.OS !== 'web') return listenNative(sentence);
    const SR = (globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition;
    if (!SR) return say(sentence);
    try {
      const r = new SR();
      r.lang = speechLocale();
      r.interimResults = true;
      r.continuous = true;
      let heard = '';
      let failed = false;
      const fallback = () => { if (failed) return; failed = true; try { r.abort(); } catch {} say(sentence); };
      // Blocked or silent mics often never answer, so wait at most 3 seconds for a first word.
      const guard = setTimeout(() => { if (!heard) fallback(); }, 3000);
      timers.current.push(guard);
      r.onresult = (e: any) => {
        const all = Array.from(e.results) as any[];
        heard = all.map((x: any) => x[0].transcript).join(' ');
        if (speakCard) setSpeak({ live: { sure: all.filter((x: any) => x.isFinal).map((x: any) => x[0].transcript).join(' ').trim(), part: all.filter((x: any) => !x.isFinal).map((x: any) => x[0].transcript).join(' ').trim(), n: (getSpeak().live?.n ?? 0) + 1 } });
        else setText(heard);
      };
      r.onerror = () => { clearTimeout(guard); fallback(); };
      r.onend = () => { clearTimeout(guard); if (failed) return; setListening(false); if (typed.current) return; if (heard) land(heard); else fallback(); };
      toKeys.current = () => { failed = true; clearTimeout(guard); try { r.abort(); } catch {} setListening(false); };
      stopNative.current = () => { const h = heard; toKeys.current?.(); if (h) land(h); };
      r.start();
    } catch {
      say(sentence);
    }
  };

  /**
   * Live ears (Julian 14.11. 13:21: only "Listening", then the whole text at once; 15.11. "Echtzeit aus der Cloud").
   * The microphone streams to the cloud while the person speaks; the speak card shows the current guess grey and
   * settled words in ink, in whatever language is spoken. A tap stops, the last words settle, the text lands.
   * Returns false when it could not start; the caller then hears the old way.
   */
  const listenLive = async (): Promise<boolean> => {
    const { ExpoSpeechRecognitionModule: SR } = await import('expo-speech-recognition');
    const ok = await SR.requestPermissionsAsync();
    if (!ok.granted) return false;
    lastSubs.current.forEach((x) => x.remove()); lastSubs.current = [];
    const seq = ++recSeq;
    setWavy(true);
    const ears = startLiveEars({
      hint: speechLang(),
      level: (v) => { if (seq === recSeq) level.value = withTiming(v, { duration: 100 }); },
      words: (sure, part) => { if (seq === recSeq && speakCard) setSpeak({ live: { sure, part, n: (getSpeak().live?.n ?? 0) + 1 } }); },
    });
    if (!ears) return false;
    let finishing: Promise<void> | null = null;
    const finish = () => (finishing ??= (async () => {
      if (typed.current) { ears.cancel(); return; }
      setWriting(true);
      const r = await ears.stop();
      setWriting(false);
      // One line per recording for the error log, never what was said.
      const outcome = r.via === 'live' ? 'live' : r.via === 'batch' ? 'live_batch' : 'live_none';
      reportNote('voice_rec', r.via === 'none' ? 'warning' : 'info', { outcome }, { marks: r.info.marks, total_ms: r.info.ms, peak: r.info.peak, bytes: r.info.bytes, partials: r.info.partials, commits: r.info.commits, live_error: r.info.error, cloud: true, why: '', keys: keysNext.current, hear: r.via === 'live' ? '' : JSON.stringify(lastHear()) });
      if (typed.current) return;
      track('voice_transcribed', { ok: !!r.text, engine: r.via === 'batch' ? 'cloud' : 'live', ms: listenAt.current ? Date.now() - listenAt.current : undefined });
      if (r.text) land(r.text);
      else if (keysNext.current) sendAfter.current = false;
      else { track('voice_failed', { reason: 'live_none' }); sendAfter.current = false; setText(''); haptics.tap(); toast(tx('Die Aufnahme kam nicht an. Tipp aufs Mikro und sag es bitte nochmal.', 'The recording didn\'t come through. Tap the mic and say it again.'), undefined, { kind: 'warn' }); }
    })());
    stopNative.current = () => { setListening(false); void finish(); };
    toKeys.current = () => { ears.cancel(); setListening(false); };
    // Only the user stops it; the cap is a safety net for a forgotten mic.
    timers.current.push(setTimeout(() => { if (seq === recSeq && listeningRef.current) stopNative.current?.(); }, MAX_MS));
    return true;
  };

  /**
   * The real app hears on the phone itself (Julian 27.10.: "Handy hört").
   * Apple and Google recognise German on the device; the text then goes to
   * "verstehen". Without the native module (Expo Go) or without permission it
   * falls back: the test link plays an example, the real app opens the
   * keyboard, whose own mic still works.
   */
  const listenNative = async (sentence: string) => {
    const fail = () => { setListening(false); if (LIVE) field.current?.focus(); else say(sentence); };
    // Live ears first (Julian 15.11.); a build without them, or a microphone that will not start, hears the old way.
    if (liveEarsReady()) { try { if (await listenLive()) return; } catch {} }
    try {
      const { ExpoSpeechRecognitionModule: SR } = await import('expo-speech-recognition');
      const ok = await SR.requestPermissionsAsync();
      if (!ok.granted || !SR.isRecognitionAvailable()) return fail();
      // Julian 31.10. 18:25: still every second try failed, and no recording reached the server. The phone kept the
      // last session open after the file came, so the next start hit a busy recognizer. Clear the old listeners and
      // make sure the recognizer is idle before a new start.
      lastSubs.current.forEach((x) => x.remove()); lastSubs.current = [];
      const idle = async () => {
        for (let i = 0; i < 10; i++) {
          let st = 'inactive';
          try { st = String(await SR.getStateAsync()); } catch {}
          if (st === 'inactive') return;
          if (i === 0) { try { SR.abort(); } catch {} }
          await new Promise((r) => setTimeout(r, 100));
        }
      };
      await idle();
      // Julian 11.11. 22:07: "every second recording wrong again", and those recordings never reached the server.
      // Android delivers the end/error of the session torn down before (the abort in idle() or after the last file)
      // a moment later, onto the listeners of this new one, which then finished at once with no file. Events only
      // count once this session has really started, and late timers of an older one leave it alone.
      const seq = ++recSeq;
      let alive = false;
      const live = () => { alive = true; };
      // Let the person finish (Julian 28.10.: "wartet nicht lange genug"): listen
      // on through short pauses and stop only after a longer silence or a second tap.
      let done = '';
      let part = '';
      let quiet: ReturnType<typeof setTimeout> | undefined;
      const heard = () => `${done} ${part}`.replace(/\s+/g, ' ').trim();
      // The recording the phone keeps (Android 13 and newer); ElevenLabs then writes the final text in the language it hears.
      let audio: string | null = null;
      let peak = -2;
      let audioDone: (() => void) | null = null;
      // A long sentence takes the phone a moment to close the file (31.10. 12:42 a voice note missed the cloud ears after 1.5 s and fell back to the phone's English guess); the wait ends the moment the file is there.
      // Julian 12.11.: "still not fixed". The 5 s wait used to start with the recording, not with the stop, so every
      // sentence longer than 5 s was finished before its file existed: the session was aborted, nothing went to the
      // cloud ears, and the phone's rough guess (or the "didn't come through" note) landed. The wait now starts at the stop.
      const audioFile = new Promise<void>((r) => { audioDone = r; });
      const t0 = Date.now();
      const marks: string[] = [];
      const mark = (m: string) => { if (marks.length < 40) marks.push(`${m}@${Date.now() - t0}`); };
      const cloud = cloudOn();
      setWavy(cloud);
      // One finish per recording, shared by the stop tap, the error and the end event. Julian 31.10. 16:10: every second
      // try failed: Android sends an error after a stop BEFORE the recording file; the second caller got an empty
      // promise, removed all listeners at once, and the file (audioend) arrived with nobody listening.
      let finishing: Promise<void> | null = null;
      const finish = () => (finishing ??= finishNow());
      const finishNow = async () => {
        if (typed.current) return;
        setWriting(true);
        mark('finish');
        await Promise.race([audioFile, new Promise<void>((r) => setTimeout(r, FILE_WAIT_MS))]);
        mark(audio ? 'file' : 'nofile');
        // The phone's guess may be empty when it heard the wrong language; the recording still goes to the cloud ears.
        // The file is here: close the session for good, so the next tap starts on an idle recognizer.
        try { if (String(await SR.getStateAsync()) !== 'inactive') SR.abort(); } catch {}
        const better = audio && (heard() || cloud) ? await hearInCloud(audio, speechLang(), peak) : null;
        setWriting(false);
        // One line per recording for the error log, never what was said: which events came when, and how the server answered.
        const outcome = better ? 'cloud' : !cloud ? (heard() ? 'phone' : 'none') : heard() ? 'phone_fallback' : audio ? 'cloud_empty' : 'no_file';
        reportNote('voice_rec', outcome === 'cloud' || outcome === 'phone' ? 'info' : 'warning', { outcome }, { marks: marks.join(' '), total_ms: Date.now() - t0, peak, cloud, why: cloud ? '' : cloudWhy(), keys: keysNext.current, phone_words: heard().split(' ').filter(Boolean).length, hear: JSON.stringify(lastHear()) });
        if (typed.current) return;
        // Julian 31.10. 15:20: "Lokale Handy-Erkennung ist offensichtlich nicht gut genug". With the cloud ears on, the
        // phone's guess (one language, often wrong English) never lands; a miss says so and asks to speak again.
        const ms = listenAt.current ? Date.now() - listenAt.current : undefined;
        if (cloud) {
          track('voice_transcribed', { ok: !!better, engine: 'cloud', ms });
          if (better) land(better);
          // The cloud ears missed it but the phone heard words (it listens in the family's language): those land, ready to
          // check, instead of throwing the sentence away (Julian 08.11.: "every second time it doesn't take it").
          else if (heard() && !cloudCapped()) land(heard());
          else if (cloudCapped() && heard()) {
            // Day cap of the cloud ears: the phone's own words land, said once (Julian 05.11. 22:15).
            land(heard());
            if (!toldCap) { toldCap = true; toast(tx('Für heute nutze ich die Spracherkennung vom Handy. Bitte kurz prüfen, was ankommt.', 'For today I use the phone’s own speech recognition. Please check what comes through.'), undefined, { kind: 'info' }); }
          }
          else if (keysNext.current) sendAfter.current = false;
          else { track('voice_failed', { reason: audio ? 'cloud_empty' : 'no_file' }); sendAfter.current = false; setText(''); haptics.tap(); toast(tx('Die Aufnahme kam nicht an. Tipp aufs Mikro und sag es bitte nochmal.', 'The recording didn\'t come through. Tap the mic and say it again.'), undefined, { kind: 'warn' }); }
          return;
        }
        const t = heard();
        track('voice_transcribed', { ok: !!t, engine: 'phone', ms });
        if (t) land(t); else fail();
      };
      const hush = (ms: number) => { clearTimeout(quiet); quiet = setTimeout(() => SR.stop(), ms); };
      const subs = [
        SR.addListener('start', () => { mark('start'); live(); }),
        SR.addListener('audiostart', () => { mark('audiostart'); live(); }),
        SR.addListener('result', (e) => {
          live();
          const t = e.results[0]?.transcript ?? '';
          if (e.isFinal) { done = `${done} ${t}`; part = ''; } else part = t;
          // The speak card shows the words as they come: settled ones dark, the current guess grey (Julian 11.11.).
          if (speakCard) setSpeak({ live: { sure: done.replace(/\s+/g, ' ').trim(), part: part.trim(), n: (getSpeak().live?.n ?? 0) + 1 } });
          // The phone hears in one language only, so its live guess is often wrong English (Julian 31.10.). With the cloud ears on it never shows.
          if (!cloud) setText(heard());
        }),
        // -2 to 10 from the phone; below 0 is inaudible.
        SR.addListener('volumechange', (e) => { if (seq === recSeq && e.value > -2) live(); if (e.value > peak) peak = e.value; level.value = withTiming(Math.min(1, Math.max(0, e.value / 10)), { duration: 100 }); }),
        // Android can end a long recording with an error (no-speech, network) although the file is there (31.10. 14:16 a
        // voice note skipped the cloud ears). Keep listening for the file and finish like a normal stop.
        SR.addListener('error', (e: any) => { mark(`error:${String(e?.error ?? '')}`); if (!alive || seq !== recSeq) return track('voice_failed', { reason: 'stale_error', code: String(e?.error ?? '') }); clearTimeout(quiet); setListening(false); void finish().finally(() => subs.forEach((x) => x.remove())); }),
        // A second teardown can send audioend again without a file; keep the first real one.
        SR.addListener('audioend', (e) => { mark(e.uri ? 'audioend' : 'audioend_nouri'); if (e.uri && seq === recSeq) { audio = e.uri; audioDone?.(); } }),
        SR.addListener('end', () => { mark('end'); if (!alive || seq !== recSeq) return track('voice_failed', { reason: 'stale_end' }); clearTimeout(quiet); setListening(false); void finish().finally(() => subs.forEach((x) => x.remove())); }),
      ];
      lastSubs.current = subs;
      // A tap on the mic ends at once (Julian 28.10.): keep what was heard and put it in the field, no waiting for the phone to finish.
      // stop, not abort, so the recording is finished and can go to the cloud ears.
      stopNative.current = () => {
        mark('tap_stop');
        clearTimeout(quiet); SR.stop(); setListening(false);
        // Android sometimes never closes a segmented session after stop, so the file never comes (Julian 31.10. 17:02,
        // still errors). abort() tears down and hands over the recording right away; the cloud writes the words anyway.
        setTimeout(() => { if (!audio && seq === recSeq) { mark('abort1200'); try { SR.abort(); } catch {} } }, 1200);
        void finish();
      };
      toKeys.current = () => { clearTimeout(quiet); SR.abort(); setListening(false); };
      // Only the user stops it; the cap is a safety net, not a pause guess.
      hush(MAX_MS);
      // A recognizer that never really starts (busy, no mic) would leave the mic spinning: after 4 s it ends like a
      // stop, so what there is (nothing, or a file) is handled the normal way.
      setTimeout(() => { if (!alive && seq === recSeq && !finishing) { track('voice_failed', { reason: 'no_start' }); try { SR.abort(); } catch {} setListening(false); void finish().finally(() => subs.forEach((x) => x.remove())); } }, 4000);
      SR.start({
        lang: speechLocale(), interimResults: true, continuous: true, addsPunctuation: true,
        volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: ANDROID_SILENCE_MS, EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: ANDROID_SILENCE_MS },
        recordingOptions: { persist: true },
      });
    } catch {
      fail();
    }
  };

  // The browser reports no volume, so the test link moves the bars like speech with short pauses.
  useEffect(() => {
    if (!listening) { level.value = withTiming(0, { duration: 200 }); return; }
    if (Platform.OS !== 'web') return;
    let pause = 0;
    const id = setInterval(() => {
      if (pause > 0) { pause--; level.value = withTiming(0.05, { duration: 120 }); return; }
      if (Math.random() < 0.06) pause = 4 + Math.floor(Math.random() * 5);
      level.value = withTiming(0.35 + Math.random() * 0.65, { duration: 110 });
    }, 120);
    return () => clearInterval(id);
  }, [listening]);

  // Keep the conversation going: the card asked something, so listen again.
  // In klar the card pops in first; focusing a field that is still growing let Android close the keyboard again.
  useEffect(() => { if (!focusKey) return; if (!klar) { field.current?.focus(); return; } const t = setTimeout(() => field.current?.focus(), 240); return () => clearTimeout(t); }, [focusKey]);
  // An example from the plus sheet lands in the field, ready to change (Julian 30.10.).
  const fill = usePrefill();
  useEffect(() => { if (!takeFill(fill.n)) return; setText(fill.text); setTimeout(() => field.current?.focus(), 250); }, [fill.n]);
  // Each listen request starts the mic once. Julian 08.11.: "every second recording fails again": since a Memo tap
  // also bumps the key, a bar that was rebuilt (another tab, the bar folding) saw the old key on mount and switched the
  // mic on by itself; the next tap on the mic then stopped that empty recording. Only a key newer than the last one counts.
  useEffect(() => {
    if (!listenKey || listenKey <= handledListen) return;
    handledListen = listenKey;
    if (listening || text.trim()) return;
    listen();
  }, [listenKey]);

  if (speakCard) {
    speakHandlers.stop = () => { if (listeningRef.current) listen(); };
    speakHandlers.again = () => { held.current = false; setText(''); listen(); };
    // Julian 24.11.: a background song went out as messages. While still listening (or writing it down) the arrow only
    // stops: the words stand in the card and a second tap sends, so nothing heard goes out unseen.
    speakHandlers.send = () => { if (listeningRef.current) { listen(); return; } if (writing) return; held.current = false; finishAndSend(); };
    // Julian 30.11. ("When I talk I want to send straight away"): the send button while listening stops the recording and
    // sends what was heard as soon as it is written down. Only his tap sends; nothing goes out by itself.
    speakHandlers.stopSend = () => { held.current = false; sendAfter.current = true; if (listeningRef.current) listen(); };
    speakHandlers.cancel = () => {
      held.current = false; sendAfter.current = false;
      if (listeningRef.current || writing) { typed.current = true; timers.current.forEach(clearTimeout); setDemo(false); toKeys.current?.(); setWriting(false); }
      setText('');
      const a = getSpeak().ask;
      setSpeak({ phase: 'idle', text: '', ask: a?.hold ? null : a });
    };
    speakHandlers.edit = () => { held.current = false; setSpeak({ phase: 'idle' }); setTimeout(() => field.current?.focus(), 300); };
    speakHandlers.keys = () => {
      held.current = false; sendAfter.current = false;
      // Still recording or writing it down (Julian 14.11.): the keyboard comes at once, never after the words. The recording
      // stops like a tap on Memo, and what was heard lands in the field when it is ready (land above).
      if (listeningRef.current || writing) {
        keysNext.current = true;
        onBusy?.();
        if (listeningRef.current) listen();
        else setSpeak({ phase: 'idle', text: '', live: null });
        setTimeout(() => field.current?.focus(), 80);
        return;
      }
      // A question that held the card open steps aside; it stays on its card above the field.
      const a = getSpeak().ask;
      setSpeak({ phase: 'idle', ask: a?.hold ? null : a });
      setTimeout(() => field.current?.focus(), 60);
    };
  }

  const plus = (
    <PressScale accessibilityLabel={tx('Foto, Termin, Aufgabe', 'Photo, event, task')} onPress={() => { if (listening) { typed.current = true; timers.current.forEach(clearTimeout); setDemo(false); toKeys.current?.(); setText(''); } onPlus?.(); }} style={{ width: split ? 36 : 44, height: split ? 36 : 44, marginBottom: split ? 6 : 2, marginLeft: split ? 4 : 0, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}>
      {/* Julian 30.10. 22:15: not black, a plain line icon like the mic; the dark bar below is the one dark thing. */}
      <LineIcon name="plus" size={24} color={dark && !text && !listening ? tokens.onInk : tokens.ink} stroke={2} />
    </PressScale>
  );

  /** The words stand on ink: in the one dark bar, and in klar always (Julian 16.11.). */
  const onDark = (card && dark) || (!!klar && !sheet) || !!ink;
  // Klar off the tabs, at rest: one slim line. The field keeps its place in the tree, so the first tap does not lose the cursor.
  const kLine = !!klar && !!slim && !sheet && !text && !pics.length && !focused && !listening && !writing;
  const fieldBox = (
      <View style={card ? { alignSelf: 'stretch' } : { flex: 1, minWidth: 0 }}>
      <TextInput
        ref={field}
        onFocus={() => {
          clearTimeout(blurT.current); setTyping(true); setFocused(true);
          if (listening) { typed.current = true; timers.current.forEach(clearTimeout); setDemo(false); toKeys.current?.(); }
        }}
        // Tapping send blurs the field first; wait so the button does not move away under the finger.
        onBlur={() => { blurT.current = setTimeout(() => { setTyping(false); setFocused(false); if (onIdle && !keepOpen && !textRef.current.trim() && !listeningRef.current) onIdle(); }, 350); }}
        multiline
        value={text}
        onChangeText={setText}
        // On a phone Enter makes a new line and the arrow sends, as in the Claude app.
        enterKeyHint={TOUCH ? 'enter' : 'send'}
        // On the phone contentSize already holds the padding; adding it again made the empty field two lines tall on Android (Julian 27.10.).
        onContentSizeChange={Platform.OS === 'web' ? undefined : (e) => setBoxH(text ? Math.min(MAX_H, Math.max(MIN_H, Math.ceil(e.nativeEvent.contentSize.height))) : MIN_H)}
        // With a real keyboard Enter sends and Shift plus Enter makes a new line.
        onKeyPress={(e: any) => {
          if (Platform.OS === 'web' && !TOUCH && e.nativeEvent.key === 'Enter' && !e.nativeEvent.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
        }}
        scrollEnabled={boxH >= MAX_H}
        editable={!demo}
        // The slim line writes its hint itself (one line that ends in dots on every phone).
        placeholder={kLine ? '' : writing ? tx('Schreibe auf …', 'Writing it down …') : listening && wavy ? '' : listening ? tx('Ich höre zu … Tippe ✓ wenn fertig', 'Listening … Tap ✓ when done') : placeholder}
        placeholderTextColor={((dark || klar) && !sheet) || ink ? 'rgba(255,255,255,0.55)' : tokens.mute}
        selectionColor={tokens.select} cursorColor={onDark ? tokens.onInk : tokens.ink}
        returnKeyType={TOUCH ? 'default' : 'send'}
        accessibilityLabel={tx('Was steht an?', 'What\'s on?')}
        style={[{ width: '100%', height: boxH, marginBottom: (card && !text) || klar ? 0 : 2, fontFamily: fonts[klar && !sheet ? 500 : 400], fontSize: sheet ? 16.5 : klar ? 18 : split ? 16 : 16.5, lineHeight: LN, color: ink ? '#FFFFFF' : onDark ? tokens.onInk : tokens.ink, paddingVertical: PAD, paddingHorizontal: klar ? 0 : split ? 3 : 8, textAlignVertical: 'top', includeFontPadding: false }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null]}
      />
      {listening && wavy ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: klar ? 0 : split ? 3 : 8, right: 6, top: 0, bottom: 2, justifyContent: 'center' }}>
          <VoiceWaves level={level} color={onDark ? tokens.onInk : undefined} />
        </View>
      ) : null}
      </View>
  );

  // Julian 04.11.: like the Claude app. At rest (and while the waves run) one line: plus, field, mic, send.
  // With text it grows into the card with the buttons below. The check sits where the mic was, in the same style.
  const one = !text && !pics.length;
  // Julian 05.11.: in the one bar the card sits inside the dark shape, so it draws light on dark and no box of its own.
  const dk = !!dark;
  const cInk = dk ? tokens.onInk : tokens.ink;
  const cardPlus = (
    <PressScale accessibilityLabel={tx('Foto, Termin, Aufgabe', 'Photo, event, task')} onPress={() => { if (listening) { typed.current = true; timers.current.forEach(clearTimeout); setDemo(false); toKeys.current?.(); setText(''); } onPlus?.(); }} style={{ width: 34, height: 34, borderRadius: 999, borderWidth: 1, borderColor: dk ? 'rgba(255,255,255,0.22)' : tokens.hair, alignItems: 'center', justifyContent: 'center' }}>
      <LineIcon name="plus" size={18} color={cInk} stroke={2} />
    </PressScale>
  );
  // Julian 08.11. 23:19: Memo sits where the mic was, so there is only one of him. Listening shows the check as before.
  const cardMic = !listening ? <MemoMic onPress={listen} /> : (
    <PressScale accessibilityLabel={listening ? tx('Fertig gesprochen', 'Done speaking') : tx('Sprechen', 'Speak')} onPress={listen} style={{ width: 34, height: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}>
      {listening ? <LineIcon name="check" size={21} color={cInk} stroke={2.4} /> : <LineIcon name="mic" size={20} color={cInk} />}
    </PressScale>
  );
  const live = !!text.trim() || listening || pics.length > 0;
  const cardSend = (
    <PressScale accessibilityLabel={tx('Senden', 'Send')} disabled={!live} onPress={finishAndSend} style={{ width: 34, height: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: live ? (dk ? tokens.onInk : tokens.ink) : dk ? 'rgba(255,255,255,0.12)' : tokens.chipBg }}>
      <LineIcon name="send" size={17} color={live ? (dk ? tokens.ink : tokens.onInk) : dk ? 'rgba(255,255,255,0.5)' : tokens.mute} />
    </PressScale>
  );
  // The pictures sit in the field above the text, each with an x, like the Claude app.
  const picRow = pics.length ? (
    <Animated.View key="a" layout={MORPH} entering={SHOW} exiting={HIDE} style={{ flexDirection: 'row', gap: 8, paddingTop: 6, paddingHorizontal: card ? 2 : 6 }}>
      {pics.map((p) => (
        <Animated.View key={p.id} layout={MORPH} entering={SHOW} exiting={HIDE} style={{ width: 64, height: 64 }}>
          <Image source={{ uri: p.uri }} style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: tokens.chipBg, borderWidth: 1, borderColor: dark || klar ? 'rgba(255,255,255,0.18)' : tokens.hair }} />
          <PressScale accessibilityLabel={tx('Bild entfernen', 'Remove picture')} hitSlop={8} onPress={() => { haptics.select(); dropPic(p.id); }}
            style={{ position: 'absolute', right: -6, top: -6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: dark || klar ? tokens.onInk : tokens.ink, borderWidth: 1.5, borderColor: dark || klar ? tokens.ink : tokens.row }}>
            <LineIcon name="x" size={12} color={dark || klar ? tokens.ink : tokens.onInk} stroke={2.4} />
          </PressScale>
        </Animated.View>
      ))}
    </Animated.View>
  ) : null;
  // One parent with keyed children, so the field is not remounted (and the keyboard stays) when the first letter turns the line into the card.
  const cardInput = (
    <Animated.View layout={MORPH} style={[one
      ? { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 26, paddingVertical: 4, paddingHorizontal: 8 }
      : { flexDirection: 'column', borderRadius: 24, paddingTop: 6, paddingHorizontal: 10, paddingBottom: 8, gap: 4 },
      dk ? { borderWidth: 1, borderColor: 'transparent' } : [{ backgroundColor: tokens.row, borderWidth: 1, borderColor: listening ? tokens.ink : tokens.hair }, lift]]}>
      {one ? <Animated.View key="p" layout={MORPH} entering={SHOW} exiting={HIDE}>{cardPlus}</Animated.View> : picRow}
      <Animated.View key="f" layout={MORPH} style={one ? { flex: 1, minWidth: 0 } : { alignSelf: 'stretch' }}>{fieldBox}</Animated.View>
      {one ? <Animated.View key="m" layout={MORPH} entering={SHOW} exiting={HIDE} style={{ flexDirection: 'row', gap: 6 }}>{cardMic}{cardSend}</Animated.View> : null}
      {one ? null : (
        <Animated.View key="r" layout={MORPH} entering={SHOW} exiting={HIDE} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {cardPlus}
          <View style={{ flex: 1 }} />
          {cardMic}
          {cardSend}
        </Animated.View>
      )}
    </Animated.View>
  );

  // Klar: the same dark card Memo speaks in, now for typing (Julian 16.11.: "immer im schwarzen Feld bleiben"). The
  // words on top; below Memo in his place from the Sprechkarte (a tap and he listens), a hint, plus and send. Its
  // edges, the row and Memo's place follow KlarCard in SpeakCard.tsx, so the change between the two is only the words.
  const kDim = (a: number) => blend(tokens.ink, tokens.onInk, a);
  const KS = 52.5;
  const kChip = { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' } as const;
  const kPlus = onPlus ? (
    <PressScale accessibilityLabel={tx('Foto, Termin, Aufgabe', 'Photo, event, task')} onPress={() => onPlus()} style={[kChip, { backgroundColor: kDim(0.14) }]}>
      <LineIcon name="plus" size={18} color={tokens.onInk} stroke={2} />
    </PressScale>
  ) : null;
  const klarInput = (
    <View style={[{ backgroundColor: tokens.ink, borderRadius: 26, boxShadow: '0 12px 28px rgba(17,20,23,0.24)' } as any,
      kLine ? { height: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 8, paddingRight: 5 } : { paddingTop: 4, paddingLeft: 14, paddingRight: 12, paddingBottom: 10 }]}>
      {kLine ? <View key="p">{kPlus}</View> : picRow}
      <View key="f" style={kLine ? { flex: 1, minWidth: 0, justifyContent: 'center' } : { alignSelf: 'stretch' }}>
        {fieldBox}
        {kLine ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0 }}><Txt size={16.5} weight={500} color="rgba(255,255,255,0.55)" numberOfLines={1}>{placeholder}</Txt></View> : null}
      </View>
      {kLine ? (
        <View key="m"><MemoMic box={42} size={KS} ground={tokens.ink} onPress={listen} /></View>
      ) : (
        <View key="r" style={{ height: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <PressScale scale={0.92} accessibilityLabel={listening ? tx('Fertig gesprochen', 'Done speaking') : minimal ? tx('Sprechen', 'Speak') : tx('Memo, tippen zum Sprechen', 'Memo, tap to talk')} onPress={listen} hitSlop={6}
            style={{ width: KS, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            {/* Without the Sprechkarte (the first run's try step) the recording shows here, so its stop is a clear check. */}
            {minimal || (listening && !speakCard) ? (
              <View style={[kChip, { width: 34, height: 34, borderRadius: 17, backgroundColor: listening ? tokens.onInk : kDim(0.14) }]}>
                {listening ? <LineIcon name="check" size={18} color={tokens.ink} stroke={2.4} /> : <LineIcon name="mic" size={17} color={tokens.onInk} />}
              </View>
            ) : (
              <View pointerEvents="none" style={{ width: KS, height: KS, transform: [{ translateY: -KS * 0.04 }] }}>
                <Pin size={KS} mood={listening ? 'listen' : writing ? 'think' : text ? 'type' : 'idle'} typeAt={{ x: Math.round(0.8 * Math.min(1, text.length / 40) * 10) / 10, y: -0.85 }} level={level} ground={tokens.ink} />
              </View>
            )}
          </PressScale>
          {/* With words in it the send button says what is next; the hint is for the empty card. */}
          <Txt size={13} color={kDim(0.6)} numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>{live ? '' : tx('Sprechen oder tippen', 'Speak or type')}</Txt>
          {/* Julian 19.11.: a plain voice button in the open card; the recording starts only with a tap on it. */}
          {minimal || listening ? null : (
            <PressScale accessibilityLabel={tx('Sprechen', 'Speak')} onPress={listen} style={[kChip, { backgroundColor: kDim(0.14) }]}>
              <LineIcon name="mic" size={17} color={tokens.onInk} />
            </PressScale>
          )}
          {kPlus}
          {live ? (
            <PressScale accessibilityLabel={tx('Senden', 'Send')} onPress={finishAndSend} style={{ height: 36, paddingLeft: 15, paddingRight: 11, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: tokens.onInk }}>
              <Txt size={14.5} weight={600} color={tokens.ink}>{tx('Senden', 'Send')}</Txt>
              <LineIcon name="up" size={16} color={tokens.ink} stroke={2.3} />
            </PressScale>
          ) : (
            <View accessibilityLabel={tx('Senden', 'Send')} style={[kChip, { backgroundColor: kDim(0.14) }]}>
              <LineIcon name="up" size={18} color={kDim(0.45)} stroke={2.2} />
            </View>
          )}
        </View>
      )}
    </View>
  );

  // Memo's history sheet: one light row under the conversation. Speaking starts only with the mic; the dark card then
  // takes this place (SpeakCard), and Aa there comes back here.
  const sChip = ink ? { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' } as any
    : { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.row, boxShadow: `0 0 0 1px ${tokens.hair}` } as any;
  const sIcon = ink ? '#FFFFFF' : tokens.ink;
  const sGo = ink ? { backgroundColor: '#FFFFFF' } : { backgroundColor: tokens.ink, boxShadow: 'none' };
  const sGoIcon = ink ? '#14302F' : tokens.onInk;
  // While Memo answers, the round button is a stop (Julian 15.12., colderoshay): one tap, like Halt in the thinking.
  const thinking = veil.phase === 'think' && !!veil.onCancel && !listening && !text.trim() && !pics.length;
  const pickPic = () => {
    haptics.select();
    if (!canRead()) { toast(tx('Kommt mit dem nächsten App Update', 'Coming with the next app update')); return; }
    void pickImage('gallery').then((u) => { if (u) { addPic(u); onBusy?.(); } });
  };
  const sheetInput = (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      {onPlus ? (
        <PressScale accessibilityLabel={tx('Foto, Termin, Aufgabe', 'Photo, event, task')} onPress={() => onPlus()} style={sChip}>
          <LineIcon name="plus" size={19} color={sIcon} stroke={2} />
        </PressScale>
      ) : null}
      <View style={(ink ? { flex: 1, minWidth: 0, minHeight: 42, justifyContent: 'center', borderRadius: 21, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.1)' } : { flex: 1, minWidth: 0, minHeight: 42, justifyContent: 'center', borderRadius: 21, paddingHorizontal: 14, backgroundColor: tokens.row, boxShadow: `0 0 0 1px ${tokens.hair}` }) as any}>
        {picRow}
        {clip && !onPlus ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            <PressScale accessibilityLabel={tx('Foto anhängen', 'Attach a photo')} hitSlop={6} onPress={pickPic} style={{ width: 30, height: 42, marginLeft: -8, alignItems: 'center', justifyContent: 'center' }}>
              <LineIcon name="clip" size={18} color={ink ? 'rgba(255,255,255,0.7)' : tokens.sub} />
            </PressScale>
            <View style={{ flex: 1, minWidth: 0 }}>{fieldBox}</View>
          </View>
        ) : fieldBox}
      </View>
      {thinking ? (
        <PressScale accessibilityLabel={tx('Halt, Antwort abbrechen', 'Stop the answer')} onPress={() => { haptics.select(); veil.onCancel?.(); }} style={[sChip, sGo]}>
          <View style={{ width: 13, height: 13, borderRadius: 3, backgroundColor: sGoIcon }} />
        </PressScale>
      ) : listening ? null : (
        <PressScale accessibilityLabel={tx('Sprechen', 'Speak')} onPress={listen} style={sChip}>
          <LineIcon name="mic" size={18} color={sIcon} />
        </PressScale>
      )}
      {/* Julian 24.11.: a song in the background went out as messages. While listening this is a stop button: the words
          land in the field and wait; only the arrow, shown once listening is over, sends (voice never sends by itself). */}
      {listening ? (
        <PressScale accessibilityLabel={tx('Aufnahme beenden', 'Stop recording')} onPress={listen} style={[sChip, sGo]}>
          <View style={{ width: 13, height: 13, borderRadius: 3, backgroundColor: sGoIcon }} />
        </PressScale>
      ) : text.trim() || pics.length ? (
        <PressScale accessibilityLabel={tx('Senden', 'Send')} onPress={() => send()} style={[sChip, sGo]}>
          <LineIcon name="up" size={18} color={sGoIcon} stroke={2.3} />
        </PressScale>
      ) : null}
    </View>
  );

  const input = (
    <View style={[{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, padding: 6, paddingLeft: 6, borderRadius: boxH > MIN_H ? 26 : 30, backgroundColor: dark && !text && !listening ? 'transparent' : tokens.row, borderWidth: 1, borderColor: dark && !text && !listening ? 'transparent' : listening ? tokens.ink : tokens.hair }, dark && !text && !listening ? null : lift]}>
      {onClose ? (
        <PressScale accessibilityLabel={tx('Schließen, zurück zu den Tabs', 'Close, back to the tabs')} hitSlop={6} onPress={() => { if (listening) { typed.current = true; timers.current.forEach(clearTimeout); setDemo(false); toKeys.current?.(); } setText(''); field.current?.blur(); haptics.select(); onClose(); }} style={{ width: 44, height: 44, marginBottom: 2, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.chipBg }}>
          <LineIcon name="x" size={20} color={tokens.ink} stroke={2} />
        </PressScale>
      ) : <View style={dark && !text && !listening ? { width: 0, overflow: 'hidden' } : null}>{plus}</View>}
      {fieldBox}
      {/* Plus stays reachable while the mic listens (Julian 28.10.: "wie komme ich an das + Menü?"). */}
      {onClose && (!text || listening) ? plus : null}
      {split ? (
        <>
          <PressScale
            accessibilityLabel={listening ? tx('Fertig gesprochen', 'Done speaking') : tx('Sprechen', 'Speak')}
            onPress={listening ? listen : undefined}
            style={{ width: 36, height: 44, marginBottom: 2, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}
          >
            {/* Julian 31.10. 12:55: a clear button to finish, like Claude. 01.11.: a check, not a stop square, since it keeps what was said. */}
            {listening ? <View style={{ width: 34, height: 34, borderRadius: 999, backgroundColor: tokens.ink, alignItems: 'center', justifyContent: 'center' }}><LineIcon name="check" size={19} color={tokens.onInk} stroke={2.4} /></View> : <MemoMic onPress={listen} />}
          </PressScale>
          {((text || pics.length) && !listening) || listening ? (
            <PressScale accessibilityLabel={tx('Senden', 'Send')} onPress={finishAndSend} style={{ width: 44, height: 44, marginBottom: 2, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.ink }}>
              <LineIcon name="send" size={20} color={tokens.onInk} />
            </PressScale>
          ) : null}
        </>
      ) : (
      <>
      {listening ? (
        <PressScale accessibilityLabel={tx('Senden', 'Send')} onPress={finishAndSend} style={{ width: 44, height: 44, marginBottom: 2, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: tokens.chipBg }}>
          <LineIcon name="send" size={20} color={tokens.ink} />
        </PressScale>
      ) : null}
      {!listening && !text && !pics.length ? <MemoMic onPress={listen} box={48} size={48} /> : (
      <View style={{ width: 48, height: 48 }}>
      {listening && micStyle === 'ring' ? <VoiceRing level={level} /> : null}
      <PressScale
        accessibilityLabel={listening ? tx('Fertig gesprochen', 'Done speaking') : text ? tx('Senden', 'Send') : tx('Sprechen', 'Speak')}
        onPress={(text || pics.length) && !listening ? () => send() : listen}
        style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: tokens.ink, alignItems: 'center', justifyContent: 'center' }}
      >
        {listening ? (micStyle === 'ring' ? <LineIcon name="check" size={22} color={tokens.onInk} stroke={2.4} /> : <VoiceBars level={level} />) : <LineIcon name={text || pics.length ? 'send' : 'mic'} size={22} color={tokens.onInk} />}
      </PressScale>
      </View>
      )}
      </>
      )}
    </View>
  );

  return (
    <View style={{ gap: 8 }}>
      {demo ? (
        <Txt size={12.5} line={17} color={tokens.sub} style={{ paddingHorizontal: 10 }}>{tx('Im Testlink ist das Mikro gesperrt, darum spreche ich einen Beispielsatz. In der App hört es euch zu.', 'The test link can\'t use the microphone, so I say a sample sentence. The app listens to you.')}</Txt>
      ) : null}
      {!card && !klar ? picRow : null}
      {sheet ? sheetInput : klar ? klarInput : card ? cardInput : input}
    </View>
  );
}
