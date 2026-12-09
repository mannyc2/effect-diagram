/**
 * The board's session (`Board.make`): a live context the steps share, a mailbox read in order, and the drag the
 * board holds. `make` also gives what `TestSession` needs and no page does: whether the board is idle (every input
 * handled, the drag's renders landed, no transition between frames), and a log of every event and frame.
 */
import * as Clock from "effect/Clock"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberHandle from "effect/FiberHandle"
import * as Latch from "effect/Latch"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Diagram from "../../Diagram.ts"
import type * as Drag from "../../Drag.ts"
import type * as Layout from "../../Layout.ts"
import * as Look from "../../Look.ts"
import * as Motion from "../../Motion.ts"
import * as Part from "../../Part.ts"
import * as Patch from "../../Patch.ts"
import * as Problem from "../../Problem.ts"
import * as Scene from "../../Scene.ts"
import * as Svg from "../../Svg.ts"
import type * as Text from "../../Text.ts"
import * as Engine from "../drag/engine.ts"
import * as Memory from "../drag/memory.ts"
import * as Nodes from "../drag/nodes.ts"
import * as View from "../drag/view.ts"
import * as Keys from "../model/keys.ts"
import * as Plain from "../model/patch.ts"
import { problem } from "../model/problem.ts"
import { reducedTransition } from "../motion/tween.ts"
import type { Author, Board, Change, Event, Input, Interaction, Options, Size, State } from "./boardTypes.ts"

const SLOP = 3
/** A press target's least size in CSS px (WCAG 2.5.8): a press beside a small mark or a line goes to it. */
const PLATE = 24
const IDLE: Interaction = { _tag: "Idle" }
const DIRS: Partial<Record<string, Scene.Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

const issue = (message: string, at = ""): Problem.Problem => problem("wrong-value", at, message)
const invalid = (message: string, at = "") =>
  new Problem.DiagramError({ reason: new Problem.Invalid({ problems: [issue(message, at)] }) })

/** The parts in walking order: non-edge parts (nodes, groups, etc.) before edges, by mark `role` (#16). */
const partsOf = (scene: Scene.Scene): Array<string> => {
  const all = [...Memory.mainMarks(scene)].filter(([, m]) => m.role !== "decoration")
  return [
    ...all.filter(([, m]) => m.role !== "edge").map(([p]) => p),
    ...all.filter(([, m]) => m.role === "edge").map(([p]) => p)
  ]
}

const presentParts = (scene: Scene.Scene): Set<string> => {
  const out = new Set<string>()
  for (const m of scene.marks) if (m.part !== undefined) out.add(m.part)
  return out
}

/** A frame of a transition with the held part as the target draws it: the part never lags the pointer. */
const keep = (scene: Scene.Scene, target: Scene.Scene, part: string | undefined): Scene.Scene =>
  part === undefined
    ? scene
    : {
      ...scene,
      marks: [...scene.marks.filter((m) => m.part !== part), ...target.marks.filter((m) => m.part === part)]
    }

/** Measured sizes (in CSS px, converted to scene units by `fit.scale`) as `Size` rules with qualified part keys. */
const sized = (scene: Scene.Scene, sizes: Readonly<Record<string, Size>>): Layout.Settings | undefined => {
  const scale = scene.fit.scale > 0 && Number.isFinite(scene.fit.scale) ? scene.fit.scale : 1
  const rules: Array<Layout.Rule> = []
  for (const [key, size] of Object.entries(sizes)) {
    const m = Memory.mainMark(scene, key)
    const b = m && Scene.bounds([m])
    if (b === undefined) continue
    const rawW = size.width === undefined ? undefined : size.width / scale
    const rawH = size.height === undefined ? undefined : size.height / scale
    const width = rawW !== undefined && Number.isFinite(rawW) && rawW > b.width ? rawW : undefined
    const height = rawH !== undefined && Number.isFinite(rawH) && rawH > b.height ? rawH : undefined
    if (width !== undefined || height !== undefined) {
      rules.push({
        _tag: "Size",
        targets: [key],
        ...(width !== undefined && { width }),
        ...(height !== undefined && { height })
      })
    }
  }
  return rules.length === 0 ? undefined : { rules }
}

