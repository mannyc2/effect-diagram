/**
 * Suite 5 of spec 04 §4.2: what a reader without a pointer meets. An announcer says at most one thing a key every
 * window, the latest of a burst said when its window ends (`announceRateLaw`); a part carried by the keys, a line by
 * its body or either end, goes where a pointer could carry it and lands what a pointer's drop there lands
 * (`keyboardDragLaw`); and every move the keyboard and an agent are offered (`Diagram.moves`) is one the model takes
 * (`offeredMovesApplyLaw`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as A11y from "@effect-diagram/board/A11y"
import type * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as TestClock from "effect/testing/TestClock"
import {
  Arrow,
  type BoardMaker,
  counted,
  editsOf,
  hands,
  middleOf,
  overModelsDrawn,
  pick,
  pressOn,
  type Tested,
  toldSince
} from "../../internal/testing/interaction.ts"
import { broken, check, explain, given } from "../../internal/testing/run.ts"
import type { LawResult } from "../law.ts"
import { arbitrary, type LawOptions } from "../models.ts"

/** An announcer made as `A11y.make` makes one: each announcement handed to `say`, its waits in the scope. */
export type AnnouncerMaker = (
  say: (announcement: A11y.Announcement) => Effect.Effect<void>
) => Effect.Effect<A11y.Announcer["Service"], never, Scope.Scope>

const Gap = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Literals([0, 1, 125, 249, 250, 251, 500]),
  /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 400 }))
])

/** One announcement of a burst: the ms after the one before, its key and its level. */
const Said = /*#__PURE__*/ Schema.Struct({
  gap: Gap,
  key: /*#__PURE__*/ Schema.Literals(["a", "b", "c"]),
  level: /*#__PURE__*/ Schema.Literals(["polite", "assertive"])
})
type Said = typeof Said.Type

const Burst = /*#__PURE__*/ Schema.Array(Said).check(/*#__PURE__*/ Schema.isBetweenLength(1, 16))

/** The bursts worked by hand: one; a key's burst; two keys at once; a window's edge, met empty and met waiting. */
const BURSTS: ReadonlyArray<ReadonlyArray<Said>> = [
  [{ gap: 0, key: "a", level: "polite" }],
  [
    { gap: 0, key: "a", level: "polite" },
    { gap: 50, key: "a", level: "polite" },
    { gap: 50, key: "a", level: "assertive" },
    { gap: 50, key: "a", level: "polite" }
  ],
  [
    { gap: 0, key: "a", level: "polite" },
    { gap: 0, key: "b", level: "polite" },
    { gap: 100, key: "a", level: "polite" },
    { gap: 100, key: "b", level: "assertive" }
  ],
  [{ gap: 0, key: "a", level: "polite" }, { gap: 250, key: "a", level: "polite" }],
  [
    { gap: 0, key: "a", level: "polite" },
    { gap: 100, key: "a", level: "polite" },
    { gap: 150, key: "a", level: "polite" }
  ]
]

/** A key's window as the hand-worked throttle keeps it: when it ends, what waits for its end, and when it was armed. */
interface Window {
  readonly end: number
  readonly pending: A11y.Announcement | undefined
  readonly armed: number
}

/** Windows in the order they end: the sooner first, and of those ending at once, the one armed first. */
const ENDING: Order.Order<readonly [string, Window]> = /*#__PURE__*/ Order.combine(
  /*#__PURE__*/ Order.mapInput(Order.Number, ([, w]: readonly [string, Window]) => w.end),
  /*#__PURE__*/ Order.mapInput(Order.Number, ([, w]: readonly [string, Window]) => w.armed)
)

/**
 * What a burst begun at `t0` says, worked by hand: a key's first is said at once and opens its window; one that comes
 * while the window is open waits, replacing what waited; a window ends `WINDOW_MS` after it opened, saying what
 * waits (at its end, and opening the next window) or freeing the key. A window that ends when an announcement comes
 * ends first (its sleep is woken as the clock moves, before the announcement is made); windows that end at once end
 * in the order they were armed.
 */
