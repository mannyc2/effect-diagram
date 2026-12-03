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
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { Author, Board, Event, Input, Options, Size, State } from "../Board.ts"
import * as Diagram from "../Diagram.ts"
import type * as Drag from "../Drag.ts"
import type * as Layout from "../Layout.ts"
import * as Look from "../Look.ts"
import * as Motion from "../Motion.ts"
import * as Part from "../Part.ts"
import * as Patch from "../Patch.ts"
import * as Problem from "../Problem.ts"
import * as Scene from "../Scene.ts"
import * as Svg from "../Svg.ts"
import type * as Text from "../Text.ts"
import * as Core from "./drag.ts"
import * as Engine from "./dragStart.ts"
import * as Keys from "./keys.ts"
import { reducedTransition } from "./motion.ts"
import * as Plain from "./patch.ts"

const SLOP = 3
/** A press target's least size in CSS px (WCAG 2.5.8): a press beside a small mark or a line goes to it. */
const PLATE = 24
const DIRS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

const invalid = (message: string, at = "") =>
  new Problem.DiagramError({
    reason: new Problem.Invalid({ problems: [{ code: "wrong-value", severity: "error", at, message }] })
  })

/** The parts in walking order: the scene's, nodes and groups before lines. */
const partsOf = (scene: Scene.Scene): Array<string> => {
  const all = [...Core.mainMarks(scene)].filter(([, m]) => m.role !== "decoration").map(([p]) => p)
  return [...all.filter((p) => !p.startsWith("edges/")), ...all.filter((p) => p.startsWith("edges/"))]
}

/** A frame of a transition with the held part as the target draws it: the part never lags the pointer. */
const keep = (scene: Scene.Scene, target: Scene.Scene, part: string | undefined): Scene.Scene =>
  part === undefined
    ? scene
    : {
      ...scene,
      marks: [...scene.marks.filter((m) => m.part !== part), ...target.marks.filter((m) => m.part === part)]
    }

