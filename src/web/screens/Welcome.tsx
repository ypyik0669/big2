import { useState, type FormEvent } from 'react';
import { NAME_MAX } from '../../shared/protocol.ts';
import { art } from '../art.ts';
import { GAME_CARDS } from '../game-options.ts';
import { LangSwitch } from '../components/LangSwitch.tsx';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { TRIAL } from '../trial.ts';
import './welcome.css';

export function Welcome({ invite }: { invite: string | null }) {
  const { t } = useLang();
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  /** Null: they have not said that they come from another phone. */
  const [code, setCode] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    store.send({ t: 'register', name, adult });
  };

  return (
    <div className="page welcome">
      {/* A table laid for the New Year: tiles, cards, the bowl with its dice, the tin of seeds. */}
      <div className="welcome-hero">
        <img src={art('home.webp')} alt="" width="1170" height="660" decoding="async" fetchPriority="high" />
        <LangSwitch />
      </div>
      <div className="page-body">
        <div>
          <h1 className="wordmark">{t('brand.name')}</h1>
          <p className="wordmark-sub">{t('brand.sub')}</p>
        </div>
        <p className="lead">{invite ? t('welcome.invited', { code: invite }) : t('welcome.lead', { n: GAME_CARDS.length })}</p>

        <form className="stack" onSubmit={submit}>
          <label className="field">
            <span className="field-label">{t('welcome.name')}</span>
            <input
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={NAME_MAX}
              placeholder={t('welcome.namePlaceholder')}
              autoComplete="nickname"
              enterKeyHint="go"
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
            <span>{t('welcome.adult')}</span>
          </label>
          <button type="submit" className="btn btn-primary btn-wide">
            {t(invite ? 'welcome.sit' : 'welcome.enter')}
          </button>
        </form>
        <p className="fine">{t('welcome.chipsNote')}</p>
        {TRIAL ? null : code === null ? (
          <button type="button" className="btn btn-plain move-button" onClick={() => setCode('')}>
            {t('move.have')}
          </button>
        ) : (
          <form
            className="join-row"
            onSubmit={(event) => {
              event.preventDefault();
              store.send({ t: 'moveIn', code });
            }}
          >
            <label className="field">
              <span className="field-label">{t('move.enter')}</span>
              <input
                className="input input-code"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                maxLength={20}
                autoFocus
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
              />
            </label>
            <button type="submit" className="btn btn-primary" disabled={code.replace(/[^A-Z0-9]/g, '').length < 12}>
              {t('move.go')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
