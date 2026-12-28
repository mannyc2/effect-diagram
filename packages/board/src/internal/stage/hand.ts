/**
 * The hand a board and a stage share: one input at a time, a press holds a part, a move past the slop starts its drag
 * (`Drag.start`, the session in the scope `Host.drag` holds), each move goes to the session and each preview it makes
 * is shown; a release drops it, landing the preview's action, and a cancel or Escape lands nothing. With nothing held,
 * the keys walk the parts that move and Space or Enter picks one up (with Shift, a line by its end `from`, and Shift
 * again, that end held, by its end `to`); held, the arrows move it (`Session.towards`). A change under a drag in hand
 * rebases it, in turn with the inputs. A wheel, a pinch and the keys `+ = - 0` move the camera (`camera.ts`). A drag
 * says aloud how the part is held, each new place its previews show, and how it ended (`../board/words.ts`). What each
 * of the two does of its own is its `Host`.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"
import * as ScopedRef from "effect/ScopedRef"
import * as Stream from "effect/Stream"
import { past } from "../board/space.ts"
import { ended, holding, labelOf } from "../board/words.ts"
import { cameraAfter, type CameraInput, isZoomKey, sceneAt, screenAt } from "./camera.ts"
import * as Pointers from "./pointers.ts"
import {
  type ByTag,
  type CameraOptions,
  hoveredPart,
  type Input,
  type Interaction,
  isInput,
  type Running,
  type Tool
} from "./stageTypes.ts"

type Key = Extract<Input, { readonly _tag: "Key" }>
type Pointer = Extract<Input, { readonly _tag: "Down" | "Move" | "Up" | "Cancel" }>
type End = "from" | "to"
type Motion = Transition.TransitionOptions | undefined

/** A pointer's press, move, release and cancel, each by its own name. */
const { $match: matchPointer } = /*#__PURE__*/ Data.taggedEnum<ByTag<Pointer>>()
const isKey = /*#__PURE__*/ isInput("Key")
const isWheel = /*#__PURE__*/ isInput("Wheel")
const isPinch = /*#__PURE__*/ isInput("Pinch")
const isAbort = /*#__PURE__*/ Data.taggedEnum<Drag.RebaseDecision>().$is("Abort")

/** A state and a drawing of it: what a part's drag is asked of. */
interface Drawn<S> {
  readonly state: S
  readonly scene: Scene.Scene
}

/** What is on screen as an input is handled. */
export interface Now<S, A> extends Drawn<S> {
  /** The state's own drawing: what the keys walk. */
  readonly drawn: Scene.Scene
  /** Grows with each state: a drag made against an older one is rebased. */
  readonly version: number
  /** As a drag reads it: its point the scene point at the view's `(0, 0)`. */
  readonly camera: Camera.Camera
  readonly interaction: Interaction<A>
  /** The part the keys are on: a board's selection, a stage's hover. */
  readonly on: string | undefined
}

/** What a drag in hand moves on as it goes: what it showed and said last, and what its actions apply to. */
export interface DragNow<S, A> {
  readonly shown: Drag.Preview<A>
  /** The words the drag said last: a preview says only new ones. None before its first. */
  readonly said: string | undefined
  /** The state its actions apply to, the press's, then each rebase's, and its drawing. */
  readonly origin: Drawn<S>
}

/**
 * A drag begun: its session (whose scope `Host.drag` holds), the part's name, and what moves on as it goes, in a `Ref`
 * of the drag's own: a change it began plays on to its newest preview after the hand let it go.
 */
export interface Dragging<S, A> {
  readonly session: Drag.Session<S, A>
  readonly label: string
  readonly now: Ref.Ref<DragNow<S, A>>
}

/** A part held: pressed within the slop, and once it moves past it, dragged. */
export interface Held<S, A> {
  /** This hold's own, kept as its fields move on: whether it is still the one in hand (`amendHeld`). */
  readonly id: object
  readonly part: string
  /** The pointer that holds it; none, the keys. */
  readonly pointer: number | undefined
  /** The line's end the keys took it by (D7); none for its body, or a pointer's press. */
  readonly end: End | undefined
  /** The press's sample, in the view's px: where the drag starts. */
  readonly from: Drag.PointerSample
  /** The newest sample sent to the drag: one the hand makes (a key) goes on from it. */
  readonly last: Drag.PointerSample
  /** The camera of the press: a drag keeps it. */
  readonly camera: Camera.Camera
  /** The part's drag for this press, and the scene it was built on. */
  readonly spec: Drag.Spec<S, A>
  readonly start: Scene.Scene
  /** The version the drag's actions are made against: the press's, then each rebase's. */
  readonly baseVersion: number
  readonly drag: Dragging<S, A> | undefined
}

