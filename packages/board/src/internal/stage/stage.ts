/**
 * The stage's runtime (`Stage.make`, contract C4). One fiber, the stage's actor, owns its memory: the state and its
 * drawing, the camera, the tools and the drag in hand. It reads a mailbox in order: the inputs and the new states, each
 * answered once handled, and the previews of the drag in hand, which a fiber of that drag's own forwards there. A drag
 * lives in a scope of its own forked from the stage's, one at a time, and closing that scope ends it and its forwarder,
 * so a preview read late never shows over what came after (the actor also checks the drag it names is still in hand).
 * In each turn the interaction changes last, so a reader who sees it change sees the scene and state that go with it.
 * A clip plays in a fiber of the stage's films, on the motion services the stage was made with; a press ends the
 * films and starts its drag from the scene they left on screen, which is also what it hits. The drag owns the screen
 * while it is in hand: a clip begun then shows nothing.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { FrameClock } from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Player from "@effect-diagram/motion/Player"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberSet from "effect/FiberSet"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as A11y from "../board/a11y.ts"
import { ended, holding, labelOf, percentOf, selected, zoomed } from "../board/words.ts"
import { cameraAfter, type CameraInput, isZoomKey, toScene, toView } from "./camera.ts"
import * as Pointers from "./pointers.ts"
import {
  type ByTag,
  type CameraOptions,
  hoveredPart,
  type Input,
  type Interaction,
  isDragging,
  isHover,
  isInput,
  type Options,
  type Running,
  type Stage,
  TypeId
} from "./stageTypes.ts"

/**
 * The drag in hand: its part, the pointer that holds it (none: the keys do), the last sample it was given, and its
 * words: the part's name, the line's end the keys took it by, and what it said last.
 */
interface Held<S, A> {
  readonly part: string
  readonly pointer: number | undefined
  readonly session: Drag.Session<S, A>
  readonly scope: Scope.Closeable
  /** In view px: where the keys move the drag from. */
  last: Drag.PointerSample
  shown: Drag.Preview<A>
  readonly label: string
  readonly end: "from" | "to" | undefined
  said: string | undefined
}

type Message<S, A> =
  | { readonly _tag: "Input"; readonly input: Input; readonly done: Deferred.Deferred<void> }
  | { readonly _tag: "SetState"; readonly state: S; readonly done: Deferred.Deferred<void> }
  | { readonly _tag: "Preview"; readonly held: Held<S, A>; readonly preview: Drag.Preview<A> }

/** `Message` over any state and action, for its matchers. */
interface MessageOf extends Data.TaggedEnum.WithGenerics<2> {
  readonly taggedEnum: Message<this["A"], this["B"]>
}

const { $is: isMessage, $match: matchMessage } = /*#__PURE__*/ Data.taggedEnum<MessageOf>()
/** A drag's preview: a message no caller waits on. */
const isPreview = /*#__PURE__*/ isMessage("Preview")
const isAbort = /*#__PURE__*/ Data.taggedEnum<Drag.RebaseDecision>().$is("Abort")
const isKey = /*#__PURE__*/ isInput("Key")
const isWheel = /*#__PURE__*/ isInput("Wheel")
const isPinch = /*#__PURE__*/ isInput("Pinch")
/** A wheel or a pinch: an input that zooms the camera. */
const isZoom = /*#__PURE__*/ Predicate.or(isWheel, isPinch)

/** What a stage shows: its refs and its frames. */
interface Shown<S, A> {
  readonly state: SubscriptionRef.SubscriptionRef<S>
  readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  readonly interaction: SubscriptionRef.SubscriptionRef<Interaction<A>>
  readonly frames: PubSub.PubSub<Scene.Scene>
}

