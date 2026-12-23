/**
 * What one law run reads: the engine (`Driver`), the target, one case, one draggable part pressed at a grip, the
 * states its spec reaches (each drawn by the law itself, through the target's own `render`), and the zoom. Built once
 * per case and part, the zoom and the seed added per run. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Drag from "../../../Drag.ts"
import type { Driver, Feel } from "./driver.ts"
import { atGrip, boxOf, type Grip, type Point } from "./space.ts"

/** A state the spec reaches, as the law drew it: the action, the state it makes, its render, and its anchor. */
export interface Listed<S, A> {
  readonly action: A
  readonly state: S
  readonly scene: Scene.Scene
  /**
   * Where the pointer finds the state, in the scene's space: where the grab sits on the held part in this render, and
   * the press's offset from it (`Pressed.offset`).
   */
  readonly anchor: Option.Option<Point>
  /** The held part's key in this state. */
  readonly held: string
}

/** One case's part, pressed: what every law run on it shares. */
export interface Pressed<S, A, R, E> {
  readonly driver: Driver
  readonly feel: Feel
  readonly target: Drag.Target<S, A, R, E>
  readonly state: S
  readonly scene: Scene.Scene
  readonly caseIndex: number
  readonly part: string
  /**
   * Where the press grabbed the part, by the engine's rule: a line by its nearer end, where the target has ends, but by
   * its body where it has one (`hasBody`) and the press is past both ends' zones.
   */
  readonly grab: Drag.Grab
  /** The press, in the scene's space. */
  readonly press: Point
  /**
   * The press's offset from the grabbed point, in the scene's space (none where the pressed scene draws no grab): a
   * line grabbed by an end, pressed along it, holds that end that far from the pointer, and the engine reads the
   * grabbed point there, the pointer less the offset, as `Drag.targetOf` answers (drag-semantics §7).
   */
  readonly offset: Point
  readonly spec: Drag.Spec<S, A>
  readonly listed: ReadonlyArray<Listed<S, A>>
  /**
   * Edits from elsewhere a rebase can hand the drag: what the case's other parts reach (each changing the state), or
   * this part's own when it is the only one.
   */
  readonly edits: ReadonlyArray<A>
}

/** One law run: a pressed part at a zoom, with a seeded generator and the count of what it checked. */
export interface Ctx<S, A, R, E> extends Pressed<S, A, R, E> {
  readonly zoom: number
  /** Every zoom the suite runs at, this one among them. */
  readonly zooms: ReadonlyArray<number>
  readonly seed: number
  /** The scene's diagonal in screen px: a whole fade counts as crossing it. */
  readonly diag: number
  readonly random: () => number
  readonly tally: { checked: number }
}

/** How a part is held: by whose rule, where the press grabbed it, and how far from that the pointer is. */
export type Hold<S, A, R, E> = Pick<Pressed<S, A, R, E>, "driver" | "target" | "grab" | "offset">

/**
 * Where the pointer holds the part keyed `part` in a scene, in the scene's space: where the grab sits on it, by the
 * engine's own rule (`Drag.grabPoint`), and the press's offset from that. None when the scene does not draw the part.
 */
export const heldAt = <S, A, R, E>(hold: Hold<S, A, R, E>, scene: Scene.Scene, part: string): Option.Option<Point> =>
  Option.map(
    Option.fromUndefinedOr(hold.driver.grabPoint(scene, part, hold.grab)),
    (p) => ({ x: p.x + hold.offset.x, y: p.y + hold.offset.y })
  )

/** The key the held part goes by once `shown` is, from `state`: the target's word for it (a line's moved end). */
export const heldKey = <S, A, R, E>(
  hold: Pick<Hold<S, A, R, E>, "target" | "grab">,
  part: string,
  shown: A,
  state: S
): string => hold.target.heldAfter?.(part, shown, hold.grab, state) ?? part

/** Draws a state the law's way: the target's `render`, ungated; none where it refuses. */
export const drawn = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  state: S,
  from: Scene.Scene
): Effect.Effect<Option.Option<Scene.Scene>, never, R> =>
  Effect.catchCause(Effect.asSome(target.render(state, from)), () => Effect.succeedNone)

/** The states `spec` reaches from one a scene draws, its held part keyed `part`: each applied and drawn by the law. */
export const listedFrom = <S, A, R, E>(
  hold: Hold<S, A, R, E>,
  spec: Drag.Spec<S, A>,
  from: { readonly state: S; readonly scene: Scene.Scene; readonly part: string }
): Effect.Effect<ReadonlyArray<Listed<S, A>>, never, R> =>
  Effect.gen(function*() {
    const listed: Array<Listed<S, A>> = []
    for (const action of hold.driver.reach(spec, hold.target)) {
      const next = hold.target.apply(from.state, action)
      if (Option.isNone(next)) continue
      const scene = yield* drawn(hold.target, next.value, from.scene)
      if (Option.isNone(scene)) continue
      const held = heldKey(hold, from.part, action, from.state)
      const anchor = heldAt(hold, scene.value, held)
      listed.push({ action, state: next.value, scene: scene.value, anchor, held })
    }
    return listed
  })

/**
 * A part pressed at a grip (a point of its main mark's box), when its spec reaches anything: the states listed, each
 * applied and drawn by the law. None for a part a press does not drag.
 */
export const press = <S, A, R, E>(
  base: Pick<Pressed<S, A, R, E>, "driver" | "feel" | "target" | "state" | "scene" | "caseIndex">,
  part: string,
  mark: Scene.Mark,
  grip: Grip
): Effect.Effect<Option.Option<Pressed<S, A, R, E>>, never, R> =>
  Effect.gen(function*() {
    const at = atGrip(boxOf(base.scene, mark), grip)
    const grab = base.driver.grabOf(
      base.scene,
      part,
      at,
      base.target.hasEnds?.(part, base.state) ?? false,
      base.target.hasBody?.(part, base.state) ?? false
    )
    const g = base.driver.grabPoint(base.scene, part, grab)
    const offset = g === undefined ? { x: 0, y: 0 } : { x: at.x - g.x, y: at.y - g.y }
    const spec = base.target.specAt(base.state, base.scene, part, at)
    if (base.driver.reach(spec, base.target).length === 0) return Option.none()
    const hold = { ...base, grab, offset }
    const listed = yield* listedFrom(hold, spec, { state: base.state, scene: base.scene, part })
    return Option.some({ ...hold, part, press: at, spec, listed, edits: [] })
  })

/** Where the pointer finds each listed state, in the scene's space. */
export const anchors = <S, A>(listed: ReadonlyArray<Listed<S, A>>): ReadonlyArray<Point> =>
  Array.getSomes(Array.map(listed, (l) => l.anchor))