/** What the hand keeps between inputs. */
export interface Hand<S, A> {
  readonly held: Held<S, A> | undefined
  /**
   * Whether the drag let go is ending (its drop landing, or its cancel), its end not yet settled: till then it still
   * shows, whatever lands meanwhile.
   */
  readonly ending: boolean
  /** The pointers followed for the hover: those pressed, and the mouse's last point, where every camera re-hovers. */
  readonly pointers: Pointers.Pointers
  /** The page's tools as they stand (`Options.tools`), each stepped with every input before the hand handles it. */
  readonly tools: ReadonlyArray<Running>
}

/** Where the hand keeps what it holds: its memory, and the scope of the drag in hand, its session in it. */
export interface Holding<S, A> {
  readonly hand: Ref.Ref<Hand<S, A>>
  /** A new drag's scope replaces it, a drag's end closes it. */
  readonly drag: ScopedRef.ScopedRef<Option.Option<Drag.Session<S, A>>>
}

/** What a part's drag is asked of. */
interface Moving<S, A> {
  readonly target: Drag.Target<S, A, unknown, unknown>
  /** Whether an action changes the state. */
  readonly counts: (action: A, state: S) => boolean
}

/** How a part moves, pressed at its middle: under a pointer, and by the keys, which reach only what its drag lists. */
export interface Moves {
  readonly pointer: boolean
  readonly keys: boolean
}

/** What a board and a stage each do of their own as the hand works. */
export interface Host<S, A> extends Holding<S, A>, Moving<S, A> {
  readonly cameraOptions: CameraOptions | undefined
  /** How far a press moves before it drags, in view px: 0 drags at once. */
  readonly slop: number
  /** A press target's least size, in view px: a press beside a small mark or a line goes to it. */
  readonly plate: number
  readonly now: Effect.Effect<Now<S, A>>
  /** How a part moves (`moving`). */
  readonly moves: (drawn: Drawn<S>, part: string) => Moves
  readonly say: (words: string, key: string) => Effect.Effect<void>
  readonly hover: (part: string | undefined) => Effect.Effect<void>
  /** The keys walk to a part, or let go of the one they are on. */
  readonly walk: (part: string | undefined) => Effect.Effect<void>
  /** The camera moved, unless `move` answers the same one, and the hover read again under the mouse. */
  readonly look: (now: Now<S, A>, move: (camera: Camera.Camera) => Camera.Camera) => Effect.Effect<void>
  /** A pointer's press, on `part` where one is there, and the actions it reaches where it is held. */
  readonly press: (pointer: number, part: string | undefined, reached: number | undefined) => Effect.Effect<void>
  /** A pointer's press that began no drag, over: landed, landed by its own release (`lifts`), or cancelled. */
  readonly unpress: (pointer: number, how: "lands" | "lifts" | "goes") => Effect.Effect<void>
  /** A drag is about to begin on what is on screen. */
  readonly begins: Effect.Effect<void>
  readonly start: (options: Drag.StartOptions<S, A>) => Effect.Effect<Drag.Session<S, A>, never, Scope.Scope>
  /** A preview shown, and its words said (`saying`) where they are new; `before`: the one shown last, none at first. */
  readonly show: (
    h: Held<S, A>,
    d: Dragging<S, A>,
    preview: Drag.Preview<A>,
    before: Drag.Preview<A> | undefined,
    saying: Effect.Effect<void>
  ) => Effect.Effect<void>
  /**
   * The drag is over: idle, but for a switch of ends, whose next pick-up goes on from the hold (`switched`). `left`: the
   * part it left, where it is still drawn.
   */
  readonly over: (switching: boolean, left?: Left) => Effect.Effect<void>
  /** Lands a drop's action: whether it did. */
  readonly land: (h: Held<S, A>, d: Dragging<S, A>, action: A, motion: Motion) => Effect.Effect<boolean>
  /** The way back from what a drag that landed nothing showed. */
  readonly back: (d: Dragging<S, A>, motion: Motion) => Effect.Effect<void>
}

