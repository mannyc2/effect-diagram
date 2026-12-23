/**
 * The stage's runtime (`Stage.make`, contract C4): the hand (`hand.ts`) over any state with a `Drag.Target`. One fiber
 * does the stage's work in the order it was asked: the inputs and the new states, each answered once handled. A drag's
 * previews show between them, from a fiber of the drag's own scope, so one read late never shows over what came after.
 * In each turn the interaction changes last, so a reader who sees it change sees the scene and state that go with it.
 * A clip plays in a fiber of its own, on the services the stage was made with; a press ends the clips and starts its
 * drag from the scene they left on screen, which is also what it hits. The drag owns the screen while it is in hand: a
 * clip begun then shows nothing.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Motion from "@effect-diagram/motion/Motion"
import * as Player from "@effect-diagram/motion/Player"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Cause from "effect/Cause"
import type * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberSet from "effect/FiberSet"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as A11y from "../board/a11y.ts"
import { labelOf, percentOf, selected, zoomed } from "../board/words.ts"
import * as Hand from "./hand.ts"
import { type CameraOptions, hoveredPart, type Interaction, type Options, type Stage, TypeId } from "./stageTypes.ts"

const IDLE: Interaction<never> = { _tag: "Idle" }

/** A rebase's decision on `setState`: the drag goes on from the new state, its choices listed again at the pointer. */
const regenerate = (): Drag.RebaseDecision => ({ _tag: "Regenerate" })

/** The state, its own drawing (what the stage shows once a drag is over, and what the keys walk), and its number. */
interface Drawn<S> {
  readonly state: S
  readonly scene: Scene.Scene
  readonly version: number
}

/** What a stage shows, and what its steps share. */
interface Live<S, A, E> extends Hand.Holding<S, A>, Pick<Stage<S, A>, "state" | "scene" | "camera" | "interaction"> {
  readonly target: Drag.Target<S, A, never, E>
  readonly cameraOptions: CameraOptions | undefined
  readonly drawn: Ref.Ref<Drawn<S>>
  readonly frames: PubSub.PubSub<Scene.Scene>
  /** The clips playing. */
  readonly clips: FiberSet.FiberSet<void>
  /** What the stage says aloud: the page's announcer, read optionally as it is made; none says nothing. */
  readonly voice: Option.Option<A11y.Announcer["Service"]>
}

/** A scene on screen and on `frames`: each change once, the same scene shown twice in a row published once. */
const show = <S, A, E>(live: Live<S, A, E>, scene: Scene.Scene): Effect.Effect<void> =>
  Effect.flatMap(SubscriptionRef.get(live.scene), (now) =>
    now === scene
      ? Effect.void
      : Effect.andThen(SubscriptionRef.set(live.scene, scene), PubSub.publish(live.frames, scene)))

const showDrawn = <S, A, E>(live: Live<S, A, E>) => Effect.flatMap(Ref.get(live.drawn), (d) => show(live, d.scene))

/** `next` drawn from the state's drawing and made the stage's state; none where its drawing fails (refused). */
const draw = <S, A, E>(live: Live<S, A, E>, next: S) =>
  Effect.gen(function*() {
    const was = yield* Ref.get(live.drawn)
    const scene = yield* Effect.option(live.target.render(next, was.scene))
    if (Option.isNone(scene)) return undefined
    const now: Drawn<S> = { state: next, scene: scene.value, version: was.version + 1 }
    yield* Ref.set(live.drawn, now)
    yield* SubscriptionRef.set(live.state, next)
    return now
  })