/** The actor's memory: no other fiber reads or writes its mutable fields. */
interface Actor<S, A, R, E> {
  readonly target: Drag.Target<S, A, R, E>
  readonly cameraOptions: CameraOptions | undefined
  readonly shown: Shown<S, A>
  readonly scope: Scope.Scope
  readonly mailbox: Queue.Queue<Message<S, A>>
  /** The clips playing, and whether a drag holds the screen. */
  readonly films: Films
  state: S
  /** The state's own drawing: what the stage shows once a drag is over, and what the keys walk. */
  drawn: Scene.Scene
  view: Camera.Camera
  tools: ReadonlyArray<Running>
  held: Held<S, A> | undefined
  /**
   * The pointers followed for the hover (`pointers.ts`): those pressed, and the mouse's last point in view px, where
   * every camera change re-hovers; none once the keys walk to a part, whose hover is then theirs till the mouse moves.
   */
  pointers: Pointers.Pointers
  /** What the stage says aloud: the page's announcer, read optionally as it is made; none says nothing. */
  readonly voice: Option.Option<A11y.Announcer["Service"]>
}

/**
 * The clips playing, each in a fiber of its own, and whether a drag holds the screen: a press ends the clips and holds
 * it until its drag is over, and a clip begun meanwhile shows nothing. The lock keeps a press's ending of the clips and
 * a play's start of one from interleaving, so no clip starts between the two and plays over the drag.
 */
interface Films {
  readonly plays: FiberSet.FiberSet<void>
  readonly lock: Semaphore.Semaphore
  held: boolean
}

/** A drag takes the screen: the clips playing end, and none begun from now on shows a frame until it gives it back. */
const holdScreen = (films: Films): Effect.Effect<void> =>
  films.lock.withPermits(1)(Effect.andThen(Effect.sync(() => (films.held = true)), FiberSet.clear(films.plays)))

/** The drag gives the screen back: a clip begun from now on plays. */
const freeScreen = (films: Films): Effect.Effect<void> => Effect.sync(() => (films.held = false))

const IDLE: Interaction<never> = { _tag: "Idle" }

/** A rebase's decision on `setState`: the drag goes on from the new state, its choices listed again at the pointer. */
const REGENERATE: Drag.RebaseOptions<unknown> = { decide: () => ({ _tag: "Regenerate" }) }

/** The arrows' directions, in view px. */
const DIRS: Partial<Record<string, Scene.Point>> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }
}

/** A scene on screen and on `frames`: each change once, the same scene shown twice in a row published once. */
const show = <S, A>(shown: Shown<S, A>, scene: Scene.Scene): Effect.Effect<void> =>
  Effect.flatMap(
    SubscriptionRef.get(shown.scene),
    (now) =>
      now === scene
        ? Effect.void
        : Effect.andThen(SubscriptionRef.set(shown.scene, scene), PubSub.publish(shown.frames, scene))
  )

const interact = <S, A>(shown: Shown<S, A>, next: Interaction<A>): Effect.Effect<void> =>
  SubscriptionRef.set(shown.interaction, next)

/** Says `words` under `key` through the page's announcer, if it gave one; none, or no words, says nothing. */
const say = <S, A, R, E>(a: Actor<S, A, R, E>, words: string, key: string): Effect.Effect<void> =>
  Option.match(a.voice, {
    onNone: () => Effect.void,
    onSome: (voice) => (words === "" ? Effect.void : voice.announce(words, { key }))
  })

/**
 * A preview's words, said where they are new: the label of the action a drop would land (`Target.labelOf`, none
 * without one), else how the part is held (by its body, or by the end the keys took).
 */
const spoken = <S, A, R, E>(a: Actor<S, A, R, E>, h: Held<S, A>, preview: Drag.Preview<A>): Effect.Effect<void> => {
  const words = Option.match(preview.choice, {
    onNone: () => holding(h.label, h.end),
    onSome: (action) => a.target.labelOf?.(action) ?? ""
  })
  if (words === h.said) return Effect.void
  h.said = words
  return say(a, words, "drag")
}

/** `next` drawn from the state's drawing, made the stage's state and shown; false where its drawing fails (refused). */
const draw = <S, A, R, E>(a: Actor<S, A, R, E>, next: S): Effect.Effect<boolean, never, R> =>
  Effect.gen(function*() {
    const scene = yield* Effect.option(a.target.render(next, a.drawn))
    if (Option.isNone(scene)) return false
    a.state = next
    a.drawn = scene.value
    yield* SubscriptionRef.set(a.shown.state, next)
    yield* show(a.shown, scene.value)
    return true
  })

