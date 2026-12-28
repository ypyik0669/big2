import { useEffect, useState } from 'react';
import { RANK_LABELS, rankOf, suitOf, type Card } from '../../engine/index.ts';
import type { RoomView, SeatView } from '../../shared/protocol.ts';
import { readLook, PLAIN } from '../../shared/shop.ts';
import { StaticCard } from '../components/CardView.tsx';
import { useEffectLayer } from '../components/EffectLayer.tsx';
import { useLang } from '../lang.tsx';
import { store } from '../net.ts';
import { usePrefs } from '../prefs-context.tsx';
import type { ResultView } from '../state.ts';
import { verifyDeal } from '../verify.ts';

export function Result({ result, room }: { result: ResultView; room: RoomView | null }) {
  const { t } = useLang();
  const { data, seats, yourSeat } = result;
  const { prefs } = usePrefs();
  const [dealOk, setDealOk] = useState<boolean | null>(null);
  // Whoever has won celebrates over the page, and what is to be pressed can be pressed all the while.
  const { party } = readLook(seats[data.winnerSeat]?.look);
  const mine = data.winnerSeat === yourSeat;
  const { holder } = useEffectLayer(party !== PLAIN.party && (mine || prefs.effects !== 'off'), (overlay) => void overlay.party(party, mine || prefs.effects === 'full'));

  useEffect(() => {
    let current = true;
    // Check against the commitment and hand seen while playing. What the server says now is only a fallback.
    const committed = result.committed ?? data.deckCommit;
    const dealt = result.dealtHand ?? data.startingHand;
    void verifyDeal(data.deckSeed, committed, yourSeat, dealt).then((ok) => {
      if (current) setDealOk(ok && committed === data.deckCommit);
    });
    return () => {
      current = false;
    };
  }, [result, data, yourSeat]);

  const nameOf = (seat: number): string => {
    const view: SeatView | undefined = seats[seat];
    if (seat === yourSeat) return t('room.you');
    if (view?.kind === 'bot') return t('room.bot', { n: view.botNo ?? 1 });
    return view?.name ?? t('room.seat', { n: seat + 1 });
  };
  const cardLabel = (card: Card) => t('card.label', { rank: RANK_LABELS[rankOf(card)]!, suit: t(`suit.${suitOf(card)}`) });

  // With only bots around there is nobody to wait for, so the next round is one tap away. With friends at the
  // table, dealing at once would take the result from under their eyes: back to the table first.
  const others = room?.seats.some((seat, index) => seat.kind === 'human' && index !== room.yourSeat) ?? false;
  const dealsNext = room !== null && !others && room.hostSeat === room.yourSeat;
  const goOn = () => {
    // The new deal takes the place of this screen when it arrives. Until then there is nothing better to show.
    if (dealsNext) store.send({ t: 'start' });
    else store.clearResult();
  };

  const youWon = data.winnerSeat === yourSeat;
  const paidTo = data.paidToSeat;
  let chips = t('result.even');
  if (data.yourDelta > 0) chips = t('result.up', { n: data.yourDelta });
  if (data.yourDelta < 0) chips = t('result.down', { n: -data.yourDelta });

  return (
    <div className="page">
      <div className="effect-layer" ref={holder} aria-hidden="true" />
      <div className="tiles band" aria-hidden="true" />
      <div className="page-body">
        <h1 className="result-title">{youWon ? t('result.youWon') : t('result.winner', { name: nameOf(data.winnerSeat) })}</h1>
        {paidTo !== null && (
          <p className="lead">
            {paidTo !== data.winnerSeat && `${t('result.botWon')} `}
            {paidTo === yourSeat ? t('result.poolYou', { n: data.pool }) : t('result.pool', { n: data.pool, name: nameOf(paidTo) })}
          </p>
        )}
        <p className="result-chips" data-up={data.yourDelta > 0 ? '' : undefined}>
          {chips}
        </p>

        <ol className="result-seats">
          {data.hands.map((hand, seat) => (
            <li key={seat} data-winner={seat === data.winnerSeat ? '' : undefined}>
              <div className="result-seat-head">
                <span className="seat-row-name">{nameOf(seat)}</span>
                <span className="tag">{hand.length === 0 ? t('result.out') : t('result.left', { n: hand.length })}</span>
              </div>
              {hand.length > 0 && (
                <div className="result-hand">
                  {hand.map((card) => (
                    <StaticCard key={card} card={card} label={cardLabel(card)} />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>

        <p className="fine" data-bad={dealOk === false ? '' : undefined}>
          {dealOk === null ? t('result.dealChecking') : dealOk ? t('result.dealOk') : t('result.dealBad')}
        </p>
      </div>
      <div className="page-foot">
        <div>
          {room && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                store.send({ t: 'leaveRoom', waiting: true });
                store.clearResult();
              }}
            >
              {t('room.leave')}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={goOn}>
            {t(dealsNext ? 'result.again' : room ? 'result.toTable' : 'result.toLobby')}
          </button>
        </div>
      </div>
    </div>
  );
}