/** The stage as the hand works it. */
const hostOf = <S, A, E>(live: Live<S, A, E>): Hand.Host<S, A> => {
  const say: Hand.Host<S, A>["say"] = (words, key) =>
    Option.isNone(live.voice) || words === "" ? Effect.void : live.voice.value.announce(words, { key })
  const interact = (next: Interaction<A>) => SubscriptionRef.set(live.interaction, next)
  const hover = (part: string | undefined) => interact(part === undefined ? IDLE : { _tag: "Hover", part })
  const counts = () => true
  const host: Hand.Host<S, A> = {
    hand: live.hand,
    drag: live.drag,
    target: live.target,
    cameraOptions: live.cameraOptions,
    slop: 0,
    plate: 0,
    counts,
    strict: false,
    now: Effect.gen(function*() {
      const { scene: drawn, state, version } = yield* Ref.get(live.drawn)
      const [scene, camera] = [yield* SubscriptionRef.get(live.scene), yield* SubscriptionRef.get(live.camera)]
      const interaction = yield* SubscriptionRef.get(live.interaction)
      return { state, scene, drawn, version, camera, interaction, on: hoveredPart(interaction) }
    }),
    movable: (drawn, part) => Hand.moves({ target: live.target, counts }, drawn, part),
    say,
    hover,
    walk: (part) =>
      Effect.gen(function*() {
        if (part === undefined) return yield* hover(part)
        // The hover is the keys' till the mouse moves.
        yield* Ref.update(live.hand, (a) => ({ ...a, pointers: { ...a.pointers, mouse: undefined } }))
        yield* hover(part)
        yield* say(selected(labelOf((yield* Ref.get(live.drawn)).scene, part), false, true), "selection")
      }),
    look: (now, move) =>
      Effect.gen(function*() {
        const camera = move(now.camera)
        if (camera === now.camera) return
        yield* SubscriptionRef.set(live.camera, camera)
        const { mouse } = (yield* Ref.get(live.hand)).pointers
        if (mouse !== undefined) yield* Hand.hover(host, { ...now, camera }, mouse.at)
        const zoom = percentOf(camera.zoom)
        if (zoom !== percentOf(now.camera.zoom)) yield* say(zoomed(zoom), "zoom")
      }),
    press: () => Effect.void,
    unpress: () => Effect.void,
    begins: FiberSet.clear(live.clips),
    // A press that fails before its drag is in hand holds nothing.
    start: (options) => Effect.onError(Drag.start(live.target, options), () => Hand.abort(live)),
    show: (h, _d, preview, _before, saying) =>
      Effect.andThen(
        Effect.andThen(show(live, preview.scene), saying),
        interact({ _tag: "Dragging", part: h.part, preview })
      ),
    over: (switching) => Effect.andThen(showDrawn(live), switching ? Effect.void : interact(IDLE)),
    land: (_h, _d, action) =>
      Effect.gen(function*() {
        const next = live.target.apply((yield* Ref.get(live.drawn)).state, action)
        return Option.isSome(next) && (yield* draw(live, next.value)) !== undefined
      }),
    back: () => Effect.void
  }
  return host
}

/** A new state, drawn and shown; a drag in hand, which owns the screen, is rebased onto it and shows it next. */
const setState = <S, A, E>(live: Live<S, A, E>, host: Hand.Host<S, A>, next: S) =>
  Effect.gen(function*() {
    const now = yield* draw(live, next)
    if (now === undefined) return
    yield* (yield* Hand.heldOf(live)) === undefined ? show(live, now.scene) : Hand.rebase(host, now, regenerate)
  })

/**
 * A clip played on the stage's frames, in a player of its own, until it settles. The player's frames are shown as they
 * come, each whole; once it settles, its last frame (the player keeps it) is shown if it was not already. A pause is
 * the barrier that lets the settling update publish its frame first.
 */
const playing = <S, A, E>(live: Live<S, A, E>, clip: Motion.Clip | Motion.Timeline): Effect.Effect<void> =>
  Effect.scoped(Effect.gen(function*() {
    const player = yield* Player.make(clip)
    const shown = yield* Stream.runForEach(player.frames, (scene) => Effect.uninterruptible(show(live, scene)))
      .pipe(Effect.forkScoped)
    yield* player.awaitSettled
    yield* player.pause
    yield* Fiber.interrupt(shown)
    const last = yield* Stream.runHead(player.frames)
    if (Option.isSome(last)) yield* show(live, last.value)
  }))

/** How work ended, for its caller: a defect in it is the caller's; an interrupt, a press's or the stage's end, is not. */
const answer = (exit: Exit.Exit<unknown>): Exit.Exit<void> =>
  Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause) ? Exit.void : Exit.asVoid(exit)

/**
 * A clip played in a fiber of the stage's, which a press ends: the caller's `play` completes then, as it does once the
 * clip settles. Begun while a drag holds the screen, it shows nothing and completes at once: whether one does and the
 * clip's start are one step, so no clip starts between a press that ends them and its drag. A caller interrupted ends
 * its clip too.
 */
