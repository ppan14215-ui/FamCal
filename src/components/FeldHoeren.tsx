/**
 * Julian 13.12.2026 (two layers, question 2: "Sprechen im Feld"): speaking happens in the field of the dark area, not
 * on a white screen of its own. The row shows what is heard as it comes (settled words bright, the guess grey), a small
 * wave while he listens, X to stop without sending, and the arrow: while listening it stops and sends once written
 * down, afterwards it sends what stands there. A tap on the words puts them into the field to change them.
 * Voice never sends by itself. Memo listens in his pill below.
 */
import React from 'react';
import { View, Pressable } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import Txt from './ui/Txt';
import LineIcon from './ui/LineIcon';
import PressScale from './ui/PressScale';
import DotWave from './DotWave';
import { voiceLevel } from '../lib/buddy';
import { useSpeak, speakHandlers, getSpeak } from '../lib/speak';
import { haptics } from '../lib/haptics';
import { tx } from '../i18n/lang';

export const feldHoert = (p: string) => p === 'listen' || p === 'write' || p === 'text';

export default function FeldHoeren() {
  const s = useSpeak();
  if (!feldHoert(s.phase)) return null;
  const listening = s.phase === 'listen';
  const writing = s.phase === 'write';
  const done = s.phase === 'text';
  const sure = s.live?.sure ?? '';
  const part = s.live?.part ?? '';
  const any = !!(sure || part);
  const edit = () => { haptics.select(); if (getSpeak().phase === 'text') speakHandlers.edit(); else speakHandlers.keys(); };
  return (
    <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      <PressScale accessibilityLabel={tx('Abbrechen', 'Cancel')} onPress={() => { haptics.select(); speakHandlers.cancel(); }}
        style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' }}>
        <LineIcon name="x" size={18} color="#FFFFFF" stroke={2.2} />
      </PressScale>
      <Pressable onPress={edit} accessibilityRole="button" accessibilityLabel={tx('Text ändern', 'Edit the text')}
        style={{ flex: 1, minWidth: 0, minHeight: 42, borderRadius: 21, paddingHorizontal: 16, paddingVertical: 10, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' }}>
        {done ? <Txt size={16} line={21} color="#FFFFFF" numberOfLines={3}>{s.text}</Txt>
          : any ? (
            <Txt size={16} line={21} color="#FFFFFF" numberOfLines={3} ellipsizeMode="head">
              {sure}{sure && part ? ' ' : ''}<Txt size={16} line={21} color="rgba(255,255,255,0.5)">{part}</Txt>
            </Txt>
          ) : <Txt size={16} line={21} color="rgba(255,255,255,0.55)">{writing ? tx('Einen Moment …', 'One moment …') : tx('Memo hört zu …', 'Memo is listening …')}</Txt>}
        {listening ? <View style={{ marginTop: 6, alignSelf: 'flex-start', opacity: 0.8 }}><DotWave level={voiceLevel} height={12} /></View> : null}
      </Pressable>
      <PressScale accessibilityLabel={tx('Senden', 'Send')} onPress={() => { haptics.commit(); if (done) speakHandlers.send(); else speakHandlers.stopSend(); }}
        style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }}>
        <LineIcon name="up" size={18} color="#14302F" stroke={2.4} />
      </PressScale>
    </Animated.View>
  );
}