/** The part a drag was of: its key as it was held and as a drop left it, and whether the keys held it. */
export interface Left {
  readonly was: string
  readonly part: string
  readonly keys: boolean
}

/** A hand with nothing in it: the tools each started once. */
export const make = <S, A>(tools: ReadonlyArray<Tool> = []): Effect.Effect<Holding<S, A>, never, Scope.Scope> =>
  Effect.all({
    hand: Ref.make<Hand<S, A>>({
      held: undefined,
      ending: false,
      pointers: Pointers.make(),
      tools: Array.map(tools, (t) => t.start())
    }),
    drag: ScopedRef.make((): Option.Option<Drag.Session<S, A>> => Option.none())
  }, { concurrency: 1 })

/** Some fields of the hand's memory replaced, in one step. */
export const amend = <S, A>(hold: Pick<Holding<S, A>, "hand">, fields: Partial<Hand<S, A>>): Effect.Effect<void> =>
  Ref.update(hold.hand, (a) => ({ ...a, ...fields }))

/** The part in hand, or none. */
export const heldOf = <S, A>(hold: Pick<Holding<S, A>, "hand">): Effect.Effect<Held<S, A> | undefined> =>
  Effect.map(Ref.get(hold.hand), (a) => a.held)

/** Some fields of a hold replaced, in one step, where it is still the one in hand; whether it is. */
const amendHeld = <S, A>(host: Holding<S, A>, h: Held<S, A>, fields: Partial<Held<S, A>>): Effect.Effect<boolean> =>
  Ref.modify(host.hand, (a) => a.held?.id === h.id ? [true, { ...a, held: { ...a.held, ...fields } }] : [false, a])

/** The part in hand let go, a drag `ending` from the same step where asked; the hold, as it stood. */
const letGo = <S, A>(hold: Holding<S, A>, ending = false): Effect.Effect<Held<S, A> | undefined> =>
  Ref.modify(hold.hand, (a) => [a.held, {
    ...a,
    held: undefined,
    ending: a.ending || (ending && a.held?.drag !== undefined)
  }])

const closed = <S, A>(hold: Holding<S, A>) => ScopedRef.set(hold.drag, Effect.succeedNone)

/** The part in hand let go, its drag's scope closed with it: nothing landed, shown or said. */
export const abort = <S, A>(hold: Holding<S, A>): Effect.Effect<void> =>
  Effect.flatMap(letGo(hold), (h) => (h?.drag === undefined ? Effect.void : closed(hold)))

// ── Parts ───────────────────────────────────────────────────────────────────────

/** The parts in walking order: nodes and groups before edges, no decoration, by mark `role` (#16). */
const partsOf = (scene: Scene.Scene): Array<string> => {
  const all = Array.filter([...Drag.mainMarks(scene)], ([, m]) => m.role !== "decoration")
  const edges = Array.filter(all, ([, m]) => m.role === "edge")
  return Array.map([...Array.filter(all, ([, m]) => m.role !== "edge"), ...edges], ([p]) => p)
}

/** The middle of a part's main mark: where the keys pick the part up, and a press tests whether it moves. */
export const middle = (scene: Scene.Scene, part: string): Scene.Point | undefined => {
  const m = Drag.mainMarks(scene).get(part)
  if (m === undefined) return undefined
  const b = Scene.bounds([m])
  return { x: b.x + 0.5 * b.width, y: b.y + 0.5 * b.height }
}

/**
 * The part's drag for a press at `at`, how many actions it reaches, and whether one of them counts, which is what the
 * keys can do; none where it leads nowhere: none counts, and no `vary` takes the part through numbers between them.
 */
const pressed = <S, A>(host: Moving<S, A>, { scene, state }: Drawn<S>, part: string, at: Scene.Point) => {
  const spec = host.target.specAt(state, scene, part, at)
  const reached = Drag.reach(spec, host.target)
  const keys = Array.some(reached, (action) => host.counts(action, state))
  return keys || Drag.varies(spec) ? { spec, reached: reached.length, keys } : undefined
}

/**
 * How a part moves. One that the state's drawing has not, as a view shows it under a drag or a clip, doesn't, and the
 * target isn't asked of it. Kept while a state is drawn, so a view that asks of every mark it draws, or a walk, tests
 * each part once.
 */
