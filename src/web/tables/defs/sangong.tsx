import type { SangongEvent, SangongMove, SangongView, Shown } from '../../../games/sangong/sangong.ts';
import { sfx } from '../../stage/sfx.ts';
import type { Tag } from '../card-scene.ts';
import type { TableDef } from '../CardTable.tsx';

const tagOf = ({ rank, choice }: Shown): Tag =>
  rank.kind === 'sangong'
    ? { key: choice === 2 ? 'sg.sangongTwice' : 'sg.sangong', tone: 'good' }
    : { key: choice === 2 ? 'sg.pointsTwice' : 'bl.points', params: { n: rank.value }, tone: rank.value === 9 ? 'good' : 'plain' };

export const sangongDef: TableDef<SangongView, SangongEvent, SangongMove> = {
  scene: {
    // Before everybody has chosen, the third card is as unknown to its owner as to all others.
    lying: ({ open, phase }) => ({ hands: open.map((cards) => (phase === 'choose' ? [...cards, null] : cards)), middle: [] }),
    points: ({ points }) => points,
    tags: ({ phase, ready, last }) => ready.map((is, seat) => (phase === 'choose' ? (is ? { key: 'cards.ready' } : null) : last ? tagOf(last.hands[seat]!) : null)),
    async play(events, view, scene) {
      const me = view.yourSeat;
      const deals = events.flatMap((event) => (event.type === 'deal' ? [event] : []));
      const shows = events.flatMap((event) => (event.type === 'show' ? [event] : []));
      const pays = events.flatMap((event) => (event.type === 'pay' ? [event] : []));
      const round = events.find((event) => event.type === 'round');
      if (round) {
        await scene.sweep();
        scene.call('cards.roundNo', 'plain', undefined, { n: round.round });
      }
      if (deals.length > 0) await scene.deal(deals.map(({ seat }) => seat), 3, (seat) => [...deals.find((deal) => deal.seat === seat)!.open, null]);
      for (const event of events)
        if (event.type === 'ready') {
          scene.tag(event.seat, { key: 'cards.ready' });
          sfx.tick();
        }
      if (shows.length > 0) {
        // One's own first, as slowly as one likes. Then everybody else's.
        const mine = shows.find(({ seat }) => seat === me)!;
        await scene.peelLast(mine.hand.cards.at(-1)!);
        scene.tag(me, tagOf(mine.hand));
        if (mine.hand.rank.kind === 'sangong') {
          scene.call('sg.sangong', 'good', me);
          sfx.win();
        }
        await scene.slammed(mine);
        for (const event of shows) {
          const { seat, hand } = event;
          if (seat === me) continue;
          await scene.slammed(event, () => {
            if (hand.rank.kind === 'sangong') scene.call('sg.sangong', 'good', seat);
            return scene.show(seat, hand.cards);
          });
          scene.tag(seat, tagOf(hand));
          if (hand.rank.kind === 'sangong') await scene.wait(450);
        }
        await scene.wait(300);
      }
      if (pays.length > 0) {
        for (const { from, to, points } of pays) {
          void scene.pay(from, to, points, { quick: true });
          await scene.wait(70);
        }
        await scene.wait(260);
        scene.sum(view.last!.changes);
        await scene.wait(400);
      }
      if (events.some(({ type }) => type === 'over')) await scene.over();
    },
  },
  where: ({ round, rounds }, t) => t('cards.where', { n: round, all: rounds }),
  changes: ({ last }) => last?.changes ?? null,
  say({ view, asked, answered, t }) {
    if (asked) return t('sg.choose');
    return answered && view.phase === 'choose' ? t('cards.wait') : '';
  },
  buttons({ view, send, t }) {
    const left = view.doubles[view.yourSeat]!;
    return (
      <>
        <button type="button" className="btn btn-quiet" onClick={() => send({ t: 'choose', times: 1 })}>
          {t('sg.once')}
        </button>
        <button type="button" className="btn btn-primary" disabled={left === 0} onClick={() => send({ t: 'choose', times: 2 })}>
          <span>
            {t('sg.twice')}
            <small>{t('sg.left', { n: left })}</small>
          </span>
        </button>
      </>
    );
  },
};