/** The patch that puts a look back: each top-level field as it was. */
const lookBack = (before: Keys.Rec, after: Keys.Rec): Patch.Patch =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((k): Patch.Patch => {
    const path = `/${Keys.escape(k)}`
    if (Keys.same(before[k], after[k])) return []
    if (before[k] === undefined) return [{ op: "remove", path }]
    return [{ op: after[k] === undefined ? "add" : "replace", path, value: Keys.toJson(before[k]) }]
  })

interface Step {
  readonly undo: Patch.Patch
  readonly target: "model" | "look"
}

/** An operation as a rebase reads it: its kind and its path's tokens. */
type Moved = { readonly op: Plain.Operation["op"]; readonly path: ReadonlyArray<string> }

/** A landed change, each path a position in the document as its operation found it: what a rebase moves past. */
type Landed = { readonly version: number; readonly target: "model" | "look"; readonly ops: ReadonlyArray<Moved> }

/** Who started the held drag: a pointer by its id, or the keyboard (eliminates sentinel `pointer: -1`). */
type Source =
  | { readonly _tag: "Pointer"; readonly id: number }
  | { readonly _tag: "Keyboard" }

/** Lifecycle of a held interaction: pressed within slop, or actively dragging with session + child scope + frame. */
type DragPhase<M> =
  | { readonly _tag: "Pressed" }
  | {
    readonly _tag: "Dragging"
    readonly session: Engine.Started<M>
    readonly scope: Scope.Closeable
    frame: Drag.Frame
  }

interface Held<M> {
  readonly part: string
  readonly source: Source
  readonly from: Scene.Point
  readonly start: Scene.Scene
  readonly baseVersion: number
  /** The part's drag for this press on `start`, built to test the press and handed to the session. */
  readonly spec: Nodes.Node<M>
  /** The part was the selection before this press: with `pin`, a press that drags nothing lets it go. */
  readonly was: boolean
  phase: DragPhase<M>
}

/** A live board's parts, shared by the steps below. */
interface Live<M, E> {
  readonly diagram: Diagram.Diagram<M, E>
  readonly options: Options<M>
  readonly scope: Scope.Scope
  readonly services: Context.Context<Text.TextMetrics>
  readonly ref: SubscriptionRef.SubscriptionRef<State<M>>
  readonly events: PubSub.PubSub<Event>
  readonly frames: PubSub.PubSub<Scene.Scene>
  readonly playing: FiberHandle.FiberHandle<void, never>
  readonly lock: Semaphore.Semaphore
  /** Fiber currently holding `lock`, used to fail fast instead of deadlocking on re-entrant edits inside `accept`. */
  lockOwner: object | undefined
  readonly done: Array<Step>
  readonly undone: Array<Step>
  readonly log: Log | undefined
  onScreen: Scene.Scene
  sceneProblems: ReadonlyArray<Problem.Problem>
  held?: Held<M> | undefined
  sizes: Readonly<Record<string, Size>>
  /** The changes landed lately, as many as the history keeps, for a patch made against an older version. */
  readonly landed: Array<Landed>
  /** Which parts move, by scene, as far as the keys have walked. */
  readonly moves: WeakMap<Scene.Scene, Map<string, boolean>>
  /** Inputs offered and not yet handled. */
  pending: number
  /** The transition playing, if any, and whether it is computing a frame (not waiting for the next). */
  play?: object | undefined
  busy: boolean
  /** Open when `pending === 0 && !busy`; awaited by `TestSession.settle` instead of busy-spinning. */
  readonly settled: Latch.Latch
  /** What presses cost (`TestBoard`): the draws run, a drag's renders among them, and the states the last press reached. */
  readonly cost: { draws: number; reached: number }
}

const syncLatch = <M, E>(live: Live<M, E>) => {
  if (live.pending === 0 && !live.busy) live.settled.openUnsafe()
  else live.settled.closeUnsafe()
}

const historyCap = <M>(options: Options<M>): number => {
  const raw = options.history ?? 100
  return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 100
}

/** Acquires `live.lock`, rejecting same-fiber re-entrancy (e.g. calling `edit`/`restyle` inside `accept`). */
const withLock = <M, E, A, Err>(
  live: Live<M, E>,
  body: Effect.Effect<A, Err>
): Effect.Effect<A, Err | Problem.DiagramError> =>
  Effect.withFiber<A, Err | Problem.DiagramError>((fiber) => {
    if (live.lockOwner === fiber) {
      return Effect.fail(invalid("cannot edit or restyle re-entrantly inside accept"))
    }
    return live.lock.withPermit(
      Effect.acquireUseRelease(
        Effect.sync(() => {
          live.lockOwner = fiber
        }),
        () => body,
        () =>
          Effect.sync(() => {
            if (live.lockOwner === fiber) live.lockOwner = undefined
          })
      )
    )
  })

