import type { Lang } from './i18n.ts';

export const VOICE_LANGS = ['off', 'en', 'zh-CN', 'zh-HK'] as const;
/** Language the hand names are called out in. 'zh-CN' is Mandarin, 'zh-HK' Cantonese. */
export type VoiceLang = (typeof VOICE_LANGS)[number];

/** How much of other people's slams and celebrations somebody wants to see. */
export const EFFECTS = ['full', 'short', 'off'] as const;
export type Effects = (typeof EFFECTS)[number];

export interface Prefs {
  /** Card and table sound effects. */
  sound: boolean;
  voice: VoiceLang;
  /** Lean the device to look through the hand, push it forward to play. */
  tilt: boolean;
  /** A drawn mahjong tile comes with its back to the player, to be felt first. */
  feel: boolean;
  /** Other people's effects. One's own are always shown. */
  effects: Effects;
}

const VOICE_FOR_LANG: Record<Lang, VoiceLang> = { en: 'en', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-HK' };

export function defaultPrefs(lang: Lang): Prefs {
  return { sound: true, voice: VOICE_FOR_LANG[lang], tilt: true, feel: true, effects: 'full' };
}

/** Reads saved preferences, keeping the default for anything missing or malformed. */
export function parsePrefs(raw: string | null, lang: Lang): Prefs {
  const prefs = defaultPrefs(lang);
  let saved: unknown;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    return prefs;
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return prefs;
  const { sound, voice, tilt, feel, effects } = saved as Record<string, unknown>;
  if (typeof sound === 'boolean') prefs.sound = sound;
  if (typeof tilt === 'boolean') prefs.tilt = tilt;
  if (typeof feel === 'boolean') prefs.feel = feel;
  if ((EFFECTS as readonly unknown[]).includes(effects)) prefs.effects = effects as Effects;
  if ((VOICE_LANGS as readonly unknown[]).includes(voice)) prefs.voice = voice as VoiceLang;
  return prefs;
}

/** What to save after a change: only what the player has chosen, so that the rest goes on following the language. */
export function savedAfter(raw: string | null, change: Partial<Prefs>): string {
  let chosen: unknown;
  try {
    chosen = raw ? JSON.parse(raw) : null;
  } catch {
    chosen = null;
  }
  return JSON.stringify({ ...(chosen && typeof chosen === 'object' && !Array.isArray(chosen) ? chosen : {}), ...change });
}

/** What is said aloud, per callout language. */
export const CALLOUT_PHRASES: Record<Exclude<VoiceLang, 'off'>, Record<string, string>> = {
  en: {
    'combo.pair': 'Pair',
    'combo.triple': 'Triple',
    'combo.straight': 'Straight',
    'combo.flush': 'Flush',
    'combo.fullHouse': 'Full house',
    'combo.fourOfAKind': 'Four of a kind',
    'combo.straightFlush': 'Straight flush',
    'voice.lastCard': 'Last card',
    'mj.chow': 'Chow',
    'mj.pong': 'Pong',
    'mj.kong': 'Kong',
    'mj.win': 'Mahjong',
    'mj.selfDraw': 'Self draw',
    'slam.mend': 'Peace all year round',
    'party.lohei': 'Lo hei',
    'party.huat': 'Huat ah',
  },
  'zh-CN': {
    'combo.pair': '对子',
    'combo.triple': '三条',
    'combo.straight': '顺子',
    'combo.flush': '同花',
    'combo.fullHouse': '葫芦',
    'combo.fourOfAKind': '四条',
    'combo.straightFlush': '同花顺',
    'voice.lastCard': '最后一张',
    'mj.chow': '吃',
    'mj.pong': '碰',
    'mj.kong': '杠',
    'mj.win': '胡了',
    'mj.selfDraw': '自摸',
    'slam.mend': '岁岁平安',
    'party.lohei': '捞起',
    'party.huat': '发啊',
  },
  'zh-HK': {
    'combo.pair': '一對',
    'combo.triple': '三條',
    'combo.straight': '順子',
    'combo.flush': '同花',
    'combo.fullHouse': '葫蘆',
    'combo.fourOfAKind': '四條',
    'combo.straightFlush': '同花順',
    'voice.lastCard': '最後一張',
    'mj.chow': '上',
    'mj.pong': '碰',
    'mj.kong': '槓',
    'mj.win': '食糊',
    'mj.selfDraw': '自摸',
    'slam.mend': '歲歲平安',
    'party.lohei': '撈起',
    'party.huat': '發啊',
  },
};
