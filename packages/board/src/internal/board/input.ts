/**
 * The live board's input, one at a time: a press holds a part, a move past the slop starts its drag, a release drops
 * it; with nothing held, the keys walk the parts that move, and Space or Enter picks one up.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as A11y from "../../A11y.ts"
import type { Input, State } from "./boardTypes.ts"
import { handleCamera, isZoomKey } from "./camera.ts"
import { land } from "./land.ts"
import { emit, type Held, IDLE, type Live, set, tell } from "./live.ts"
import { follow, home, landing, moverOf } from "./move.ts"
import { play } from "./play.ts"
import { startSession } from "./seam.ts"

/** How far a press moves before it drags, in px. */
const SLOP = 3
/** A press target's least size in CSS px (WCAG 2.5.8): a press beside a small mark or a line goes to it. */
const PLATE = 24
const DIRS: Partial<Record<string, Scene.Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

/** An arrow key's way, as a screen reader hears a keyboard move. */
const WAYS: Partial<Record<string, string>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right"
}

/** The parts in walking order: non-edge parts (nodes, groups, etc.) before edges, by mark `role` (#16). */
const partsOf = (scene: Scene.Scene): Array<string> => {
  const all = Array.filter([...Drag.mainMarks(scene)], ([, m]) => m.role !== "decoration")
  return [
    ...Array.map(Array.filter(all, ([, m]) => m.role !== "edge"), ([p]) => p),
    ...Array.map(Array.filter(all, ([, m]) => m.role === "edge"), ([p]) => p)
  ]
}

/** The middle of a part's main mark: where the keys pick the part up, and a press tests whether it moves. */
export const middle = (scene: Scene.Scene, part: string): Scene.Point | undefined => {
  const m = Drag.mainMarks(scene).get(part)
  if (m === undefined) return undefined
  const b = Scene.bounds([m])
  return { x: b.x + 0.5 * b.width, y: b.y + 0.5 * b.height }
}

/** Whether the pointer has left the press point by more than the slop. */
export const past = (at: Scene.Point, from: Scene.Point): boolean =>
  Math.sqrt((at.x - from.x) ** 2 + (at.y - from.y) ** 2) > SLOP

/** The part's drag for a press at `at` and how many states it reaches; undefined when it reaches no state. */
export const pressed = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  part: string,
  at: Scene.Point
): { readonly spec: Drag.Spec<M>; readonly reached: number } | undefined => {
  const ref = Part.fromKey(part)
  if (ref._tag === "None") return undefined
  const spec = Drag.specAt(Diagram.dragTarget(live.diagram))(s.model, s.scene, ref.value, at, {
    drag: live.options.drag
  })
  const reached = Drag.reach(spec).length
  return reached > 0 ? { spec, reached } : undefined
}

/** Whether a part moves, pressed at its centre; kept for the scene, so a walk tests each part once while it is drawn. */
export const movable = <M, E>(live: Live<M, E>, s: State<M>, part: string): boolean => {
  const known = live.moves?.scene === s.scene ? live.moves.known : new Map<string, boolean>()
  live.moves = { scene: s.scene, known }
  const was = known.get(part)
  if (was !== undefined) return was
  const moves = pressed(live, s, part, middle(s.scene, part) ?? { x: 0, y: 0 }) !== undefined
  known.set(part, moves)
  return moves
}

/** A drag's target whose renders count among the board's draws (what presses cost, `TestBoard`). */
const counted = <M, E>(live: Live<M, E>, target: Drag.Target<M>): Drag.Target<M> => ({
  ...target,
  render: (model, from) => Effect.map(target.render(model, from), (scene) => (live.cost.draws++, scene))
})

/**
 * A drag frame: a change of state plays from the scene on screen, the part held at the pointer throughout; a
 * character's plays as its move (`move.ts`).
 */
const show = <M, E>(live: Live<M, E>, h: Held<M>, frame: Drag.Frame, initial = false) =>
  Effect.gen(function*() {
    if (h.phase._tag !== "Dragging") return
    const prev = h.phase.frame
    const branched = !initial && frame.choice?.key !== prev.choice?.key
    h.phase.frame = frame
    yield* set(live, { interaction: { _tag: "Dragging", part: h.part, frame } })
    const motion = Drag.transitions(h.phase.session.spec).branch
    const latest = () => (h.phase._tag === "Dragging" ? h.phase.frame.scene : frame.scene)
    const plain = play(live, latest, { duration: 120, ...motion }, h.part)
    // While a change plays, its next frame shows the part at the pointer.
    if (h.phase.mover !== undefined) {
      yield* follow(live, h.phase.mover, prev, frame, initial, latest, plain)
    } else if (branched) {
      yield* plain
    } else if (live.play === undefined) {
      yield* emit(live, frame.scene)
    }
  })

