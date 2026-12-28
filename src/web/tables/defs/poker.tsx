import { useState } from 'react';
import type { PokerEvent, PokerMove, PokerView } from '../../../games/poker/poker.ts';
import { handOf } from '../../../games/pokerhands.ts';
import { sfx } from '../../stage/sfx.ts';
import type { Tag } from '../card-scene.ts';
import type { Around, TableDef } from '../CardTable.tsx';

function tagsOf(view: PokerView): (Tag | null)[] {
  const { status, put, last, phase } = view;
  return status.map((at, seat) => {
    if (at === 'out') return { key: 'pk.out' };
    if (phase !== 'play') {
      const shown = last?.shown.find((one) => one.seat === seat);
      return shown ? { key: `hand.${shown.hand.rank}`, tone: 'good' } : at === 'folded' ? { key: 'pk.folded' } : null;
    }
    if (at === 'folded') return { key: 'pk.folded' };
    if (at === 'all') return { key: 'pk.all', tone: 'good' };
    return put[seat]! > 0 ? { key: 'pk.put', params: { n: put[seat]! } } : null;
  });
}

/** How much more. It opens in place of the other buttons. */
function Raise({ around, onClose }: { around: Around<PokerView, PokerMove>; onClose(): void }) {
  const { view, send, t } = around;
  const { min, max } = view.can!.raise!;
  const [to, setTo] = useState(min);
  const step = (by: number) => setTo((now) => Math.max(min, Math.min(max, now + by)));
  return (
    <>
      <button type="button" className="btn btn-quiet narrow" onClick={onClose}>
        {t('mj.back')}
      </button>
      <div className="stepper">
        <button type="button" aria-label={t('gate.less')} disabled={to <= min} onClick={() => step(-view.big)}>
          −
        </button>
        <output>{to}</output>
        <button type="button" aria-label={t('gate.more')} disabled={to >= max} onClick={() => step(view.big)}>
          +
        </button>
      </div>
      <button type="button" className="btn btn-quiet narrow" onClick={() => setTo(max)}>
        {t('pk.everything')}
      </button>
      <button type="button" className="btn btn-primary" onClick={() => send({ t: 'raise', to })}>
        {t(to === max ? 'pk.allIn' : 'pk.raiseTo', { n: to })}
      </button>
    </>
  );
}
function Buttons({ around }: { around: Around<PokerView, PokerMove> }) {
  const { view, send, t } = around;
  const [raising, setRaising] = useState(false);
  const { can } = view;
  if (!can) return null;
  if (raising && can.raise) return <Raise around={around} onClose={() => setRaising(false)} />;
  return (
    <>
      <button type="button" className="btn btn-quiet" onClick={() => send({ t: 'fold' })}>
        {t('pk.fold')}
      </button>
      <button type="button" className={`btn ${can.raise ? 'mj-take' : 'btn-primary'}`} onClick={() => send({ t: can.check ? 'check' : 'call' })}>
        {can.check ? t('pk.check') : t('pk.call', { n: can.call })}
      </button>
      {can.raise && (
        <button type="button" className="btn btn-primary" onClick={() => setRaising(true)}>
          {t('pk.raise')}
        </button>
      )}
    </>
  );
}

export const pokerDef: TableDef<PokerView, PokerEvent, PokerMove> = {
  scene: {
    lying(view) {
      const { yourSeat, hand, status, phase, last, table, pot } = view;
      return {
        hands: status.map((at, seat) => {
          if (phase !== 'play' && last) return last.shown.find((one) => one.seat === seat)?.cards ?? (seat === yourSeat && at !== 'folded' ? hand : []);
          if (at === 'folded' || at === 'out') return [];
          return seat === yourSeat ? hand : [null, null];
        }),
        middle: table,
        pot,
      };
    },
    points: ({ points }) => points,
    tags: tagsOf,
    async play(events, view, scene) {
      const me = view.yourSeat;
      for (const event of events) {
        switch (event.type) {
          case 'double':
            scene.call('pk.double', 'plain', undefined, { n: event.big });
            await scene.wait(900);
            break;
          case 'deal':
            await scene.sweep();
            scene.call('cards.handNo', 'plain', undefined, { n: event.round });
            await scene.deal(event.to, event.cards, (seat) => (seat === me ? view.hand : [null, null]), { peelLast: true });
            break;
          case 'put':
            scene.tag(event.seat, event.all ? { key: 'pk.all', tone: 'good' } : { key: event.why === 'raise' ? 'pk.raised' : 'pk.put', params: { n: event.to } });
            await scene.pay(event.seat, 'pot', event.points, { quick: true });
            if (event.why === 'raise') await scene.wait(180);
            break;
          case 'check':
            scene.tag(event.seat, { key: 'pk.checked' });
            sfx.tick();
            await scene.wait(180);
            break;
          case 'fold':
            scene.tag(event.seat, { key: 'pk.folded' });
            await scene.fold(event.seat);
            break;
          case 'back':
            await scene.pay('pot', event.seat, event.points, { quick: true });
            break;
          case 'table':
            for (const card of event.cards) await scene.give('middle', card);
            await scene.wait(220);
            break;
          case 'show':
            await scene.show(event.seat, event.cards);
            break;
          case 'rank':
            scene.tag(event.seat, { key: `hand.${event.hand.rank}`, tone: 'good' });
            await scene.wait(260);
            break;
          case 'hide':
            await scene.fold(event.seat);
            break;
          case 'pay':
            if (event.why !== 'odd') scene.call(event.why === 'shared' ? 'pk.shares' : 'pk.wins', event.to === me ? 'good' : 'plain', event.to, { n: event.points });
            await scene.slammed(event);
            await scene.pay('pot', event.to, event.points);
            await scene.wait(500);
            break;
          case 'out':
            scene.tag(event.seat, { key: 'pk.out', tone: 'bad' });
            await scene.wait(300);
            break;
          case 'over':
            await scene.over();
        }
      }
    },
  },
  where: ({ round, rounds, big }, t) => t('pk.where', { n: round, all: rounds, big }),
  banker: ({ dealer }) => dealer,
  bankerWord: 'pk.dealer',
  turn: ({ turn }) => turn,
  changes: ({ last }) => last?.changes ?? null,
  say({ view, asked, t, nameOf, me }) {
    const { hand, table, status, turn } = view;
    if (status[me] === 'out') return t('pk.watching');
    // With cards on the table, what one has got so far.
    const got = hand.length > 0 && table.length > 0 && status[me] !== 'folded' ? t(`hand.${handOf([...hand, ...table]).rank}`) : '';
    if (asked) return got ? t('pk.youHave', { hand: got }) : t('pk.yours');
    if (turn !== null && turn !== me) return got ? t('pk.waitHave', { name: nameOf(turn), hand: got }) : t('pk.wait', { name: nameOf(turn) });
    return '';
  },
  buttons: (around) => <Buttons key={`${around.view.round}.${around.view.seq}`} around={around} />,
};
