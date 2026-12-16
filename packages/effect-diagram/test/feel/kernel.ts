/**
 * The hand-built engines' kernel: each decision the engine makes, as a field, so a broken engine is the correct one with
 * one field swapped (the mutant seam the brief asks of the real engine). `correct` is the engine as drag-semantics.md
 * and spec 04 describe it; each of `variants` shows one failure's symptom, named with the laws it is aimed at.
 */
import type * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Feel } from "../../../drag/src/internal/drag/feel/driver.ts"
import type { Law } from "../../../drag/src/internal/drag/feel/types.ts"
import { fitted, lastTwo, type Passed } from "./view.ts"

/** Every decision the engine makes that a law can see. */
export interface Kernel {
  /** What a move of `travel` screen px pays toward a landed render: a third of `admitPx` at most (no pop). */
  readonly admit: (travel: number, feel: Feel) => number
  /** How much nearer another state must be, screen px. */
  readonly stickiness: (feel: Feel) => number
  /** Under this, screen px, a move is tremor: it matches nothing and pays admission by time. */
  readonly jitter: (feel: Feel) => number
  /** Feel distances are screen px over the zoom (true) or the scene's own px. */
  readonly screenPx: boolean
  /** The matchId a continuous state shows: its combinator's id. */
  readonly continuousId: (id: string, value: number) => string
  /** The pointerSeq a landing's preview carries: the newest sample's, not the one the render was asked at. */
  readonly landingSeq: (newest: number, asked: number) => number
  /** Answers each sample only when the next arrives. */
  readonly lags: boolean
  /** A cancel shows the start again. */
  readonly cancelRestores: boolean
  /** A drop or a cancel interrupts the renders still running. */
  readonly stopsRenders: boolean
  /** Zones are read off the drawing on screen and matched on every sample, tremor too (the period-2 engine). */
  readonly zonesOnScreen: boolean
  /** A landing re-matches at once, the pointer still. */
  readonly decideOnLanding: boolean
  /** A landed render shows at once instead of fading in by travel or time. */
  readonly popsIn: boolean
  /** A landed render's boxes fade in, but its colours show whole at once. */
  readonly paintAtOnce: boolean
  /**
   * The shown discrete state's render shows whole once it lands, the start's scene till then (drag-semantics §5, the
   * engine m2-drag built); a blend's members still fade in as admission pays.
   */
  readonly landsWhole: boolean
  /** What a drop lands on: the newest choice, the first one the drag showed, or the pointer's own place unchecked. */
  readonly drop: "latest" | "first" | "raw"
  /** A continuous drag whose state is drawn within half a screen px of the start's scene lands nothing. */
  readonly backLandsNothing: boolean
  /** A vary keeps the grabbed point under the pointer (not the knob's middle). */
  readonly keepsGrip: boolean
  /**
   * A vary's knob is drawn under the pointer wherever it goes, past the rail's ends too, not where its value puts it
   * (PAST_REACH; drag-semantics §7: past a vary's reach, at the nearest point its constraints allow).
   */
  readonly floatsVary: boolean
  /** A vary under `withFloating` (`Spec.floating`) is drawn on the pointer, past the rail's ends too. */
  readonly floats: boolean
  /** A between's weights over its anchors at `q` units along the rail, the pointer `distances` (screen px) away. */
  readonly weights: (
    q: number,
    anchors: ReadonlyArray<number>,
    distances: ReadonlyArray<number>
  ) => ReadonlyArray<number>
  /** The velocity in screen px per ms. */
  readonly velocity: (passed: ReadonlyArray<Passed>, now: number) => Scene.Point
  /**
   * A move is matched at each point a host coalesced into it, in turn, then at its own, each paying its own admission
   * (drag-semantics §8); else at its own alone, the coalesced points feeding the velocity only.
   */
  readonly matchesCoalesced: boolean
  /** A switch zeroes the velocity. */
  readonly resetsVelocity: boolean
  /** A switch's preview leaves the held part out. */
  readonly losesHeld: boolean
  /** The chain never pops and a drop lands on its first switch. */
  readonly chainKeepsFirst: boolean
  /** A switch takes a new grip from where the knob is drawn. */
  readonly regrips: boolean
  /** A state equal to the start is never shown again once left. */
  readonly leavesStart: boolean
  /** A rebase draws its renders from the old scene. */
  readonly rebaseFromOld: boolean
  /** A rebase moves the other marks at once. */
  readonly rebaseJumps: boolean
  /** A render that lands after one asked later is thrown away. */
  readonly dropsLateLandings: boolean
  /** A between keeps the weights it had where the pointer was when its first render landed. */
  readonly weightsAtFirstLanding: boolean
}

