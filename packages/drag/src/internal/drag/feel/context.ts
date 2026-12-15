/**
 * What one law run reads: the engine (`Driver`), the target, one case, one draggable part pressed at a grip, the
 * states its spec reaches (each drawn by the law itself, through the target's own `render`), and the zoom. Built once
 * per case and part, the zoom and the seed added per run. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import type * as Drag from "../../../Drag.ts"
import type { Driver, Feel } from "./driver.ts"
import { atGrip, boxOf, type Grip, gripIn, heldKey, type Point } from "./space.ts"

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

/** `p` moved by `offset`: a grabbed point, where the pointer holds it. */
export const heldFrom = (p: Point, offset: Point): Point => ({ x: p.x + offset.x, y: p.y + offset.y })

/** Draws a state the law's way: the target's `render`, ungated; none where it refuses. */
export const drawn = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  state: S,
  from: Scene.Scene
): Effect.Effect<Option.Option<Scene.Scene>, never, R> =>
  Effect.map(
    Effect.exit(target.render(state, from)),
    (exit) => Exit.isSuccess(exit) ? Option.some(exit.value) : Option.none()
  )

/**
 * A part pressed at a grip (a point of its main mark's box), when its spec reaches anything: the states listed, each
 * applied and drawn by the law. None for a part a press does not drag.
 */
export const press = <S, A, R, E>(
  base: {
    readonly driver: Driver
    readonly feel: Feel
    readonly target: Drag.Target<S, A, R, E>
    readonly state: S
    readonly scene: Scene.Scene
    readonly caseIndex: number
  },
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
    const offset = Option.match(gripIn(base.driver, base.scene, part, grab), {
      onNone: () => ({ x: 0, y: 0 }),
      onSome: (g) => ({ x: at.x - g.x, y: at.y - g.y })
    })
    const spec = base.target.specAt(base.state, base.scene, part, at)
    const actions = base.driver.reach(spec, base.target)
    if (actions.length === 0) return Option.none()
    const listed: Array<Listed<S, A>> = []
    for (const action of actions) {
      const next = base.target.apply(base.state, action)
      if (Option.isNone(next)) continue
      const scene = yield* drawn(base.target, next.value, base.scene)
      if (Option.isNone(scene)) continue
      const held = heldKey(base.target, part, grab, Option.some(action), base.state)
      listed.push({
        action,
        state: next.value,
        scene: scene.value,
        anchor: Option.map(gripIn(base.driver, scene.value, held, grab), (g) => heldFrom(g, offset)),
        held
      })
    }
    return Option.some({ ...base, part, grab, press: at, offset, spec, listed, edits: [] })
  })

/** Where the pointer finds each listed state, in the scene's space. */
export const anchors = <S, A>(listed: ReadonlyArray<Listed<S, A>>): ReadonlyArray<Point> => {
  const out: Array<Point> = []
  for (const l of listed) if (Option.isSome(l.anchor)) out.push(l.anchor.value)
  return out
}
