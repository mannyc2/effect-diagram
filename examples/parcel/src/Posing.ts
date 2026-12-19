/**
 * Posing Parcel by drag (DESIGN-3 §10): its type's own drags, and what a drop saves. A side of the box squashes or
 * shears it and a corner spins it, each a `vary` of its numbers held to the kit's ranges; a flap falls into the
 * nearest of its poses, sticky by 8 px, and further from them opens as far as the pointer takes it; a mitten falls
 * into the nearest of the hands' poses while the mittens are worn (`closest`); and the face goes between the
 * attitudes' faces (`between`), which Parcel's join blends. Each state is guessed where Parcel drawn in it puts the
 * part pressed, so the first frame and the solve under the pointer need no render. The state a drag drops on is a
 * state like any other: where a drop leaves a layer's numbers where none of its poses puts them, they are saved as a
 * pose, a named partial state on that layer kept in the state's poses as data, and the layer holds it, so the state
 * is the one a script's `Posed` of the name makes. A drop on a pose of the table, or on one made before, saves nothing.
 *
 * Each drag is written as a plan (`Plan`: the states, their guesses, what a drop saves), which `specOf` builds on
 * `Drag`: `drags` for the board.
 *
 * @since 0.1.0
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Equal from "effect/Equal"
import * as MutableHashMap from "effect/MutableHashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as Body from "./Body.ts"
import * as Drawing from "./Drawing.ts"
import * as Box from "./internal/box.ts"
import { modelOf } from "./internal/model.ts"
import * as Parcel from "./Parcel.ts"
import * as Poses from "./Poses.ts"
import { acted, drawn, pose, type State } from "./State.ts"

/** Parcel's moving type, which a drop is checked against and its patch written for: handed in, as it names these. */
export type Type<E> = Part.Cataloged<State, E>

// ------------------------------------------------------------------------------------------------ what a drop saves

/** How near two numbers are that a drop counts as one: a join's mix of two equal numbers is not always exact. */
const HAIR = 1e-9

/** Hundredths, as a drop keeps a number and a label shows it. */
const hundredths = (n: number): number => Number.round(n, 2)

/**
 * The numbers a drop moved, kept to hundredths as a value drag drops them, so a pose made by hand is short data; those
 * it left within a hair of where they were put back there.
 */
const kept = (numbers: Body.Numbers, was: Body.Numbers): Body.Numbers => {
  const before = Poses.flatten(was)
  return Poses.setting(
    numbers,
    Record.map(Poses.flatten(numbers), (n, key) => {
      const then = before[key]
      return then !== undefined && Math.abs(n - then) <= HAIR ? then : hundredths(n)
    })
  )
}

/** Whether a layer's numbers are another's, to a hair. */
const alike = (a: Poses.Flat, b: Poses.Flat): boolean =>
  Array.every(Record.toEntries(a), ([key, n]) => Math.abs((b[key] ?? Infinity) - n) <= HAIR)

/**
 * The layers a drop posed by hand: their numbers moved, to where the poses the layers hold do not put them (a vary's
 * newest, a blend of poses), so no name holds them yet. A pose puts a layer where it moves the numbers from the poses
 * held before (`Poses.moved`), so what the state had over its poses is no pose made by hand.
 */
const movedBy = (before: State, after: State): ReadonlyArray<Poses.Layer> => {
  const made = Poses.moved(before.numbers, before.held, after.held, after.poses)
  return Array.filter(Poses.LAYERS, (layer) => {
    const now = Poses.onLayerOf(after.numbers, layer)
    return !Equal.equals(Poses.onLayerOf(before.numbers, layer), now) && !alike(Poses.onLayerOf(made, layer), now)
  })
}

/** The first of a layer's names, `body-1`, `body-2` and on, that names no pose yet. */
const fresh = (poses: Poses.Saved, layer: Poses.Layer): string => {
  const unused = (name: string) => !Record.has(poses, name) && !Poses.isKit(name)
  const names = Array.map(Array.range(1, Record.size(poses) + 1), (k) => `${layer}-${k}`)
  return Option.getOrElse(Array.findFirst(names, unused), () => `${layer}-${Record.size(poses) + 1}`)
}