/** Starts the held part's drag session in a forked child scope of `live.scope` and subscribes to async drag frames. */
const begin = <M, E>(live: Live<M, E>, h: Held<M>, s: State<M>) =>
  Effect.gen(function*() {
    const part = Part.fromKey(h.part)
    if (part._tag === "None") return
    const scope = yield* Scope.fork(live.scope)
    let attached = false
    yield* Effect.gen(function*() {
      const target = counted(live, Diagram.dragTarget(live.diagram, { look: s.look, width: s.width }))
      // The press's spec, built to test it, when the scene is still the one pressed.
      const options = { drag: live.options.drag, spec: h.start === s.scene ? h.spec : undefined }
      const session = yield* startSession(target, s.model, s.scene, part.value, h.from, options).pipe(
        Scope.provide(scope),
        Effect.provideContext(live.services)
      )
      const first = yield* SubscriptionRef.get(session.frame)
      h.phase = { _tag: "Dragging", session, scope, mover: moverOf(live, target, s.model, s.scene), frame: first }
      attached = true
      yield* show(live, h, first, true)
      yield* Stream.drop(session.frames, 1).pipe(
        Stream.runForEach((frame) =>
          live.held === h && h.phase._tag === "Dragging" && h.phase.session === session && frame !== h.phase.frame
            ? show(live, h, frame)
            : Effect.void
        ),
        Effect.forkIn(scope)
      )
    }).pipe(Effect.onExit((exit) => (attached ? Effect.void : Scope.close(scope, exit))))
  })

/** Ends the drag: a drop lands through `accept` (rebased from `baseVersion`); cancel/refusal returns to live scene. */
const end = <M, E>(live: Live<M, E>, h: Held<M>, how: "drop" | "cancel") =>
  Effect.gen(function*() {
    live.held = undefined
    const phase = h.phase
    if (phase._tag !== "Dragging") return
    const { scope, session, mover, frame } = phase
    const choice = yield* (how === "drop" ? session.drop : Effect.as(session.cancel, undefined)).pipe(
      Effect.ensuring(Scope.close(scope, Exit.void))
    )
    yield* set(live, { interaction: IDLE })
    const motion = Drag.transitions(session.spec).drop
    const plays = mover === undefined ? motion : landing(live, mover, frame, motion)
    const landed = choice === undefined
      ? undefined
      : yield* Effect.exit(land(live, "model", choice.patch, "user", "do", plays, h.baseVersion))
    if (landed === undefined || !Exit.isSuccess(landed)) {
      yield* mover === undefined
        ? play(live, () => SubscriptionRef.getUnsafe(live.ref).scene, motion)
        : home(live, mover, frame, motion)
    }
  })

/** With nothing held, walks the movable parts in order from the selection or from an end (`Shift+Tab` walks back). */
const walkParts = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  keyName: Extract<Input, { readonly _tag: "Key" }>["key"],
  shift: boolean
) => {
  const parts = partsOf(s.scene)
  const selected = s.selection[0]
  const from = selected === undefined ? -1 : parts.indexOf(selected)
  const back = keyName === "ArrowUp" || keyName === "ArrowLeft" || keyName === "End" || (keyName === "Tab" && shift)
  const step = back ? -1 : 1
  const on = selected !== undefined && from >= 0 && keyName !== "Home" && keyName !== "End" &&
    movable(live, s, selected)
  let i = on ? from + step : back ? parts.length - 1 : 0
  for (let p = parts[i]; p !== undefined && !movable(live, s, p); p = parts[i]) i += step
  const next = parts[i]
  return next !== undefined && next !== selected
    ? Effect.andThen(set(live, { selection: [next] }), A11y.announce(next, { key: "focus" }))
    : Effect.void
}

const key = <M, E>(live: Live<M, E>, input: Extract<Input, { readonly _tag: "Key" }>, s: State<M>) =>
  Effect.gen(function*() {
    const h = live.held
    if (input.key === "Escape") {
      if (h === undefined) return yield* set(live, { selection: [] })
      yield* end(live, h, "cancel")
      return yield* A11y.announce(`${h.part} put back`, { key: "drag" })
    }
    if (input.key === "Space" || input.key === "Enter") {
      if (h !== undefined) {
        yield* end(live, h, "drop")
        return yield* A11y.announce(`${h.part} dropped`, { key: "drag" })
      }
      const part = s.selection[0]
      const at = part === undefined ? undefined : middle(s.scene, part)
      const found = part === undefined || at === undefined ? undefined : pressed(live, s, part, at)
      if (part === undefined || at === undefined || found === undefined) return
      const held: Held<M> = {
        part,
        source: { _tag: "Keyboard" },
        from: at,
        start: s.scene,
        baseVersion: s.version,
        spec: found.spec,
        was: false,
        phase: { _tag: "Pressed" }
      }
      live.held = held
      yield* begin(live, held, s)
      return yield* A11y.announce(`${part} picked up`, { key: "drag" })
    }
    if (h !== undefined) {
      const dir = DIRS[input.key]
      if (h.phase._tag === "Dragging" && dir !== undefined) {
        const to = h.phase.session.towards(h.phase.frame.pointer, dir, input.shift === true)
        if (to !== undefined) {
          yield* show(live, h, yield* h.phase.session.move(to))
          yield* A11y.announce(`${h.part} moved ${WAYS[input.key] ?? ""}`, { key: "drag" })
        }
      }
      // Ignore Home, End, and Tab while a part is held.
      return
    }
    yield* walkParts(live, s, input.key, input.shift === true)
  })