/** Measured sizes as `Size` rules, for the cards the page measured bigger than they are drawn. */
const sized = (scene: Scene.Scene, sizes: Readonly<Record<string, Size>>): Layout.Settings | undefined => {
  const rules: Array<Layout.Rule> = []
  for (const [key, size] of Object.entries(sizes)) {
    const m = Core.mainMark(scene, key)
    const id = key.slice(key.indexOf("/") + 1)
    const b = m === undefined ? undefined : Scene.bounds([m])
    if (b === undefined) continue
    const width = size.width !== undefined && size.width > b.width ? size.width : undefined
    const height = size.height !== undefined && size.height > b.height ? size.height : undefined
    if (width !== undefined || height !== undefined) {
      rules.push({
        _tag: "Size",
        targets: [id],
        ...(width === undefined ? {} : { width }),
        ...(height === undefined ? {} : { height })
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
  readonly redo: Patch.Patch
  readonly undo: Patch.Patch
  readonly target: "model" | "look"
}

/** An operation as a rebase reads it: its kind and its path's tokens. */
type Moved = { readonly op: Plain.Operation["op"]; readonly path: ReadonlyArray<string> }

/** A landed change, each path a position in the document as its operation found it: what a rebase moves past. */
type Landed = { readonly version: number; readonly target: "model" | "look"; readonly ops: ReadonlyArray<Moved> }

/** The drag the board holds: by a pointer (`pointer` its id) or by the keys (`pointer` -1). */
interface Held<M> {
  readonly part: string
  readonly pointer: number
  readonly from: Scene.Point
  readonly start: Scene.Scene
  /** The part's drag for this press on `start`, built to test the press and handed to the session. */
  readonly spec: Core.Node<M>
  /** The part was the selection before this press: with `pin`, a press that drags nothing lets it go. */
  readonly was: boolean
  session: Engine.Started<M> | undefined
  scope: Scope.Closeable | undefined
  frame: Drag.Frame | undefined
}

/** A live board's parts, shared by the steps below. */
interface Live<M, E> {
  readonly diagram: Diagram.Diagram<M, E>
  readonly options: Options<M>
  readonly services: Context.Context<Text.TextMetrics>
  readonly ref: SubscriptionRef.SubscriptionRef<State<M>>
  readonly events: PubSub.PubSub<Event>
  readonly frames: PubSub.PubSub<Scene.Scene>
  readonly playing: FiberHandle.FiberHandle<void, never>
  readonly lock: Semaphore.Semaphore
  readonly done: Array<Step>
  readonly undone: Array<Step>
  readonly log: Log | undefined
  onScreen: Scene.Scene
  held: Held<M> | undefined
  sizes: Readonly<Record<string, Size>>
  /** The changes landed lately, as many as the history keeps, for a patch made against an older version. */
  readonly landed: Array<Landed>
  /** Which parts move, by scene, as far as the keys have walked. */
  readonly moves: WeakMap<Scene.Scene, Map<string, boolean>>
  /** Inputs offered and not yet handled. */
  pending: number
  /** The transition playing, if any, and whether it is computing a frame (not waiting for the next). */
  play: object | undefined
  busy: boolean
  /** What presses cost (`TestBoard`): the draws run, a drag's renders among them, and the states the last press reached. */
  readonly cost: { draws: number; reached: number }
}

/** Every event and frame, oldest first, as they happen (for `TestSession`). */
export interface Log {
  readonly events: Array<Event>
  readonly frames: Array<Scene.Scene>
}

const draw = <M, E>(live: Live<M, E>, model: M, look: Look.Look, width: number | undefined, previous?: Scene.Scene) =>
  Diagram.draw(live.diagram)(model, { look, width, previous, layout: previous && sized(previous, live.sizes) }).pipe(
    Effect.provideContext(live.services),
    Effect.map((drawn) => {
      live.cost.draws++
      return drawn
    })
  )

const update = <M, E>(live: Live<M, E>, f: (s: State<M>) => State<M>) => SubscriptionRef.update(live.ref, f)

const emit = <M, E>(live: Live<M, E>, scene: Scene.Scene) =>
  Effect.suspend(() => {
    live.onScreen = scene
    live.log?.frames.push(scene)
    return PubSub.publish(live.frames, scene)
  })

const tell = <M, E>(live: Live<M, E>, event: Event) =>
  Effect.suspend(() => {
    live.log?.events.push(event)
    return PubSub.publish(live.events, event)
  })

/**
 * Plays from the scene on screen to `to()` for the transition's time on the Clock: in its reduced form
 * (`Motion.reduced`, a cut or a cross-fade) for a reader who asks for less motion, at once with `animate: false`.
 */
const play = <M, E>(live: Live<M, E>, to: () => Scene.Scene, motion?: Motion.TransitionOptions, part?: string) =>
  Effect.suspend(() => {
    const token = {}
    live.play = token
    live.busy = true
    const frames = Effect.gen(function*() {
      if (live.options.animate !== false) {
        const full = Motion.between(live.onScreen, to(), { duration: 200, ...motion })
        const t = live.options.reduced === true ? reducedTransition(full) : full
        const t0 = yield* Clock.currentTimeMillis
        for (let at = 0; at < t.duration; at = (yield* Clock.currentTimeMillis) - t0) {
          yield* emit(live, keep(t.at(at), to(), part))
          live.busy = false
          yield* Effect.sleep(16)
          live.busy = true
        }
      }
      yield* emit(live, to())
    }).pipe(Effect.ensuring(Effect.sync(() => {
      if (live.play !== token) return
      live.play = undefined
      live.busy = false
    })))
    return Effect.asVoid(FiberHandle.run(live.playing, frames))
  })

type Applied<M> =
  | { readonly model: M; readonly look: Look.Look; readonly undo: Patch.Patch }
  | { readonly problems: ReadonlyArray<Problem.Problem>; readonly error: Problem.DiagramError }

/** The next model or look and its inverse, or the problems that refuse it. */
const apply = <M, E>(live: Live<M, E>, s: State<M>, target: "model" | "look", patch: Patch.Patch): Applied<M> => {
  if (target === "model") {
    const applied = Patch.apply(live.diagram)(s.model, patch)
    if (Result.isFailure(applied)) {
      const reason = applied.failure.reason
      return { problems: reason._tag === "TooLarge" ? [] : reason.problems, error: applied.failure }
    }
    return { model: applied.success, look: s.look, undo: Patch.invert(live.diagram)(s.model, patch) }
  }
  const r = Plain.apply([], s.look, patch)
  const look = "doc" in r && isLook(r.doc) ? r.doc : undefined
  const problems = look === undefined ? [] : Look.audit(look).filter(Problem.isError)
  if (look === undefined || problems.length > 0 || !Keys.isRec(look) || !Keys.isRec(s.look)) {
    return { problems, error: invalid(problems[0]?.message ?? "the look patch does not apply") }
  }
  return { model: s.model, look, undo: lookBack(s.look, look) }
}
const isLook = /*#__PURE__*/ Schema.is(Look.schema)

const isIndex = (token: string | undefined): boolean => token !== undefined && /^\d+$/.test(token)

/**
 * `a` moved past `b`, both made against one document: a position on the array `b` adds to or removes from shifts
 * (an insert at `b`'s own position goes after it when `after`); undefined when `b` removed what `a` reaches.
 */
const past = (a: Moved, b: Moved, after: boolean): Moved | undefined => {
  const d = b.path.length - 1
  const k = b.path[d]
  const t = a.path[d]
  if (k === undefined || t === undefined || b.op === "replace" || b.path.some((x, i) => i < d && x !== a.path[i])) {
    return a
  }
  const insert = a.op === "add" && a.path.length === b.path.length
  if (!isIndex(k) || !isIndex(t)) return b.op === "remove" && t === k && !insert ? undefined : a
  const [j, n] = [Number(t), Number(k)]
  if (b.op === "remove" && j === n && !insert) return undefined
  const to = b.op === "add" ? (j > n || (j === n && (!insert || after)) ? j + 1 : j) : j > n ? j - 1 : j
  return to === j ? a : { op: a.op, path: a.path.map((x, i) => (i === d ? String(to) : x)) }
}

/** What a patch on the target is written against: the encoded model and its collections, or the look. */
const docOf = <M, E>(live: Live<M, E>, s: State<M>, target: "model" | "look") =>
  target === "look" ? { colls: [], doc: s.look } : {
    colls: Keys.collsOf(Part.catalog(live.diagram)),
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
  if (base === s.version) return patch
  const later = live.landed.filter((l) => l.version > base)
  if (base > s.version) return { at: "", message: `made against version ${base}, past the board's ${s.version}` }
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

/** A patch's paths as positions, each against the document as its operation finds it. */
const positions = (colls: ReadonlyArray<Keys.Coll>, doc: unknown, patch: Patch.Patch): Array<Moved> => {
  let at = doc
  return patch.map((op) => {
    const path = Keys.resolvePath(colls, at, op.path) ?? op.path
    const r = Plain.apply([], at, [{ ...op, path }])
    if ("doc" in r) at = r.doc
    return { op: op.op, path: Keys.tokens(path) }
  })
}

/** Lands a change to the model or the look, after the veto; `record` keeps it for undo. */
const land = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  made: Patch.Patch,
  by: Author,
  record: "do" | "undo" | "redo",
  motion?: Motion.TransitionOptions,
  base?: number
) =>
  live.lock.withPermit(Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(live.ref)
    const patch = since(live, s, target, made, base)
    if ("message" in patch) {
      const problems = [{ code: "wrong-value", severity: "error", ...patch }] as const
      yield* tell(live, { _tag: "Refused", patch: made, problems, by })
      return yield* Effect.fail(invalid(patch.message, patch.at))
    }
    const next = apply(live, s, target, patch)
    if ("error" in next) {
      yield* tell(live, { _tag: "Refused", patch, problems: next.problems, by })
      return yield* Effect.fail(next.error)
    }
    const accept = live.options.accept
    if (accept !== undefined && !(yield* accept({ target, patch, by, next: next.model }))) {
      yield* tell(live, { _tag: "Refused", patch, problems: [], by })
      return yield* Effect.fail(invalid("the page refused the change"))
    }
    const { colls, doc } = docOf(live, s, target)
    live.landed.push({ version: s.version + 1, target, ops: positions(colls, doc, patch) })
    if (live.landed.length > (live.options.history ?? 100)) live.landed.shift()
    if (record === "do") live.undone.length = 0
    const stack = record === "undo" ? live.undone : live.done
    stack.push({ redo: patch, undo: next.undo, target })
    if (live.done.length > (live.options.history ?? 100)) live.done.shift()
    const drawn = target === "look" && Look.affects(s.look, next.look) === "paint"
      ? { scene: Scene.repaint(s.scene, next.look), problems: s.problems }
      : yield* draw(live, next.model, next.look, s.width, s.scene)
    const version = s.version + 1
    yield* SubscriptionRef.set(live.ref, {
      ...s,
      model: next.model,
      look: next.look,
      version,
      scene: drawn.scene,
      problems: drawn.problems,
      drag: undefined,
      canUndo: live.done.length > 0,
      canRedo: live.undone.length > 0
    })
    yield* play(live, () => drawn.scene, motion)
    yield* tell(live, { _tag: target === "model" ? "Edited" : "Restyled", version, patch, by })
    yield* tell(live, { _tag: "Drawn", version, provisional: false })
    return version
  }))

const CENTRE: Core.Grab = { u: 0.5, v: 0.5, end: undefined }

/** The part's drag for a press at `at`, as `Drag.start` builds it; undefined when it reaches no state. */
const pressed = <M, E>(live: Live<M, E>, s: State<M>, part: string, at: Scene.Point): Core.Node<M> | undefined => {
  const ref = Part.fromKey(part)
  if (ref._tag === "None") return undefined
  const grab = Engine.grabAt(live.diagram, s.scene, ref.value, at)
  const spec = Engine.specFor(live.diagram, { drag: live.options.drag }, grab)(s.model, s.scene, part)
  return Core.reach(spec).length > 0 ? spec : undefined
}

/** Whether a part moves, pressed at its centre; kept per scene, so a walk tests each part once while it is drawn. */
const movable = <M, E>(live: Live<M, E>, s: State<M>, part: string): boolean => {
  const known = live.moves.get(s.scene) ?? new Map<string, boolean>()
  live.moves.set(s.scene, known)
  const was = known.get(part)
  if (was !== undefined) return was
  const moves = pressed(live, s, part, Core.grabIn(s.scene, part, CENTRE) ?? { x: 0, y: 0 }) !== undefined
  known.set(part, moves)
  return moves
}

/** A drag frame: a change of state plays from the scene on screen, the part held at the pointer throughout. */
const show = <M, E>(live: Live<M, E>, h: Held<M>, frame: Drag.Frame) =>
  Effect.gen(function*() {
    const branched = h.frame !== undefined && frame.choice?.key !== h.frame.choice?.key
    h.frame = frame
    yield* update(live, (s) => ({ ...s, drag: { part: h.part, frame } }))
    const motion = h.session === undefined ? undefined : Core.transitions(Core.nodeOf(h.session.spec)).branch
    // While a change plays, its next frame shows the part at the pointer.
    if (branched) yield* play(live, () => h.frame?.scene ?? frame.scene, { duration: 120, ...motion }, h.part)
    else if (live.play === undefined) yield* emit(live, frame.scene)
  })

/** Starts the held part's drag session, in a scope of its own that the drag's end closes. */
const begin = <M, E>(live: Live<M, E>, h: Held<M>, s: State<M>) =>
  Effect.gen(function*() {
    const part = Part.fromKey(h.part)
    if (part._tag === "None") return
    const scope = yield* Scope.make()
    h.scope = scope
    const options = { drag: live.options.drag, draw: { look: s.look, width: s.width } }
    const built = h.start === s.scene ? h.spec : undefined
    const drew = () => {
      live.cost.draws++
    }
    const session = yield* Engine.start(live.diagram, s.model, s.scene, part.value, h.from, options, built, drew).pipe(
      Scope.provide(scope),
      Effect.provideContext(live.services)
    )
    h.session = session
    yield* show(live, h, yield* SubscriptionRef.get(session.frame))
  })

/** Ends the drag: a drop lands through `accept` and travels to its place; a cancel puts the part back. */
const end = <M, E>(live: Live<M, E>, h: Held<M>, how: "drop" | "cancel") =>
  Effect.gen(function*() {
    live.held = undefined
    const session = h.session
    const choice = session === undefined
      ? undefined
      : how === "drop"
      ? yield* session.drop
      : yield* Effect.as(session.cancel, undefined)
    if (h.scope !== undefined) yield* Scope.close(h.scope, Exit.void)
    yield* update(live, (s) => ({ ...s, drag: undefined }))
    if (session === undefined) return
    const motion = Core.transitions(Core.nodeOf(session.spec)).drop
    const landed = choice === undefined
      ? undefined
      : yield* Effect.exit(land(live, "model", choice.patch, "user", "do", motion))
    if (landed === undefined || !Exit.isSuccess(landed)) yield* play(live, () => h.start, motion)
  })

const key = <M, E>(live: Live<M, E>, input: Extract<Input, { readonly _tag: "Key" }>, s: State<M>) =>
  Effect.gen(function*() {
    const h = live.held
    if (input.key === "Escape") {
      return yield* h === undefined ? update(live, (x) => ({ ...x, selection: [] })) : end(live, h, "cancel")
    }
    if (input.key === "Space" || input.key === "Enter") {
      if (h !== undefined) return yield* end(live, h, "drop")
      const part = s.selection[0]
      const at = part === undefined ? undefined : Core.grabIn(s.scene, part, CENTRE)
      const spec = part === undefined || at === undefined ? undefined : pressed(live, s, part, at)
      if (part === undefined || at === undefined || spec === undefined) return
      const held: Held<M> = {
        part,
        pointer: -1,
        from: at,
        start: s.scene,
        spec,
        was: false,
        session: undefined,
        scope: undefined,
        frame: undefined
      }
      live.held = held
      return yield* begin(live, held, s)
    }
    if (h?.session !== undefined && input.key !== "Tab" && input.key !== "Home" && input.key !== "End") {
      const to = Core.towards(h.session.memory(), h.frame?.pointer ?? h.from, DIRS[input.key], input.shift === true)
      if (to !== undefined) yield* show(live, h, yield* h.session.move(to))
      return
    }
    // With nothing held, the keys walk the parts that move, in order, and stop at an end. A part is tested when the
    // walk reaches it: from the selection on, or from an end (Home, End, or a selection that does not move).
    const parts = partsOf(s.scene)
    const selected = s.selection[0]
    const from = selected === undefined ? -1 : parts.indexOf(selected)
    const back = input.key === "ArrowUp" || input.key === "ArrowLeft" || input.key === "End"
    const on = selected !== undefined && from >= 0 && input.key !== "Home" && input.key !== "End" &&
      movable(live, s, selected)
    let i = on ? from + (back ? -1 : 1) : back ? parts.length - 1 : 0
    for (let p = parts[i]; p !== undefined && !movable(live, s, p); p = parts[i]) i += back ? -1 : 1
    const next = parts[i]
    if (next !== undefined && next !== s.selection[0]) yield* update(live, (x) => ({ ...x, selection: [next] }))
  })

const hover = <M, E>(live: Live<M, E>, s: State<M>, part: string | undefined) =>
  part === s.hover
    ? Effect.void
    : Effect.andThen(
      update(live, (x) => ({ ...x, hover: part })),
      tell(live, { _tag: "Hovered", part })
    )

/** One input, in order: a press holds a part, a move past the slop starts its drag, a release drops it. */
const handle = <M, E>(live: Live<M, E>, input: Input) =>
  Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(live.ref)
    const h = live.held
    if (input._tag === "Key") return yield* key(live, input, s)
    const mine = h !== undefined && h.pointer === input.pointer
    switch (input._tag) {
      case "Down": {
        if (h !== undefined) return
        const part = pressedAt(s.scene, input.at)
        const spec = part === undefined ? undefined : pressed(live, s, part, input.at)
        const was = part !== undefined && s.selection.length === 1 && s.selection[0] === part
        if (part === undefined || spec === undefined) {
          // A part that does not move is pinned by a press where the page allows it, and let go by the next.
          const pin = live.options.pin === true && part !== undefined && !was ? [part] : []
          return yield* update(live, (x) => ({ ...x, selection: pin }))
        }
        live.cost.reached = Core.reach(spec).length
        live.held = {
          part,
          pointer: input.pointer,
          from: input.at,
          start: s.scene,
          spec,
          was,
          session: undefined,
          scope: undefined,
          frame: undefined
        }
        return yield* update(live, (x) => ({ ...x, selection: [part] }))
      }
      case "Move":
        if (h === undefined) return yield* hover(live, s, Scene.hit(s.scene, input.at)?.part)
        if (!mine) return
        if (h.session === undefined && Core.hyp(input.at, h.from) > SLOP) yield* begin(live, h, s)
        if (h.session !== undefined) yield* show(live, h, yield* h.session.move(input.at))
        return
      case "Up":
        if (mine && h.session !== undefined) return yield* end(live, h, "drop")
        if (mine) live.held = undefined
        if (mine && live.options.pin === true && h.was) yield* update(live, (x) => ({ ...x, selection: [] }))
        return
      case "Cancel":
        if (mine) return yield* end(live, h, "cancel")
        if (h === undefined) yield* hover(live, s, undefined)
    }
  })

