/**
 * A board as one of a film's cast (DESIGN-3 §9 item 7, §11): drawn at a time as it shows then, the lines acting on
 * it gripping, carrying and dropping its parts. The board answers the film's inputs as `Film.record` sends them to a
 * host, and as `Board.host`'s input sends them to a live board: a grip presses its pointer, the part held is carried
 * to its holder's point on each frame after it, and the first move past the slop starts the part's drag; the drop
 * lands the state the drag shows through the board's checks and its `accept`, drawn as the board draws an edit. A
 * drag's frames are found by replaying its own inputs from its press, at the film's frame times, each frame read once
 * every render has landed (`Drag.play`, on the board's target): what a drag shows depends on its path (`closest` is sticky), so the replay is
 * the only way to a frame inside one. A change of the state shown plays as the board plays it, from what is on screen:
 * two drawings mixed, 120 ms within a drag and 200 ms on a drop unless the drag's spec says otherwise
 * (`Drag.transitions`), reduced for a reader who asks for less motion; a character's switch, drop and way home as its
 * manner's move (`move.ts`). A frame's inputs reach the board at the time of the frame before, as `Film.record` sends
 * a page a frame's contacts before it steps the page's time to the frame's, so where a film's frames are the board's
 * own 16 ms, the film draws what recording it on the live board captures. The frames are worked out once, the first
 * time one is asked for, in the film's order, so a film gives the same frame for the same time in any order. They
 * keep the film's own rules: each frame at its time (`Film.timeOf`), a time drawn as the frame showing it
 * (`Film.indexAt`), and each frame's inputs as the film sends them (`Film.inputsOn`).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Transition from "@effect-diagram/morph/Transition"
import * as Film from "@effect-diagram/motion/Film"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Exit from "effect/Exit"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type * as Rational from "effect/Rational"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { middle, pressed, pressedAt } from "../stage/hand.ts"
import type { ByTag } from "../stage/stageTypes.ts"
import type { Mover } from "./actor.ts"
import { type Board, isRejected, type PageOptions, type State } from "./boardTypes.ts"
import { boardKey } from "./host.ts"
import { drawOf, type Live, liveOf } from "./live.ts"
import { lasts, moverOf } from "./move.ts"
import { changeOf, keep } from "./play.ts"
import { apply } from "./rebase.ts"
import { past, PLATE } from "./space.ts"

/**
 * What a board among a film's cast is told besides how it names its parts: the rate its frames are worked out at,
 * when it is not the acting lines' own.
 * @stability unstable
 */
export interface CastOptions extends PageOptions {
  /** The rate the board's frames are worked out at; the acting lines' own unless said. */
  readonly rate?: Rational.Rational | undefined
}

/** The board's pointer on a frame, as the film moves it: at a point, or (none given) the middle of a part. */
interface Pointer {
  readonly frame: number
  readonly _tag: "Down" | "Move" | "Up"
  readonly at: Scene.Point | undefined
  readonly key: string
}

/** The board's pointer on a frame, told apart by its phase. */
const { $is: isPointer } = /*#__PURE__*/ Data.taggedEnum<ByTag<Pointer>>()
const isDown = /*#__PURE__*/ isPointer("Down")
const isMove = /*#__PURE__*/ isPointer("Move")
const isUp = /*#__PURE__*/ isPointer("Up")

/** A contact's facts, each by its own name. */
const { $match: matchContact } = /*#__PURE__*/ Data.taggedEnum<Film.Cue["fact"]>()

/**
 * A change playing on the board since `start`, for `duration` ms: two drawings mixed, or a character's move; whether
 * its end follows the drag's newest frame (a change within a drag) or stays put (a drop, the way home).
 */
interface Change<M> {
  readonly start: number
  readonly duration: number
  readonly follows: boolean
  /** The board's frame `dt` ms in, the change ending on `end`. */
  readonly frame: (dt: number, end: Scene.Scene) => Effect.Effect<Scene.Scene>
  /** The state a character's move draws `dt` ms in; none for two drawings mixed. */
  readonly state: ((dt: number) => Effect.Effect<M>) | undefined
}