/** Every event and frame, oldest first, as they happen (for `TestSession`). */
export interface Log {
  readonly events: Array<Event>
  readonly frames: Array<Scene.Scene>
}

/**
 * A drawing, each card at least as big as the page measured it on the scene before (`last`). An edit (`near`)
 * starts from that scene, so it moves only what it must; a re-form draws as a fresh board does.
 */
const draw = <M, E>(live: Live<M, E>, model: M, look: Look.Look, width?: number, last?: Scene.Scene, near = false) =>
  Diagram.draw(live.diagram)(model, {
    look,
    width,
    previous: near ? last : undefined,
    layout: last && sized(last, live.sizes)
  }).pipe(Effect.provideContext(live.services), Effect.map((drawn) => (live.cost.draws++, drawn)))

const set = <M, E>(live: Live<M, E>, next: Partial<State<M>>) =>
  SubscriptionRef.update(live.ref, (s) => ({ ...s, ...next }))

const emit = <M, E>(live: Live<M, E>, scene: Scene.Scene) =>
  Effect.suspend(() => (live.onScreen = scene, live.log?.frames.push(scene), PubSub.publish(live.frames, scene)))

const tell = <M, E>(live: Live<M, E>, event: Event) =>
  Effect.suspend(() => (live.log?.events.push(event), PubSub.publish(live.events, event)))

/**
 * Plays from the scene on screen to `to()` for the transition's time on the Clock: in its reduced form
 * (`Motion.reduced`, a cut or a cross-fade) for a reader who asks for less motion, or synchronously after
 * clearing any running transition when `animate: false`.
 */
const play = <M, E>(live: Live<M, E>, to: () => Scene.Scene, motion?: Motion.TransitionOptions, part?: string) =>
  Effect.suspend(() => {
    if (live.options.animate === false) {
      return FiberHandle.clear(live.playing).pipe(
        Effect.andThen(Effect.sync(() => {
          live.play = undefined
          live.busy = false
          syncLatch(live)
        })),
        Effect.andThen(emit(live, to()))
      )
    }
    const token = {}
    live.play = token
    live.busy = true
    syncLatch(live)
    const frames = Effect.gen(function*() {
      const full = Motion.between(live.onScreen, to(), { duration: 200, ...motion })
      const t = live.options.reduced === true ? reducedTransition(full) : full
      const t0 = yield* Clock.currentTimeMillis
      for (let at = 0; at < t.duration; at = (yield* Clock.currentTimeMillis) - t0) {
        yield* emit(live, keep(t.at(at), to(), part))
        live.busy = false
        syncLatch(live)
        yield* Effect.sleep(16)
        live.busy = true
        syncLatch(live)
      }
      yield* emit(live, to())
    }).pipe(Effect.ensuring(Effect.sync(() => {
      if (live.play !== token) return
      live.play = undefined
      live.busy = false
      syncLatch(live)
    })))
    return Effect.asVoid(FiberHandle.run(live.playing, frames))
  })

type Applied<M> =
  | {
    readonly model: M
    readonly look: Look.Look
    readonly undo: Patch.Patch
  }
  | { readonly problems: ReadonlyArray<Problem.Problem>; readonly error: Problem.DiagramError }

/** The next model or look and its inverse, or the problems that refuse it. */
const apply = <M, E>(live: Live<M, E>, s: State<M>, target: "model" | "look", patch: Patch.Patch): Applied<M> => {
  if (target === "model") {
    const applied = Patch.apply(live.diagram)(s.model, patch)
    if (Result.isFailure(applied)) {
      const reason = applied.failure.reason
      return { problems: reason._tag === "TooLarge" ? [] : reason.problems, error: applied.failure }
    }
    const undo = Result.getOrElse(Patch.invert(live.diagram)(s.model, patch), () => [])
    return { model: applied.success, look: s.look, undo }
  }
  const r = Plain.apply([], s.look, patch)
  const look = "doc" in r && isLook(r.doc) ? r.doc : undefined
  if (look === undefined || !Keys.isRec(look) || !Keys.isRec(s.look)) {
    const msg = "the look patch does not apply"
    return { problems: [issue(msg)], error: invalid(msg) }
  }
  return { model: s.model, look, undo: lookBack(s.look, look) }
}
const isLook = /*#__PURE__*/ Schema.is(Look.schema)

