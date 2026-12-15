/**
 * A row of dots that fills from the left while you speak (Julian 29.11., the voice note design from X): each filled
 * dot is one moment of the recording and stands as tall as the voice was loud then; the dots still ahead stay small
 * and grey. When the row is full it slides on, so the newest moment is always at the end of the filled part.
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { tokens } from '../theme';

const N = 34;
const DOT = 4;
const GAP = 3;

export default function DotWave({ level, height = 22, on = true }: { level: SharedValue<number>; height?: number; on?: boolean }) {
  const [vals, setVals] = useState<number[]>([]);
  useEffect(() => {
    if (!on) return;
    setVals([]);
    const id = setInterval(() => {
      const v = Math.max(0, Math.min(1, level.value));
      setVals((a) => (a.length >= N - 6 ? [...a.slice(1), v] : [...a, v]));
    }, 200);
    return () => clearInterval(id);
  }, [on]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: GAP, height }}>
      {Array.from({ length: N }, (_, i) => {
        const v = vals[i];
        const filled = v != null;
        const h = filled ? Math.round(DOT + (height - DOT) * Math.min(1, v * 1.4)) : DOT;
        return <View key={i} style={{ width: DOT, height: h, borderRadius: DOT / 2, backgroundColor: filled ? tokens.glow : tokens.dotOff }} />;
      })}
    </View>
  );
}