/** What the board shows from a frame on: the scene it rests on, or a change's end, and the change playing to it. */
interface Showing<M> {
  readonly scene: Scene.Scene
  readonly change: Change<M> | undefined
}

/** Whether a change still plays at a time. */
const playing = <M>(s: Showing<M>, t: number): s is Showing<M> & { readonly change: Change<M> } =>
  s.change !== undefined && t - s.change.start < s.change.duration

/** The scene shown at a time: a change's frame then, or the scene it rests on. */
const sceneAt = <M>(s: Showing<M>, t: number): Effect.Effect<Scene.Scene> =>
  playing(s, t) ? s.change.frame(t - s.change.start, s.scene) : Effect.succeed(s.scene)

/** The state on screen at a time: the one a character's move draws then, else the one `shown` says (`move.ts`). */
const stateAt = <M>(s: Showing<M>, t: number, shown: M | undefined): Effect.Effect<M | undefined> =>
  playing(s, t) && s.change.state !== undefined ? s.change.state(t - s.change.start) : Effect.succeed(shown)

/**
 * The film's inputs that reach a board, frame by frame, as its pointer: what the film sends a host on each frame
 * (`Film.inputsOn`), the part held since an earlier frame carried to its holder's point (a move), then each contact
 * due, a grip pressing the board's part, a drop letting it go, a press doing both.
 */
const pointersOf = <R>(film: Film.Film<R>, options: PageOptions | undefined) => {
  const own = (part: string) => boardKey(options, part)
  const pointer = (frame: number, _tag: Pointer["_tag"], at: Scene.Point | undefined, key: string): Pointer => ({
    frame,
    _tag,
    at,
    key
  })
  /** The board's pointer for a contact due on frame `i`: a grip presses it, a drop lets it go, a press does both. */
  const contact = (i: number, cue: Film.Cue): ReadonlyArray<Pointer> => {
    const { fact, point } = cue
    const on = (part: string, pointers: (key: string) => ReadonlyArray<Pointer>): ReadonlyArray<Pointer> =>
      Option.match(own(part), { onNone: () => [], onSome: pointers })
    return matchContact(fact, {
      Held: (held) => on(held.part, (key) => [pointer(i, "Down", point, key)]),
      Dropped: (dropped) => on(dropped.part, (key) => [pointer(i, "Up", point, key)]),
      Pressed: (pressed) =>
        on(pressed.part, (key) =>
          Array.flatten(
            Array.makeBy(pressed.clicks ?? 1, () => [pointer(i, "Down", point, key), pointer(i, "Up", point, key)])
          )),
      Hovered: () => [],
      Typed: () => [],
      Scrolled: () => []
    })
  }
  const onFrame = (i: number) =>
    Effect.map(Film.inputsOn(film, i), (due): ReadonlyArray<Pointer> => [
      ...Option.match(due.move, { onNone: () => [], onSome: (at) => [pointer(i, "Move", at, "")] }),
      ...Array.flatMap(due.cues, (cue) => contact(i, cue))
    ])
  return Effect.map(Effect.forEach(Array.range(0, Film.length(film) - 1), onFrame, { concurrency: 1 }), Array.flatten)
}

/** A drop landed as the board lands an edit: checked, past the page's `accept`, and drawn; none where it isn't. */
const landing = <M, E>(live: Live<M, E>, s: State<M>, patch: Patch.Patch) =>
  Effect.gen(function*() {
    const next = apply(live.diagram, s, "model", patch)
    if ("error" in next) return Option.none<{ readonly model: M; readonly scene: Scene.Scene }>()
    const accept = live.accept
    if (
      accept !== undefined &&
      isRejected(yield* accept({ target: "model", patch, by: "user", next: next.model }))
    ) {
      return Option.none()
    }
    const drawn = yield* drawOf(live, next.model, s.look, s.width, s.scene, true)
    return Option.some({ model: next.model, scene: drawn.scene })
  })