const throttled = (t0: number, burst: ReadonlyArray<Said>): ReadonlyArray<A11y.Announcement> => {
  const out: Array<A11y.Announcement> = []
  const windows = new Map<string, Window>()
  let armed = 0
  const endUntil = (t: number) => {
    for (;;) {
      const next = Array.head(Array.sort(Array.filter([...windows], ([, w]) => w.end <= t), ENDING))
      if (Option.isNone(next)) return
      const [key, w] = next.value
      if (w.pending === undefined) windows.delete(key)
      else {
        out.push({ ...w.pending, at: w.end })
        windows.set(key, { end: w.end + A11y.WINDOW_MS, pending: undefined, armed: armed++ })
      }
    }
  }
  let t = t0
  for (const [i, step] of burst.entries()) {
    t += step.gap
    endUntil(t)
    const said: A11y.Announcement = { message: `m${i}`, level: step.level, key: step.key, at: t }
    const open = windows.get(step.key)
    if (open === undefined) {
      out.push(said)
      windows.set(step.key, { end: t + A11y.WINDOW_MS, pending: undefined, armed: armed++ })
    } else windows.set(step.key, { ...open, pending: said })
  }
  endUntil(Infinity)
  return out
}

const words = (said: ReadonlyArray<A11y.Announcement>) => Array.map(said, (a) => `${a.message} ${a.level}@${a.at}`)

/**
 * An announcer says at most one thing a key every `A11y.WINDOW_MS` (250 ms), the latest of a burst said when its window
 * ends: over the bursts worked by hand and bursts drawn (up to sixteen announcements over three keys and both levels,
 * gaps drawn round a window's edge), each announcer `make` makes says, key by key, exactly what the hand-worked
 * throttle says, word, level and time; on no key are two things said less than a window apart; and all of it in time
 * order. Run on the TestClock (`it.effect` provides one): each gap is the clock moved.
 */
export const announceRateLaw = (make: AnnouncerMaker, options?: LawOptions): Effect.Effect<LawResult> =>
  check(
    "announceRateLaw",
    Arbitrary.schema(Burst),
    BURSTS,
    (burst) =>
      Effect.scoped(Effect.gen(function*() {
        const said: Array<A11y.Announcement> = []
        const announcer = yield* make((a) => Effect.sync(() => void said.push(a)))
        const t0 = yield* Clock.currentTimeMillis
        for (const [i, step] of burst.entries()) {
          yield* TestClock.adjust(step.gap)
          yield* announcer.announce(`m${i}`, { key: step.key, level: step.level })
        }
        yield* TestClock.adjust(2 * A11y.WINDOW_MS)
        const expected = throttled(t0, burst)
        for (const key of ["a", "b", "c"]) {
          const got = Array.filter(said, (a) => a.key === key)
          const want = Array.filter(expected, (a) => a.key === key)
          const close = Array.findFirst(Array.drop(got, 1), (a, i) => a.at - (got[i]?.at ?? -Infinity) < A11y.WINDOW_MS)
          if (Option.isSome(close)) {
            return yield* broken({ burst, said: words(got) }, `key ${key} said two things within a window`)
          }
          if (!Equal.equals(words(got), words(want))) {
            return yield* broken({ burst, said: words(got), expected: words(want) }, `key ${key} said otherwise`)
          }
        }
        if (Array.some(Array.drop(said, 1), (a, i) => a.at < (said[i]?.at ?? 0))) {
          return yield* broken({ burst, said: words(said) }, "said out of time order")
        }
      })),
    options
  )

/**
 * A keyboard drag: which part that moves (counted round them), the arrows pressed, whether Enter or Escape ends it, and
 * how the keys take a line (by its body, or by its end `from` or `to`; a part with no ends by its body whatever).
 */
const Gesture = /*#__PURE__*/ Schema.Struct({
  part: /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 255 })),
  arrows: /*#__PURE__*/ Schema.Array(Arrow).check(/*#__PURE__*/ Schema.isBetweenLength(1, 4)),
  end: /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 0, maximum: 3 })),
  grab: /*#__PURE__*/ Schema.Literals(["body", "from", "to"])
})
type Gesture = typeof Gesture.Type
type Grab = Gesture["grab"]

