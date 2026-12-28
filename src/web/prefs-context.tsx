import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLang } from './lang.tsx';
import { parsePrefs, savedAfter, type Prefs } from './prefs.ts';
import { sound } from './sound.ts';

const PREFS_KEY = 'big2.prefs';

interface PrefsValue {
  prefs: Prefs;
  setPrefs(change: Partial<Prefs>): void;
}
const PrefsContext = createContext<PrefsValue | null>(null);

function readSaved(): string | null {
  try {
    return localStorage.getItem(PREFS_KEY);
  } catch {
    return null;
  }
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const { lang } = useLang();
  const [saved, setSaved] = useState(readSaved);
  const prefs = useMemo(() => parsePrefs(saved, lang), [saved, lang]);

  // The sound engine lives outside React; keep it in step.
  useEffect(() => {
    sound.enabled = prefs.sound;
    sound.voice = prefs.voice;
  }, [prefs]);

  const setPrefs = useCallback((change: Partial<Prefs>) => {
    setSaved((current) => {
      const next = savedAfter(current, change);
      try {
        localStorage.setItem(PREFS_KEY, next);
      } catch {
        // Still applies for this visit.
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ prefs, setPrefs }), [prefs, setPrefs]);
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsValue {
  const value = useContext(PrefsContext);
  if (!value) throw new Error('usePrefs needs a PrefsProvider above it');
  return value;
}