export const moving = <S, A>(host: Moving<S, A>): (drawn: Drawn<S>, part: string) => Moves => {
  const kept = new WeakMap<Scene.Scene, { readonly state: S; readonly parts: Map<string, Moves> }>()
  const tested = (drawn: Drawn<S>, part: string): Moves => {
    const at = middle(drawn.scene, part)
    const found = at === undefined ? undefined : pressed(host, drawn, part, at)
    return { pointer: found !== undefined, keys: found?.keys === true }
  }
  return (drawn, part) => {
    const was = kept.get(drawn.scene)
    const known = was?.state === drawn.state ? was : { state: drawn.state, parts: new Map<string, Moves>() }
    kept.set(drawn.scene, known)
    const moves = known.parts.get(part) ?? tested(drawn, part)
    known.parts.set(part, moves)
    return moves
  }
}

/** A press's part: the mark under it, else the nearest whose press plate, `plate` px at least, holds the point. */
const pressedAt = (scene: Scene.Scene, at: Scene.Point, plate: number): string | undefined => {
  const under = Option.getOrUndefined(Scene.hit(scene, at))?.part
  if (under !== undefined || plate === 0) return under
  const r = plate / 2 / (scene.fit.scale || 1)
  for (const { mark } of Scene.near(scene, at, r)) {
    if (mark.part === undefined || mark.role === "decoration") continue
    const b = Scene.bounds([mark])
    if (
      (Math.abs(at.x - b.x - b.width / 2) <= Math.max(b.width / 2, r) &&
        Math.abs(at.y - b.y - b.height / 2) <= Math.max(b.height / 2, r)) ||
      Scene.isLine(mark)
    ) return mark.part
  }
  return undefined
}

// ── A drag ──────────────────────────────────────────────────────────────────────

/**
 * A preview shown, and its words said where they are new: those of the place a drop would land on (none where nobody
 * gave any), else how the part is held, by its body or by the end the keys took.
 */
const show = <S, A>(host: Host<S, A>, h: Held<S, A>, d: Dragging<S, A>, preview: Drag.Preview<A>, first = false) =>
  Effect.gen(function*() {
    const said = Option.isNone(preview.choice) ? holding(d.label, h.end) : preview.label
    const was = yield* Ref.getAndUpdate(d.now, (now) => ({ ...now, shown: preview, said }))
    const saying = said === was.said ? Effect.void : host.say(said, "drag")
    yield* host.show(h, d, preview, first ? undefined : was.shown, saying)
  })

/** A preview from the session, shown while its drag is the one in hand and it is not the one shown. */
const shown = <S, A>(host: Host<S, A>, d: Dragging<S, A>) => (preview: Drag.Preview<A>) =>
  Effect.gen(function*() {
    const h = yield* heldOf(host)
    if (h === undefined || h.drag !== d || preview === (yield* Ref.get(d.now)).shown) return
    yield* show(host, h, d, preview)
  })

/**
 * Starts the held part's drag on the scene on screen: its session in a new scope (closing any before it), its first
 * preview shown, and its previews as they come. A re-form that let the part go as its drag started leaves no drag to
 * show.
 */
const begin = <S, A>(host: Host<S, A>, h: Held<S, A>) =>
  ScopedRef.set(
    host.drag,
    Effect.gen(function*() {
      yield* host.begins
      const { scene, state, version } = yield* host.now
      const session = yield* host.start({
        state,
        scene,
        part: h.part,
        pointer: h.from,
        camera: h.camera,
        // The press's spec, built to test it, when the scene is still the one pressed.
        spec: h.start === scene ? h.spec : undefined
      })
      const first = yield* session.latest
      const now = yield* Ref.make<DragNow<S, A>>({ shown: first, said: undefined, origin: { state, scene } })
      const d: Dragging<S, A> = { session, label: labelOf(scene, h.part), now }
      // The drag's actions are made against the state it started on, which holds every change that landed while the
      // part was pressed. One that lands while it starts finds it not yet dragging: its first show asks its rebase.
      if (!(yield* amendHeld(host, h, { drag: d, baseVersion: version }))) {
        yield* Effect.ignore(session.cancel)
        return Option.none()
      }
      yield* show(host, h, d, first, true)
      yield* Effect.forkScoped(Stream.runForEach(session.previews, shown(host, d)))
      return Option.some(session)
    })
  )