/** Each moved layer's name: the one asked for (after its layer where there are more), else a fresh one. */
const namesFor = (
  poses: Poses.Saved,
  layers: ReadonlyArray<Poses.Layer>,
  name: string | undefined
): ReadonlyArray<readonly [Poses.Layer, string]> =>
  Array.map(layers, (layer) => {
    const asked = name === undefined || layers.length === 1 ? name : `${name}-${layer}`
    return [layer, asked === undefined || Poses.isKit(asked) ? fresh(poses, layer) : asked] as const
  })

/**
 * A state with layers' numbers saved as poses, by name, and held: each pose its layer's numbers that differ from the
 * rest. The saved layers' numbers are their poses', and the rest move as holding them moves them (`Poses.moved`: a
 * pose of the kit's four ends the attitude), as a `Posed` of each name makes them from a state whose numbers are its
 * poses'.
 */
export const saving = (state: State, names: ReadonlyArray<readonly [Poses.Layer, string]>): State => {
  const made = Array.map(
    names,
    ([layer, name]) => [name, { layer, numbers: Poses.madeOn(state.numbers, layer) }] as const
  )
  const poses: Poses.Saved = { ...state.poses, ...Record.fromEntries(made) }
  const held = Array.reduce(
    names,
    state.held,
    (out, [, name]) => Option.getOrElse(Poses.heldBy(out, name, poses), () => out)
  )
  const exact = Array.flatMap(names, ([layer]) => Record.keys(Poses.onLayerOf(state.numbers, layer)))
  const numbers = Poses.moved(state.numbers, state.held, held, poses, (key) => Array.contains(exact, key))
  return { ...state, poses, held, numbers }
}

/**
 * What a drop of one of Parcel's drags poses: the model in the pose dropped, its numbers (`kept`) and the poses its
 * layers hold, and the rest as it was. A drag poses Parcel and moves nothing else, so where a blend mixed what every
 * state shares (its build, its place, the poses made before), a hair off, that is put back too.
 */
const posedBy = (model: State, landed: State): State =>
  pose.replace({ numbers: kept(landed.numbers, model.numbers), held: landed.held }, model)

/** A drop's label, and what it saved. */
const savedAs = (label: string, names: ReadonlyArray<readonly [Poses.Layer, string]>): string => {
  if (names.length === 0) return label
  const saved = Array.join(Array.map(names, ([, name]) => name), " and ")
  return label === "" ? `Saved as ${saved}` : `${label}, saved as ${saved}`
}

/**
 * `Drag.onDrop`'s map for Parcel's drags: the state a drop lands on (`posedBy`), with each layer it posed by hand
 * saved as a pose and held, named `name` (each layer's after it, where it posed more than one) or after its layer,
 * `body-1` and on. A drop the type refuses is left as it is, and one on a pose already named saves nothing.
 */
export const save =
  <E>(type: Type<E>, options?: { readonly name?: string | undefined }) =>
  (choice: Diagram.Choice, model: State): Diagram.Choice =>
    Result.match(Patch.apply(type)(model, choice.patch), {
      onFailure: () => choice,
      onSuccess: (landed) => {
        const dropped = posedBy(model, landed)
        const names = namesFor(model.poses, movedBy(model, dropped), options?.name)
        const to = names.length === 0 ? dropped : saving(dropped, names)
        return Equal.equals(to, landed)
          ? choice
          : { ...choice, label: savedAs(choice.label, names), patch: Patch.diff(type)(model, to) }
      }
    })

// ------------------------------------------------------------------------------------------------------ the drags

/** Where a part was pressed, which each of its drag's states is guessed by: the press, and the part's key. */
export interface Pressed extends Drag.Press {
  /** The part's key: `box/front`. */
  readonly key: string
}

/** Whether a press fell across a part's box, rather than on a line's end. */
const isBody = /*#__PURE__*/ Data.taggedEnum<Drag.Grab>().$is("Body")

/**
 * Where a pressed part's grabbed point sits with Parcel drawn in a state, as the drag reads it off a render: as far
 * across and down the part's main mark's box, drawn where it is placed (Parcel's parts are shapes, so a grab is across
 * a box, never at a line's end). None where the state draws no such part: a face turned away.
 */
export const grabbedIn = (state: State, pressed: Pressed): Option.Option<Scene.Point> => {
  const scene = Parcel.draw(drawn(state))
  return Option.map(Option.fromNullishOr(Drag.mainMarks(scene).get(pressed.key)), (main) => {
    const box = Scene.boundsOf(scene, [main.id])
    const [u, v] = isBody(pressed.grab) ? [pressed.grab.u, pressed.grab.v] : [0.5, 0.5]
    return { x: box.x + u * box.width, y: box.y + v * box.height }
  })
}

