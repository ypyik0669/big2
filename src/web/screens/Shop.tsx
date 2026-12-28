import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { WardrobeView } from '../../shared/protocol.ts';
import { CURRENCIES, ITEMS, itemOf, KINDS, priceText, type Currency, type Item, type Kind, type Look } from '../../shared/shop.ts';
import { art } from '../art.ts';
import { catchBack } from '../back.ts';
import { calm } from '../calm.ts';
import { AgainIcon, BackIcon, CheckIcon } from '../components/Icons.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { TRIAL } from '../trial.ts';
import { mayPutUpAfresh } from '../stage/afresh.ts';
import { sfx } from '../stage/sfx.ts';
import { Stage } from '../stage/stage.ts';
import { ShopScene } from '../tables/shop-scene.ts';
import './shop.css';

const CURRENCY_KEY = 'big2.currency';
/** What they chose last, or else what is paid with where they are. */
const readCurrency = (): Currency => {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Singapore' ? 'SGD' : 'MYR';
  try {
    return CURRENCIES.find((one) => one === localStorage.getItem(CURRENCY_KEY)) ?? here;
  } catch {
    return here;
  }
};
/** If the page to pay on is not there by then, it is not coming. */
const OPENING_MOST_MS = 15_000;
const NOTE_MS = 9000;
const pictureOf = ({ id }: Item): string => art(`look-${id}.webp`);