/** A preview of a diagram's drag. */
type Preview = Drag.Preview<Diagram.Choice>

/** A press on the board that holds a part, and the drag it starts once it moves past the slop. */
interface Held<M> {
  readonly part: string
  readonly from: Scene.Point
  readonly spec: Drag.Spec<M, Diagram.Choice>
  dragged: Dragged<M> | undefined
}

/** A part's drag: its previews along the carry, the next to show, the one shown, and a character's mover (`move.ts`). */
interface Dragged<M> {
  readonly frames: ReadonlyArray<Preview>
  readonly mover: Mover<M> | undefined
  next: number
  shown: Preview
}

/** A replay as it goes: the board's state, what it shows, and the press holding a part. */
interface Replaying<M> {
  s: State<M>
  showing: Showing<M>
  held: Held<M> | undefined
  readonly reduced: boolean
  readonly animate: boolean
}

/** A press: the part under it held, when the board drags it from there; none where it presses nothing that drags. */
const pressOf = <M, E>(live: Live<M, E>, s: State<M>, p: Pointer): Held<M> | undefined => {
  const at = p.at ?? middle(s.scene, p.key)
  const part = at === undefined ? undefined : pressedAt(s.scene, at, PLATE)
  if (at === undefined || part === undefined) return undefined
  const found = pressed(live, { state: s.model, scene: s.scene }, part, at)
  return found === undefined ? undefined : { part, from: at, spec: found.spec, dragged: undefined }
}

/**
 * A change to `to` from what is on screen at `t`, as the board plays a plain type's (`play.ts`): two drawings mixed,
 * the held part kept where the end draws it, or with no motion a cut.
 */
const plainTo = <M>(
  r: Replaying<M>,
  to: Scene.Scene,
  motion: Transition.TransitionOptions | undefined,
  part: string | undefined,
  follows: boolean,
  t: number
): Effect.Effect<Showing<M>> =>
  Effect.map(sceneAt(r.showing, t), (from): Showing<M> => {
    if (!r.animate) return { scene: to, change: undefined }
    const transition = changeOf(r.reduced, from, to, motion)
    return {
      scene: to,
      change: {
        start: t,
        duration: transition.durationMs,
        follows,
        frame: (dt, end) => Effect.succeed(keep(transition.sample(dt), end, part)),
        state: undefined
      }
    }
  })

/** A change of a character's state: the state it is shown in, the one it goes to, and the scene it ends on. */
interface Going<M> {
  readonly shown: M | undefined
  readonly to: M
  readonly last: Scene.Scene
  readonly follows: boolean
}

/**
 * A change of a character's state as its move, as the board plays it (`move.ts`): from the state on screen at `t` to
 * the one it goes to, each frame the character drawn in the state the move is in, then the scene it ends on. Where
 * there is nothing to move (the same state, a move of no length or of none that ends) or no move to be had, `plain`
 * plays instead.
 */
const moveTo = <M, E>(
  live: Live<M, E>,
  r: Replaying<M>,
  mover: Mover<M>,
  going: Going<M>,
  plain: Effect.Effect<Showing<M>>,
  t: number
): Effect.Effect<Showing<M>> =>
  Effect.gen(function*() {
    const from = yield* stateAt(r.showing, t, going.shown)
    if (from === undefined || Equal.equals(from, going.to)) return yield* plain
    const planned = yield* Effect.exit(Effect.provideContext(mover.move(from, going.to), live.services))
    if (Exit.isFailure(planned) || !lasts(planned.value.duration)) return yield* plain
    const played = planned.value
    const change: Change<M> = {
      start: t,
      duration: Duration.toMillis(played.duration),
      follows: going.follows,
      frame: (dt) => Effect.provideContext(Effect.flatMap(played.at(dt), mover.render), live.services),
      state: (dt) => Effect.provideContext(played.at(dt), live.services)
    }
    return { scene: going.last, change }
  })