/** The part whose mark is under a view point, on the scene on screen. */
const partAt = <S, A, R, E>(a: Actor<S, A, R, E>, at: Scene.Point): Effect.Effect<string | undefined> =>
  Effect.map(
    SubscriptionRef.get(a.shown.scene),
    (scene) =>
      Option.getOrUndefined(
        Option.flatMap(Scene.hit(scene, toScene(a.view, at)), (m) => Option.fromUndefinedOr(m.part))
      )
  )

/** The middle of a part's main mark, in the scene's space: where the keys pick a part up. */
const middle = (scene: Scene.Scene, part: string): Scene.Point | undefined => {
  const m = Drag.mainMarks(scene).get(part)
  if (m === undefined) return undefined
  const b = Scene.bounds([m])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** How a drag is pressed: by a pointer (its id) or by the keys, and by a line's end the keys took, if any. */
interface Hand {
  readonly pointer?: number | undefined
  readonly end?: "from" | "to" | undefined
}

/**
 * Starts a drag of `part`, pressed at `sample`, in a scope of its own; its previews are forwarded to the mailbox. The
 * clips playing end first, and the drag starts from the scene they left on screen, so no mark jumps; it holds the
 * screen until it is over (a press that fails before the drag is in hand gives it back).
 */
const press = <S, A, R, E>(a: Actor<S, A, R, E>, part: string, sample: Drag.PointerSample, hand: Hand = {}) =>
  Effect.onError(pressed(a, part, sample, hand), () => (a.held === undefined ? freeScreen(a.films) : Effect.void))

const pressed = <S, A, R, E>(a: Actor<S, A, R, E>, part: string, sample: Drag.PointerSample, hand: Hand) =>
  Effect.gen(function*() {
    yield* holdScreen(a.films)
    const scene = yield* SubscriptionRef.get(a.shown.scene)
    const scope = yield* Scope.fork(a.scope)
    const session = yield* Drag.start(a.target, {
      state: a.state,
      scene,
      part,
      pointer: sample,
      camera: a.view
    }).pipe(Scope.provide(scope))
    const first = yield* session.latest
    const held: Held<S, A> = {
      part,
      pointer: hand.pointer,
      session,
      scope,
      last: sample,
      shown: first,
      label: labelOf(scene, part),
      end: hand.end,
      said: undefined
    }
    a.held = held
    yield* Stream.runForEach(session.previews, (preview) => Queue.offer(a.mailbox, { _tag: "Preview", held, preview }))
      .pipe(Effect.forkIn(scope))
    yield* show(a.shown, first.scene)
    yield* spoken(a, held, first)
    yield* interact(a.shown, { _tag: "Dragging", part, preview: first })
  })

/**
 * A preview of the drag in hand, shown and said, its interaction last; one of a drag no longer in hand, or shown
 * already, is passed over.
 */
const previewed = <S, A, R, E>(a: Actor<S, A, R, E>, held: Held<S, A>, preview: Drag.Preview<A>) => {
  if (a.held !== held || held.shown === preview) return Effect.void
  held.shown = preview
  return Effect.andThen(
    Effect.andThen(show(a.shown, preview.scene), spoken(a, held, preview)),
    interact(a.shown, { _tag: "Dragging", part: held.part, preview })
  )
}

/**
 * A drag over, however it ended: its scope closed, and the drawing of the state the stage has shown, idle; the screen
 * given back. A switch of ends leaves the interaction holding the line, for the press of its other end (`switched`).
 */
const after = <S, A, R, E>(a: Actor<S, A, R, E>, h: Held<S, A>, switching: boolean): Effect.Effect<void> =>
  Effect.gen(function*() {
    yield* Scope.close(h.scope, Exit.void)
    yield* show(a.shown, a.drawn)
    if (!switching) yield* interact(a.shown, IDLE)
    yield* freeScreen(a.films)
  })

/**
 * Ends the drag in hand: a drop lands its action through `apply` and draws it; a cancel, or a refusal, puts back, and
 * it is said so: dropped where it landed, else put back (a switch of ends is a cancel the next press speaks for).
 * Ended however it ends, the page's code failing too (`apply`, the drawing): what it lands is shown, else the state's
 * drawing as it was, and the stage is idle, the defect told to the caller.
 */
const end = <S, A, R, E>(a: Actor<S, A, R, E>, h: Held<S, A>, how: "drop" | "cancel" | "switch") =>
  Effect.ensuring(
    Effect.gen(function*() {
      a.held = undefined
      const choice = how === "drop" ? yield* h.session.drop : yield* Effect.as(h.session.cancel, Option.none<A>())
      yield* Scope.close(h.scope, Exit.void)
      const next = Option.flatMap(choice, (action) => a.target.apply(a.state, action))
      const landed = Option.isSome(next) && (yield* draw(a, next.value))
      if (how !== "switch") yield* say(a, ended(h.label, landed), "drag")
    }),
    after(a, h, how === "switch")
  )

/** A sample given to the drag in hand. */
const moved = <S, A>(h: Held<S, A>, sample: Drag.PointerSample): Effect.Effect<void> => {
  h.last = sample
  return h.session.move(sample)
}

/** The part under the pointer, as `Hover`, or `Idle` over nothing: set only when it changes. */
const hover = <S, A, R, E>(a: Actor<S, A, R, E>, at: Scene.Point | undefined) =>
  Effect.gen(function*() {
    const part = at === undefined ? undefined : yield* partAt(a, at)
    const now = yield* SubscriptionRef.get(a.shown.interaction)
    if (hoveredPart(now) === part && !isDragging(now)) return
    yield* interact(a.shown, part === undefined ? IDLE : { _tag: "Hover", part })
  })

/** Whether a part moves: its drag, pressed at its middle, reaches some action. */
const movable = <S, A, R, E>(a: Actor<S, A, R, E>, part: string): boolean => {
  const at = middle(a.drawn, part)
  return at !== undefined && Drag.reach(a.target.specAt(a.state, a.drawn, part, at), a.target).length > 0
}

/** The parts the keys walk, in the scene's order: nodes and groups before edges, no decoration (as the board's). */
const partsOf = (scene: Scene.Scene): ReadonlyArray<string> => {
  const all = Array.filter([...Drag.mainMarks(scene)], ([, m]) => m.role !== "decoration")
  return [
    ...Array.map(Array.filter(all, ([, m]) => m.role !== "edge"), ([p]) => p),
    ...Array.map(Array.filter(all, ([, m]) => m.role === "edge"), ([p]) => p)
  ]
}

/**
 * With nothing in hand, the keys walk the parts that move, as `Hover`: Tab, ArrowDown and ArrowRight to the next,
 * Shift+Tab, ArrowUp and ArrowLeft to the one before, Home to the first, End to the last; no wrap at either end.
 */
const walk = <S, A, R, E>(a: Actor<S, A, R, E>, key: string, shift: boolean) =>
  Effect.gen(function*() {
    const parts = partsOf(a.drawn)
    const now = yield* SubscriptionRef.get(a.shown.interaction)
    const current = hoveredPart(now)
    const from = Option.getOrElse(Array.findFirstIndex(parts, (p) => p === current), () => -1)
    const back = key === "ArrowUp" || key === "ArrowLeft" || key === "End" || (key === "Tab" && shift)
    const step = back ? -1 : 1
    let i = from >= 0 && key !== "Home" && key !== "End" ? from + step : back ? parts.length - 1 : 0
    for (let p = parts[i]; p !== undefined && !movable(a, p); p = parts[i]) i += step
    const next = parts[i]
    if (next === undefined || next === current) return
    a.pointers = { ...a.pointers, mouse: undefined }
    yield* interact(a.shown, { _tag: "Hover", part: next })
    yield* say(a, selected(labelOf(a.drawn, next), false, true), "selection")
  })

/** The keys' press on `part`: at a line's `end` they take it by (as a press in its zone does), else its middle. */
const keyPress = <S, A, R, E>(a: Actor<S, A, R, E>, part: string, end: "from" | "to" | undefined) =>
  Effect.gen(function*() {
    const scene = yield* SubscriptionRef.get(a.shown.scene)
    const at = end === undefined ? middle(scene, part) : Drag.grabPoint(scene, part, { _tag: "End", end })
    if (at === undefined) return
    yield* press(a, part, Drag.sample(toView(a.view, at), 0, yield* Clock.currentTimeMillis), { end })
  })

/**
 * Space or Enter with nothing in hand: the hovered part picked up at its middle on screen, held by the keys; with
 * Shift, a line at its end `from`, as a press within that end's zone takes it (D7).
 */
const pickUp = <S, A, R, E>(a: Actor<S, A, R, E>, shift: boolean) =>
  Effect.flatMap(SubscriptionRef.get(a.shown.interaction), (now) =>
    isHover(now)
      ? keyPress(a, now.part, shift && a.target.hasEnds?.(now.part, a.state) === true ? "from" : undefined)
      : Effect.void)

/**
 * Shift with Space or Enter, a line held by an end the keys took: let go unsaid, and taken by its other end (D7), the
 * interaction going straight from the one hold to the other; idle where the other end can't be taken.
 */
const switched = <S, A, R, E>(a: Actor<S, A, R, E>, h: Held<S, A>, by: "from" | "to") =>
  Effect.ensuring(
    Effect.andThen(end(a, h, "switch"), keyPress(a, h.part, by === "from" ? "to" : "from")),
    Effect.suspend(() => (a.held === undefined ? interact(a.shown, IDLE) : Effect.void))
  )

/** An arrow with a drag in hand: the drag's nearest target that way (`Session.towards`), one frame after its last. */
const nudge = <S, A>(h: Held<S, A>, direction: Scene.Point, big: boolean): Effect.Effect<void> =>
  Option.match(h.session.towards(h.last.at, direction, big), {
    onNone: () => Effect.void,
    onSome: (to) => moved(h, Drag.sample(to, h.last.seq + 1, h.last.t + 16))
  })

/**
 * The camera after a camera input, a new zoom said in whole percent; with a drag in hand the camera holds still (the
 * drag keeps its press's camera). The hover is read again under the mouse's last point (`Pointers.mouse`): the mouse
 * stays where it is on the screen as the scene moves under it, so the hover is the part now under it. A wheel's point
 * is the mouse's; a pinch's and a key are not. With no mouse, the hover stays as it is: a touch never hovers.
 */
const zoom = <S, A, R, E>(a: Actor<S, A, R, E>, input: CameraInput): Effect.Effect<void> => {
  if (isWheel(input)) a.pointers = Pointers.wheel(a.pointers, input.at)
  if (a.held !== undefined) return Effect.void
  const next = cameraAfter(a.view, input, { width: a.drawn.width, height: a.drawn.height }, a.cameraOptions)
  if (next === a.view) return Effect.void
  const [was, now] = [percentOf(a.view.zoom), percentOf(next.zoom)]
  a.view = next
  const mouse = a.pointers.mouse
  return Effect.gen(function*() {
    yield* SubscriptionRef.set(a.shown.camera, next)
    if (mouse !== undefined) yield* hover(a, mouse.at)
    if (now !== was) yield* say(a, zoomed(now), "zoom")
  })
}

const keyed = <S, A, R, E>(a: Actor<S, A, R, E>, input: Extract<Input, { readonly _tag: "Key" }>) => {
  const h = a.held
  if (isZoomKey(input.key)) return zoom(a, { _tag: "Key", key: input.key })
  if (input.key === "Escape") return h === undefined ? interact(a.shown, IDLE) : end(a, h, "cancel")
  if (input.key === "Space" || input.key === "Enter") {
    if (h === undefined) return pickUp(a, input.shift === true)
    return input.shift === true && h.end !== undefined ? switched(a, h, h.end) : end(a, h, "drop")
  }
  const direction = DIRS[input.key]
  // With a drag in hand the arrows move it; Tab, Home and End do nothing.
  if (h !== undefined) return direction === undefined ? Effect.void : nudge(h, direction, input.shift === true)
  return walk(a, input.key, input.shift === true)
}

type Pointer = Extract<Input, { readonly _tag: "Down" | "Move" | "Up" | "Cancel" }>

/** A pointer's press, move, release and cancel, each by its own name. */
const { $match: matchPointer } = /*#__PURE__*/ Data.taggedEnum<ByTag<Pointer>>()

/**
 * A pointer's input, its pointer followed first (`Pointers.track`): a press holds the part under it, the drag's own
 * pointer moves it and lets it go. With nothing in hand, only the mouse hovers: its move hovers the part under it, and
 * its cancel none; another pointer's, a touch's, changes no hover.
 */
const pointed = <S, A, R, E>(a: Actor<S, A, R, E>, input: Pointer) => {
  const h = a.held
  const own = h !== undefined && h.pointer === input.pointer
  const [pointers, ofMouse] = Pointers.track(a.pointers, input)
  a.pointers = pointers
  const mouse = ofMouse && h === undefined
  return matchPointer(input, {
    Down: (down) =>
      h === undefined
        ? Effect.flatMap(
          partAt(a, down.sample.at),
          (part) => part === undefined ? Effect.void : press(a, part, down.sample, { pointer: down.pointer })
        )
        : Effect.void,
    Move: (move) => mouse ? hover(a, move.sample.at) : own ? moved(h, move.sample) : Effect.void,
    Up: () => own ? end(a, h, "drop") : Effect.void,
    Cancel: () => mouse ? hover(a, undefined) : own ? end(a, h, "cancel") : Effect.void
  })
}

/** One input: every tool stepped with it, in the order given, then the stage's own handling. */
const handle = <S, A, R, E>(a: Actor<S, A, R, E>, input: Input): Effect.Effect<void, never, R> => {
  a.tools = Array.map(a.tools, (t) => t.step(input))
  if (isKey(input)) return keyed(a, input)
  return isZoom(input) ? zoom(a, input) : pointed(a, input)
}

/** A new state, drawn and shown; a drag in hand is rebased onto it, regenerating, and ends where the rebase aborts. */
const setState = <S, A, R, E>(a: Actor<S, A, R, E>, next: S): Effect.Effect<boolean, never, R> =>
  Effect.gen(function*() {
    const h = a.held
    if (h === undefined) return yield* draw(a, next)
    const scene = yield* Effect.option(a.target.render(next, a.drawn))
    if (Option.isNone(scene)) return false
    a.state = next
    a.drawn = scene.value
    yield* SubscriptionRef.set(a.shown.state, next)
    // The drag's next preview shows the new state; an abort (its part gone from the new drawing) ends it here.
    const rebased = yield* h.session.rebase(next, scene.value, REGENERATE)
    if (!isAbort(rebased.decision)) return true
    a.held = undefined
    yield* Scope.close(h.scope, Exit.void)
    yield* show(a.shown, scene.value)
    yield* interact(a.shown, IDLE)
    yield* freeScreen(a.films)
    yield* say(a, ended(h.label, false), "drag")
    return true
  })

/** Work done for a caller, answered once done: a defect reaches the caller, an interrupt answers as done. */
const reply = <X, R>(work: Effect.Effect<X, never, R>, done: Deferred.Deferred<void>) =>
  Effect.onExit(
    work,
    (exit) =>
      Deferred.done(done, Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) ? Exit.void : Exit.asVoid(exit))
  )

