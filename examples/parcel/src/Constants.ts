/**
 * Parcel's numbers (DESIGN-3 §8, §24 Q5): every number its manner, update and idle use, and only here. Lengths of
 * space are in stage px at scale 1 (times its scale where it stands), and of time in ms. The jump's gravity, its
 * clearance over a distance, the landing's rock and the crouch are fitted once by least squares over the reference
 * film's jumps (`benchmark/hero-v3/fit/`); the rest are the spike's, each written once, but for the box-native
 * Parcel's nudge and trailing flaps, which the reference film never shows. A scene passes none of them, and a second
 * film with Parcel uses the same.
 *
 * @since 0.1.0
 */
import * as Body from "./Body.ts"

/** The reference film drew Parcel at 0.85; its fitted lengths are turned into scale 1 here. */
const FITTED_AT = 0.85

/** How long each attitude takes to blend in, in ms. */
const BLEND: Readonly<Record<string, number>> = {
  hello: 250,
  notice: 120,
  thinking: 150,
  alarmed: 150,
  hmm: 200,
  reading: 200,
  proud: 400,
  delight: 150,
  delighted: 150,
  "thumbs-up": 200,
  approved: 200
}

/** The attitudes that bounce on their feet once blended in: the hop at each time, in ms from the pose's start. */
const BOUNCE: Readonly<Record<string, ReadonlyArray<readonly [ms: number, hop: number]>>> = {
  approved: [[200, 0.109], [275, 0.14], [450, 0]],
  delight: [[179, 0.2], [357, 0], [536, 0.2], [700, 0]]
}