/** One number a drag solves for, by dotted key: its keyboard nudge, and a floor and ceiling within the kit's range. */
export interface Axis {
  readonly key: string
  readonly step: number
  readonly min?: number | undefined
  readonly max?: number | undefined
}

/** A number's place in the state, as a patch points at it: `body.squash` is `/numbers/body/squash`. */
const pointerOf = (key: string): string => `/numbers/${String.replaceAll(".", "/")(key)}`

/**
 * A drag of some of the numbers, as a drag engine builds its `vary` from it: the numbers it starts at, the choice each
 * value of them makes, the constraints that hold them to their ranges (each met at most 0), the guess of where each
 * value draws the part pressed, and each number's keyboard nudge.
 */
export interface Varied {
  readonly params: ReadonlyArray<number>
  readonly choiceAt: (params: ReadonlyArray<number>) => Diagram.Choice
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number>
  readonly guess: (params: ReadonlyArray<number>) => Scene.Point
  readonly step: ReadonlyArray<number>
}

/** A number's floor and ceiling as constraints, those it has: none for an end at infinity. */
const within = (axis: { readonly min: number; readonly max: number; readonly from: number }, k: number) => {
  const n = (params: ReadonlyArray<number>) => params[k] ?? axis.from
  return [
    ...(globalThis.Number.isFinite(axis.min) ? [(params: ReadonlyArray<number>) => axis.min - n(params)] : []),
    ...(globalThis.Number.isFinite(axis.max) ? [(params: ReadonlyArray<number>) => n(params) - axis.max] : [])
  ]
}

/**
 * A drag of some of the numbers, by dotted key, each held to the kit's range (`Body.RANGES`) or within it: a vary
 * whose constraints are the ranges, and whose guess is the state drawn (`grabbedIn`), so the numbers solved under the
 * pointer put the part there before a render lands. Its states are exact; `save` keeps a drop's to hundredths.
 */
export const varied = (
  model: State,
  pressed: Pressed,
  axes: ReadonlyArray<Axis>,
  label: (shown: ReadonlyArray<number>) => string
): Varied => {
  const at = Poses.flatten(model.numbers)
  const held = Array.map(axes, ({ key, max, min, step }) => ({
    key,
    step,
    from: at[key] ?? 0,
    min: min ?? Body.RANGES[key]?.minimum ?? -Infinity,
    max: max ?? Body.RANGES[key]?.maximum ?? Infinity
  }))
  const values = (params: ReadonlyArray<number>): ReadonlyArray<number> =>
    Array.map(held, (axis, k) => {
      const n = params[k] ?? axis.from
      return Number.clamp(globalThis.Number.isFinite(n) ? n : axis.from, { minimum: axis.min, maximum: axis.max })
    })
  const stateAt = (now: ReadonlyArray<number>): State => ({
    ...model,
    numbers: Poses.setting(model.numbers, Record.fromEntries(Array.zip(Array.map(held, (axis) => axis.key), now)))
  })
  // The solve asks again for numbers it asked for before (its anchor, each frame): each is drawn once.
  const guessed = MutableHashMap.empty<string, Scene.Point>()
  const guess = (now: ReadonlyArray<number>): Scene.Point => {
    const key = Array.join(Array.map(now, (n) => `${n}`), ",")
    return Option.getOrElse(MutableHashMap.get(guessed, key), () => {
      const point = Option.getOrElse(grabbedIn(stateAt(now), pressed), () => pressed.at)
      MutableHashMap.set(guessed, key, point)
      return point
    })
  }
  return {
    params: Array.map(held, (axis) => axis.from),
    choiceAt: (params) => {
      const now = values(params)
      const near = Array.map(now, hundredths)
      return {
        key: `value:${Array.join(Array.map(near, (n) => `${n}`), ",")}`,
        gesture: "value",
        label: label(near),
        patch: Array.map(held, (axis, k) => ({ op: "replace", path: pointerOf(axis.key), value: now[k] ?? axis.from })),
        layout: []
      }
    },
    constraints: Array.flatMap(held, within),
    guess: (params) => guess(values(params)),
    step: Array.map(held, (axis) => axis.step)
  }
}