/** A press's part: the mark under it, else the nearest whose 24 px press plate holds the point. */
export const pressedAt = (scene: Scene.Scene, at: Scene.Point): string | undefined => {
  const under = Scene.hit(scene, at)?.part
  const r = PLATE / 2 / (scene.fit.scale || 1)
  if (under !== undefined) return under
  for (const { mark } of Scene.near(scene, at, r)) {
    if (mark.part === undefined || mark.role === "decoration") continue
    const b = Scene.bounds([mark])
    const plate = Math.abs(at.x - b.x - b.width / 2) <= Math.max(b.width / 2, r) &&
      Math.abs(at.y - b.y - b.height / 2) <= Math.max(b.height / 2, r)
    if (plate || (mark._tag === "Path" && !mark.outline.closed)) return mark.part
  }
  return undefined
}

/** What a view reads that `Board` does not declare: the scene on screen, every form with no width, what moves. */
export interface Viewed {
  readonly state: () => State<unknown>
  readonly onScreen: () => Scene.Scene
  /** Every change of state and every frame. */
  readonly changes: Stream.Stream<unknown>
  /** One drawing per form range, for a board given no width (memoized per model and look). */
  readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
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
): Effect.Effect<{ readonly board: Board<M>; readonly idle: () => boolean }, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const services = yield* Effect.context<Text.TextMetrics>()
    const look = options.look ?? Look.standard
    const first = yield* Diagram.draw(diagram)(model, { look, width: options.width })
    const live: Live<M, E> = {
      diagram,
      options,
      services,
      ref: yield* SubscriptionRef.make<State<M>>({
        model,
        look,
        width: options.width,
        version: 0,
        scene: first.scene,
        problems: first.problems,
        selection: [],
        drag: undefined,
        hover: undefined,
        canUndo: false,
        canRedo: false
      }),
      events: yield* PubSub.unbounded<Event>(),
      frames: yield* PubSub.unbounded<Scene.Scene>(),
      playing: yield* FiberHandle.make<void, never>(),
      lock: yield* Semaphore.make(1),
      done: [],
      undone: [],
      onScreen: first.scene,
      log,
      held: undefined,
      sizes: {},
      landed: [],
      moves: new WeakMap(),
      cost: { draws: 0, reached: 0 },
      pending: 0,
      play: undefined,
      busy: false
    }
    const mailbox = yield* Queue.unbounded<Input>()
    const resizing = yield* FiberHandle.make<void, never>()
    const next = Effect.flatMap(Queue.take(mailbox), (input) =>
      Effect.ensuring(
        handle(live, input),
        Effect.sync(() => {
          live.pending -= 1
        })
      ))
    yield* Effect.forkScoped(Effect.forever(next))
    const back = (from: Array<Step>, record: "undo" | "redo") =>
      Effect.suspend(() => {
        const last = from.pop()
        return last === undefined ? Effect.void : Effect.ignore(land(live, last.target, last.undo, record, record))
      })
    // A newer size interrupts the stale layout: one re-form at a time, the latest wins.
    const reform = (width: number, measured?: Readonly<Record<string, Size>>) =>
      live.lock.withPermit(Effect.gen(function*() {
        if (measured !== undefined) live.sizes = measured
        const s = yield* SubscriptionRef.get(live.ref)
        const drawn = yield* draw(live, s.model, s.look, width, s.scene)
        yield* SubscriptionRef.set(live.ref, { ...s, width, scene: drawn.scene, problems: drawn.problems })
        // The first width a view measures re-forms at once: its page showed that form already, by container queries.
        yield* s.width === undefined
          ? Effect.andThen(FiberHandle.clear(live.playing), emit(live, drawn.scene))
          : play(live, () => drawn.scene)
        yield* tell(live, { _tag: "Drawn", version: s.version, provisional: false })
      }))
    const board: Board<M> = {
      state: live.ref,
      frames: Stream.fromPubSub(live.frames),
      events: Stream.fromPubSub(live.events),
      edit: (patch, o) => land(live, "model", patch, o?.by ?? "user", "do", undefined, o?.base),
      restyle: (patch, o) => land(live, "look", patch, o?.by ?? "user", "do", undefined, o?.base),
      undo: back(live.done, "undo"),
      redo: back(live.undone, "redo"),
      select: (ids) => update(live, (s) => ({ ...s, selection: ids })),
      input: (event) =>
        Effect.suspend(() => {
          live.pending += 1
          return Effect.asVoid(Queue.offer(mailbox, event))
        }),
      resize: (width, measured) =>
        FiberHandle.run(resizing, reform(width, measured)).pipe(Effect.flatMap(Fiber.await), Effect.asVoid),
      snapshot: Effect.map(SubscriptionRef.get(live.ref), (s) => ({
        model: s.model,
        version: s.version,
        problems: s.problems,
        description: diagram.describe?.(s.model) ?? "",
        svg: Svg.write(s.scene)
      }))
    }
    const idle = () => live.pending === 0 && !live.busy && (live.held?.session?.idle() ?? true)
    const now = () => SubscriptionRef.getUnsafe(live.ref)
    let forms: readonly [State<M>, ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>] | undefined
    viewed.set(board, {
      state: now,
      onScreen: () => live.onScreen,
      changes: Stream.merge(SubscriptionRef.changes(live.ref), Stream.fromPubSub(live.frames)),
      forms: () => {
        const s = now()
        if (forms?.[0].model !== s.model || forms[0].look !== s.look) {
          const all = Diagram.responsive(diagram)(s.model, { look: s.look, min: 320, max: 1440 })
          const drawn = Effect.runSync(Effect.provideContext(all, services))
          forms = [s, drawn.map(({ from, drawn }) => ({ from, scene: drawn.scene }))]
        }
        return forms[1]
      },
      moves: (part) => movable(live, now(), part),
      pin: options.pin === true,
      cost: () => ({ ...live.cost })
    })
    return { board, idle }
  })