const turn = <S, A, R, E>(a: Actor<S, A, R, E>, message: Message<S, A>): Effect.Effect<unknown, never, R> =>
  matchMessage(message, {
    Preview: (m) => previewed(a, m.held, m.preview),
    // Suspended: the tools are the page's code, so one that throws fails this input, told to its caller, not the actor.
    Input: (m) => reply(Effect.suspend(() => handle(a, m.input)), m.done),
    SetState: (m) => reply(setState(a, m.state), m.done)
  })

/** The actor: each message in turn; a defect in one ends that one, not the actor. */
const run = <S, A, R, E>(a: Actor<S, A, R, E>): Effect.Effect<never, never, R> =>
  Effect.forever(Effect.flatMap(Queue.take(a.mailbox), (message) => Effect.exit(turn(a, message))))

/** The mailbox closed with the stage: what waits in it is answered as done, then it is shut. Synchronous, so no offer slips between. */
const close = <S, A>(mailbox: Queue.Queue<Message<S, A>>): Effect.Effect<void> =>
  Effect.sync(() => {
    for (let m = Queue.takeUnsafe(mailbox); m !== undefined; m = Queue.takeUnsafe(mailbox)) {
      if (Exit.isSuccess(m) && !isPreview(m.value)) Deferred.doneUnsafe(m.value.done, Exit.void)
    }
    Queue.shutdownUnsafe(mailbox)
  })