/** How a gesture ends: Escape one time in four, Enter else. */
const endOf = (g: Gesture): "Enter" | "Escape" => (g.end === 0 ? "Escape" : "Enter")

/**
 * The Spaces that take a part as `grab` says, Shift held where each says (D7): Space its body; Shift+Space a line's
 * end `from`; and Shift+Space again, that end in hand, its end `to`.
 */
const SPACES: Record<Grab, ReadonlyArray<boolean>> = { body: [false], from: [true], to: [true, true] }

/** The Spaces of `SPACES[grab]`, as a hand reads them. */
const spaces = (grab: Grab): string =>
  Array.join(Array.map(SPACES[grab], (shift) => (shift ? "Shift+Space" : "Space")), ", ")

/** What the keys left: what the drag chose last, and the edits and state its end left. */
interface Carried<M> {
  readonly choice: Option.Option<Diagram.Choice>
  readonly edits: ReadonlyArray<Patch.Patch>
  readonly after: Board.State<M>
}

/**
 * `part` picked up on `tested`, made for `model`, as `grab` takes it (`SPACES`), carried by the gesture's arrows and
 * ended by its Enter or Escape. Fails where the Spaces hold no drag of the part at its start, an arrow lets go of it,
 * the first arrow shows a choice `Diagram.moves` does not offer, or a choice shown under an offered key carries another
 * edit than offered.
 */
const carried = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  tested: Tested<M>,
  model: M,
  part: string,
  g: Gesture,
  grab: Grab
) =>
  Effect.gen(function*() {
    const hand = hands(tested)
    const start = yield* hand.state
    const offered = Option.match(Part.fromKey(part), {
      onNone: () => [],
      onSome: (ref) => Diagram.moves(diagram, model, start.scene, ref)
    })
    yield* tested.board.select([part])
    for (const shift of SPACES[grab]) yield* hand.key("Space", shift)
    const held = (yield* hand.state).interaction
    if (held._tag !== "Dragging" || held.part !== part || Option.isSome(held.preview.choice)) {
      return yield* broken({ model, part, grab }, `${spaces(grab)} did not pick ${part} up at its start (${held._tag})`)
    }
    let choice = Option.none<Diagram.Choice>()
    for (const [i, arrow] of g.arrows.entries()) {
      yield* hand.key(arrow.key, arrow.shift)
      const now = (yield* hand.state).interaction
      if (now._tag !== "Dragging") return yield* broken({ model, part, g }, `${arrow.key} let go of ${part}`)
      choice = Option.filter(now.preview.choice, (c) => c.patch.length > 0)
      if (Option.isNone(choice)) continue
      const c = choice.value
      const same = Array.findFirst(offered, (o) => o.key === c.key)
      if (Option.isSome(same) && !Equal.equals(same.value.patch, c.patch)) {
        return yield* broken({ model, part, g, key: c.key }, `${c.key} carries another edit than Diagram.moves offers`)
      }
      if (Option.isNone(same) && i === 0 && !arrow.shift) {
        return yield* broken({ model, part, g, key: c.key }, `the first arrow shows ${c.key}, which no move offers`)
      }
    }
    const told = (yield* tested.events).length
    yield* hand.key(endOf(g))
    const after = yield* hand.state
    const done: Carried<M> = { choice, edits: editsOf(yield* toldSince(tested, told)), after }
    return done
  })

/**
 * The drag's end: the part let go, and the choice shown last landed as one edit, its patch exactly, where Enter ended
 * a drag that showed one; nothing landed otherwise, the model as it was. What landed.
 */
const ended = <M>(model: M, g: Gesture, keys: Carried<M>, at: unknown) =>
  Effect.gen(function*() {
    if (keys.after.interaction._tag !== "Idle") return yield* broken(at, "the part is still held once the drag ended")
    const lands = endOf(g) === "Enter" ? keys.choice : Option.none<Diagram.Choice>()
    const expected = Option.match(lands, { onNone: (): ReadonlyArray<Patch.Patch> => [], onSome: (c) => [c.patch] })
    if (keys.after.version !== expected.length || !Equal.equals(keys.edits, expected)) {
      return yield* broken(
        { at, landed: keys.edits },
        `${endOf(g)} landed ${keys.edits.length} edits at version ${keys.after.version}, ` +
          `not ${Option.isSome(lands) ? "the choice shown" : "nothing"}`
      )
    }
    if (Option.isNone(lands) && !Equal.equals(keys.after.model, model)) {
      return yield* broken(at, "a drag that landed nothing moved the model")
    }
    return lands
  })

