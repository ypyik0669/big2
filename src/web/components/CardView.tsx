import { memo } from 'react';
import { RANK_LABELS, rankOf, suitOf, type Card } from '../../engine/index.ts';

// 24×24 outlines, in suit order ♦ ♣ ♥ ♠.
const SUIT_PATHS = [
  'M12 2.4l7.2 9.6-7.2 9.6-7.2-9.6z',
  'M12 3a4.3 4.3 0 0 1 3.6 6.7 4.3 4.3 0 1 1-2.9 7.3c.3 1.9 1.1 3.4 2.5 4.6H8.8c1.4-1.2 2.2-2.7 2.5-4.6A4.3 4.3 0 1 1 8.4 9.7 4.3 4.3 0 0 1 12 3z',
  'M12 21.2C6.2 16.3 3 13.1 3 9.2c0-2.9 2.2-5 4.9-5 1.6 0 3.1.8 4.1 2.1 1-1.3 2.5-2.1 4.1-2.1 2.7 0 4.9 2.1 4.9 5 0 3.9-3.2 7.1-9 12z',
  'M12 2.2C9.2 6 3.2 9.6 3.2 14.3c0 2.5 2 4.4 4.4 4.4 1.4 0 2.6-.6 3.4-1.6-.2 2-1 3.6-2.4 4.7h6.8c-1.4-1.1-2.2-2.7-2.4-4.7.8 1 2 1.6 3.4 1.6 2.4 0 4.4-1.9 4.4-4.4C20.8 9.6 14.8 6 12 2.2z',
];

export function SuitIcon({ suit }: { suit: number }) {
  return (
    <svg className="suit" viewBox="0 0 24 24" aria-hidden="true">
      <path d={SUIT_PATHS[suit]} />
    </svg>
  );
}

/** The printed face of a card. Sized by the `--cw` (card width) of whatever holds it. It never changes, so it is drawn once. */
export const CardFace = memo(function CardFace({ card }: { card: Card }) {
  const suit = suitOf(card);
  const index = (
    <>
      <span className="rank">{RANK_LABELS[rankOf(card)]}</span>
      <SuitIcon suit={suit} />
    </>
  );
  return (
    <span className="face" data-red={suit === 0 || suit === 2 ? '' : undefined}>
      <span className="index">{index}</span>
      <span className="pip">
        <SuitIcon suit={suit} />
      </span>
      <span className="index index-flip" aria-hidden="true">
        {index}
      </span>
    </span>
  );
});

/** A face-up card that is only looked at. */
export function StaticCard({ card, label }: { card: Card; label: string }) {
  return (
    <span className="card" role="img" aria-label={label}>
      <CardFace card={card} />
    </span>
  );
}