/** A state to drop on, as a drag engine builds its `fixed` from it: the choice, and where it draws the part pressed. */
export interface Onto {
  readonly choice: Diagram.Choice
  readonly guess: Scene.Point | undefined
}

/** A state's numbers under some keys. */
const under = (state: State, keys: (key: string) => boolean): Poses.Flat =>
  Record.filter(Poses.flatten(state.numbers), (_, key) => keys(key))

/** The name of a drag's state that is the model as it is: a drop where the pointer pressed lands there. */
const AS_IT_IS = "as it is"

/**
 * Named states to drop on, the model as it is first, then the first of those that put the numbers under `keys` in one
 * place, each guessed where it draws the part pressed.
 */
const ontoEach = <E>(
  type: Type<E>,
  model: State,
  pressed: Pressed,
  states: ReadonlyArray<readonly [string, State]>,
  keys: (key: string) => boolean
): ReadonlyArray<Onto> =>
  Array.map(
    Array.dedupeWith([[AS_IT_IS, model] as const, ...states], ([, a], [, b]) =>
      Equal.equals(under(a, keys), under(b, keys))),
    ([name, to]) => ({
      choice: { key: `pose:${name}`, gesture: "custom", label: name, patch: Patch.diff(type)(model, to), layout: [] },
      guess: Option.getOrUndefined(grabbedIn(to, pressed))
    })
  )

/** The model holding other poses, its numbers moved as far as those poses move them (`Poses.moved`). */
const reposed = (model: State, held: Poses.Held): State => ({
  ...model,
  held,
  numbers: Poses.moved(model.numbers, model.held, held, model.poses)
})

/** The states a layer's poses make, the table's or ones made by hand, each held on that layer. */
const posing = (model: State, layer: Poses.Layer): ReadonlyArray<readonly [string, State]> =>
  Array.map(Poses.posesOn(layer, model.poses), (name) => [name, reposed(model, Poses.holding(model.held, layer, name))])

/** Hundredths, for a label. */
const shown = (n: number | undefined): string => `${hundredths(n ?? 0)}`

/**
 * How near its nearest pose a flap following the pointer is caught again, in px. It is let go 8 px farther out, a band
 * as wide as the poses' stickiness, so a pointer on either line does not flip it between a pose and the pointer.
 */
export const FREE = 12

/**
 * One of Parcel's own drags, as `specOf` builds it on `Drag`: a vary of some numbers, its drop saved; the nearest of
 * some states, sticky by 8 px, and past `FREE` + 8 px from all of them, till back within `FREE`, a vary of `far`'s
 * numbers, its drop saved, where given; or between some states, by Parcel's join, its drop saved.
 */
export type Plan =
  | { readonly _tag: "Vary"; readonly varied: Varied }
  | { readonly _tag: "Closest"; readonly onto: ReadonlyArray<Onto>; readonly far: Varied | undefined }
  | { readonly _tag: "Between"; readonly onto: ReadonlyArray<Onto> }

/** A side of the box, dragged: it squashes or stretches, and its top slides over its base. */
export const side = (model: State, pressed: Pressed): Plan => ({
  _tag: "Vary",
  varied: varied(
    model,
    pressed,
    [{ key: "body.squash", step: 0.02 }, { key: "body.rack", step: 0.02 }],
    ([squash, rack]) => `The box squashed to ${shown(squash)}, its top slid ${shown(rack)} across`
  )
})

/** The box's faces, by the sides `Box` names them. */
const FACES: ReadonlyArray<Box.Side> = ["front", "right", "left", "top", "bottom"]

/** A face of the box, by a part's id. */
const faceOf = (id: string): Option.Option<Box.Side> => Array.findFirst(FACES, (face) => face === id)

/** How much of the face pressed a spin leaves showing, at least: one turned edge on leaves the drawing, and the grip. */
const SHOWS = 0.5

/** How much of a face shows with the box turned to `turn`, in degrees. */
const showsAt = (model: State, face: Box.Side, turn: number): number =>
  Box.showing(modelOf(model.build, acted(Poses.setting(model.numbers, { "body.turn": turn }), model.act)), face)

/** The farthest turn from `from` toward `to` that `shows`, by halving the way between (`from` shows). */
const farthest = (shows: (turn: number) => boolean, from: number, to: number): number =>
  shows(to) ? to : Array.reduce(Array.range(1, 40), [from, to] as const, ([a, b]) => {
    const middle = (a + b) / 2
    return shows(middle) ? [middle, b] as const : [a, middle] as const
  })[0]