/** A drag over: its end settled, its scope closed, and its part, keyed `part` now, left where it is still drawn. */
const over = <S, A>(host: Host<S, A>, h: Held<S, A>, part = h.part, switching = false) =>
  Effect.gen(function*() {
    yield* amend(host, { ending: false })
    yield* closed(host)
    const drawn = Drag.mainMarks((yield* host.now).drawn).has(part)
    yield* host.over(switching, drawn ? { was: h.part, part, keys: h.pointer === undefined } : undefined)
  })

/** The held part's key once a drop has landed `action` on `state` (`Target.heldAfter`). */
const keyAfter = <S, A>({ target }: Host<S, A>, h: Held<S, A>, action: A, state: S): string => {
  const ends = target.hasEnds?.(h.part, state)
  const body = target.hasBody?.(h.part, state)
  const grab = Drag.grabOf(h.start, h.part, sceneAt(h.camera, h.from.at), ends, body)
  return target.heldAfter?.(h.part, action, grab, state) ?? h.part
}

/**
 * Ends the drag, which shows till its end is settled (`Hand.ending`): a drop lands its action; a cancel, or a drop on
 * nothing or refused, lands nothing and plays back. Which it was is said, but for a switch of ends, a cancel the next
 * pick-up speaks for. A pointer's press not yet dragging lands or goes.
 */
const end = <S, A>(host: Host<S, A>, how: "drop" | "cancel" | "switch") =>
  Effect.gen(function*() {
    const h = yield* letGo(host, true)
    const d = h?.drag
    if (h === undefined || d === undefined) {
      if (h?.pointer !== undefined) yield* host.unpress(h.pointer, how === "cancel" ? "goes" : "lands")
      return
    }
    const decided = Effect.gen(function*() {
      const motion = Drag.transitions(yield* d.session.spec).drop
      const action = how === "drop" ? yield* d.session.drop : yield* Effect.as(d.session.cancel, Option.none<A>())
      const { origin } = yield* Ref.get(d.now)
      const landed = Option.isSome(action) && (yield* host.land(h, d, action.value, motion))
      return { motion, landed, part: landed ? keyAfter(host, h, action.value, origin.state) : h.part }
    })
    const { landed, motion } = yield* Effect.onExit(
      decided,
      (exit) => over(host, h, Exit.isSuccess(exit) ? exit.value.part : h.part, how === "switch")
    )
    if (how !== "switch") yield* host.say(ended(d.label, landed), "drag")
    if (!landed) yield* host.back(d, motion)
  })

/**
 * The drag in hand taken on to the state `now` as `decide` says (`Session.rebase`), its actions made against it from
 * then on; ended, nothing landed and the part said put back, where it aborts or there is no `decide`.
 */
export const rebase = <S, A>(
  host: Host<S, A>,
  now: Drawn<S> & { readonly version: number },
  decide: ((held: Drag.Held<A>) => Drag.RebaseDecision) | undefined
) =>
  Effect.gen(function*() {
    const h = yield* heldOf(host)
    const d = h?.drag
    if (h === undefined || d === undefined || h.baseVersion === now.version) return
    const motion = Drag.transitions(yield* d.session.spec).drop
    const rebased = decide === undefined ? undefined : yield* d.session.rebase(now.state, now.scene, { decide })
    if (rebased !== undefined && !isAbort(rebased.decision)) {
      yield* Ref.update(d.now, (was) => ({ ...was, origin: { state: now.state, scene: now.scene } }))
      return yield* amendHeld(host, h, { baseVersion: now.version })
    }
    yield* letGo(host)
    if (rebased === undefined) yield* Effect.ignore(d.session.cancel)
    yield* over(host, h)
    yield* host.say(ended(d.label, false), "drag")
    yield* host.back(d, motion)
  })

/** A sample sent to the drag in hand, kept as the newest unless one after it was sent already. */
const moved = <S, A>(host: Host<S, A>, h: Held<S, A> | undefined, sample: Drag.PointerSample) =>
  h?.drag === undefined ? Effect.void : Effect.andThen(
    amendHeld(host, h, { last: sample.seq < h.last.seq ? h.last : sample }),
    h.drag.session.move(sample)
  )

const hold = <S, A>(
  host: Host<S, A>,
  { camera, scene, version }: Now<S, A>,
  press: Pick<Held<S, A>, "part" | "pointer" | "end" | "from" | "spec">
) => {
  const held = { ...press, id: {}, last: press.from, camera, start: scene, baseVersion: version, drag: undefined }
  return Effect.as(amend(host, { held }), held)
}

