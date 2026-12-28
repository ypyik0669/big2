import { useLang } from '../lang.tsx';
import { motion, motionWillAsk } from '../motion.ts';
import { usePrefs } from '../prefs-context.tsx';

const SEEN_KEY = 'big2.howToSeen';

export function howToSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}
function markHowToSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    // Shown again next visit.
  }
}

const STEPS = ['look', 'pick', 'play'] as const;

/** The three things a hand does at this table, each with a small picture of it. */
export function HowTo({ onClose }: { onClose(): void }) {
  const { t } = useLang();
  const { prefs } = usePrefs();
  const close = () => {
    markHowToSeen();
    // The best moment for the phone's own question: it has just been said what for, and no clock is running.
    if (prefs.tilt) void motion.enable();
    onClose();
  };
  return (
    <div className="howto">
      <h2 className="howto-title">{t('howto.title')}</h2>
      <ol className="howto-steps">
        {STEPS.map((step) => (
          <li key={step}>
            <span className="howto-pic" data-step={step} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>
              <strong>{t(`howto.${step}`)}</strong>
              <span className="howto-more">{t(`howto.${step}More`)}</span>
            </span>
          </li>
        ))}
      </ol>
      {prefs.tilt && motionWillAsk() && <p className="field-note">{t('howto.motion')}</p>}
      <div className="sheet-actions">
        <button type="button" className="btn btn-primary" onClick={close}>
          {t('howto.ok')}
        </button>
      </div>
    </div>
  );
}