/**
 * The same drag by a pointer, as a hand makes it: pressed at `from`, carried to `to` in `STEPS` even steps, a frame
 * apart (each move is matched once, against what the renders landed so far tell of each state's place), rested there
 * past `admitMs` a frame at a time, and let go; the model it leaves and the edits it told. None where a press at `from`
 * holds another part than `part`, or none (a part drawn over it, the plate of one beside it).
 */
const pointed = <M, R>(make: BoardMaker<M, R>, model: M, part: string, from: Scene.Point, to: Scene.Point) =>
  Effect.gen(function*() {
    const tested = yield* make(model, { animate: false })
    const hand = hands(tested)
    const frame = (at: Scene.Point) => Effect.andThen(TestClock.adjust(16), hand.pointer("Move", at))
    yield* hand.pointer("Down", from)
    const held = (yield* hand.state).selection
    if (held.length !== 1 || held[0] !== part) return Option.none<Carried<M>>()
    for (let k = 1; k <= STEPS; k++) {
      yield* frame({ x: from.x + ((to.x - from.x) * k) / STEPS, y: from.y + ((to.y - from.y) * k) / STEPS })
    }
    for (let k = 0; k < STEPS; k++) yield* frame(to)
    yield* hand.pointer("Up", to)
    const done: Carried<M> = { choice: Option.none(), edits: editsOf(yield* tested.events), after: yield* hand.state }
    return Option.some(done)
  })

/** A hand's steps to a place, and the frames it rests there: 8, 128 ms, past the drag's `admitMs` (120). */
const STEPS = 8

/** How far apart two states' places must lie for a pointer to tell them: twice the drag's stickiness (8 px). */
const APART = 16

/** Each state a press at `press` on `part` reaches, by key, with the place `Drag.targetOf` gives it, or why none. */
const placesOf = <M>(
  target: Diagram.DragTarget<M>,
  model: M,
  scene: Scene.Scene,
  part: string,
  press: Scene.Point
) =>
  Effect.forEach(
    Drag.reach(target.specAt(model, scene, part, press), target),
    (choice) =>
      Effect.map(Effect.result(Drag.targetOf(target, model, scene, part, press, choice)), (at) =>
        [choice.key, at] as const),
    { concurrency: 1 }
  )

const samePoint = (a: Scene.Point, b: Scene.Point) => a.x === b.x && a.y === b.y

/**
 * A case: the model, the scene its board was made with, the part the keys carried and how they took it, and the case
 * as reported.
 */
interface Case<M> {
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  readonly grab: Grab
  readonly at: unknown
}

/** Where a pointer presses a part as the keys took it: at a line's end they took, else its middle, else `pressOn`'s. */
const pressesOf = <M>(c: Case<M>): ReadonlyArray<Scene.Point> =>
  c.grab === "body"
    ? Array.dedupeWith(Array.getSomes([middleOf(c.scene, c.part), pressOn(c.scene, c.part)]), samePoint)
    : Array.getSomes([Option.fromUndefinedOr(Drag.grabPoint(c.scene, c.part, { _tag: "End", end: c.grab }))])

/**
 * What Enter landed, landed by a pointer: pressed where the keys press the part (its middle, or a line's end they took
 * it by), else where `pressOn` presses it, at the first of those whose drag reaches the choice (a line's press by its
 * body grabs the end nearer it) and that holds the part; carried to the place `Drag.targetOf` gives the choice, it
 * lands what Enter landed, in one edit. Fails where the choice has no place; checks nothing where another state's
 * place lies by it (a pointer cannot tell the two apart: a move that leaves the part where it stood, beside its
 * start), or where no press both reaches the choice and holds the part.
 */