/** A message for the actor, answered once handled; nothing to wait for once the stage is closed. */
const ask = <S, A>(mailbox: Queue.Queue<Message<S, A>>, make: (done: Deferred.Deferred<void>) => Message<S, A>) =>
  Effect.gen(function*() {
    const done = yield* Deferred.make<void>()
    if (!(yield* Queue.offer(mailbox, make(done)))) return
    yield* Deferred.await(done)
  })

/** The motion services the stage was made with, given to a clip it plays: the frame clock, presets and preferences. */
const motionOf = /*#__PURE__*/ Effect.gen(function*() {
  const clock = yield* FrameClock
  const presets = yield* Motion.Presets
  const preferences = yield* Effect.serviceOption(Preferences.Preferences)
  return <X>(effect: Effect.Effect<X>): Effect.Effect<X> => {
    const pinned = effect.pipe(Effect.provideService(FrameClock, clock), Effect.provideService(Motion.Presets, presets))
    return Option.match(preferences, {
      onNone: () => pinned,
      onSome: (p) => Effect.provideService(pinned, Preferences.Preferences, p)
    })
  }
})

/**
 * A clip played on the stage's frames, in a player of its own, until it settles. The player's frames are shown as they
 * come, each whole; once it settles, its last frame (the player keeps it) is shown if it was not already. A pause is
 * the barrier that lets the settling update publish its frame first.
 */