/** The player's own table. Whatever they touch on the shelf is on it at once, and all of it can be tried. */
export default function Shop({ start, wardrobe, onClose }: { start: string | null; wardrobe: WardrobeView; onClose(): void }) {
  const { t } = useLang();
  const { got, givenBack, error } = useSyncExternalStore(store.subscribe, store.getState);
  const first = itemOf(start);
  const [kind, setKind] = useState<Kind>(first?.kind ?? 'back');
  /** What is on the table here. Nobody else sees that. */
  const [tried, setTried] = useState<Look>(() => ({ ...wardrobe.worn, ...(first ? { [first.kind]: first.id } : {}) }));
  const [currency, setCurrency] = useState<Currency>(readCurrency);
  const [sheet, setSheet] = useState<'buy' | 'return' | null>(null);
  const [opening, setOpening] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const shelf = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const scene = useRef<ShopScene | null>(null);
  const [afresh, setAfresh] = useState(0);

  useEffect(() => {
    // A canvas of its own every time: a phone does not give one that has been let go of back.
    const canvas = document.createElement('canvas');
    canvas.className = 'play-canvas';
    holder.current!.prepend(canvas);
    const stage = new Stage(canvas);
    const now = (scene.current = new ShopScene(stage, tried));
    // The phone has taken the picture away for good: another table, with what was on this one.
    stage.onGone = () => mayPutUpAfresh() && setAfresh((n) => n + 1);
    // The bar at the top lies over the picture.
    stage.setPad(bar.current!.offsetHeight - 20, 0);
    stage.start();
    const see = () => document.visibilityState === 'visible' && stage.wake();
    document.addEventListener('visibilitychange', see);
    const seen = window as { stage?: Stage; scene?: ShopScene };
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('look')) Object.assign(seen, { stage, scene: now });
    return () => {
      document.removeEventListener('visibilitychange', see);
      now.dispose();
      stage.dispose();
      canvas.remove();
      scene.current = null;
      if (seen.stage === stage) Object.assign(seen, { stage: undefined, scene: undefined });
    };
  }, [afresh]);

  const show = (item: Item) => {
    setKind(item.kind);
    setTried((now) => ({ ...now, [item.kind]: item.id }));
    void scene.current?.show(item.kind, item.id);
  };
  // Something has just become theirs: here it is. Whoever came to look at one present has it on the table already:
  // what else was waiting to be told then is told outside, one after the other.
  const [told] = useState(() => new Set(start ? got : []));
  useEffect(() => {
    const item = itemOf(got.findLast((one) => !told.has(one)));
    if (!item) return;
    store.gotSeen(item.id);
    setSheet(null);
    setOpening(false);
    sfx.win();
    show(item);
  }, [got]);
  useEffect(() => {
    if (error) setOpening(false);
  }, [error]);
  useEffect(() => {
    if (!opening) return;
    const timer = window.setTimeout(() => setOpening(false), OPENING_MOST_MS);
    return () => window.clearTimeout(timer);
  }, [opening]);
  // What was given back is not worn any more, and not on the table either. What became of it is said once.
  const [note, setNote] = useState<typeof givenBack>(null);
  useEffect(() => {
    if (!givenBack) return;
    setNote(givenBack);
    store.givenBackSeen();
  }, [givenBack]);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [note]);

  useEffect(() => void scene.current?.prepare(kind), [kind]);

  const id = tried[kind];
  const item = itemOf(id)!;
  // The chosen one is in sight, wherever on the shelf it stands.
  useEffect(() => {
    const row = shelf.current!;
    const one = row.querySelector<HTMLElement>('[aria-checked="true"]');
    if (one) row.scrollTo({ left: one.offsetLeft - (row.clientWidth - one.offsetWidth) / 2, behavior: calm() ? 'auto' : 'smooth' });
  }, [kind, id]);

  const closeSheet = () => {
    // Called off: a page to pay on that turns up later is not wanted any more.
    if (sheet === 'buy' && opening) {
      store.withdraw('buy');
      setOpening(false);
    }
    setSheet(null);
  };
  const onBack = useRef(() => {});
  onBack.current = () => (sheet ? closeSheet() : onClose());
  useEffect(() => catchBack(() => onBack.current()), []);

  const { owned, worn, played, won, returnable, seller } = wardrobe;
  const name = t(`item.${id}`);
  const price = 'price' in item.how ? priceText(item.how.price[currency], currency) : '';
  const has = owned.includes(id);
  const tag = ({ id, how }: Item): string => {
    // Where everything can be used, it is the prices that one wants to see.
    if (owned.includes(id) && !(TRIAL && 'price' in how)) return t('free' in how ? 'shop.tagFree' : 'shop.tagYours');
    if ('price' in how) return priceText(how.price[currency], currency);
    if ('played' in how) return t('shop.tagPlayed', { have: Math.min(played, how.played), n: how.played });
    return 'won' in how ? t('shop.tagWon', { have: Math.min(won, how.won), n: how.won }) : '';
  };
  let say = '';
  let act: (() => void) | null = null;
  if (has && worn[kind] === id) say = t('shop.using');
  else if (has) [say, act] = [t('shop.use'), () => store.send({ t: 'wear', item: id })];
  else if ('played' in item.how) say = t('shop.needPlayed', { have: played, n: item.how.played });
  else if ('won' in item.how) say = t('shop.needWon', { have: won, n: item.how.won });
  else if (seller) [say, act] = [t('shop.buy', { price }), () => setSheet('buy')];
  else say = t('shop.notYet', { price });

  const choose = (next: Currency) => {
    setCurrency(next);
    try {
      localStorage.setItem(CURRENCY_KEY, next);
    } catch {
      // For this visit, then.
    }
  };

  return (
    <div className="shop">
      <div className="shop-view" ref={holder} />
      <header className="shop-bar" ref={bar}>
        <button type="button" className="icon-button" aria-label={t('shop.back')} onClick={onClose}>
          <BackIcon />
        </button>
        <h1>{t('shop.open')}</h1>
        <p>{t('shop.note')}</p>
      </header>
      <section className="shop-panel">
        <div className="segmented shop-kinds" role="radiogroup" aria-label={t('shop.open')}>
          {KINDS.map((one) => (
            <button key={one} type="button" role="radio" aria-checked={one === kind} onClick={() => setKind(one)}>
              {t(`shop.kind.${one}`)}
            </button>
          ))}
        </div>
        <div className="shelf" ref={shelf} role="radiogroup" aria-label={t(`shop.kind.${kind}`)} key={kind}>
          {ITEMS.filter((one) => one.kind === kind).map((one) => (
            <button key={one.id} type="button" role="radio" className="shelf-item" data-item={one.id} data-kind={one.kind} aria-checked={one.id === id} aria-label={`${t(`item.${one.id}`)}, ${tag(one)}`} onClick={() => show(one)}>
              <span className="shelf-picture">
                <img src={pictureOf(one)} alt="" />
                {worn[one.kind] === one.id && (
                  <i>
                    <CheckIcon />
                  </i>
                )}
              </span>
              <span className="shelf-tag" data-mine={owned.includes(one.id) ? '' : undefined}>
                {tag(one)}
              </span>
            </button>
          ))}
        </div>
        <div className="shop-say" aria-live="polite">
          {note ? (
            <p>{t(note.how === 'refunded' ? 'return.refunded' : 'return.byHand', { name: t(`item.${note.item}`), email: seller?.email ?? '' })}</p>
          ) : (
            <>
              <h2>
                {name}
                {returnable.includes(id) && (
                  <button type="button" className="chip-button" onClick={() => setSheet('return')}>
                    {t('return.open')}
                  </button>
                )}
              </h2>
              <p>{t(`item.${id}.line`)}</p>
              <p className="fine">{t(`shop.seen.${kind}`)}</p>
            </>
          )}
        </div>
        <div className="shop-act">
          <button type="button" className="btn btn-quiet" aria-label={t('shop.again')} onClick={() => show(item)}>
            <AgainIcon />
          </button>
          <button type="button" className="btn btn-primary" disabled={!act} onClick={act ?? undefined}>
            {say}
          </button>
        </div>
      </section>

      {sheet === 'buy' && seller && (
        <Sheet className="host-sheet" label={t('buy.title', { name })} onClose={closeSheet}>
            <div className="buy-head">
              <span className="shelf-picture" data-kind={kind}>
                <img src={pictureOf(item)} alt="" />
              </span>
              <div>
                <h2>{t('buy.title', { name })}</h2>
                <p className="buy-price">{price}</p>
              </div>
            </div>
            <p>{t('buy.what')}</p>
            <Segmented label={t('buy.currency')} value={currency} options={CURRENCIES.map((one) => ({ value: one, label: t(`buy.${one}`) }))} onChange={choose} />
            <p className="fine">
              {t('buy.through')} {t('buy.return')}
            </p>
            <p className="fine buy-seller">
              {t('buy.seller')}: {seller.name}, {seller.address}
              <br />
              {seller.email}, {seller.phone}
            </p>
            <div className="sheet-actions">
              <button type="button" className="btn btn-quiet" onClick={closeSheet}>
                {t('lobby.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={opening}
                onClick={() => {
                  setOpening(true);
                  store.send({ t: 'buy', item: id, currency });
                }}
              >
                {opening ? t('buy.opening') : t('buy.go', { price })}
              </button>
            </div>
        </Sheet>
      )}
      {sheet === 'return' && (
        <Sheet alert label={t('return.open')} onClose={closeSheet}>
            <p>{t('return.sure', { name })}</p>
            <div className="sheet-actions">
              <button type="button" className="btn btn-primary" onClick={() => setSheet(null)}>
                {t('return.no')}
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  setSheet(null);
                  store.send({ t: 'giveBack', item: id });
                }}
              >
                {t('return.open')}
              </button>
            </div>
        </Sheet>
      )}
    </div>
  );
}
