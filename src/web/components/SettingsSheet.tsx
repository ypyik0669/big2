import { useSyncExternalStore } from 'react';
import type { GameId } from '../../games/game.ts';
import { useLang } from '../lang.tsx';
import { usePrefs } from '../prefs-context.tsx';
import { EFFECTS, VOICE_LANGS } from '../prefs.ts';
import { sound } from '../sound.ts';
import { motion } from '../motion.ts';
import { LangSwitch } from './LangSwitch.tsx';
import { Segmented } from './Segmented.tsx';
import { Sheet } from './Sheet.tsx';

/** `game`: at its table, only what matters there is asked. */
export function SettingsSheet({ game = 'big2', onClose }: { game?: GameId; onClose(): void }) {
  const { t } = useLang();
  const { prefs, setPrefs } = usePrefs();
  const motionStatus = useSyncExternalStore(motion.subscribe, motion.status);
  const onOff = [
    { value: 'on', label: t('settings.on') },
    { value: 'off', label: t('settings.off') },
  ];

  const setTilt = (wanted: boolean) => {
    setPrefs({ tilt: wanted });
    // Asked for inside this tap, which is the only time an iPhone will show its question.
    if (wanted) void motion.enable();
    else motion.disable();
  };
  // Says what the sensors are actually doing, so a silent device is not mistaken for a broken game.
  let tiltNote = '';
  if (prefs.tilt && motionStatus === 'unavailable') tiltNote = t('settings.tiltUnavailable');
  else if (prefs.tilt && motionStatus !== 'off') tiltNote = t(`motion.${motionStatus}`);

  return (
    <Sheet label={t('settings.open')} onClose={onClose}>
        <h2>{t('settings.open')}</h2>
        <div className="settings">
          <Segmented
            label={t('settings.sound')}
            value={prefs.sound ? 'on' : 'off'}
            options={onOff}
            onChange={(value) => {
              setPrefs({ sound: value === 'on' });
              if (value === 'on') {
                sound.enabled = true;
                sound.play('snap', { count: 2 });
              }
            }}
            note={prefs.sound && navigator.userAgent.includes('iPhone') && <p className="fine">{t('settings.silent')}</p>}
          />
          <Segmented
            label={t('settings.voice')}
            value={prefs.voice}
            options={VOICE_LANGS.map((voice) => ({ value: voice, label: t(`settings.voice.${voice}`) }))}
            onChange={(voice) => {
              setPrefs({ voice });
              sound.voice = voice;
              sound.say(game === 'big2' ? 'combo.fullHouse' : 'mj.pong', 0);
            }}
          />
          {game === 'big2' && (
            <Segmented
              label={t('settings.tilt')}
              value={prefs.tilt ? 'on' : 'off'}
              options={onOff}
              onChange={(value) => setTilt(value === 'on')}
              note={tiltNote && <p className="field-note">{tiltNote}</p>}
            />
          )}
          {(game === 'my3' || game === 'sg4') && (
            <Segmented
              label={t('settings.feel')}
              value={prefs.feel ? 'on' : 'off'}
              options={[
                { value: 'on', label: t('settings.feelFirst') },
                { value: 'off', label: t('settings.feelNot') },
              ]}
              onChange={(value) => setPrefs({ feel: value === 'on' })}
            />
          )}
          <Segmented
            label={t('settings.effects')}
            value={prefs.effects}
            options={EFFECTS.map((effects) => ({ value: effects, label: t(`settings.effects.${effects}`) }))}
            onChange={(effects) => setPrefs({ effects })}
          />
          <div className="field">
            <span className="field-label">{t('lang.label')}</span>
            <LangSwitch />
          </div>
        </div>
        <div className="sheet-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('settings.close')}
          </button>
        </div>
    </Sheet>
  );
}
