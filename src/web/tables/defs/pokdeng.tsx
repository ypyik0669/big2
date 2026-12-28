import { handOf, type Hand, type PokdengEvent, type PokdengMove, type PokdengView } from '../../../games/pokdeng/pokdeng.ts';
import { sfx } from '../../stage/sfx.ts';
import type { Tag } from '../card-scene.ts';
import type { TableDef } from '../CardTable.tsx';

function tagOf({ cards, digit, kind, times }: Hand): Tag | null {
  if (cards.length === 0) return null;
  if (kind === 'pok') return { key: 'pd.pok', params: { n: digit }, tone: 'good' };
  if (kind !== 'plain') return { key: `pd.${kind}`, tone: 'good' };
  return times > 1 ? { key: 'pd.pointsTimes', params: { n: digit, times }, tone: 'good' } : { key: 'bl.points', params: { n: digit } };
}

export const pokdengDef: TableDef<PokdengView, PokdengEvent, PokdengMove> = {
  scene: {
    lying: ({ yourSeat, counts, open, yours }) => ({ hands: counts.map((n, seat) => (seat === yourSeat ? yours.cards : (open[seat]?.cards ?? new Array<null>(n).fill(null)))), middle: [] }),
    points: ({ points }) => points,
    tags: ({ yourSeat, open, yours, status }) => status.map((at, seat) => (seat === yourSeat ? tagOf(yours) : open[seat] ? tagOf(open[seat]) : at === 'stood' ? { key: 'cards.ready' } : null)),
    async play(events, view, scene) {
      const me = view.yourSeat;
      const { cards } = view.yours;
      for (const event of events) {
        switch (event.type) {
          case 'deal':
            await scene.sweep();
            scene.call('cards.roundNo', 'plain', undefined, { n: event.round });
            await scene.deal(event.order, event.each, (seat) => (seat === me ? cards : [null, null]), { peelLast: true });
            scene.tag(me, tagOf(handOf(cards.slice(0, 2))));
            break;
          case 'draw':
            if (event.seat === me) {
              scene.tag(me, null);
              await scene.peel(cards[event.held - 1]!);
              scene.tag(me, tagOf(view.yours));
            } else {
              await scene.give(event.seat, event.card);
              scene.tag(event.seat, { key: 'cards.ready' });
            }
            break;
          case 'stand':
            if (event.seat !== me) scene.tag(event.seat, { key: 'cards.ready' });
            sfx.tick();
            break;
          case 'show':
            await scene.slammed(event, () => {
              if (event.kind !== 'plain') scene.call(event.kind === 'pok' ? 'pd.pok' : `pd.${event.kind}`, 'good', event.seat, { n: event.digit });
              return scene.show(event.seat, event.cards);
            });
            scene.tag(event.seat, tagOf(event));
            if (event.kind !== 'plain') {
              sfx.count(5);
              await scene.wait(500);
            } else await scene.wait(180);
            break;
          case 'pay':
            await scene.pay(event.from, event.to, event.points);
            break;
          case 'over':
            await scene.over();
        }
      }
    },
  },
  where: ({ round, rounds }, t) => t('cards.where', { n: round, all: rounds }),
  banker: ({ banker }) => banker,
  turn: ({ phase, banker }) => (phase === 'bank' ? banker : null),
  changes: ({ changes }) => changes,
  say({ view, asked, answered, t, nameOf, me }) {
    const { phase, yours, banker } = view;
    if (asked) return t(phase === 'bank' ? 'pd.bank' : 'pd.more', { n: yours.digit });
    if (phase === 'bank' && banker !== me) return t('bl.bankerOn', { name: nameOf(banker) });
    return answered && phase === 'draw' ? t('cards.wait') : '';
  },
  buttons({ view, send, t }) {
    const bank = view.phase === 'bank';
    return (
      <>
        <button type="button" className="btn btn-quiet" onClick={() => send({ t: bank ? 'openAll' : 'stand' })}>
          {t(bank ? 'bl.openAll' : 'pd.stand')}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => send({ t: 'draw' })}>
          {t('bl.draw')}
        </button>
      </>
    );
  },
  onSeat: ({ view, send, t, nameOf }, seat) =>
    view.can?.open.includes(seat) ? (
      <button type="button" className="open-seat" aria-label={t('bl.openName', { name: nameOf(seat) })} onClick={() => send({ t: 'open', seat })}>
        {t('bl.open')}
      </button>
    ) : null,
};