const play = <S, A>(shown: Shown<S, A>, clip: Motion.Clip | Motion.Timeline): Effect.Effect<void> =>
  Effect.scoped(Effect.gen(function*() {
    const player = yield* Player.make(clip)
    let last: Scene.Scene | undefined
    const forwarding = yield* Stream.runForEach(player.frames, (scene) => {
      last = scene
      return Effect.uninterruptible(show(shown, scene))
    }).pipe(Effect.forkScoped)
    yield* player.awaitSettled
    yield* player.pause
    yield* Fiber.interrupt(forwarding)
    const final = yield* Stream.runHead(player.frames)
    if (Option.isSome(final) && final.value !== last) yield* show(shown, final.value)
  }))

/** A clip started in a fiber of the stage's films; none while a drag holds the screen. */
const started = <S, A>(
  shown: Shown<S, A>,
  films: Films,
  motion: <X>(effect: Effect.Effect<X>) => Effect.Effect<X>,
  clip: Motion.Clip | Motion.Timeline
): Effect.Effect<Fiber.Fiber<void> | undefined> =>
  films.lock.withPermits(1)(
    Effect.suspend(() => (films.held ? Effect.undefined : FiberSet.run(films.plays, motion(play(shown, clip)))))
  )

/**
 * A clip played as `play` plays it, in a fiber of the stage's films, which a press ends: the caller's `play` completes
 * then, as it does once the clip settles. Begun while a drag holds the screen, it shows nothing and completes at once.
 * A caller interrupted ends its clip too, and a defect in the clip reaches it.
 */