const play =
  <S, A, E>(live: Live<S, A, E>, run: (clip: Effect.Effect<void>) => Fiber.Fiber<void>): Stage<S, A>["play"] =>
  (clip) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.suspend(() => {
        const { ending, held } = Ref.getUnsafe(live.hand)
        if (held !== undefined || ending) return Effect.void
        const fiber = run(playing(live, clip))
        return Effect.onInterrupt(
          restore(Effect.flatMap(Fiber.await(fiber), answer)),
          () => Fiber.interrupt(fiber)
        )
      })
    )

/** Work for the stage's fiber, and its answer to whoever asked. */
interface Asked {
  readonly work: Effect.Effect<void>
  readonly done: Deferred.Deferred<void>
}

/**
 * Work done one at a time, in the order it was asked, on a fiber of the scope's: each answered once done, a defect told
 * to whoever asked it. What waits as the scope closes is answered as done, as is what is asked after.
 */
const turns = /*#__PURE__*/ Effect.gen(function*() {
  const mailbox = yield* Queue.unbounded<Asked>()
  // Added before the fiber is forked, so it runs once the fiber is stopped. Synchronous, so no offer slips between.
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (let m = Queue.takeUnsafe(mailbox); m !== undefined; m = Queue.takeUnsafe(mailbox)) {
        if (Exit.isSuccess(m)) Deferred.doneUnsafe(m.value.done, Exit.void)
      }
      Queue.shutdownUnsafe(mailbox)
    })
  )
  yield* Effect.forkScoped(
    Effect.forever(
      Effect.flatMap(
        Queue.take(mailbox),
        ({ done, work }) => Effect.exit(Effect.onExit(work, (exit) => Deferred.done(done, answer(exit))))
      )
    )
  )
  return (work: Effect.Effect<void>): Effect.Effect<void> =>
    Effect.gen(function*() {
      const done = yield* Deferred.make<void>()
      if (yield* Queue.offer(mailbox, { work, done })) yield* Deferred.await(done)
    })
})

/**
 * The page's target, its drawings given the services the stage was made with. All of them, not a pick: `R` is the
 * page's own, known here as a type alone, so the stage has no keys to pick it by.
 */
const closed = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  services: Context.Context<R>
): Drag.Target<S, A, never, E> => ({
  ...target,
  render: (state, from) => Effect.provideContext(target.render(state, from), services)
})

/** What every stage inherits: `pipe`. */
class Piped extends /*#__PURE__*/ Pipeable.Class {}

/** A stage for `options.state`, drawn from `options.scene` (an empty 0 × 0 scene unless given); it lives in the scope. */
export const make = <S, A, R, E>(options: Options<S, A, R, E>): Effect.Effect<Stage<S, A>, E, Scope.Scope | R> =>
  Effect.gen(function*() {
    const target = closed(options.target, yield* Effect.context<R>())
    const scene = yield* target.render(options.state, options.scene ?? Scene.empty(0, 0))
    const clips = yield* FiberSet.make<void>()
    const live: Live<S, A, E> = {
      ...(yield* Hand.make<S, A>(options.tools)),
      target,
      cameraOptions: options.camera,
      drawn: yield* Ref.make<Drawn<S>>({ state: options.state, scene, version: 0 }),
      state: yield* SubscriptionRef.make(options.state),
      scene: yield* SubscriptionRef.make(scene),
      camera: yield* SubscriptionRef.make(Camera.identity),
      interaction: yield* SubscriptionRef.make<Interaction<A>>(IDLE),
      frames: yield* Effect.acquireRelease(PubSub.unbounded<Scene.Scene>(), PubSub.shutdown),
      clips,
      voice: yield* Effect.serviceOption(A11y.Announcer)
    }
    const host = hostOf(live)
    const turn = yield* turns
    const json = () => ({
      _id: "Stage",
      state: SubscriptionRef.getUnsafe(live.state),
      camera: SubscriptionRef.getUnsafe(live.camera),
      interaction: SubscriptionRef.getUnsafe(live.interaction)._tag
    })
    const own: Omit<Stage<S, A>, "pipe"> = {
      [TypeId]: TypeId,
      state: live.state,
      scene: live.scene,
      camera: live.camera,
      interaction: live.interaction,
      frames: Stream.fromPubSub(live.frames),
      input: (input) => turn(Hand.handle(host, input)),
      setState: (next) => turn(setState(live, host, next)),
      play: play(live, yield* FiberSet.runtime(clips)()),
      toJSON: json,
      toString: () => Inspectable.toStringUnknown(json()),
      [Inspectable.NodeInspectSymbol]: json
    }
    return Object.assign(new Piped(), own)
  })
