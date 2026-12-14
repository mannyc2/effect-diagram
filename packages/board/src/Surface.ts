/**
 * A surface is the board without a diagram (spec 04 §3.3's generic stage): any state `S` a `Drag.Target` draws, its
 * scene, a camera, a mailbox of inputs read in order, the page's tools running beside it, and a player for the clips
 * it is asked to play. A press holds the part under it and starts its drag; the moves show the drag's frames; a
 * release lands the state the drag chose (`Target.apply`), and a cancel or Escape puts the scene back. A wheel, a
 * pinch and the zoom keys move the camera, anchored as on a board.
 *
 * It is named apart from motion's `Stage` (DESIGN-3, the place a film's lines plan on), which keeps that name.
 *
 * @since 1.0.0
 */
import * as Part from "@effect-diagram/doc/Part"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Motion from "@effect-diagram/motion/Motion"
import * as Player from "@effect-diagram/motion/Player"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import { pipeArguments } from "effect/Pipeable"
import type * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { CameraOptions, Input } from "./internal/board/boardTypes.ts"
import { cameraAfter, isZoomKey } from "./internal/board/camera.ts"
import { startSession } from "./internal/board/seam.ts"
import type * as ToolState from "./ToolState.ts"

/** The brand every surface carries. */
export const TypeId = "~effect-diagram/board/Surface" as const

/** The brand's type. */
export type TypeId = typeof TypeId

/** A live surface for a state `S`; it lives as long as the scope it was made in. */
export interface Surface<S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** The state, as the last drop or `setState` left it. */
  readonly state: SubscriptionRef.SubscriptionRef<S>
  /** The scene on screen. */
  readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /** The page's tools' active paths, root first, in the order the tools were given. */
  readonly tools: SubscriptionRef.SubscriptionRef<ReadonlyArray<ReadonlyArray<string>>>
  /** Every scene shown from when it is read: the drag's frames, the drawn states, a clip's frames. */
  readonly frames: Stream.Stream<Scene.Scene>
  /** An input, handled after those before it; it completes once handled. */
  readonly input: (event: Input) => Effect.Effect<void>
  /** A new state, drawn and shown; a drag in hand is cancelled first. */
  readonly setState: (next: S) => Effect.Effect<void>
  /** A clip or a timeline played on the surface's frames; it completes once settled. */
  readonly play: (clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
}

/** What a surface is made from. */
export interface Options<S> {
  readonly state: S
  /** How the state is drawn, what its parts' drags are, and how a dropped choice changes it. */
  readonly target: Drag.Target<S>
  /** The scene the state is drawn into first: its width and room. */
  readonly scene: Scene.Scene
  readonly camera?: CameraOptions | undefined
  /** Charts that run beside the surface's own input, each input offered to every one (`ToolState.tool`). */
  readonly tools?: ReadonlyArray<ToolState.Tool> | undefined
}

/** Whether a value is a surface. Total: any value may be asked. */
export const isSurface = (u: unknown): u is Surface<unknown> => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

interface Held<S> {
  readonly pointer: number | undefined
  readonly session: Drag.Session<S>
  readonly scope: Scope.Closeable
}

interface Running<S> {
  readonly options: Options<S>
  readonly state: SubscriptionRef.SubscriptionRef<S>
  readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  readonly tools: SubscriptionRef.SubscriptionRef<ReadonlyArray<ReadonlyArray<string>>>
  readonly frames: PubSub.PubSub<Scene.Scene>
  readonly scope: Scope.Scope
  readonly services: Context.Context<Text.TextMetrics>
  running: ReadonlyArray<ToolState.Running>
  held: Held<S> | undefined
}

const show = <S>(r: Running<S>, scene: Scene.Scene) =>
  Effect.andThen(SubscriptionRef.set(r.scene, scene), PubSub.publish(r.frames, scene))

const drawn = <S>(r: Running<S>, next: S) =>
  Effect.gen(function*() {
    const from = yield* SubscriptionRef.get(r.scene)
    const scene = yield* Effect.provideContext(r.options.target.render(next, from), r.services)
    yield* SubscriptionRef.set(r.state, next)
    yield* show(r, scene)
  })

const release = <S>(r: Running<S>, how: "drop" | "cancel") =>
  Effect.gen(function*() {
    const h = r.held
    if (h === undefined) return
    r.held = undefined
    const choice = yield* (how === "drop" ? h.session.drop : Effect.as(h.session.cancel, undefined)).pipe(
      Effect.ensuring(Scope.close(h.scope, Exit.void))
    )
    const state = yield* SubscriptionRef.get(r.state)
    const next = choice === undefined ? Option.none() : r.options.target.apply(state, choice.patch)
    yield* Option.match(next, { onNone: () => drawn(r, state), onSome: (s) => drawn(r, s) })
  })

