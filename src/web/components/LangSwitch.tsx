import { LANGS } from '../i18n.ts';
import { useLang } from '../lang.tsx';

const SHORT = { en: 'EN', 'zh-Hans': '简', 'zh-Hant': '繁' } as const;

export function LangSwitch() {
  const { lang, setLang, t } = useLang();
  return (
    <div className="segmented lang-switch" role="radiogroup" aria-label={t('lang.label')}>
      {LANGS.map((code) => (
        <button key={code} type="button" role="radio" aria-checked={code === lang} aria-label={t(`lang.${code}`)} onClick={() => setLang(code)}>
          {SHORT[code]}
        </button>
      ))}
    </div>
  );
}