const byPointer = <M, R>(
  make: BoardMaker<M, R>,
  target: Diagram.DragTarget<M>,
  c: Case<M>,
  choice: Diagram.Choice,
  keys: Carried<M>
) =>
  Effect.gen(function*() {
    const presses = pressesOf(c)
    for (const press of presses) {
      const places = yield* placesOf(target, c.model, c.scene, c.part, press)
      const goal = Array.findFirst(places, ([key]) => key === choice.key)
      if (Option.isNone(goal)) continue
      const [, place] = goal.value
      if (Result.isFailure(place)) {
        return yield* broken(
          { at: c.at, key: choice.key, why: place.failure },
          `Drag.targetOf finds no place for ${choice.key}`
        )
      }
      const to = place.success
      const near = (p: Result.Result<Scene.Point, unknown>) =>
        Result.isSuccess(p) && Math.hypot(p.success.x - to.x, p.success.y - to.y) < APART
      if (Array.some(places, ([key, p]) => key !== choice.key && near(p))) return
      const pointer = yield* pointed(make, c.model, c.part, press, to)
      if (Option.isNone(pointer)) continue
      if (!Equal.equals(pointer.value.after.model, keys.after.model) || pointer.value.edits.length !== 1) {
        return yield* broken(
          { at: c.at, key: choice.key, press, to, pointer: pointer.value.edits },
          `a pointer carried to ${choice.key}'s place landed otherwise than Enter there`
        )
      }
      return
    }
  })

/**
 * A part carried by the keys goes where a pointer could carry it and lands what a pointer's drop there lands: on a
 * board made for a model, a part that moves selected and picked up (held at its start, nothing chosen) with Space, or,
 * a line, by its end `from` with Shift+Space or by its end `to` with Shift+Space twice (D7: the second takes the other
 * end; M2), then carried by one to four arrows (Shift among them), then Enter or Escape. The first arrow's choice is one
 * `Diagram.moves` offers (what the keyboard and an agent are offered), and every choice under an offered key carries
 * the edit offered. Escape lands nothing: no version, no edit, the model as it was, the part let go. Enter lands the
 * choice shown last as one edit, its patch exactly (nothing where none is shown); and a pointer pressed on the part
 * where the keys press it (its middle, or the end they took; else where `pressOn` presses it), carried as a hand
 * carries it to the place `Drag.targetOf` gives that choice (where the press lands once the candidate is drawn),
 * rested there and let go, on a board made alike, lands the same model in one edit. The guide example and the models
 * `arbitrary` draws (those given in their place), each with a gesture drawn for it; a law that met no part that moves
 * checked nothing.
 */
export const keyboardDragLaw = <M, E, R>(
  diagram: Diagram.Diagram<M, E>,
  make: BoardMaker<M, R>,
  options?: LawOptions
): Effect.Effect<LawResult, never, R | Text.TextMetrics> =>
  counted("no model drew a part that moves", (tally) => {
    const target = Diagram.dragTarget(diagram)
    const holds = ([model, g]: readonly [M, Gesture]) =>
      Effect.scoped(Effect.gen(function*() {
        const tested = yield* make(model, { animate: false })
        const scene = (yield* hands(tested).state).scene
        const picked = pick(tested, scene, g.part)
        if (Option.isNone(picked)) return
        const part = picked.value
        const grab = target.hasEnds?.(part, model) === true ? g.grab : "body"
        const at = { model, part, g }
        const keys = yield* carried(diagram, tested, model, part, g, grab)
        const lands = yield* ended(model, g, keys, at)
        tally.checked += 1
        if (Option.isSome(lands)) yield* byPointer(make, target, { model, scene, part, grab, at }, lands.value, keys)
      }))
    return overModelsDrawn("keyboardDragLaw", diagram, () => Arbitrary.schema(Gesture), holds, {
      ...options,
      runs: options?.runs ?? 200
    })
  })

/** What offers a part's moves on a model drawn as a scene: `Diagram.moves` unless a law is given another. */
export type Moves<M> = (model: M, scene: Scene.Scene, part: Part.Ref) => ReadonlyArray<Diagram.Choice>