export const PARCEL = {
  /** Down the page, px/s² at scale 1: the fit's 3030 at 0.85. */
  gravity: 3030 / FITTED_AT,
  /** How far a jump of `d` px clears its higher end, at scale 1. */
  clear: { base: 32.9 / FITTED_AT, perPx: 0.1137 },
  crouch: { squash: 0.78, bulge: 0.08, natural: 130, min: 100 },
  /** Stretched as it leaves, less at the top of its flight, more as it falls. */
  stretch: { takeoff: 1.2, apex: 1.04, fall: 1.12 },
  /** Squashed on landing and sheared the way it came, on the way in. */
  land: { squash: 0.7, shear: 0.12 },
  /** Rocking back to rest after a landing or a hit: the fit's spring. */
  rock: { frequency: 4.2, damping: 0.47, natural: 300, min: 250 },
  /** Hit-stop frames on a contact with force. */
  freeze: 3,
  /**
   * A contact has force when the point that touches lands or strikes at this speed or more, in px/s at scale 1 (the
   * hero's 1200 at 0.85), worked out from its move's own arc or strike. There its forceful contacts land at 1300 to
   * 2400 px/s, its hops onto the tabs at about 1100, and a poke strikes at about 850.
   */
  force: 1200 / FITTED_AT,
  /** Tipped in the air the way it goes, in degrees for every px/s across at scale 1: the spike's 8° hop at 0.85. */
  tilt: 0.0095 * FITTED_AT,
  /** A flight this long or longer, in ms, throws its arms up; a flip always does. */
  flight: { armsUp: 600 },
  /** Its body's turn to face right or left, in degrees (the kit's radians). */
  facing: { right: /*#__PURE__*/ Body.degrees(-0.75), left: /*#__PURE__*/ Body.degrees(0.55) },
  /** How far it turns to face the way it goes. */
  travelFacing: 0.8,
  look: {
    /** Eyes look straight at a point at least this far off. */
    near: 60,
    /** It turns to face a part farther across than this, */
    turnPast: 120 / FITTED_AT,
    /** as far as a half turn for a part this far across. */
    turnOver: 300 / FITTED_AT
  },
  /** Half its width. */
  halfWidth: 68,
  /** How far beside a part it stands to touch it: an arm's length. */
  reach: 88,
  /** A part this near across and down is within a mitten's or a corner's reach. */
  reachFar: 150,
  /** A part under its feet, give or take this. */
  underSlop: 8,
  /** A mitten's poke: lean out over the part, pull back, jab, hold, upright, ringing. Its tip in degrees. */
  poke: {
    /** How far it turns to the part it pokes, and the most it leans out to reach it, in degrees. */
    facing: 0.55,
    most: 60,
    /** How long it takes to turn to the part, in ms, as the body begins to lean. */
    aim: 150,
    lean: { tip: 34, natural: 360, min: 200 },
    pull: { tip: 27, natural: 140, min: 80 },
    jab: { tip: 38, natural: 70, min: 50 },
    hold: 230,
    upright: 250,
    /** Upright again on a stiff spring, ringing a little: the spike's −7° wobble. */
    ring: { frequency: 2.5, damping: 0.7, natural: 500 }
  },
  /**
   * A nudge, with no mittens on: rocked back onto its far edge, then tipped over its near edge until a top corner is
   * over the part (`short` degrees before it is on it), struck onto it, held, and righted on a spring that rocks it
   * over its far edge and back. Tips in degrees; the most it tips over looking for the part is the kit's.
   */
  nudge: {
    most: 96,
    back: { tip: 7, natural: 160, min: 100 },
    over: { short: 12, natural: 240, min: 160 },
    strike: { natural: 80, min: 50 },
    hold: 230,
    upright: { frequency: 2.2, damping: 0.42, natural: 520, min: 320 }
  },
  /** A stomp in place: up, then driven down. Heights at scale 1. */
  stomp: {
    crouch: { squash: 0.8, natural: 120, min: 100 },
    rise: { height: 55 / FITTED_AT, stretch: 1.18, natural: 160, min: 120 },
    fall: { natural: 80, min: 60 },
    hit: { squash: 0.7 },
    settle: 450
  },
  /** A ground pound: crouch, rise, hang, slam. */
  pound: {
    crouch: { squash: 0.74, natural: 160, min: 100 },
    rise: { height: 105 / FITTED_AT, stretch: 1.24, end: 1.05, natural: 240, min: 180 },
    hang: { height: 6 / FITTED_AT, squash: 1.02, natural: 100, min: 60 },
    slam: { stretch: 1.26, natural: 90, min: 70 },
    hit: { squash: 0.62 },
    settle: 500
  },
  /** A walk: a step a stride, bobbing. */
  walk: { stride: 52 / FITTED_AT, step: 400, bob: 13 / FITTED_AT },
  /** A shuffle under a stride: one rock onto an edge and over. */
  shuffle: { natural: 300, rack: 0.12 },
  /** A flip: a whole turn over the air, keyed at its thirds. */
  flip: { turns: 1 },
  /** Landing from a fall, the lids squeezed shut and opening over the first third of the rock. */
  squeeze: { lid: 0.85, share: 1 / 3 },
  /**
   * Untaped, its top flaps trail a jump, past whatever its pose has them at: shut on the way up, swinging open as it
   * falls (degrees for every px/s it lands at, at scale 1, up to `most`; a jump that would open them less than `least`,
   * one that lands at the top of its flight, leaves them be), widest `lag` ms after it lands, then slammed shut on their
   * own spring, bouncing.
   */
  flaps: { perSpeed: 0.035, least: 1, most: 95, lag: 70, frequency: 3.4, damping: 0.3 },
  /**
   * A pose blends in over `natural` ms, or its attitude's own length; an attitude with a bounce then bounces on its
   * feet, its hop at each time (ms from the pose's start) rising quickly and falling into the floor.
   */
  pose: {
    natural: 200,
    blend: BLEND,
    bounce: BOUNCE
  },
  /** The hello's wave while it holds: the hand's turn in degrees and its sway across, this often a second. */
  wave: { turn: /*#__PURE__*/ Body.degrees(0.4), x: 0.06, hz: 2.1 },
  /** Its breath, its hands' sway, and its blinks (ms), the deleted kit's idle. */
  breath: {
    period: 3800,
    squash: 0.018,
    nod: /*#__PURE__*/ Body.degrees(0.012),
    sway: 0.035,
    drift: 0.02,
    turn: /*#__PURE__*/ Body.degrees(0.05)
  },
  blink: { every: 3400, length: 150, down: 0.3, up: 0.55 },
  /** How far above the frame it falls in from, at scale 1. */
  enter: { above: 280 / FITTED_AT, settle: 450 },
  /**
   * Riding a floor that moves: the brace's spring, and the squash for every px/s² the floor accelerates down the page
   * (up the page presses it down: the shot list's 13% at the reference scroll's peak of 2130 px/s²), at most `most`
   * either way, read over `window` ms a `step` apart. Its sway while the floor goes: degrees each way, so often a
   * second, in full from `full` px/s.
   */
  ride: {
    window: 1200,
    step: 1000 / 60,
    frequency: 5,
    damping: 0.4,
    brace: 0.13 / 2130,
    most: 0.2,
    sway: { degrees: 3.4, hz: 2.5, full: 700 }
  }
} as const
