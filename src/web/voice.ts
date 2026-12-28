/** Choosing a speech voice, and getting past the browser's "no sound before a tap" rule. */

export interface VoiceLike {
  name: string;
  lang: string;
  default?: boolean;
}

/** Voices known to sound natural, best first, per callout language. Matched on the start of the name. */
const PREFERRED: Record<string, string[]> = {
  en: ['Samantha', 'Daniel', 'Karen', 'Moira', 'Tessa', 'Google UK English Female', 'Google US English'],
  'zh-CN': ['Tingting', 'Ting-Ting', '婷婷', 'Google 普通话'],
  'zh-HK': ['Sinji', 'Sin-ji', '善怡', 'Google 粤語'],
};

/** Apple's joke voices. They are listed first alphabetically, so "first English voice" would pick one. */
const NOVELTY = new Set([
  'Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Deranged', 'Good News', 'Hysterical',
  'Jester', 'Junior', 'Organ', 'Pipe Organ', 'Ralph', 'Superstar', 'Trinoids', 'Whisper', 'Wobble', 'Zarvox',
]);

/** Other spellings devices use for a callout language. Android calls Cantonese "yue" and Mandarin "cmn". */
const LANGUAGE_PREFIXES: Record<string, string[]> = {
  en: ['en'],
  'zh-CN': ['zh-cn', 'zh-hans', 'cmn-hans', 'cmn-cn'],
  'zh-HK': ['zh-hk', 'yue'],
};

/** The voice to speak `tag` ('en', 'zh-CN' or 'zh-HK') with, or null if the device has none for it. */
export function pickVoice<T extends VoiceLike>(voices: readonly T[], tag: string): T | null {
  const prefixes = LANGUAGE_PREFIXES[tag] ?? [tag.toLowerCase()];
  const matching = voices.filter((voice) => {
    const lang = voice.lang.replace(/_/g, '-').toLowerCase();
    return prefixes.some((prefix) => lang.startsWith(prefix));
  });
  for (const name of PREFERRED[tag] ?? []) {
    const preferred = matching.find((voice) => voice.name.startsWith(name));
    if (preferred) return preferred;
  }
  return (
    matching.find((voice) => voice.default) ??
    matching.find((voice) => !NOVELTY.has(voice.name)) ??
    matching[0] ??
    null
  );
}

const UNLOCK_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'];

/**
 * Calls `attempt` on each tap, click or key press until it reports success.
 * Browsers only allow sound to start from inside such an event, and on iOS a
 * touch counts when the finger lifts, not when it lands, so one try on the
 * first touch is not enough. Returns a function that stops trying.
 */
export function armUnlock(target: EventTarget, attempt: () => boolean): () => void {
  const disarm = () => {
    for (const type of UNLOCK_EVENTS) target.removeEventListener(type, onEvent, true);
  };
  function onEvent() {
    if (attempt()) disarm();
  }
  for (const type of UNLOCK_EVENTS) target.addEventListener(type, onEvent, true);
  return disarm;
}

/** The part of the device's speech that is used here. */
export interface Speech<Line> {
  readonly speaking: boolean;
  /** Something is waiting for its turn. */
  readonly pending: boolean;
  speak(line: Line): void;
  cancel(): void;
}

/** A callout is over well within this time. One still going after it has got stuck, and would silence all that follow. */
const STUCK_AFTER_MS = 2500;
/** Safari loses a line that is handed over in the same breath as the order to stop. */
const BREATH_MS = 80;

/** Speaks callouts one after another without ever falling behind the table, and gets going again if the device gets stuck. */
export function createSpeaker<Line>(
  speech: Speech<Line>,
  clock: { now(): number; later(run: () => void, ms: number): void },
): { open(blank: Line): void; say(line: Line): void } {
  let givenAt = -Infinity;
  const busy = () => speech.speaking || speech.pending;
  return {
    /** iPhones let a page speak only after it has spoken once inside a tap. The blank line may never be reported as finished. */
    open(blank) {
      if (!busy()) speech.speak(blank);
    },
    say(line) {
      if (busy() && clock.now() - givenAt >= STUCK_AFTER_MS) {
        speech.cancel();
        clock.later(() => speech.speak(line), BREATH_MS);
      } else if (speech.pending) {
        return;
      } else {
        speech.speak(line);
      }
      givenAt = clock.now();
    },
  };
}