// ── Keys ────────────────────────────────────────────────────────────────────────

/** The arrows' directions, in view px. */
const DIRS: Partial<Record<string, Scene.Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

/**
 * With nothing held, the keys walk the parts they can move, in order: Tab, ArrowDown and ArrowRight to the next, Shift+Tab,
 * ArrowUp and ArrowLeft to the one before, Home to the first, End to the last; no wrap at either end.
 */
const walk = <S, A>(host: Host<S, A>, { drawn: scene, on, state }: Now<S, A>, key: Key["key"], shift: boolean) => {
  const movable = (part: string) => host.moves({ state, scene }, part).keys
  const parts = partsOf(scene)
  const back = key === "ArrowUp" || key === "ArrowLeft" || key === "End" || (key === "Tab" && shift)
  const step = back ? -1 : 1
  const from = on === undefined || key === "Home" || key === "End" || !movable(on)
    ? -1
    : parts.indexOf(on)
  let i = from >= 0 ? from + step : back ? parts.length - 1 : 0
  for (let p = parts[i]; p !== undefined && !movable(p); p = parts[i]) i += step
  const next = parts[i]
  return next === undefined || next === on ? Effect.void : host.walk(next)
}

/**
 * `part` picked up by the keys, its drag begun at once: a line by `end`, as a press in that end's zone takes it, else
 * by its middle.
 */
const pickUp = <S, A>(host: Host<S, A>, now: Now<S, A>, part: string | undefined, by: End | undefined) =>
  Effect.gen(function*() {
    if (part === undefined || !host.moves(now, part).keys) return
    const at = by === undefined ? middle(now.scene, part) : Drag.grabPoint(now.scene, part, { _tag: "End", end: by })
    if (at === undefined) return
    const from = Drag.sample(screenAt(now.camera, at), 0, yield* Clock.currentTimeMillis)
    const spec = host.target.specAt(now.state, now.scene, part, at)
    yield* begin(host, yield* hold(host, now, { part, pointer: undefined, end: by, from, spec }))
  })

/**
 * Shift with Space or Enter, a line held by an end the keys took: let go unsaid, landing nothing, and picked up by its
 * other end (D7), the interaction going straight from the one hold to the other; idle where the other end can't be
 * taken.
 */
const switched = <S, A>(host: Host<S, A>, h: Held<S, A>, by: End) =>
  Effect.ensuring(
    Effect.andThen(
      end(host, "switch"),
      Effect.flatMap(host.now, (now) => pickUp(host, now, h.part, by === "from" ? "to" : "from"))
    ),
    Effect.flatMap(heldOf(host), (now) => (now === undefined ? host.over(false) : Effect.void))
  )

/** An arrow with a part held: the drag moved to the nearest target that way (`Session.towards`), in the view's px. */
const nudge = <S, A>(host: Host<S, A>, h: Held<S, A>, input: Key) =>
  Effect.gen(function*() {
    const dir = DIRS[input.key]
    if (h.drag === undefined || dir === undefined) return
    const to = h.drag.session.towards(h.last.at, dir, input.shift === true)
    if (Option.isSome(to)) yield* moved(host, h, Drag.sample(to.value, h.last.seq + 1, yield* Clock.currentTimeMillis))
  })

/** A wheel, a pinch or a zoom key moves the camera; it holds still while a part is in hand. */
const look = <S, A>(host: Host<S, A>, now: Now<S, A>, input: CameraInput) =>
  Effect.flatMap(heldOf(host), (h) =>
    h === undefined
      ? host.look(now, (camera) => cameraAfter(camera, input, now.drawn, host.cameraOptions))
      : Effect.void)

const keyed = <S, A>(host: Host<S, A>, now: Now<S, A>, h: Held<S, A> | undefined, input: Key): Effect.Effect<void> => {
  const shift = input.shift === true
  if (isZoomKey(input.key)) return look(host, now, { _tag: "Key", key: input.key })
  if (input.key === "Escape") return h === undefined ? host.walk(undefined) : end(host, "cancel")
  if (input.key === "Space" || input.key === "Enter") {
    if (h !== undefined) return shift && h.end !== undefined ? switched(host, h, h.end) : end(host, "drop")
    const byEnd = shift && now.on !== undefined && host.target.hasEnds?.(now.on, now.state) === true
    return pickUp(host, now, now.on, byEnd ? "from" : undefined)
  }
  // Home, End and Tab do nothing while a part is held.
  return h === undefined ? walk(host, now, input.key, shift) : nudge(host, h, input)
}