/**
 * A corner of a face of the box, dragged: the box spins round, within the kit's range and as far as the face shows
 * (half of it, or as much as shows already), so what the pointer holds stays drawn.
 */
export const corner = (model: State, pressed: Pressed, face: Box.Side): Plan => {
  const turn = model.numbers.body.turn
  const range = Body.RANGES["body.turn"] ?? { minimum: turn, maximum: turn }
  const floor = Math.min(SHOWS, showsAt(model, face, turn))
  const shows = (to: number) => showsAt(model, face, to) >= floor
  return {
    _tag: "Vary",
    varied: varied(
      model,
      pressed,
      [{
        key: "body.turn",
        step: 2,
        min: farthest(shows, turn, range.minimum),
        max: farthest(shows, turn, range.maximum)
      }],
      ([to]) => `The box turned ${shown(to)}°`
    )
  }
}

/** How near a corner of the box a press is that spins it: a fifth of the width of its front's top edge. */
const CORNER = 0.2

/** Each face's corners, by the drawing's names: the front's, a side's, the top's and the bottom's. */
const CORNERS: Readonly<Record<Box.Side, ReadonlyArray<string>>> = {
  front: ["top.frontLeft", "top.frontRight", "bottom.frontRight", "bottom.frontLeft"],
  right: ["top.frontRight", "top.backRight", "bottom.backRight", "bottom.frontRight"],
  left: ["top.frontLeft", "top.backLeft", "bottom.backLeft", "bottom.frontLeft"],
  top: ["top.backLeft", "top.backRight", "top.frontRight", "top.frontLeft"],
  bottom: ["bottom.backLeft", "bottom.backRight", "bottom.frontRight", "bottom.frontLeft"]
}

/**
 * Whether a point on a face of the box is at one of that face's corners, as the state draws them: the face pressed
 * shows, so its corners are ones the eye sees.
 */
export const atCorner = (model: State, face: Box.Side, at: Scene.Point): boolean => {
  const points = Drawing.points(model.build, acted(model.numbers, model.act), model.place)
  const left = points["corners.top.frontLeft"]
  const right = points["corners.top.frontRight"]
  const near = left === undefined || right === undefined ? 0 : CORNER * Math.hypot(right.x - left.x, right.y - left.y)
  return Array.some(CORNERS[face], (name) => {
    const p = points[`corners.${name}`]
    return p !== undefined && Math.hypot(p.x - at.x, p.y - at.y) <= near
  })
}

/**
 * A top flap, dragged: it falls into the nearest of its poses, sticky by 8 px, and past `FREE` + 8 px from them all,
 * till back within `FREE`, the lid opens as far as the pointer takes it, a drop there saved.
 */
export const flap = <E>(type: Type<E>, model: State, pressed: Pressed, which: "left" | "right"): Plan => {
  const key = `flaps.${which}.open`
  return {
    _tag: "Closest",
    onto: ontoEach(type, model, pressed, posing(model, `${which}Flap`), (k) => k === key),
    far: varied(model, pressed, [{ key, step: 4 }], ([open]) => `The ${which} flap opened ${shown(open)}°`)
  }
}

/** A mitten, dragged while the mittens are worn: it falls into the nearest of the hands' poses that moves it. */
export const mitten = <E>(
  type: Type<E>,
  model: State,
  pressed: Pressed,
  which: "left" | "right"
): Option.Option<Plan> =>
  model.mittens
    ? Option.some({
      _tag: "Closest",
      onto: ontoEach(type, model, pressed, posing(model, "hands"), String.startsWith(`hands.${which}.`)),
      far: undefined
    })
    : Option.none()

/**
 * The attitudes' faces, as the states each makes: its eyes' pose and its mouth's held, by their layers (a mouth named
 * as an attitude is, `hmm`, is still the mouth), the other layers as they were.
 */
const facing = (model: State): ReadonlyArray<readonly [string, State]> =>
  Array.map(
    Poses.faces(),
    ([eyes, mouth]) =>
      [
        `${eyes} ${mouth}`,
        reposed(model, Poses.holding(Poses.holding(model.held, "eyes", eyes), "mouth", mouth))
      ] as const
  )

/**
 * The face, dragged by a part of it (`keys`, the numbers that shape that part): between the attitudes' faces that
 * shape it apart, each as near as it puts the part, blended by Parcel's join.
 */