const press = <S>(r: Running<S>, at: Scene.Point, pointer: number | undefined) =>
  Effect.gen(function*() {
    if (r.held !== undefined) return
    const scene = yield* SubscriptionRef.get(r.scene)
    const part = Option.flatMap(Scene.hit(scene, at), (hit) =>
      hit.part === undefined ? Option.none() : Part.fromKey(hit.part))
    if (Option.isNone(part)) return
    const state = yield* SubscriptionRef.get(r.state)
    const scope = yield* Scope.fork(r.scope)
    const session = yield* startSession(r.options.target, state, scene, part.value, at).pipe(
      Scope.provide(scope),
      Effect.provideContext(r.services)
    )
    r.held = { pointer, session, scope }
  })

const handle = <S>(r: Running<S>, input: Input) =>
  Effect.gen(function*() {
    r.running = Array.map(r.running, (t) => t.step(input))
    yield* SubscriptionRef.set(r.tools, Array.map(r.running, (t) => t.path))
    const h = r.held
    switch (input._tag) {
      case "Wheel":
      case "Pinch":
        return yield* moveCamera(r, input)
      case "Key":
        if (isZoomKey(input.key)) return yield* moveCamera(r, { _tag: "Key", key: input.key })
        return input.key === "Escape" ? yield* release(r, "cancel") : undefined
      case "Down":
        return yield* press(r, input.at, input.pointer)
      case "Move":
        if (h === undefined || h.pointer !== input.pointer) return
        return yield* show(r, (yield* h.session.move(input.at)).scene)
      case "Up":
        return h !== undefined && h.pointer === input.pointer ? yield* release(r, "drop") : undefined
      case "Cancel":
        return h !== undefined && h.pointer === input.pointer ? yield* release(r, "cancel") : undefined
    }
  })

const moveCamera = <S>(r: Running<S>, input: Parameters<typeof cameraAfter>[1]) =>
  Effect.gen(function*() {
    const [camera, scene] = [yield* SubscriptionRef.get(r.camera), yield* SubscriptionRef.get(r.scene)]
    const next = cameraAfter(camera, input, { width: scene.width, height: scene.height }, r.options.camera)
    if (next !== camera) yield* SubscriptionRef.set(r.camera, next)
  })

/** What a surface shows of itself when logged or inspected. */
const json = <S>(surface: Surface<S>) => ({
  _id: "Surface",
  tools: SubscriptionRef.getUnsafe(surface.tools),
  camera: SubscriptionRef.getUnsafe(surface.camera)
})

/** A surface for `options.state`, drawn into `options.scene`; it lives as long as the scope. */
export const make = <S>(options: Options<S>): Effect.Effect<Surface<S>, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const services = yield* Effect.context<Text.TextMetrics>()
    const running = Array.map(options.tools ?? [], (t) => t.start())
    const first = yield* options.target.render(options.state, options.scene)
    const r: Running<S> = {
      options,
      state: yield* SubscriptionRef.make(options.state),
      scene: yield* SubscriptionRef.make(first),
      camera: yield* SubscriptionRef.make(Camera.identity),
      tools: yield* SubscriptionRef.make<ReadonlyArray<ReadonlyArray<string>>>(Array.map(running, (t) => t.path)),
      frames: yield* PubSub.unbounded<Scene.Scene>(),
      scope,
      services,
      running,
      held: undefined
    }
    yield* Effect.addFinalizer(() =>
      Effect.andThen(Effect.suspend(() => release(r, "cancel")), PubSub.shutdown(r.frames))
    )
    const inputs = yield* Semaphore.make(1)
    const surface: Surface<S> = {
      [TypeId]: TypeId,
      pipe() {
        // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
        return pipeArguments(this, arguments)
      },
      toJSON() {
        return json(surface)
      },
      toString() {
        return Inspectable.toStringUnknown(json(surface))
      },
      [Inspectable.NodeInspectSymbol]() {
        return json(surface)
      },
      state: r.state,
      scene: r.scene,
      camera: r.camera,
      tools: r.tools,
      frames: Stream.fromPubSub(r.frames),
      input: (event) => inputs.withPermit(handle(r, event)),
      setState: (next) => inputs.withPermit(Effect.andThen(release(r, "cancel"), drawn(r, next))),
      play: (clip) =>
        Effect.scoped(Effect.gen(function*() {
          const player = yield* Player.make(clip)
          yield* Effect.forkScoped(Stream.runForEach(player.frames, (scene) => show(r, scene)))
          yield* player.awaitSettled
        }))
    }
    return surface
  })