// ── Pointers ────────────────────────────────────────────────────────────────────

/**
 * The hover at a view point: the part under it, or none, where another is shown, or where the mouse takes over
 * (`takes`) the part the keys were on.
 */
export const hover = <S, A>(
  host: Host<S, A>,
  now: Now<S, A>,
  at?: Scene.Point,
  takes = false
): Effect.Effect<void> => {
  const hit = at === undefined ? Option.none() : Scene.hit(now.scene, sceneAt(now.camera, at))
  const part = Option.getOrUndefined(hit)?.part
  return part === hoveredPart(now.interaction) && (part === undefined || !takes) ? Effect.void : host.hover(part)
}

/** A press: the part under it held where it moves, its drag begun at once where there is no slop. */
const down = <S, A>(host: Host<S, A>, now: Now<S, A>, input: Pointer) =>
  Effect.gen(function*() {
    const at = sceneAt(now.camera, input.sample.at)
    const part = pressedAt(now.scene, at, host.plate)
    const found = part === undefined || !Drag.mainMarks(now.drawn).has(part) ? undefined : pressed(host, now, part, at)
    const held = part === undefined || found === undefined
      ? undefined
      : yield* hold(host, now, { part, pointer: input.pointer, end: undefined, from: input.sample, spec: found.spec })
    yield* host.press(input.pointer, part, found?.reached)
    if (held !== undefined && host.slop === 0) yield* begin(host, held)
  })

/** A move of the pointer that holds the part: its drag's, begun once past the slop. */
const move = <S, A>(host: Host<S, A>, h: Held<S, A>, { sample }: Pointer) =>
  Effect.gen(function*() {
    if (h.drag === undefined && past(sample.at, h.from.at, host.slop)) yield* begin(host, h)
    yield* moved(host, yield* heldOf(host), sample)
  })

/**
 * A pointer's input, its pointer followed first (`Pointers.track`): a press holds a part, the pointer that holds it
 * moves it and lets it go. With nothing held, only the mouse hovers: its move the part under it, and its cancel (it
 * left the box) none; another pointer's is its own, as a finger's as it leaves the screen.
 */
const pointed = <S, A>(host: Host<S, A>, now: Now<S, A>, input: Pointer) =>
  Effect.gen(function*() {
    const [h, mouse, takes] = yield* Ref.modify(host.hand, (a) => {
      const [pointers, ofMouse] = Pointers.track(a.pointers, input)
      return [[a.held, ofMouse && a.held === undefined, a.pointers.mouse === undefined] as const, { ...a, pointers }]
    })
    const own = h?.pointer === input.pointer ? h : undefined
    return yield* matchPointer(input, {
      Down: (press) => (h === undefined ? down(host, now, press) : Effect.void),
      Move: ({ sample }) => mouse ? hover(host, now, sample.at, takes) : own ? move(host, own, input) : Effect.void,
      Up: ({ pointer }) =>
        own === undefined
          ? host.unpress(pointer, "lands")
          : own.drag === undefined
          ? Effect.andThen(letGo(host), host.unpress(pointer, "lifts"))
          : end(host, "drop"),
      Cancel: ({ pointer }) =>
        own === undefined
          ? Effect.andThen(host.unpress(pointer, "goes"), mouse ? hover(host, now) : Effect.void)
          : end(host, "cancel")
    })
  })

/**
 * One input, in order: every tool stepped with it, in the order given, then the hand's own handling. A tool that throws
 * leaves the input unhandled and the tools as they stood; the defect is the caller's to log or to tell.
 */
export const handle = <S, A>(host: Host<S, A>, input: Input): Effect.Effect<void> =>
  Effect.gen(function*() {
    const { held, pointers, tools } = yield* Ref.get(host.hand)
    yield* amend(host, { tools: Array.map(tools, (t) => t.step(input)) })
    const now = yield* host.now
    if (isKey(input)) return yield* keyed(host, now, held, input)
    if (isWheel(input)) yield* amend(host, { pointers: Pointers.wheel(pointers, input.at) })
    return yield* isWheel(input) || isPinch(input) ? look(host, now, input) : pointed(host, now, input)
  })