const played = <S, A>(
  shown: Shown<S, A>,
  films: Films,
  motion: <X>(effect: Effect.Effect<X>) => Effect.Effect<X>
) =>
(clip: Motion.Clip | Motion.Timeline): Effect.Effect<void> =>
  Effect.uninterruptibleMask((restore) =>
    Effect.flatMap(
      started(shown, films, motion, clip),
      (fiber) =>
        fiber === undefined ? Effect.void : Effect.onInterrupt(
          restore(
            Effect.flatMap(Fiber.await(fiber), (exit) =>
              Exit.isSuccess(exit) || Cause.hasInterruptsOnly(exit.cause) ? Effect.void : Effect.failCause(exit.cause))
          ),
          () =>
            Fiber.interrupt(fiber)
        )
    )
  )

const json = <S, A>(stage: Stage<S, A>) => ({
  _id: "Stage",
  state: SubscriptionRef.getUnsafe(stage.state),
  camera: SubscriptionRef.getUnsafe(stage.camera),
  interaction: SubscriptionRef.getUnsafe(stage.interaction)._tag
})

class StageImpl<S, A> extends Pipeable.Class implements Stage<S, A> {
  readonly [TypeId]: TypeId = TypeId
  readonly state: SubscriptionRef.SubscriptionRef<S>
  readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  readonly interaction: SubscriptionRef.SubscriptionRef<Interaction<A>>
  readonly frames: Stream.Stream<Scene.Scene>
  readonly input: (event: Input) => Effect.Effect<void>
  readonly setState: (next: S) => Effect.Effect<void>
  readonly play: (clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
  constructor(
    shown: Shown<S, A>,
    mailbox: Queue.Queue<Message<S, A>>,
    play: (clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
  ) {
    super()
    this.state = shown.state
    this.scene = shown.scene
    this.camera = shown.camera
    this.interaction = shown.interaction
    this.frames = Stream.fromPubSub(shown.frames)
    this.input = (input) => ask(mailbox, (done) => ({ _tag: "Input", input, done }))
    this.setState = (state) => ask(mailbox, (done) => ({ _tag: "SetState", state, done }))
    this.play = play
  }
  toJSON(): unknown {
    return json(this)
  }
  override toString(): string {
    return Inspectable.toStringUnknown(json(this))
  }
  [Inspectable.NodeInspectSymbol](): unknown {
    return json(this)
  }
}

/** A stage for `options.state`, drawn from `options.scene` (an empty 0 × 0 scene unless given); its actor runs in the scope. */
export const make = <S, A, R, E>(options: Options<S, A, R, E>): Effect.Effect<Stage<S, A>, E, Scope.Scope | R> =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const first = yield* options.target.render(options.state, options.scene ?? Scene.empty(0, 0))
    const shown: Shown<S, A> = {
      state: yield* SubscriptionRef.make(options.state),
      scene: yield* SubscriptionRef.make(first),
      camera: yield* SubscriptionRef.make(Camera.identity),
      interaction: yield* SubscriptionRef.make<Interaction<A>>(IDLE),
      frames: yield* PubSub.unbounded<Scene.Scene>()
    }
    const mailbox = yield* Queue.unbounded<Message<S, A>>()
    const films: Films = { plays: yield* FiberSet.make<void>(), lock: yield* Semaphore.make(1), held: false }
    const actor: Actor<S, A, R, E> = {
      target: options.target,
      cameraOptions: options.camera,
      shown,
      scope,
      mailbox,
      films,
      state: options.state,
      drawn: first,
      view: Camera.identity,
      tools: Array.map(options.tools ?? [], (t) => t.start()),
      held: undefined,
      pointers: Pointers.make(),
      voice: yield* Effect.serviceOption(A11y.Announcer)
    }
    // Added before the actor is forked, so it runs after the actor is stopped.
    yield* Scope.addFinalizer(scope, Effect.andThen(close(mailbox), PubSub.shutdown(shown.frames)))
    yield* Effect.forkIn(run(actor), scope)
    return new StageImpl(shown, mailbox, played(shown, films, yield* motionOf))
  })