const isIndex = (token: string | undefined): boolean => token !== undefined && /^\d+$/.test(token)

const shiftIndex = (add: boolean, j: number, n: number, insert: boolean, after: boolean): number =>
  add ? j + (j > n || (j === n && (!insert || after)) ? 1 : 0) : j === n && !insert ? -1 : j - (j > n ? 1 : 0)

/**
 * `a` moved past `b`, both made against one document: a position on the array `b` adds to or removes from shifts
 * (an insert at `b`'s own position goes after it when `after`); undefined when `b` removed or replaced an ancestor
 * of what `a` reaches.
 */
const past = (a: Moved, b: Moved, after: boolean): Moved | undefined => {
  const d = b.path.length - 1
  const k = b.path[d]
  const t = a.path[d]
  if (k === undefined || t === undefined || b.path.some((x, i) => i < d && x !== a.path[i])) {
    return a
  }
  if (b.op === "replace") return b.path.length < a.path.length && t === k ? undefined : a
  const insert = a.op === "add" && a.path.length === b.path.length
  if (!isIndex(k) || !isIndex(t)) return b.op === "remove" && t === k && !insert ? undefined : a
  const j = Number(t)
  const to = shiftIndex(b.op === "add", j, Number(k), insert, after)
  return to < 0 ? undefined : to === j ? a : { op: a.op, path: a.path.map((x, i) => (i === d ? String(to) : x)) }
}

/** What a patch on the target is written against: the encoded model and its collections, or the look. */
const docOf = <M, E>(live: Live<M, E>, s: State<M>, target: "model" | "look") =>
  target === "look" ? { colls: [], doc: s.look } : {
    colls: live.diagram.collections,
    doc: Result.getOrElse(Schema.encodeUnknownResult(live.diagram)(s.model), () => s.model)
  }

/**
 * A patch made against version `base`, moved past the changes landed since. A path naming a part by its id is kept
 * as written (an id names the part wherever it moved); a position shifts past the adds and removes before it.
 */
const since = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  target: "model" | "look",
  patch: Patch.Patch,
  base = s.version
): Patch.Patch | { readonly at: string; readonly message: string } => {
  if (!Number.isInteger(base) || base < 0) return { at: "", message: `invalid base version ${base}` }
  if (base === s.version) return patch
  if (base > s.version) return { at: "", message: `made against version ${base}, past the board's ${s.version}` }
  const later = live.landed.filter((l) => l.version > base)
  if (later.length < s.version - base) return { at: "", message: `made against version ${base}, older than kept` }
  const { colls, doc } = docOf(live, s, target)
  const byId = ([head = "", token]: ReadonlyArray<string>) =>
    token !== undefined && colls.some((c) => c.key === head) &&
    (!isIndex(token) || Keys.indexOf(colls, doc, head, token) >= 0)
  const made = patch.map((op): Moved => ({ op: op.op, path: Keys.tokens(op.path) }))
  const ops = [...made]
  for (const landed of later.filter((l) => l.target === target).flatMap((l) => l.ops)) {
    let b: Moved | undefined = landed
    for (let i = 0; i < ops.length && b !== undefined; i++) {
      const a = ops[i]
      if (a === undefined || byId(a.path)) continue
      const moved = past(a, b, true)
      if (moved === undefined) return { at: patch[i]?.path ?? "", message: "removed by a change since its version" }
      b = past(b, a, false)
      ops[i] = moved
    }
  }
  return patch.map((op, i) => {
    const moved = ops[i]
    return moved === undefined || moved === made[i] ? op : { ...op, path: Keys.pointer(moved.path) }
  })
}

/** A patch's paths as positions, each against the document as its operation finds it (resolving trailing `/-`). */
const positions = (colls: ReadonlyArray<Keys.Coll>, doc: unknown, patch: Patch.Patch): Array<Moved> => {
  let at = doc
  return patch.map((op) => {
    const path = Keys.resolvePath(colls, at, op.path) ?? op.path
    const toks = Keys.tokens(path)
    if (op.op === "add" && toks[toks.length - 1] === "-") {
      const parent = Keys.valueAt(at, toks.slice(0, -1))
      if (Array.isArray(parent)) toks[toks.length - 1] = String(parent.length)
    }
    const r = Plain.apply([], at, [{ ...op, path }])
    if ("doc" in r) at = r.doc
    return { op: op.op, path: toks }
  })
}

