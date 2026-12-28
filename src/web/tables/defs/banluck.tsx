import { totalOf, type BanluckEvent, type BanluckMove, type BanluckView, type Hand } from '../../../games/banluck/banluck.ts';
import { sfx } from '../../stage/sfx.ts';
import type { Tag } from '../card-scene.ts';
import type { TableDef } from '../CardTable.tsx';

const MOST = 21;
function tagOf({ cards, total, special }: Hand): Tag | null {
  if (cards.length === 0) return null;
  if (special) return { key: `bl.${special}`, tone: 'good' };
  return total > MOST ? { key: 'bl.over', params: { n: total }, tone: 'bad' } : { key: 'bl.points', params: { n: total } };
}

export const banluckDef: TableDef<BanluckView, BanluckEvent, BanluckMove> = {
  scene: {
    lying: ({ yourSeat, counts, open, yours }) => ({ hands: counts.map((n, seat) => (seat === yourSeat ? yours.cards : (open[seat]?.cards ?? new Array<null>(n).fill(null)))), middle: [] }),
    points: ({ points }) => points,
    tags: ({ yourSeat, open, yours, status }) =>
      status.map((at, seat) => {
        if (seat === yourSeat) return tagOf(yours);
        if (at === 'ran') return { key: 'bl.ran' };
        const hand = open[seat];
        return hand ? tagOf(hand) : at === 'stood' ? { key: 'bl.stood' } : null;
      }),
    async play(events, view, scene) {
      const me = view.yourSeat;
      const { cards } = view.yours;
      for (const event of events) {
        switch (event.type) {
          case 'deal':
            await scene.sweep();
            scene.call('cards.roundNo', 'plain', undefined, { n: event.round });
            await scene.deal(event.order, event.each, (seat) => (seat === me ? cards : [null, null]), { peelLast: true });
            scene.tag(me, tagOf({ ...view.yours, cards: cards.slice(0, 2), total: totalOf(cards.slice(0, 2)) }));
            break;
          case 'draw':
            if (event.seat === me) {
              scene.tag(me, null);
              await scene.peel(cards[event.held - 1]!);
              scene.tag(me, tagOf(view.yours));
            } else await scene.give(event.seat, event.card);
            break;
          case 'stand':
            if (event.seat !== me) scene.tag(event.seat, { key: 'bl.stood' });
            sfx.tick();
            break;
          case 'run':
            scene.call('bl.runs', 'plain', event.seat);
            await scene.wait(500);
            break;
          case 'void':
            scene.call('bl.void', 'plain');
            await scene.wait(900);
            break;
          case 'show':
            await scene.slammed(event, () => {
              if (event.special) scene.call(`bl.${event.special}`, 'good', event.seat);
              return scene.show(event.seat, event.cards);
            });
            scene.tag(event.seat, tagOf(event));
            if (event.special) {
              sfx.win();
              await scene.wait(650);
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
    const { phase, can, yours, banker } = view;
    if (asked && can) {
      if (phase === 'run') return t(can.run ? 'bl.canRun' : 'bl.look');
      if (phase === 'bank') return can.open.length > 0 ? t('bl.bank', { n: yours.total }) : t('bl.mustDraw', { n: yours.total });
      return yours.total > MOST ? t('bl.pokerFace') : t(can.stand ? 'bl.more' : 'bl.mustDraw', { n: yours.total });
    }
    if (phase === 'bank' && banker !== me) return t('bl.bankerOn', { name: nameOf(banker) });
    return answered && phase !== 'deal' && phase !== 'over' ? t('cards.wait') : '';
  },
  buttons({ view, send, t }) {
    const { can, phase } = view;
    if (!can) return null;
    if (phase === 'run')
      return can.run ? (
        <>
          <button type="button" className="btn btn-quiet" onClick={() => send({ t: 'stay' })}>
            {t('bl.stay')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => send({ t: 'run' })}>
            {t('bl.run')}
          </button>
        </>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => send({ t: 'stay' })}>
          {t('bl.looked')}
        </button>
      );
    return (
      <>
        {phase === 'draw' ? (
          <button type="button" className="btn btn-quiet" disabled={!can.stand} onClick={() => send({ t: 'stand' })}>
            {t('bl.stand')}
          </button>
        ) : (
          <button type="button" className="btn btn-quiet" disabled={can.open.length === 0} onClick={() => send({ t: 'openAll' })}>
            {t('bl.openAll')}
          </button>
        )}
        <button type="button" className="btn btn-primary" disabled={!can.draw} onClick={() => send({ t: 'draw' })}>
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