/** The key of what a drop on a preview lands, if anything. */
const dropKey = (preview: Preview): string | undefined =>
  Option.getOrUndefined(Option.map(preview.choice, (choice) => choice.key))

/**
 * Whether a drag's preview switches from the state the preview before shows: for a character, to another of the
 * spec's states, or from one that moved with the pointer (`move.ts`); for a plain type, to another drop.
 */
const switches = (character: boolean, before: Preview, frame: Preview): boolean =>
  character ? before.continuous || before.matchId !== frame.matchId : dropKey(before) !== dropKey(frame)

/** A switch to the state a frame shows, as the board plays it: a character's as its move, else `plain`. */
const switchTo = <M, E>(
  live: Live<M, E>,
  r: Replaying<M>,
  mover: Mover<M> | undefined,
  [before, frame]: readonly [Preview, Preview],
  plain: Effect.Effect<Showing<M>>,
  t: number
): Effect.Effect<Showing<M>> => {
  const to = mover?.shownIn(frame)
  return mover === undefined || to === undefined
    ? plain
    : moveTo(live, r, mover, { shown: mover.shownIn(before), to, last: frame.scene, follows: true }, plain, t)
}

/**
 * A frame of the held part's drag, shown as the board shows one (`input.ts`): a switch plays from what is on screen,
 * a character's as its move; a character's state that moves with the pointer shows at once, cutting any change that
 * plays; any other frame shows once no change plays, or is the newest end of one that plays within the drag.
 */
const showDrag = <M, E>(
  live: Live<M, E>,
  r: Replaying<M>,
  h: Held<M>,
  [before, frame]: readonly [Preview | undefined, Preview],
  t: number
) =>
  Effect.gen(function*() {
    const was = r.showing
    const mover = h.dragged?.mover
    const plain = plainTo(r, frame.scene, { duration: 120, ...Drag.transitions(h.spec).branch }, h.part, true, t)
    if (mover !== undefined && frame.continuous) r.showing = { scene: frame.scene, change: undefined }
    else if (before !== undefined && switches(mover !== undefined, before, frame)) {
      r.showing = yield* switchTo(live, r, mover, [before, frame], plain, t)
    } else if (!playing(was, t)) r.showing = { scene: frame.scene, change: undefined }
    else if (was.change.follows) r.showing = { ...was, scene: frame.scene }
    // Else a drop's change plays on to its end, and the frame is not shown, as on the live board.
  })

/**
 * A move of the held part to `at` at time `t`, `after` the pointers from it on: past the slop, its drag starts, pressed
 * where the grip was, along this move and every one after it until the release; each move shows the drag's next frame.
 */
const carry = <M, E>(
  live: Live<M, E>,
  r: Replaying<M>,
  h: Held<M>,
  at: Scene.Point,
  after: ReadonlyArray<Pointer>,
  t: number
) =>
  Effect.gen(function*() {
    if (h.dragged === undefined && past(at, h.from)) {
      const moves = Array.takeWhile(after, isMove)
      const path = [h.from, ...Array.flatMap(moves, (q) => (q.at === undefined ? [] : [q.at]))]
      const frames = yield* Drag.play(live.target, r.s.model, r.s.scene, h.part, path, { spec: h.spec }).pipe(
        Stream.runCollect,
        Effect.provideService(Look.Current, r.s.look),
        Effect.provideContext(live.services)
      )
      const start = frames[0]
      if (start === undefined) return
      h.dragged = { frames, mover: moverOf(live, live.target, r.s.model, r.s.scene), next: 1, shown: start }
      yield* showDrag(live, r, h, [undefined, start], t)
    }
    const d = h.dragged
    const frame = d?.frames[d.next]
    if (d === undefined || frame === undefined) return
    yield* showDrag(live, r, h, [d.shown, frame], t)
    d.next += 1
    d.shown = frame
  })