/** Cancels and cleans up any active drag without playing a transition (caller emits the new scene). */
const abortDrag = <M, E>(live: Live<M, E>): Effect.Effect<void> =>
  Effect.suspend(() => {
    const h = live.held
    if (h === undefined) return Effect.void
    live.held = undefined
    if (h.phase._tag !== "Dragging") return Effect.void
    const { scope, session } = h.phase
    return Effect.ensuring(Effect.ignore(session.cancel), Scope.close(scope, Exit.void))
  })

/** Lands a change while `live.lock` is already held; pops `popFrom` and mutates history only AFTER `draw()` succeeds. */
const landLocked = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: "do" | "undo" | "redo",
  motion?: Motion.TransitionOptions,
  base?: number,
  popFrom?: Array<Step>
) =>
  Effect.gen(function*() {
    const refuse = (patch: Patch.Patch, problems: ReadonlyArray<Problem.Problem>, error: Problem.DiagramError) =>
      Effect.andThen(tell(live, { _tag: "Refused", patch, problems, by }), Effect.fail(error))
    const s = yield* SubscriptionRef.get(live.ref)
    const patch = since(live, s, target, made, base)
    if ("message" in patch) {
      return yield* refuse(made, [issue(patch.message, patch.at)], invalid(patch.message, patch.at))
    }
    const next = apply(live, s, target, patch)
    if ("error" in next) return yield* refuse(patch, next.problems, next.error)
    const accept = live.options.accept
    if (accept !== undefined) {
      const change: Change<M> = target === "model"
        ? { target: "model", patch, by, next: next.model }
        : { target: "look", patch, by, next: next.look }
      if (!(yield* accept(change))) {
        return yield* refuse(patch, [], invalid("the page refused the change"))
      }
    }
    const impact: string = target === "look" ? Look.affects(s.look, next.look) : "layout"
    const drawn = target === "look" && impact === "none"
      ? { scene: s.scene, problems: live.sceneProblems }
      : target === "look" && impact === "paint"
      ? { scene: Scene.repaint(s.scene, next.look), problems: live.sceneProblems }
      : yield* draw(live, next.model, next.look, s.width, s.scene, true)
    const cap = historyCap(live.options)
    const { colls, doc } = docOf(live, s, target)
    const ops = positions(colls, doc, patch)
    const present = presentParts(drawn.scene)
    const selection = s.selection.filter((id) => present.has(id))
    const hoverGone = s.interaction._tag === "Hover" && !present.has(s.interaction.part)
    const interaction: Interaction = s.interaction._tag === "Hover" && !hoverGone ? s.interaction : IDLE
    const version = s.version + 1
    const problems = drawn.problems
    yield* abortDrag(live)
    yield* Effect.uninterruptible(Effect.gen(function*() {
      if (target === "model" || (impact !== "none" && impact !== "paint")) live.sceneProblems = drawn.problems
      if (popFrom !== undefined) popFrom.pop()
      if (cap > 0) {
        live.landed.push({ version, target, ops })
        while (live.landed.length > cap) live.landed.shift()
      }
      if (record === "do") live.undone.length = 0
      const dest = record === "undo" ? live.undone : live.done
      if (cap > 0) {
        dest.push({ undo: next.undo, target })
        while (dest.length > cap) dest.shift()
      }
      yield* set(live, {
        model: next.model,
        look: next.look,
        version,
        scene: drawn.scene,
        problems,
        selection,
        interaction,
        canUndo: live.done.length > 0,
        canRedo: live.undone.length > 0
      })
    }))
    yield* play(live, () => drawn.scene, motion)
    if (hoverGone) yield* tell(live, { _tag: "Hovered", part: undefined })
    yield* tell(live, { _tag: target === "model" ? "Edited" : "Restyled", version, patch, by })
    yield* tell(live, { _tag: "Drawn", version, provisional: false })
    return version
  })

/** Lands a change to the model or the look, after the veto; `record` keeps it for undo. */
const land = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: "do" | "undo" | "redo",
  motion?: Motion.TransitionOptions,
  base?: number
) => withLock(live, landLocked(live, target, made, by, record, motion, base))

