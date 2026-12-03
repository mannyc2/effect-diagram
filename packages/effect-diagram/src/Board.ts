/**
 * A board is a live diagram session, headless: state in a SubscriptionRef, an unbounded mailbox that never drops a
 * pointer event, a PubSub of events, and a stream of frames. Every change, to the model or to the look, is a Patch;
 * undo applies the inverse; the page may veto any change before it lands.
 *
 * The session needs no DOM and no Effect UI, so it lives outside `effect-diagram/ui`, which renders it
 * (`BoardView`); `TestSession` in `effect-diagram/testing` drives it on the TestClock.
 *
 * Keyboard: with nothing held, the arrow keys, Home and End walk the parts that move, in order (nodes and groups
 * before lines), and stop at an end. Space or Enter picks the part up; then the arrows go to the next target in
 * their direction (a `vary` is nudged by its step, five times with Shift), Space drops and Escape cancels.
 *
 * A pointer drag past the 3 px slop starts a `Drag.start` session in the board's scope, with the type's drags and
 * the page's `drag` over them. Its frames are the board's while it lasts, a change of state playing from the scene
 * on screen; a release drops through `accept` like any edit and the drop travels to its place, and Escape or a
 * pointer cancel puts the start state back, the part travelling home. Changes play for 200 ms on the Clock (a
 * page or a test that keeps the clock steps them), and at once for a reader who asks for less motion.
 *
 * Sources: d3 (session with SubscriptionRef, mailbox, PubSub, versioned patches, veto, restyle by patch, resize
 * re-forms), d2 (drag states drive gestures), d4 (snapshot for agents), s1 (the session), today's board (motion).
 *
 * @since 1.0.0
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
import * as Diagram from "./Diagram.ts"
import type * as Drag from "./Drag.ts"
import * as Core from "./internal/drag.ts"
import * as Engine from "./internal/dragStart.ts"
import * as Keys from "./internal/keys.ts"
import * as Plain from "./internal/patch.ts"
import type * as Layout from "./Layout.ts"
import * as Look from "./Look.ts"
import * as Motion from "./Motion.ts"
import * as Part from "./Part.ts"
import * as Patch from "./Patch.ts"
import * as Problem from "./Problem.ts"
import * as Scene from "./Scene.ts"
import * as Svg from "./Svg.ts"
import type * as Text from "./Text.ts"

/** Who made a change: "user", "agent:<name>", "fix", "undo". */
export type Author = string