export const face = <E>(type: Type<E>, model: State, pressed: Pressed, keys: (key: string) => boolean): Plan => ({
  _tag: "Between",
  onto: ontoEach(type, model, pressed, facing(model), keys)
})

/** The numbers that shape a part of the face: an eye's opening, a brow's raise and tilt, the mouth's every number. */
const shaping = (part: Part.Ref): Option.Option<(key: string) => boolean> => {
  switch (part.collection) {
    case "eyes":
      return Option.some((key) => key === `eyes.${part.id}.open` || key === "eyes.lid")
    case "brows":
      return Option.some((key) => key === `brows.${part.id}.raise` || key === "brows.angle")
    case "face":
      return Option.some(String.startsWith("mouth."))
    default:
      return Option.none()
  }
}

/** A pair's side, by a part's id. */
const sideOf = (id: string): Option.Option<"left" | "right"> =>
  id === "left" || id === "right" ? Option.some(id) : Option.none()

/**
 * A part's drag of Parcel's own, by its collection and where it was pressed (DESIGN-3 §10): a side of the box
 * (`box/front`, …) squashes or shears it and a corner of it spins it, a flap (`flaps/left`) opens, a mitten
 * (`hands/left`) falls into a pose of the hands, and a part of the face (`eyes/left`, `brows/left`, `face/mouth`) goes
 * between faces. None for a part it has none for.
 */
export const planOf = <E>(
  type: Type<E>,
  model: State,
  part: Part.Ref,
  press: Drag.Press
): Option.Option<Plan> => {
  const pressed: Pressed = { ...press, key: Part.key(part) }
  switch (part.collection) {
    case "box":
      return Option.map(
        faceOf(part.id),
        (face) => (atCorner(model, face, press.at) ? corner(model, pressed, face) : side(model, pressed))
      )
    case "flaps":
      return Option.map(sideOf(part.id), (which) => flap(type, model, pressed, which))
    case "hands":
      return Option.flatMap(sideOf(part.id), (which) => mitten(type, model, pressed, which))
    default:
      return Option.map(shaping(part), (keys) => face(type, model, pressed, keys))
  }
}

/** A vary of `varied`'s numbers, its drop saved. */
const varying = <E>(type: Type<E>, v: Varied): Drag.Spec<State, Diagram.Choice> =>
  Drag.onDrop(
    Drag.vary<State, Diagram.Choice>({
      params: v.params,
      action: v.choiceAt,
      constraints: v.constraints,
      guess: v.guess,
      step: v.step
    }),
    save(type)
  )

/** States to drop on, each a `fixed` guessed where it draws the part pressed. */
const fixed = (states: ReadonlyArray<Onto>): ReadonlyArray<Drag.Spec<State, Diagram.Choice>> =>
  Array.map(states, ({ choice, guess }) => Drag.fixed<State, Diagram.Choice>(choice, { guess }))

/** `Plan`'s variants, matched by tag. */
const { $match: matchPlan } = /*#__PURE__*/ Data.taggedEnum<Plan>()

/** A plan as a drag, its blends mixed by `join` (Parcel's, which the generated drags carry). */
export const specOf = <E>(
  type: Type<E>,
  plan: Plan,
  join: Diagram.Join<State> | undefined
): Drag.Spec<State, Diagram.Choice> =>
  matchPlan(plan, {
    Vary: (p) => varying(type, p.varied),
    Closest: (p) => {
      const near = Drag.closest(fixed(p.onto), { stickiness: 8 })
      return p.far === undefined
        ? near
        : Drag.whenFar(near, varying(type, p.far), { gapIn: FREE, gapOut: FREE + 8 })
    },
    Between: (p) => Drag.onDrop(Drag.between(fixed(p.onto), { join }), save(type))
  })

/**
 * Parcel's own drags (DESIGN-3 §10), over the generated ones, for the type a drop is checked against: each part's
 * plan (`planOf`), its faces blended by Parcel's join. A drop that poses a layer by hand saves it (`save`). Any other
 * part drags as generated.
 */
export const drags = <E>(type: Type<E>): Diagram.Override<State> => (generated, model, part, press) =>
  Option.match(planOf(type, model, part, press), {
    onNone: () => generated.all,
    onSome: (plan) => specOf(type, plan, generated.join)
  })