/** The part's drag for a press at `at` and how many states it reaches; undefined when it reaches no state. */
const pressed = <M, E>(
  live: Live<M, E>,
  s: State<M>,
  part: string,
  at: Scene.Point
): { readonly spec: Nodes.Node<M>; readonly reached: number } | undefined => {
  const ref = Part.fromKey(part)
  if (ref._tag === "None") return undefined
  const grab = Engine.grabAt(live.diagram, s.scene, ref.value, at)
  const spec = Engine.specFor(live.diagram, { drag: live.options.drag }, grab)(s.model, s.scene, part)
  const reached = Nodes.reach(spec).length
  return reached > 0 ? { spec, reached } : undefined
}

/** Whether a part moves, pressed at its centre; kept per scene, so a walk tests each part once while it is drawn. */
const movable = <M, E>(live: Live<M, E>, s: State<M>, part: string): boolean => {
  const known = live.moves.get(s.scene) ?? new Map<string, boolean>()
  live.moves.set(s.scene, known)
  const was = known.get(part)
  if (was !== undefined) return was
  const moves = pressed(live, s, part, Memory.grabIn(s.scene, part, Memory.CENTER_GRAB) ?? { x: 0, y: 0 }) !== undefined
  known.set(part, moves)
  return moves
}

/** A drag frame: a change of state plays from the scene on screen, the part held at the pointer throughout. */
const show = <M, E>(live: Live<M, E>, h: Held<M>, frame: Drag.Frame, initial = false) =>
  Effect.gen(function*() {
    if (h.phase._tag !== "Dragging") return
    const prev = h.phase.frame
    const branched = !initial && frame.choice?.key !== prev.choice?.key
    h.phase.frame = frame
    yield* set(live, { interaction: { _tag: "Dragging", part: h.part, frame } })
    const motion = Nodes.transitions(Nodes.nodeOf(h.phase.session.spec)).branch
    // While a change plays, its next frame shows the part at the pointer.
    if (branched) {
      yield* play(
        live,
        () => (h.phase._tag === "Dragging" ? h.phase.frame.scene : frame.scene),
        { duration: 120, ...motion },
        h.part
      )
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
      const session = yield* Engine.launch({
        target: Diagram.draggable(live.diagram, { look: s.look, width: s.width }),
        model: s.model,
        scene: s.scene,
        part: part.value,
        at: h.from,
        options: { drag: live.options.drag },
        built: h.start === s.scene ? h.spec : undefined,
        drew: () => void live.cost.draws++
      }).pipe(Scope.provide(scope), Effect.provideContext(live.services))
      const first = yield* SubscriptionRef.get(session.frame)
      h.phase = { _tag: "Dragging", session, scope, frame: first }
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
    const { scope, session } = phase
    const choice = yield* (how === "drop" ? session.drop : Effect.as(session.cancel, undefined)).pipe(
      Effect.ensuring(Scope.close(scope, Exit.void))
    )
    yield* set(live, { interaction: IDLE })
    const motion = Nodes.transitions(Nodes.nodeOf(session.spec)).drop
    const landed = choice === undefined
      ? undefined
      : yield* Effect.exit(land(live, "model", choice.patch, "user", "do", motion, h.baseVersion))
    if (landed === undefined || !Exit.isSuccess(landed)) {
      yield* play(live, () => SubscriptionRef.getUnsafe(live.ref).scene, motion)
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
  return next !== undefined && next !== selected ? set(live, { selection: [next] }) : Effect.void
}

const key = <M, E>(live: Live<M, E>, input: Extract<Input, { readonly _tag: "Key" }>, s: State<M>) =>
  Effect.gen(function*() {
    const h = live.held
    if (input.key === "Escape") return yield* h === undefined ? set(live, { selection: [] }) : end(live, h, "cancel")
    if (input.key === "Space" || input.key === "Enter") {
      if (h !== undefined) return yield* end(live, h, "drop")
      const part = s.selection[0]
      const at = part === undefined ? undefined : Memory.grabIn(s.scene, part, Memory.CENTER_GRAB)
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
      return yield* begin(live, held, s)
    }
    if (h !== undefined) {
      const dir = DIRS[input.key]
      if (h.phase._tag === "Dragging" && dir !== undefined) {
        const to = View.towards(h.phase.session.memory(), h.phase.frame.pointer, dir, input.shift === true)
        if (to !== undefined) yield* show(live, h, yield* h.phase.session.move(to))
      }
      // Ignore Home, End, and Tab while a part is held.
      return
    }
    yield* walkParts(live, s, input.key, input.shift === true)
  })

const hover = <M, E>(live: Live<M, E>, s: State<M>, at?: Scene.Point) => {
  const part = at === undefined ? undefined : Scene.hit(s.scene, at)?.part
  const current = s.interaction._tag === "Hover" ? s.interaction.part : undefined
  return part === current
    ? Effect.void
    : Effect.andThen(
      set(live, { interaction: part === undefined ? IDLE : { _tag: "Hover", part } }),
      tell(live, { _tag: "Hovered", part })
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

/** One input, in order: a press holds a part, a move past the slop starts its drag, a release drops it. */
const handle = <M, E>(live: Live<M, E>, input: Input) =>
  Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(live.ref)
    const h = live.held
    switch (input._tag) {
      case "Key":
        return yield* key(live, input, s)
      case "Down":
        return h === undefined ? yield* pointerDown(live, s, input.at, input.pointer) : undefined
      case "Move":
        if (h === undefined) return yield* hover(live, s, input.at)
        if (!ownsPointer(h, input.pointer)) return
        if (h.phase._tag === "Pressed" && Memory.hyp(input.at, h.from) > SLOP) yield* begin(live, h, s)
        if (h.phase._tag === "Dragging") yield* show(live, h, yield* h.phase.session.move(input.at))
        return
      case "Up":
        if (!ownsPointer(h, input.pointer)) return
        if (h.phase._tag === "Dragging") return yield* end(live, h, "drop")
        live.held = undefined
        if (live.options.pin === true && h.was) yield* set(live, { selection: [] })
        return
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
  const under = Scene.hit(scene, at)?.part
  if (under !== undefined) return under
  const r = PLATE / 2 / (scene.fit.scale || 1)
  for (const { mark } of Scene.near(scene, at, r)) {
    if (mark.part === undefined || mark.role === "decoration") continue
    const b = Scene.bounds([mark])
    if (
      (Math.abs(at.x - b.x - b.width / 2) <= Math.max(b.width / 2, r) &&
        Math.abs(at.y - b.y - b.height / 2) <= Math.max(b.height / 2, r)) ||
      (mark._tag === "Path" && !mark.outline.closed)
    ) return mark.part
  }
  return undefined
}

/** What a view reads that `Board` does not declare: the scene on screen, the type and its model, what moves. */
export interface Viewed {
  readonly state: () => State<unknown>
  readonly onScreen: () => Scene.Scene
  /** Every change of state and every frame. */
  readonly changes: Stream.Stream<unknown>
  /** Calls `f` with the board's type, model and look and the text metrics it measures with (every form, no width). */
  readonly drawing: <A>(
    f: <M, E>(
      diagram: Diagram.Diagram<M, E>,
      model: M,
      look: Look.Look,
      services: Context.Context<Text.TextMetrics>
    ) => A
  ) => A
  readonly moves: (part: string) => boolean
  /** Whether a press pins any part (`Options.pin`). */
  readonly pin: boolean
  readonly cost: () => { readonly draws: number; readonly reached: number }
}
const viewed = /*#__PURE__*/ new WeakMap<object, Viewed>()
/** The view's reading of a board `make` made. */
export const viewOf = (board: object): Viewed | undefined => viewed.get(board)

/** A board for a model, and whether it is idle; it lives as long as the scope. */
export const make = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options: Options<M>,
  log?: Log
): Effect.Effect<
  { readonly board: Board<M>; readonly idle: () => boolean; readonly settled: Latch.Latch },
  never,
  Scope.Scope | Text.TextMetrics
> =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const services = yield* Effect.context<Text.TextMetrics>()
    const look = options.look ?? Look.standard
    const first = yield* Diagram.draw(diagram)(model, { look, width: options.width })
    const live: Live<M, E> = {
      diagram,
      options,
      scope,
      services,
      ref: yield* SubscriptionRef.make<State<M>>({
        model,
        look,
        width: options.width,
        version: 0,
        scene: first.scene,
        problems: first.problems,
        selection: [],
        interaction: IDLE,
        canUndo: false,
        canRedo: false
      }),
      events: yield* PubSub.unbounded<Event>(),
      frames: yield* PubSub.unbounded<Scene.Scene>(),
      playing: yield* FiberHandle.make<void, never>(),
      lock: yield* Semaphore.make(1),
      lockOwner: undefined,
      done: [],
      undone: [],
      onScreen: first.scene,
      sceneProblems: first.problems,
      log,
      sizes: {},
      landed: [],
      moves: new WeakMap(),
      cost: { draws: 0, reached: 0 },
      pending: 0,
      busy: false,
      settled: Latch.makeUnsafe(true)
    }
    const mailbox = yield* Queue.unbounded<Input>()
    yield* Effect.addFinalizer(() =>
      Effect.all(
        [abortDrag(live), Queue.shutdown(mailbox), PubSub.shutdown(live.events), PubSub.shutdown(live.frames)],
        { concurrency: 1, discard: true }
      )
    )
    const resizing = yield* FiberHandle.make<void, never>()
    const next = Effect.flatMap(
      Queue.take(mailbox),
      (input) =>
        Effect.ensuring(
          handle(live, input),
          Effect.sync(() => {
            live.pending -= 1
            syncLatch(live)
          })
        )
    )
    yield* Effect.forkScoped(Effect.forever(next))
    const back = (from: Array<Step>, record: "undo" | "redo") =>
      Effect.ignore(withLock(
        live,
        Effect.suspend(() => {
          const last = from[from.length - 1]
          return last === undefined
            ? Effect.void
            : Effect.asVoid(landLocked(live, last.target, last.undo, "undo", record, undefined, undefined, from))
        })
      ))
    // A newer size interrupts the stale layout: one re-form at a time, the latest wins.
    const reform = (width: number, measured?: Readonly<Record<string, Size>>) =>
      Effect.ignore(withLock(
        live,
        Effect.gen(function*() {
          yield* abortDrag(live)
          if (measured !== undefined) live.sizes = measured
          const s = yield* SubscriptionRef.get(live.ref)
          const drawn = yield* draw(live, s.model, s.look, width, s.scene)
          const present = presentParts(drawn.scene)
          const selection = s.selection.filter((id) => present.has(id))
          const hoverGone = s.interaction._tag === "Hover" && !present.has(s.interaction.part)
          const interaction: Interaction = s.interaction._tag === "Hover" && !hoverGone ? s.interaction : IDLE
          live.sceneProblems = drawn.problems
          yield* set(live, { width, scene: drawn.scene, problems: drawn.problems, selection, interaction })
          // The first width a view measures re-forms at once: its page showed that form already, by container queries.
          yield* s.width === undefined
            ? Effect.andThen(FiberHandle.clear(live.playing), emit(live, drawn.scene))
            : play(live, () => drawn.scene)
          if (hoverGone) yield* tell(live, { _tag: "Hovered", part: undefined })
          yield* tell(live, { _tag: "Drawn", version: s.version, provisional: false })
        })
      ))
    const board: Board<M> = {
      state: live.ref,
      frames: Stream.fromPubSub(live.frames),
      events: Stream.fromPubSub(live.events),
      edit: (patch, o) => land(live, "model", patch, o?.by ?? "user", "do", undefined, o?.base),
      restyle: (patch, o) => land(live, "look", patch, o?.by ?? "user", "do", undefined, o?.base),
      undo: back(live.done, "undo"),
      redo: back(live.undone, "redo"),
      select: (selection) => set(live, { selection }),
      input: (event) =>
        Effect.suspend(() => {
          live.pending += 1
          syncLatch(live)
          return Effect.asVoid(Queue.offer(mailbox, event))
        }),
      resize: (width, measured) =>
        Effect.withFiber((fiber) =>
          live.lockOwner === fiber
            ? Effect.void
            : FiberHandle.run(resizing, reform(width, measured)).pipe(Effect.flatMap(Fiber.await), Effect.asVoid)
        ),
      snapshot: Effect.map(SubscriptionRef.get(live.ref), (s) => ({
        model: s.model,
        version: s.version,
        problems: s.problems,
        description: s.scene.description,
        svg: Svg.write(s.scene)
      }))
    }
    const idle = () =>
      live.pending === 0 && !live.busy &&
      (live.held?.phase._tag === "Dragging" ? live.held.phase.session.idle() : true)
    const now = () => SubscriptionRef.getUnsafe(live.ref)
    viewed.set(board, {
      state: now,
      onScreen: () => live.onScreen,
      changes: Stream.merge(SubscriptionRef.changes(live.ref), Stream.fromPubSub(live.frames)),
      drawing: (f) => f(diagram, now().model, now().look, services),
      moves: (part) => movable(live, now(), part),
      pin: options.pin === true,
      cost: () => ({ ...live.cost })
    })
    return { board, idle, settled: live.settled }
  })
