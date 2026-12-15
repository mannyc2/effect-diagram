/**
 * The feel laws' own target: five knobs on rails, each dragged by a spec of its own kind, so a law's verdict on the
 * hand-built engines (`./engine.ts`) can be worked out by hand. Every knob's value `v` puts it at x = 40 + 100 v on its
 * row; a 16 px square draws it, and `a`'s readout follows `a`, its grey too (`greyOf`). The kinds: `a` the closest of
 * five stops (stickiness 8 screen px); `b` a vary along the rail; `c` a between of three anchors (0, 2, 4) with a dot
 * that rises off the rail between them; `d` the closest of five stops with chaining, its knob floating under the
 * pointer; `e` three drop zones that reflow (the shown zone slides 30 px right). `farTarget` puts `a`'s stops under a
 * far home (`whenFar`); a far home may be a vary instead (`Far.vary`), as Parcel's flap opens free past its poses.
 */
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Result from "effect/Result"

/** A knob, by its name. */
export type Knob = "a" | "b" | "c" | "d" | "e"

/** The knobs, in the order they are drawn. */
export const KNOBS: ReadonlyArray<Knob> = ["a", "b", "c", "d", "e"]

/** The slider's state: each knob's value. */
export interface Slider {
  readonly a: number
  readonly b: number
  readonly c: number
  readonly d: number
  readonly e: number
}

/** An action: one knob set to a value. */
export interface Act {
  readonly knob: Knob
  readonly value: number
}

/** The x of value 0, and the px per unit. */
export const X0 = 40
export const UNIT = 100
/** A knob's side. */
export const SIDE = 16
/** Each knob's row: the y of its rail. */
export const ROW: Readonly<Record<Knob, number>> = { a: 40, b: 100, c: 160, d: 220, e: 280 }
/** The row of `a`'s readout, which follows `a`; and the y the zones of `e` start at (they cover `e`'s rail). */
export const READOUT_Y = 340
export const ZONE_Y = 262
/** The zones' height. */
export const ZONE_H = 36
/** How far the shown zone slides. */
export const SLIDE = 30

/** Where value `v` puts a knob's middle on the rail. */
export const xOf = (v: number): number => X0 + UNIT * v

/** The grey of `a`'s readout for value `v`: OKLab lightness 0.2 at 0, 0.15 more a unit (0.8 at 4). */
export const greyOf = (v: number): string => `oklab(${0.2 + 0.15 * v} 0 0)`

/** The dot of `c`, drawn for value `v`: it rises 20 px off its line between the anchors. */
export const dotY = (v: number): number => 190 - 20 * Math.sin((Math.PI * v) / 4)

/** The box of zone `k` (1 to 3) when `e` is `shown`: 100 px wide around value k, slid right when it is the shown one. */
export const zoneBox = (k: number, shown: number): Scene.Box =>
  Scene.box(xOf(k) - 50 + (k === shown ? SLIDE : 0), ZONE_Y, 100, ZONE_H)

/** Each knob's listed values: stops, the between's anchors, the zones. A vary lists its nudges (`reach`). */
export const VALUES: Readonly<Record<Knob, ReadonlyArray<number>>> = {
  a: [0, 1, 2, 3, 4],
  b: [],
  c: [0, 2, 4],
  d: [0, 1, 2, 3, 4],
  e: [1, 2, 3]
}

const rect = (
  id: string,
  role: Scene.Role,
  box: Scene.Box,
  part?: string
): Scene.Mark => ({ _tag: "Rect", id, role, ...(part === undefined ? {} : { part }), ...box })

/** The slider drawn: rails, knobs, `a`'s readout, `c`'s dot and `e`'s zones. */
export const draw = (s: Slider): Scene.Scene => {
  const marks: Array<Scene.Mark> = []
  for (const k of ["a", "b", "c", "d", "e"] as const) {
    marks.push(rect(`rail:${k}`, "axis", Scene.box(X0, ROW[k] - 1, 4 * UNIT, 2)))
    marks.push(rect(`knob:${k}`, "node", Scene.box(xOf(s[k]) - SIDE / 2, ROW[k] - SIDE / 2, SIDE, SIDE), `knob:${k}`))
  }
  marks.push({
    ...rect("readout", "label", Scene.box(xOf(s.a) - 5, READOUT_Y - 5, 10, 10)),
    paint: { fill: greyOf(s.a) }
  })
  marks.push(rect("dot", "decoration", Scene.box(xOf(s.c) - 3, dotY(s.c) - 3, 6, 6)))
  for (const k of [1, 2, 3]) marks.push(rect(`zone:${k}`, "lane", zoneBox(k, s.e)))
  return Scene.modify(Scene.empty(4 * UNIT + 2 * X0, 400), () => ({ marks }))
}

/** Whether a knob may hold a value: stops and zones their own values, a vary or a between the rail. */
export const fits = (knob: Knob, value: number): boolean =>
  knob === "b" || knob === "c"
    ? Number.between(value, { minimum: 0, maximum: 4 })
    : Array.contains(knob === "e" ? [0, 1, 2, 3] : VALUES[knob], value)