const hover = <M, E>(live: Live<M, E>, s: State<M>, at?: Scene.Point) => {
  const part = at === undefined ? undefined : Option.getOrUndefined(Scene.hit(s.scene, at))?.part
  const current = s.interaction._tag === "Hover" ? s.interaction.part : undefined
  return part === current
    ? Effect.void
    : Effect.andThen(
      set(live, { interaction: part === undefined ? IDLE : { _tag: "Hover", part } }),
      tell(live, { _tag: "Hovered", part: Option.fromNullishOr(part) })
    )
}

const pointerDown = <M, E>(live: Live<M, E>, s: State<M>, at: Scene.Point, pointer: number) => {
  const part = pressedAt(s.scene, at)
  const found = part === undefined ? undefined : pressed(live, s, part, at)
  const was = part !== undefined && s.selection.length === 1 && s.selection[0] === part
  if (part === undefined || found === undefined) {
    // A part that does not move is pinned by a press where the page allows it, and let go by the next.
    return set(live, { selection: live.options.pin === true && part !== undefined && !was ? [part] : [] })
  }
  live.cost.reached = found.reached
  live.held = {
    part,
    source: { _tag: "Pointer", id: pointer },
    from: at,
    start: s.scene,
    baseVersion: s.version,
    spec: found.spec,
    was,
    phase: { _tag: "Pressed" }
  }
  return set(live, { selection: [part] })
}

const ownsPointer = <M>(h: Held<M> | undefined, pointer: number): h is Held<M> =>
  h !== undefined && h.source._tag === "Pointer" && h.source.id === pointer

/** A pointer's move: a hover with nothing held, past the slop a drag of the part it holds. */
const pointerMove = <M, E>(live: Live<M, E>, s: State<M>, at: Scene.Point, pointer: number) =>
  Effect.gen(function*() {
    const h = live.held
    if (h === undefined) return yield* hover(live, s, at)
    if (!ownsPointer(h, pointer)) return
    if (h.phase._tag === "Pressed" && past(at, h.from)) yield* begin(live, h, s)
    if (h.phase._tag === "Dragging") yield* show(live, h, yield* h.phase.session.move(at))
  })

/** A pointer's release: the drop of a drag, else the end of a press (a pinned part let go by its second press). */
const pointerUp = <M, E>(live: Live<M, E>, pointer: number) =>
  Effect.gen(function*() {
    const h = live.held
    if (!ownsPointer(h, pointer)) return
    if (h.phase._tag === "Dragging") return yield* end(live, h, "drop")
    live.held = undefined
    if (live.options.pin === true && h.was) yield* set(live, { selection: [] })
  })

/** One input, in order: a press holds a part, a move past the slop starts its drag, a release drops it. */
export const handle = <M, E>(live: Live<M, E>, input: Input) =>
  Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(live.ref)
    const h = live.held
    switch (input._tag) {
      case "Key":
        return isZoomKey(input.key)
          ? yield* handleCamera(live, s, { _tag: "Key", key: input.key })
          : yield* key(live, input, s)
      case "Wheel":
      case "Pinch":
        return yield* handleCamera(live, s, input)
      case "Down":
        return h === undefined ? yield* pointerDown(live, s, input.at, input.pointer) : undefined
      case "Move":
        return yield* pointerMove(live, s, input.at, input.pointer)
      case "Up":
        return yield* pointerUp(live, input.pointer)
      case "Cancel":
        if (ownsPointer(h, input.pointer)) return yield* end(live, h, "cancel")
        if (h === undefined) yield* hover(live, s)
        return
      default:
        return input satisfies never
    }
  })

/** A press's part: the mark under it, else the nearest whose 24 px press plate holds the point. */
export const pressedAt = (scene: Scene.Scene, at: Scene.Point): string | undefined => {
  const under = Option.getOrUndefined(Scene.hit(scene, at))?.part
  if (under !== undefined) return under
  const r = PLATE / 2 / (scene.fit.scale || 1)
  for (const { mark } of Scene.near(scene, at, r)) {
    if (mark.part === undefined || mark.role === "decoration") continue
    const b = Scene.bounds([mark])
    if (
      (Math.abs(at.x - b.x - b.width / 2) <= Math.max(b.width / 2, r) &&
        Math.abs(at.y - b.y - b.height / 2) <= Math.max(b.height / 2, r)) ||
      (mark._tag === "Path" && Array.every(mark.outline.contours, (c) => !c.closed))
    ) return mark.part
  }
  return undefined
}
