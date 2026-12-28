/**
 * Geometry of the held hand. No DOM here: given how many cards there are and
 * where the player's attention is, it says where each card sits.
 *
 * The hand always fills the same width. The focused card and the two on each
 * side of it are opened just far enough to read their corner index; the rest are
 * squeezed to slivers. Moving the focus slides that opening along the hand and
 * pushes the other cards aside.
 */
export interface FanMetrics {
  /** Width of the area the hand may use. */
  width: number;
  cardWidth: number;
  /** Space kept free at each side. */
  padding: number;
  /**
   * How much wider than its area the hand is. The extra hangs off the end away from the focus,
   * so the cards being looked at get the room and are always on the screen. A hand small enough
   * to be read whole within its area stays there.
   */
  bleed?: number;
}

export interface FanCard {
  /** Left edge of the card. */
  x: number;
  /** Vertical offset: positive is lower. Cards sink towards the ends of the arc and rise slightly at the focus. */
  y: number;
  /** Degrees. */
  rotate: number;
  /** How much of the card shows before the next one covers it. */
  gap: number;
  /** 1 at the focus, falling to 0 far away. Drives dimming and lift. */
  clarity: number;
  /** True when enough of the card shows to read its corner index. */
  readable: boolean;
}

// Shares of the card width.
const MIN_GAP = 0.03;
const MAX_GAP = 0.241;
const GAP_CAP = 0.62;
const READABLE_GAP = 0.21;
/** Shows all of a corner, "10" included. */
const WHOLE_CORNER = 0.27;
/** How far the light on the hand reaches, in cards. */
const SIGMA = 2.1;
/** Half the width of the opening, in cards, and how sharply it closes at its edges. */
const OPEN_REACH = 2.5;
const OPEN_EDGE = 10;
/** The arc's radius as a multiple of the hand's width: larger is flatter. */
const ARC_RADIUS = 1.3;
const FOCUS_LIFT = 6;
/** Tilt, in degrees, that moves the focus from the middle of the hand to one end. */
const TILT_RANGE = 11;
/** Spring stiffness (rad/s). Critically damped, so it never overshoots. */
const SPRING_OMEGA = 18;

const bell = (distance: number) => Math.exp(-(distance * distance) / (2 * SIGMA * SIGMA));
/** 1 across the opening, falling quickly to 0 beyond it. */
const opening = (distance: number) => 1 / (1 + (Math.abs(distance) / OPEN_REACH) ** OPEN_EDGE);
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function fanLayout(count: number, focus: number, metrics: FanMetrics): FanCard[] {
  if (count <= 0) return [];
  const { width, cardWidth, padding } = metrics;
  const inside = Math.max(0, width - 2 * padding - cardWidth);
  const bleed = WHOLE_CORNER * cardWidth * (count - 1) <= inside ? 0 : (metrics.bleed ?? 0);
  const span = inside + bleed;
  const along = count > 1 ? clamp(focus / (count - 1), 0, 1) : 0.5;

  // How much of each card shows, then stretched or shrunk to fill the span exactly.
  const raw = Array.from({ length: count - 1 }, (_, k) => {
    const share = MIN_GAP + (MAX_GAP - MIN_GAP) * opening(k - focus);
    return share * cardWidth;
  });
  const rawTotal = raw.reduce((sum, gap) => sum + gap, 0);
  const scale = rawTotal > 0 ? span / rawTotal : 0;
  // With room to read every card, every card gets a readable strip first. What is left over still goes
  // to the cards around the focus, so the hand keeps opening and pushing aside as the focus moves.
  const floor = READABLE_GAP * cardWidth * 1.03;
  const spare = span - floor * (count - 1);
  const roomy = count > 1 && spare >= 0;
  const weights = raw.map((_, k) => opening(k - focus));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  // A short hand would otherwise spread absurdly wide: cap the gaps and centre what is left over.
  const gaps = raw.map((gap, k) =>
    Math.min(roomy ? floor + (spare * weights[k]!) / weightTotal : gap * scale, GAP_CAP * cardWidth),
  );
  const total = gaps.reduce((sum, gap) => sum + gap, 0);

  const radius = width * ARC_RADIUS;
  let x = padding - bleed * along + (span - total) / 2;
  return Array.from({ length: count }, (_, i) => {
    const gap = i < count - 1 ? gaps[i]! : cardWidth;
    // Nothing falls into deep shadow in a hand that is all on show.
    const clarity = roomy ? 0.55 + 0.45 * bell(i - focus) : bell(i - focus);
    const angle = (x + cardWidth / 2 - width / 2) / radius;
    const card: FanCard = {
      x,
      y: radius * (1 - Math.cos(angle)) - FOCUS_LIFT * clarity,
      rotate: (angle * 180) / Math.PI,
      gap,
      clarity,
      readable: gap >= READABLE_GAP * cardWidth,
    };
    x += gap;
    return card;
  });
}

/** The focus that puts the opening under a finger at `x`. */
export function focusFromPointer(x: number, count: number, metrics: FanMetrics): number {
  if (count <= 1) return 0;
  const { width, cardWidth, padding } = metrics;
  const span = width - 2 * padding - cardWidth;
  const along = span > 0 ? (x - padding - cardWidth / 2) / span : 0.5;
  return clamp(along, 0, 1) * (count - 1);
}

/**
 * The focus after the device leaned a little further, in degrees to the right. It stops at the ends of the
 * hand, and leaning back from there moves it at once: nothing has to be wound back first.
 */
export function focusFromTilt(changeDeg: number, focus: number, count: number): number {
  return clamp(focus + (changeDeg / TILT_RANGE) * ((count - 1) / 2), 0, Math.max(0, count - 1));
}

/** One step of a critically damped spring, solved exactly so any frame gap is stable. Velocity is per second. */
export function springStep(
  value: number,
  velocity: number,
  target: number,
  dtMs: number,
): { value: number; velocity: number } {
  const t = Math.max(0, dtMs) / 1000;
  const offset = value - target;
  const b = velocity + SPRING_OMEGA * offset;
  const decay = Math.exp(-SPRING_OMEGA * t);
  return {
    value: target + (offset + b * t) * decay,
    velocity: (b - SPRING_OMEGA * (offset + b * t)) * decay,
  };
}