/**
 * A far home over a knob's stops, as `whenFar` gives one, in screen px: past `gapOut` from every stop the drag shows
 * its home, the start again; back inside `gapIn` of one, the nearest.
 */
export interface Far {
  readonly gapIn: number
  readonly gapOut: number
  /** The home is a vary: the knob follows the pointer along the rail (as Parcel's flap opens free), not the start. */
  readonly vary?: boolean | undefined
}

/**
 * The spec a press on a knob drags: plain data the engines read (`spec.knob`, `spec.state`, and a stops knob's `far`
 * home where it has one, and its `values` where they are not its knob's own: a stops knob's stops, a vary's nudges);
 * none for other parts. A vary `floating` is drawn on the pointer wherever it goes, as `Drag.withFloating` draws it.
 */
export class Spec extends Pipeable.Class implements Drag.Spec<Slider, Act> {
  readonly [Drag.SpecTypeId] = { _S: (s: Slider) => s, _A: (a: never): Act => a }
  readonly knob: Knob | undefined
  readonly state: Slider
  readonly far: Far | undefined
  readonly values: ReadonlyArray<number> | undefined
  readonly floating: boolean
  constructor(knob: Knob | undefined, state: Slider, far?: Far, values?: ReadonlyArray<number>, floating = false) {
    super()
    this.knob = knob
    this.state = state
    this.far = far
    this.values = values
    this.floating = floating
  }
  toJSON(): unknown {
    return { _id: "SliderSpec", knob: this.knob }
  }
  override toString(): string {
    return `SliderSpec(${this.knob ?? "none"})`
  }
  [Inspectable.NodeInspectSymbol](): unknown {
    return this.toJSON()
  }
}

/** A vary's nudge: 8 px, a twelfth and a half of a unit. */
export const NUDGE = 0.08

/**
 * What a slider spec reaches: its knob's values, a vary its two nudges inside the rail (or else the spec's own values);
 * and a far home, listed apart from the stops as `whenFar` lists its background, the start's own value again (a far
 * vary lists nothing: its numbers are no list's).
 */
export const reach = (spec: Spec): ReadonlyArray<Act> => {
  const knob = spec.knob
  if (knob === undefined) return []
  if (knob === "b") {
    const v = spec.state.b
    return Array.filterMap(
      spec.values ?? [v - NUDGE, v + NUDGE],
      (value) => Number.between(value, { minimum: 0, maximum: 4 }) ? Result.succeed({ knob, value }) : Result.failVoid
    )
  }
  const stops = Array.map(spec.values ?? VALUES[knob], (value) => ({ knob, value }))
  return spec.far === undefined || spec.far.vary === true ? stops : [...stops, { knob, value: spec.state[knob] }]
}

/** The slider as a drag's target. */
export const target: Drag.Target<Slider, Act> = {
  apply: (state, act) => (fits(act.knob, act.value) ? Option.some({ ...state, [act.knob]: act.value }) : Option.none()),
  render: (state) => Effect.succeed(draw(state)),
  specAt: (state, _scene, part) =>
    new Spec(Option.getOrUndefined(Array.findFirst(KNOBS, (k) => part === `knob:${k}`)), state),
  keyOf: (act) => `${act.knob}=${act.value}`
}

/** The slider with its vary `b` floating (`Spec.floating`): its knob drawn on the pointer, past the rail's ends too. */
export const floatingTarget: Drag.Target<Slider, Act> = {
  ...target,
  specAt: (state, scene, part, at) =>
    part === "knob:b" ? new Spec("b", state, undefined, undefined, true) : target.specAt(state, scene, part, at)
}

/** `a`'s far home: past 36 screen px from every stop, back inside 16 of one. */
export const FAR: Far = { gapIn: 16, gapOut: 36 }

/**
 * The slider with `a`'s stops under a far home (`FAR`), as G3's kanban drags a card: the start's `""` stands for the
 * start's own stop and the home alike. Its stops are 100 scene px apart, so at zoom 1 and 2 the way from one to the next
 * passes through the home, and at zoom 0.5 (50 screen px, never 36 from both) it does not.
 */
export const farTarget: Drag.Target<Slider, Act> = {
  ...target,
  specAt: (state, scene, part, at) =>
    part === "knob:a" ? new Spec("a", state, FAR) : target.specAt(state, scene, part, at)
}

/** The mark that draws each part: a knob's own square. */
export const mainMarks = (scene: Scene.Scene): ReadonlyMap<string, Scene.Mark> => {
  const out = new Map<string, Scene.Mark>()
  for (const mark of scene.marks) if (mark.part !== undefined && !out.has(mark.part)) out.set(mark.part, mark)
  return out
}

/** Two cases: every knob near the left, and every knob mid-rail. */
export const cases: ReadonlyArray<{ readonly state: Slider; readonly scene: Scene.Scene }> = Array.map(
  [{ a: 0, b: 0.5, c: 0, d: 0, e: 0 }, { a: 2, b: 2.3, c: 2, d: 2, e: 0 }],
  (state) => ({ state, scene: draw(state) })
)
