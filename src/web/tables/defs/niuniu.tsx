import type { Card } from '../../../engine/cards.ts';
import { bestArrangement, passportOf, worthsOf, type Arranged, type NiuniuEvent, type NiuniuMove, type NiuniuView } from '../../../games/niuniu/niuniu.ts';
import { sfx } from '../../stage/sfx.ts';
import type { Tag } from '../card-scene.ts';
import type { TableDef } from '../CardTable.tsx';
import { RANKS } from '../../stage/draw.ts';

function tagOf({ rank }: Arranged): Tag {
  if (rank.kind === 'none') return { key: 'nn.none' };
  if (rank.kind === 'total') return rank.value === 10 ? { key: 'nn.niuniu', tone: 'good' } : { key: 'nn.niu', params: { n: rank.value } };
  return { key: `nn.${rank.kind}`, params: rank.kind === 'pair' ? { card: RANKS[rank.value - 1]! } : {}, tone: 'good' };
}
/** What three cards come to, in words: as a passport if they are one. */
const sumOf = (cards: readonly Card[], swap: boolean): { counts: number[]; good: boolean } => {
  const passport = cards.length === 3 ? passportOf(cards, swap) : null;
  return { counts: passport ?? cards.map((card) => worthsOf(card, false)[0]!), good: passport !== null };
};

export const niuniuDef: TableDef<NiuniuView, NiuniuEvent, NiuniuMove> = {
  scene: {
    gap: 3,
    lying: ({ yourSeat, yourHand, yourAnswer, ready, phase, last }) => ({
      hands: ready.map((_, seat) => (phase !== 'arrange' && last ? last.hands[seat]!.cards : seat === yourSeat ? (yourAnswer?.cards ?? yourHand) : new Array<null>(yourHand.length).fill(null))),
      middle: [],
    }),
    points: ({ points }) => points,
    tags: ({ phase, ready, last, yourSeat, yourAnswer }) => ready.map((is, seat) => (phase !== 'arrange' && last ? tagOf(last.hands[seat]!) : seat === yourSeat && yourAnswer ? tagOf(yourAnswer) : is ? { key: 'cards.ready' } : null)),
    async play(events, view, scene) {
      const me = view.yourSeat;
      const round = events.find((event) => event.type === 'round');
      const deals = events.flatMap((event) => (event.type === 'deal' ? [event.seat] : []));
      const shows = events.flatMap((event) => (event.type === 'show' ? [event] : []));
      const pays = events.flatMap((event) => (event.type === 'pay' ? [event] : []));
      if (round) {
        await scene.sweep();
        scene.call('cards.roundNo', 'plain', undefined, { n: round.round });
      }
      if (deals.length > 0) await scene.deal(deals, 5, (seat) => (seat === me ? view.yourHand : []));
      for (const event of events)
        if (event.type === 'ready') {
          scene.tag(event.seat, event.seat === me && view.yourAnswer ? tagOf(view.yourAnswer) : { key: 'cards.ready' });
          sfx.tick();
          if (event.seat === me && view.yourAnswer) await scene.show(me, view.yourAnswer.cards, { apart: true });
        }
      for (const event of shows) {
        const { seat, hand } = event;
        const good = hand.rank.times > 1 || hand.rank.value === 10;
        const { key, params } = tagOf(hand);
        await scene.slammed(event, () => {
          if (good) scene.call(key, 'good', seat, params);
          return scene.show(seat, hand.cards, { apart: true });
        });
        scene.tag(seat, tagOf(hand));
        if (good) {
          sfx.count(6);
          await scene.wait(420);
        }
      }
      if (pays.length > 0) {
        await scene.wait(250);
        for (const { from, to, points, why } of pays) {
          if (why === 'first') {
            scene.call('nn.first', 'good', to);
            await scene.pay(null, to, points, { quick: true });
            await scene.wait(350);
            continue;
          }
          void scene.pay(from, to, points, { quick: true });
          await scene.wait(60);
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
  picks: () => 3,
  say({ view, asked, answered, picked, t }) {
    if (asked) {
      if (picked.length === 0) return t('nn.find');
      const { counts, good } = sumOf(picked, view.options.swap);
      const sum = `${counts.join(' + ')} = ${counts.reduce((a, b) => a + b, 0)}`;
      return picked.length < 3 ? sum : t(good ? 'nn.sumGood' : 'nn.sumBad', { sum });
    }
    return answered && view.phase === 'arrange' ? t('cards.wait') : '';
  },
  buttons({ view, send, refuse, refused, picked, t }) {
    const { good } = sumOf(picked, view.options.swap);
    return (
      <>
        <button
          type="button"
          className="btn btn-quiet"
          disabled={refused}
          onClick={() => {
            // Trying this at once would tell whether there is one: a wrong guess costs a moment.
            if (bestArrangement(view.yourHand, view.options).rank.kind !== 'none') return refuse('nn.lookAgain');
            send({ t: 'none' });
          }}
        >
          {t('nn.sayNone')}
        </button>
        <button type="button" className="btn btn-primary" disabled={!good} onClick={() => send({ t: 'passport', cards: picked })}>
          {t('nn.these')}
        </button>
      </>
    );
  },
};