/** Linear weights between the two anchors either side of `q`, the end anchor alone past either end. */
export const linear = (q: number, anchors: ReadonlyArray<number>): ReadonlyArray<number> => {
  const last = anchors.length - 1
  const first = anchors[0] ?? 0
  const end = anchors[last] ?? 0
  return Array.map(anchors, (a, i) => {
    if (q <= first || q >= end) return (q <= first ? i === 0 : i === last) ? 1 : 0
    const lo = anchors[i - 1]
    const hi = anchors[i + 1]
    if (lo !== undefined && Number.between(q, { minimum: lo, maximum: a })) return (q - lo) / (a - lo)
    if (hi !== undefined && Number.between(q, { minimum: a, maximum: hi })) return (hi - q) / (hi - a)
    return 0
  })
}

/** The engine as specified. */
export const correct: Kernel = {
  admit: (travel, feel) => Math.min(travel, feel.admitPx / 3),
  stickiness: (feel) => feel.stickinessPx,
  jitter: (feel) => feel.jitterPx,
  screenPx: true,
  continuousId: (id) => id,
  landingSeq: (newest) => newest,
  lags: false,
  cancelRestores: true,
  stopsRenders: true,
  zonesOnScreen: false,
  decideOnLanding: false,
  popsIn: false,
  paintAtOnce: false,
  landsWhole: false,
  drop: "latest",
  backLandsNothing: true,
  keepsGrip: true,
  floatsVary: false,
  floats: true,
  weights: (q, anchors) => linear(q, anchors),
  velocity: fitted(2),
  matchesCoalesced: true,
  resetsVelocity: false,
  losesHeld: false,
  chainKeepsFirst: false,
  regrips: false,
  leavesStart: false,
  rebaseFromOld: false,
  rebaseJumps: false,
  dropsLateLandings: false,
  weightsAtFirstLanding: false
}

/**
 * The engine as m2-drag built it (drag-semantics §5): spec 04's fade of a landed render (`admitPx`, "capped ≤ 1/3 fade
 * per frame") kept for blends only. It differs from `correct` where `still` looks, and nowhere else a law looks.
 */
export const asBuilt: Kernel = { ...correct, landsWhole: true }

/** Weights that fall off smoothly with distance over every anchor: never exact at one. */
const softmax = (_q: number, _anchors: ReadonlyArray<number>, distances: ReadonlyArray<number>) => {
  const e = Array.map(distances, (d) => Math.exp(-(d * d) / (2 * 80 * 80)))
  const sum = Number.sumAll(e)
  return Array.map(e, (x) => x / sum)
}

/** Linear inside the rail, inverse-distance over every anchor past its ends. */
const inverseDistance = (q: number, anchors: ReadonlyArray<number>, distances: ReadonlyArray<number>) => {
  if (Number.between(q, { minimum: anchors[0] ?? 0, maximum: anchors[anchors.length - 1] ?? 0 })) {
    return linear(q, anchors)
  }
  const e = Array.map(distances, (d) => 1 / Math.max(1e-9, d * d))
  const sum = Number.sumAll(e)
  return Array.map(e, (x) => x / sum)
}

/** Linear weights rounded to quarters: the blend jumps. */
const stepped = (q: number, anchors: ReadonlyArray<number>) =>
  Array.map(linear(q, anchors), (w) => Math.round(w * 4) / 4)