/** How `offeredMovesApplyLaw` runs: over which models (`LawOptions`), and what offers the moves. */
export interface OfferedMovesOptions<M> extends LawOptions {
  /** What offers a part's moves; `Diagram.moves` unless given. */
  readonly moves?: Moves<M> | undefined
}

/** Whether a part is a line in `model`: its collection's elements have ends, and its own holds every end field. */
const isLine = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, part: Part.Ref): boolean => {
  const keyings = Part.keyings(diagram.catalog)
  const ends = Option.getOrUndefined(Array.findFirst(keyings, (k) => k.key === part.collection))?.ends ?? []
  const element = Part.elementsOf(model, part.collection)[Part.indexOf(keyings, model, part.collection, part.id)]
  return ends.length > 0 && Predicate.isObject(element) && Array.every(ends, (field) => element[field] !== undefined)
}

/**
 * The keys of the moves a part's drags reach pressed by its body at its middle (the type's own drags over the
 * catalog's, `Diagram.generate`) that edit something the model takes, however the catalog reads a press there.
 */
const byBody = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, scene: Scene.Scene, part: Part.Ref) => {
  const key = Part.key(part)
  const apply = Patch.apply(diagram)
  const grab = { _tag: "Body", u: 0.5, v: 0.5 } as const
  const press: Drag.Press = { at: Drag.grabPoint(scene, key, grab) ?? { x: 0, y: 0 }, grab }
  const generated = Diagram.generate(diagram, model, scene, part, press)
  const spec = Option.match(diagram.drag, {
    onNone: () => generated.all,
    onSome: (own) => own(generated, model, part, press)
  })
  const takes = (c: Diagram.Choice) => c.patch.length > 0 && Result.isSuccess(apply(model, c.patch))
  return Array.map(Array.filter(Drag.reach(spec, Diagram.dragTarget(diagram)), takes), (c) => c.key)
}

/**
 * Every move `Diagram.moves` offers is one the model takes: on each model drawn (the guide example, then those
 * `arbitrary` draws, or the models given) in `options.look`, for each part its drawing shows, each move offered
 * applies to the model (its patch, through `Patch.apply`: the type's Schema and checks accept it). What the keyboard
 * and an agent are offered: an agent offered a move the model refuses fails with it, and the keys never show one (a
 * drag never shows a state its target refuses). And none is dropped silently: a part that is no line, offered no move,
 * reaches none the model takes pressed by its body. A law that met no move checked nothing.
 */
export const offeredMovesApplyLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: OfferedMovesOptions<M>
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  counted("no model drew a part that is offered a move", (tally) => {
    const apply = Patch.apply(diagram)
    const moves: Moves<M> = options?.moves ?? ((model, scene, part) => Diagram.moves(diagram, model, scene, part))
    const offered = (model: M, scene: Scene.Scene, key: string): ReadonlyArray<Diagram.Choice> =>
      Option.match(Part.fromKey(key), { onNone: () => [], onSome: (part) => moves(model, scene, part) })
    const holds = (model: M) =>
      Effect.gen(function*() {
        const { scene } = yield* Diagram.drawTotal(diagram, model, { look: options?.look })
        for (const key of Drag.mainMarks(scene).keys()) {
          const all = offered(model, scene, key)
          const part = Option.getOrUndefined(Part.fromKey(key))
          const dropped = all.length > 0 || part === undefined || isLine(diagram, model, part)
            ? []
            : byBody(diagram, model, scene, part)
          if (dropped.length > 0) {
            return yield* broken(
              { model, part: key, reached: dropped },
              `${key} is offered no move, though pressed by its body its drags reach ${
                Array.join(dropped, ", ")
              }, which the model takes`
            )
          }
          for (const choice of all) {
            tally.checked += 1
            const took = apply(model, choice.patch)
            if (Result.isFailure(took)) {
              return yield* broken(
                { model, part: key, key: choice.key, patch: choice.patch },
                `${key} is offered ${choice.key}, which the model refuses (${explain(took.failure)})`
              )
            }
          }
        }
      })
    return check(
      "offeredMovesApplyLaw",
      options?.models === undefined ? arbitrary(diagram) : undefined,
      given(diagram, options),
      holds,
      options
    )
  })