export interface State<M> {
  readonly model: M
  readonly look: Look.Look
  readonly width: number | undefined
  readonly version: number
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly selection: ReadonlyArray<string>
  /** The drag in progress: the part, and what the drag shows (the state a drop lands on, its scene, how much is drawn). */
  readonly drag: { readonly part: string; readonly frame: Drag.Frame } | undefined
  /** The part under a mouse that holds nothing. */
  readonly hover: string | undefined
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export type Event =
  | { readonly _tag: "Edited"; readonly version: number; readonly patch: Patch.Patch; readonly by: Author }
  | { readonly _tag: "Restyled"; readonly version: number; readonly patch: Patch.Patch; readonly by: Author }
  | {
    readonly _tag: "Refused"
    readonly patch: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly by: Author
  }
  | { readonly _tag: "Drawn"; readonly version: number; readonly provisional: boolean }
  /** The part under the mouse changed: told once per change. */
  | { readonly _tag: "Hovered"; readonly part: string | undefined }

/** A pointer or key event in scene coordinates. */
export type Input =
  | { readonly _tag: "Down" | "Move" | "Up" | "Cancel"; readonly at: Scene.Point; readonly pointer: number }
  | {
    readonly _tag: "Key"
    readonly key:
      | "Space"
      | "Enter"
      | "Escape"
      | "ArrowUp"
      | "ArrowDown"
      | "ArrowLeft"
      | "ArrowRight"
      | "Tab"
      | "Home"
      | "End"
    /** With Shift, an arrow nudges a `vary` five steps. */
    readonly shift?: boolean | undefined
  }

/** What an agent sees when it looks. */
export interface Snapshot {
  readonly model: unknown
  readonly version: number
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly description: string
  readonly svg: string
}

/** A part's size as the page measured it (a card's own content), in CSS px. */
export interface Size {
  readonly width?: number | undefined
  readonly height?: number | undefined
}

export interface Board<M> {
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  /** One scene per frame: edits, drops and re-forms transition from the scene on screen. */
  readonly frames: Stream.Stream<Scene.Scene>
  readonly events: Stream.Stream<Event>
  /** Applies a patch made against `base`; resolves with the new version when drawn. */
  readonly edit: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** Applies a patch to the look, checked by `Look.schema` and `Look.audit`; repaints without layout when it can. */
  readonly restyle: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly undo: Effect.Effect<void>
  readonly redo: Effect.Effect<void>
  readonly select: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  /** Feeds a pointer or key event to the drag fold; never dropped, never blocks. */
  readonly input: (event: Input) => Effect.Effect<void>
  /**
   * The box changed: re-forms for the new width, each card at least as big as the page measured it (by part key);
   * a newer size interrupts the stale layout.
   */
  readonly resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot>
}

export interface Options<M> {
  readonly look?: Look.Look | undefined
  /** The room in CSS px; with none, the look's reading width. */
  readonly width?: number | undefined
  readonly animate?: boolean | undefined
  /** Transitions in their reduced form: a change ends at once (R-CHAR-36). Pass the platform's preference. */
  readonly reduced?: boolean | undefined
  readonly history?: number | undefined
  /** The page's drags over the type's: compose, override or replace the generated specs. */
  readonly drag?: Drag.Override<M> | undefined
  /** The page's veto, run before any change lands; a refusal is a `Refused` event. */
  readonly accept?:
    | ((change: {
      readonly target: "model" | "look"
      readonly patch: Patch.Patch
      readonly by: Author
      readonly next: M
    }) => Effect.Effect<boolean>)
    | undefined
}

const SLOP = 3
const DIRS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

const invalid = (message: string) =>
  new Problem.DiagramError({
    reason: new Problem.Invalid({ problems: [{ code: "wrong-value", severity: "error", at: "", message }] })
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

/** The drag the board holds: by a pointer (`pointer` its id) or by the keys (`pointer` -1). */
interface Held<M> {
  readonly part: string
  readonly pointer: number
  readonly from: Scene.Point
  readonly start: Scene.Scene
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
  onScreen: Scene.Scene
  held: Held<M> | undefined
  sizes: Readonly<Record<string, Size>>
}

const draw = <M, E>(live: Live<M, E>, model: M, look: Look.Look, width: number | undefined, previous?: Scene.Scene) =>
  Diagram.draw(live.diagram)(model, { look, width, previous, layout: previous && sized(previous, live.sizes) }).pipe(
    Effect.provideContext(live.services)
  )

const update = <M, E>(live: Live<M, E>, f: (s: State<M>) => State<M>) => SubscriptionRef.update(live.ref, f)

const emit = <M, E>(live: Live<M, E>, scene: Scene.Scene) =>
  Effect.suspend(() => {
    live.onScreen = scene
    return PubSub.publish(live.frames, scene)
  })

/** Plays from the scene on screen to `to()` for the transition's time on the Clock; at once when reduced. */
const play = <M, E>(live: Live<M, E>, to: () => Scene.Scene, motion?: Motion.TransitionOptions, part?: string) =>
  FiberHandle.run(
    live.playing,
    Effect.gen(function*() {
      const target = to()
      if (live.options.animate === false || live.options.reduced === true) return yield* emit(live, target)
      const t = Motion.between(live.onScreen, target, { duration: 200, ...motion })
      const t0 = yield* Clock.currentTimeMillis
      for (let at = 0; at < t.duration; at = (yield* Clock.currentTimeMillis) - t0) {
        yield* emit(live, keep(t.at(at), to(), part))
        yield* Effect.sleep(16)
      }
      yield* emit(live, to())
    })
  ).pipe(Effect.asVoid)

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
const isLook = Schema.is(Look.schema)

/** Lands a change to the model or the look, after the veto; `record` keeps it for undo. */
const land = <M, E>(
  live: Live<M, E>,
  target: "model" | "look",
  patch: Patch.Patch,
  by: Author,
  record: "do" | "undo" | "redo",
  motion?: Motion.TransitionOptions
) =>
  live.lock.withPermit(Effect.gen(function*() {
    const s = yield* SubscriptionRef.get(live.ref)
    const next = apply(live, s, target, patch)
    if ("error" in next) {
      yield* PubSub.publish(live.events, { _tag: "Refused", patch, problems: next.problems, by })
      return yield* Effect.fail(next.error)
    }
    const accept = live.options.accept
    if (accept !== undefined && !(yield* accept({ target, patch, by, next: next.model }))) {
      yield* PubSub.publish(live.events, { _tag: "Refused", patch, problems: [], by })
      return yield* Effect.fail(invalid("the page refused the change"))
    }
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
    yield* PubSub.publish(live.events, { _tag: target === "model" ? "Edited" : "Restyled", version, patch, by })
    yield* PubSub.publish(live.events, { _tag: "Drawn", version, provisional: false })
    return version
  }))

/** Whether a part moves: its spec reaches a state. */
const movable = <M, E>(live: Live<M, E>, s: State<M>, part: string): boolean => {
  const at = Core.grabIn(s.scene, part, { u: 0.5, v: 0.5, end: undefined }) ?? { x: 0, y: 0 }
  const grab = Core.grabOf(s.scene, part, at)
  return Core.reach(Engine.specFor(live.diagram, { drag: live.options.drag }, grab)(s.model, s.scene, part)).length > 0
}

/** A drag frame: a change of state plays from the scene on screen, the part held at the pointer throughout. */
const show = <M, E>(live: Live<M, E>, h: Held<M>, frame: Drag.Frame) =>
  Effect.gen(function*() {
    const branched = h.frame !== undefined && frame.choice?.key !== h.frame.choice?.key
    h.frame = frame
    yield* update(live, (s) => ({ ...s, drag: { part: h.part, frame } }))
    const motion = h.session === undefined ? undefined : Core.transitions(Core.nodeOf(h.session.spec)).branch
    if (branched) yield* play(live, () => h.frame?.scene ?? frame.scene, { duration: 120, ...motion }, h.part)
    else yield* emit(live, frame.scene)
  })

/** Starts the held part's drag session, in a scope of its own that the drag's end closes. */
const begin = <M, E>(live: Live<M, E>, h: Held<M>, s: State<M>) =>
  Effect.gen(function*() {
    const part = Part.fromKey(h.part)
    if (part._tag === "None") return
    const scope = yield* Scope.make()
    h.scope = scope
    const options = { drag: live.options.drag, draw: { look: s.look, width: s.width } }
    const session = yield* Engine.start(live.diagram, s.model, s.scene, part.value, h.from, options).pipe(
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
      const at = part === undefined ? undefined : Core.grabIn(s.scene, part, { u: 0.5, v: 0.5, end: undefined })
      if (part === undefined || at === undefined || !movable(live, s, part)) return
      const held: Held<M> = {
        part,
        pointer: -1,
        from: at,
        start: s.scene,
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
    // With nothing held, the keys walk the parts that move, in order, and stop at an end.
    const list = partsOf(s.scene).filter((p) => movable(live, s, p))
    const at = list.indexOf(s.selection[0] ?? "")
    const back = input.key === "ArrowUp" || input.key === "ArrowLeft"
    const i = input.key === "Home"
      ? 0
      : input.key === "End"
      ? list.length - 1
      : at < 0
      ? (back ? list.length - 1 : 0)
      : at + (back ? -1 : 1)
    const next = list[Math.max(0, Math.min(list.length - 1, i))]
    if (next !== undefined && next !== s.selection[0]) yield* update(live, (x) => ({ ...x, selection: [next] }))
  })

const hover = <M, E>(live: Live<M, E>, s: State<M>, part: string | undefined) =>
  part === s.hover
    ? Effect.void
    : Effect.andThen(
      update(live, (x) => ({ ...x, hover: part })),
      PubSub.publish(live.events, { _tag: "Hovered", part })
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
        const part = h === undefined ? Scene.hit(s.scene, input.at)?.part : undefined
        if (h !== undefined) return
        if (part === undefined || !movable(live, s, part)) return yield* update(live, (x) => ({ ...x, selection: [] }))
        live.held = {
          part,
          pointer: input.pointer,
          from: input.at,
          start: s.scene,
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
        return
      case "Cancel":
        if (mine) return yield* end(live, h, "cancel")
        if (h === undefined) yield* hover(live, s, undefined)
    }
  })

/** A board for a model; it lives as long as the scope. */
export const make =
  <M, E>(diagram: Diagram.Diagram<M, E>) =>
  (model: M, options: Options<M> = {}): Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics> =>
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
        held: undefined,
        sizes: {}
      }
      const mailbox = yield* Queue.unbounded<Input>()
      const resizing = yield* FiberHandle.make<void, never>()
      yield* Effect.forkScoped(Effect.forever(Effect.flatMap(Queue.take(mailbox), (input) => handle(live, input))))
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
          yield* play(live, () => drawn.scene)
          yield* PubSub.publish(live.events, { _tag: "Drawn", version: s.version, provisional: false })
        }))
      return {
        state: live.ref,
        frames: Stream.fromPubSub(live.frames),
        events: Stream.fromPubSub(live.events),
        edit: (patch, o) => land(live, "model", patch, o?.by ?? "user", "do"),
        restyle: (patch, o) => land(live, "look", patch, o?.by ?? "user", "do"),
        undo: back(live.done, "undo"),
        redo: back(live.undone, "redo"),
        select: (ids) => update(live, (s) => ({ ...s, selection: ids })),
        input: (event) => Effect.asVoid(Queue.offer(mailbox, event)),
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
    })