/**
 * A release: the drop lands what the drag shows, as the board drops it, and plays from what is on screen to the
 * board's state, the one landed or, where none lands, the one it had: a character's as its move (`input.ts`).
 */
const release = <M, E>(live: Live<M, E>, r: Replaying<M>, h: Held<M>, t: number) =>
  Effect.gen(function*() {
    const d = h.dragged
    if (d === undefined) return
    const choice = d.shown.choice
    const landed = yield* Option.match(choice, {
      onNone: () => Effect.succeed(Option.none<{ readonly model: M; readonly scene: Scene.Scene }>()),
      onSome: (c) => landing(live, r.s, c.patch)
    })
    if (Option.isSome(landed)) r.s = { ...r.s, model: landed.value.model, scene: landed.value.scene }
    const plain = plainTo(r, r.s.scene, Drag.transitions(h.spec).drop, undefined, false, t)
    const going: Going<M> = { shown: d.mover?.shownIn(d.shown), to: r.s.model, last: r.s.scene, follows: false }
    r.showing = yield* d.mover === undefined ? plain : moveTo(live, r, d.mover, going, plain, t)
  })

/** The board's frames, one for each of the film's: the board's pointer replayed from the board as it stands. */
const replay = <M, E, R>(live: Live<M, E>, first: State<M>, pointers: ReadonlyArray<Pointer>, film: Film.Film<R>) =>
  Effect.gen(function*() {
    const r: Replaying<M> = {
      s: first,
      showing: { scene: first.scene, change: undefined },
      held: undefined,
      reduced: live.reduced(),
      animate: live.options.animate !== false
    }
    const shown: Array<Showing<M>> = []
    let k = 0
    for (let i = 0; i < Film.length(film); i++) {
      // A frame's inputs reach the board at the time of the frame before, as `Film.record` sends them.
      const t = Duration.toMillis(Film.timeOf(film.rate, Math.max(0, i - 1)))
      for (let p = pointers[k]; p !== undefined && p.frame === i; p = pointers[++k]) {
        const h = r.held
        if (isDown(p)) r.held = h ?? pressOf(live, r.s, p)
        else if (h !== undefined && isMove(p) && p.at !== undefined) {
          yield* carry(live, r, h, p.at, Array.drop(pointers, k), t)
        } else if (h !== undefined && isUp(p)) {
          r.held = undefined
          yield* release(live, r, h, t)
        }
      }
      shown.push(r.showing)
    }
    return shown
  })

/** What a board shows on each of a film's frames, worked out the first time one is asked for. */
type Frames<R> = Effect.Effect<ReadonlyArray<Showing<unknown>>, never, R>

/** A board as one of a film's cast, answering the inputs of the lines acting on it. */
export const cast = <M, R>(
  board: Board<M>,
  acting: ReadonlyArray<Film.Cast<R>>,
  options?: CastOptions
): Effect.Effect<Film.Cast<R>> =>
  Effect.gen(function*() {
    const first = yield* SubscriptionRef.get(board.state)
    const film = Film.make({ cast: acting, width: first.scene.width, height: first.scene.height, rate: options?.rate })
    // The board as it stands now, its frames worked out the first time one is asked for.
    const live = liveOf(board)
    const shows: Frames<R> = yield* Effect.flatMap(
      SubscriptionRef.get(live.ref),
      (from) =>
        Effect.cached(Effect.flatMap(pointersOf(film, options), (pointers) => replay(live, from, pointers, film)))
    )
    const made: Film.Cast<R> = {
      name: options?.name ?? "board",
      rate: film.rate,
      duration: film.duration,
      moments: [],
      contacts: [],
      spans: [],
      scene: (time) =>
        Effect.flatMap(shows, (all) => {
          const i = Number.clamp(Film.indexAt(film.rate, time), { minimum: 0, maximum: all.length - 1 })
          return sceneAt(all[i] ?? { scene: first.scene, change: undefined }, time)
        }),
      point: () => Effect.succeedNone
    }
    return made
  })