/** A broken engine: the symptom it shows, the laws aimed at it, and its kernel. */
export interface Variant {
  readonly name: string
  readonly laws: ReadonlyArray<Law>
  readonly kernel: Kernel
}

const variant = (name: string, laws: ReadonlyArray<Law>, change: Partial<Kernel>): Variant => ({
  name,
  laws,
  kernel: { ...correct, ...change }
})

/** The broken engines: the brief's eight symptoms first, then one or more for every other law. */
export const variants: ReadonlyArray<Variant> = [
  variant("a stale pointerSeq: a landing stamped with the sample its render was asked at", ["fresh", "flick"], {
    landingSeq: (_newest, asked) => asked
  }),
  variant("a pop on a flick: admission uncapped, a landed render shows whole in one frame", ["flick"], {
    admit: (travel) => travel
  }),
  variant("chatter at a boundary: no hysteresis", ["small"], { stickiness: () => 0 }),
  // Not rateInvariance: at the points both rates sample, the 60 Hz run shows the ids the 120 Hz run shows there.
  variant("float matchIds: a continuous state keyed by its numbers", ["still", "jitter"], {
    continuousId: (id, value) => `${id}:${value}`
  }),
  variant("a cancel that does not restore", ["escape"], { cancelRestores: false }),
  variant("a last preview that lags input by a sample", ["fresh"], { lags: true }),
  variant("a period-2 oscillation: zones read off the screen, matched on every sample", ["nestedReflow", "flick"], {
    zonesOnScreen: true
  }),
  variant("a jump under tremor: tremor pays admission and matches", ["jitter"], { jitter: () => 0 }),
  variant("renders left running after a cancel", ["escape"], { stopsRenders: false }),
  variant("a landing re-matches while the pointer rests", ["still"], { decideOnLanding: true }),
  variant("a landing pops in at once while the pointer rests", ["still"], { popsIn: true }),
  variant("a landing's colours show at once while its boxes fade in", ["still"], { paintAtOnce: true }),
  variant("a drop lands on the first choice, not the latest", ["reach"], { drop: "first" }),
  variant("a drop lands on the pointer's own place, unchecked", ["reach"], { drop: "raw" }),
  variant("a vary puts the knob's middle under the pointer, not the grabbed point", ["follow"], { keepsGrip: false }),
  variant("a vary's knob drawn under the pointer past the rail's ends", ["follow"], { floatsVary: true }),
  variant("a between that jumps: its weights in quarters", ["blend"], { weights: stepped }),
  variant("a between never exact at an anchor: softmax weights", ["betweenExactAtVertices"], { weights: softmax }),
  variant("a between with every anchor weighted past the rail's ends", ["betweenFarField"], {
    weights: inverseDistance
  }),
  variant("feel in the scene's px, not screen px", ["zoomInvariance", "small"], { screenPx: false }),
  variant("a velocity from the last two samples: it depends on the rate", ["rateInvariance"], { velocity: lastTwo }),
  variant("a move matched at its own point alone, what it coalesced feeding the velocity only", ["rateInvariance"], {
    matchesCoalesced: false
  }),
  variant("a switch zeroes the velocity", ["handoff"], { resetsVelocity: true }),
  variant("a switch's preview loses the held part", ["handoff"], { losesHeld: true }),
  variant("a chain that never pops and drops on its first switch", ["chainRoundTrip"], { chainKeepsFirst: true }),
  variant("a switch takes a new grip", ["handoff"], { regrips: true }),
  variant("the start, once left, is never shown again", ["chainRoundTrip"], { leavesStart: true }),
  variant("a continuous drag out and back lands its numbers", ["chainRoundTrip"], { backLandsNothing: false }),
  variant("a rebase draws from the old scene", ["rebase"], { rebaseFromOld: true }),
  variant("a rebase moves the other marks at once", ["rebase"], { rebaseJumps: true }),
  variant("a render landing after a later-asked one is thrown away", ["order"], { dropsLateLandings: true }),
  variant("a between's weights kept from where the pointer was when its first render landed", ["order"], {
    weightsAtFirstLanding: true
  })
]
