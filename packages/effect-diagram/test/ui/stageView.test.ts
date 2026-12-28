// @vitest-environment happy-dom
/**
 * A stage on a page: `BoardView.make(stage)`, the board's own view over what a stage gives one (`Stage.viewAdapter`),
 * driven by the events Chrome fires (`hands.ts`), over the slider of `../drag/slider.ts`: a 10 × 10 knob centred at
 * (value, 50) on a 300 × 100 track, at 50, its stops 50, 150 and 250.
 *
 * Worked by hand:
 * - The knob at 50 is drawn from x = 45. Pressed on its middle and carried to (148, 50), the nearest stop is 150: the
 *   view shows the drag's preview, the knob from 145, and drops it there. A finger that lands on the knob carries it
 *   too, as what moves takes the touch (`touch-action:none`); one that lands beside it is the page's scroll, and the
 *   slider stays at 50.
 * - A view the page drops while a hand holds the knob lets it go: the stage holds nothing, its slider at 50.
 * - The keys walk the tagged slider's two parts, the knob at 50 and then the tag centred on (200, 20): each is ringed,
 *   4 px outside its box (the knob's from 41, the tag's from 191), and neither fades, as a stage's part is walked, not
 *   pinned. A move of the mouse over nothing takes the ring off.
 * - A locked slider's knob leads nowhere, so nothing on the page marks it as moving; unlocked at 50, it is drawn as it
 *   was, from 45, and marked.
 * - Over a proxy of the stage's adapter that forwards its fields, or a copy of it, the view shows and sends what it
 *   does over the adapter itself: the keys on the knob, the knob carried to 150, a zoom and a press on the minimap.
 * - What the stage says, the view's live region says: "knob selected. Space picks it up.", and the tag's when its key's
 *   window of 250 ms ends. A page's own announcer says it instead, and the region nothing.
 * - `+` steps the zoom from 1 to 1.5 about the view's middle, (150, 50), where the stage's camera, the scene point at
 *   the view's (0, 0), is then 150 - 150 / 1.5 = 50 across and 50 - 50 / 1.5 = 16.67 down: the drawing is mapped by
 *   (-50, -16.67) × 1.5 = (-75, -25). A press on the minimap at (200, 50) shows that point at the middle: the camera
 *   at (100, 16.67), the drawing mapped by (-150, -25), and the map's window 300 / 1.5 = 200 wide from 100.
 */
import { describe, expect, it } from "@effect/vitest"
import * as A11y from "effect-diagram/A11y"
import * as BoardView from "effect-diagram/BoardView"
import * as Scene from "effect-diagram/Scene"
import * as Stage from "effect-diagram/Stage"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { sceneAt } from "../../../board/src/internal/stage/camera.ts"
import { BoardViewProps } from "../../../board/src/ui/board/definition.ts"
import { TakeInput } from "../../../board/src/ui/board/gestures.ts"
import * as Hands from "../../../board/src/ui/hands.ts"
import { KNOB, TAG, tagged } from "../drag/slider.ts"
import { answered, type Cards, cards, lock, stageOf } from "../stage/kit.ts"

type Needs = TestHost.TestHost | TestAnimationFrames.TestAnimationFrames | Scope.Scope
const run = <A, E>(f: Effect.Effect<A, E, Needs>) =>
  f.pipe(Effect.scoped, Effect.provide(Layer.merge(TestHost.layer(), TestAnimationFrames.layer)))

type Attrs = Readonly<Record<string, string | undefined>>
const attrs = (node: Locator.Node): Attrs => node.attrs ?? {}

/**
 * A stage's view on a page, made over the stage or over `seen`, an adapter of it, and the hands that drive it: what
 * they do is settled when `does` returns.
 */
const viewOf = <S, A>(
  stage: Stage.Stage<S, A>,
  plugins: ReadonlyArray<BoardView.BoardPlugin> = [],
  seen: Stage.Stage<S, A> | Stage.ViewAdapter = stage
) =>
  Effect.gen(function*() {
    const { host } = yield* TestHost.TestHost
    const view = BoardView.make(seen, { label: "A slider", plugins })
    const Page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view: (h) => view(h)
    })
    // The page's fibers run on the host's scheduler and the stage's on the test's, so each is given its turns.
    const settled = Effect.repeat(Effect.andThen(Effect.yieldNow, TestHost.settle), { times: 20 })
    const page = yield* TestHost.mount(Page, {})
    yield* settled
    const mountOf = (name: string) => Option.getOrThrow(Array.findFirst(host.mounts(), (m) => m.mount.name === name))
    const props = () => {
      const args: unknown = mountOf(TakeInput.name).mount.args
      Schema.asserts(BoardViewProps, args)
      return args
    }
    const drawn = () => page.all(Locator.attr("data-mark"))
    const attrsOf = (id: string): Attrs =>
      Option.match(Array.findFirst(drawn(), (m) => attrs(m)["data-mark"] === id), { onNone: () => ({}), onSome: attrs })
    const drawnAt = (at: Scene.Point) =>
      Option.getOrUndefined(
        Option.map(
          Scene.hit(SubscriptionRef.getUnsafe(stage.scene), sceneAt(SubscriptionRef.getUnsafe(stage.camera), at), 0),
          (mark) => attrsOf(mark.id)["style"]
        )
      )
    const hands = yield* Hands.make((said) => mountOf(TakeInput.name).answer(said), props, drawnAt, () => ({
      width: 300,
      height: 100
    }))
    const plane = Locator.attr("class", "ed-plane").pipe(Locator.inside(Locator.tag("svg")))
    return {
      page,
      hands,
      /** What a hand does, or a plugin's own mount hears, and the page and the stage settled after it. */
      does: (act: Effect.Effect<void>) => Effect.andThen(act, settled),
      answer: (name: string, value: unknown) => Effect.sync(() => mountOf(name).answer(value)),
      attrsOf,
      /** The boxes ringed: each its left edge and its width. */
      rings: () =>
        Array.map(
          page.all(Locator.attr("rx", "6").pipe(Locator.inside(plane))),
          (ring) => [attrs(ring)["x"], attrs(ring)["width"]]
        ),
      transform: () => attrs(page.get(plane))["transform"],
      said: () => Locator.textOf(page.get(Locator.attr("role", "status")))
    }
  })

const at = (x: number, y = 50): Scene.Point => ({ x, y })
const arrow = { key: "ArrowRight", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false }

describe("a stage in a view", () => {
  it.effect("shows its scene, a drag's preview as the hand moves, and the state it drops in", () =>
    run(Effect.gen(function*() {
      const stage = yield* stageOf()
      const t = yield* viewOf(stage)
      expect(t.attrsOf(KNOB)["x"]).toBe("45")
      yield* t.does(t.hands.down(at(50)))
      yield* t.does(t.hands.move(at(148)))
      yield* answered(stage, 2)
      yield* t.does(Effect.void)
      expect(t.attrsOf(KNOB)).toMatchObject({ x: "145", "data-state": "dragging" })
      expect(stage.state.value).toEqual({ value: 50 })
      yield* t.does(t.hands.up(at(148)))
      expect(stage.state.value).toEqual({ value: 150 })
      expect(t.attrsOf(KNOB)["x"]).toBe("145")
      expect(t.attrsOf(KNOB)["data-state"]).toBeUndefined()
    })))

  it.effect("gives a finger what moves, and the page the rest", () =>
    run(Effect.gen(function*() {
      const stage = yield* stageOf()
      const t = yield* viewOf(stage)
      yield* t.does(t.hands.touchDown(at(100)))
      yield* t.does(t.hands.touchMove(at(148)))
      yield* t.does(t.hands.touchUp(at(148)))
      expect(stage.state.value).toEqual({ value: 50 })
      yield* t.does(t.hands.touchDown(at(50)))
      yield* t.does(t.hands.touchMove(at(148)))
      yield* t.does(t.hands.touchUp(at(148)))
      expect(stage.state.value).toEqual({ value: 150 })
    })))

  it.effect("draws on when a part it shows leaves the state while a hand holds another", () =>
    run(Effect.gen(function*() {
      const stage = yield* Stage.make<Cards>({ state: { a: 50, b: 120 }, target: cards })
      const t = yield* viewOf(stage)
      yield* t.does(t.hands.down(at(50)))
      yield* t.does(t.hands.move(at(65)))
      yield* t.does(t.hands.move(at(80)))
      yield* Effect.asVoid(answered(stage, 3))
      yield* t.does(stage.setState({ a: 50 }))
      yield* t.does(t.hands.move(at(88)))
      yield* t.does(t.hands.up(at(88)))
      expect(SubscriptionRef.getUnsafe(stage.interaction)._tag).not.toBe("Dragging")
      expect(Record.keys(stage.state.value)).toEqual(["a"])
      expect([t.attrsOf("a")["data-mark"], t.attrsOf("b")["data-mark"]]).toEqual(["a", undefined])
    })))

  it.effect("lets go of what a hand holds when the page drops the view", () =>
    run(Effect.gen(function*() {
      const stage = yield* stageOf()
      const page = yield* Scope.make()
      const t = yield* Scope.provide(viewOf(stage), page)
      yield* t.does(t.hands.down(at(50)))
      yield* t.does(t.hands.move(at(148)))
      yield* Effect.asVoid(answered(stage, 2))
      yield* Scope.close(page, Exit.void)
      yield* Effect.repeat(TestHost.settle, { times: 3 })
      expect(SubscriptionRef.getUnsafe(stage.interaction)).toEqual({ _tag: "Idle" })
      expect(stage.state.value).toEqual({ value: 50 })
    })))

  it.effect("rings the part the keys walk to, and fades nothing", () =>
    run(Effect.gen(function*() {
      const stage = yield* Stage.make({ state: { value: 50, tag: 200 }, target: tagged({}) })
      const t = yield* viewOf(stage)
      expect(t.rings()).toEqual([])
      yield* t.does(t.hands.key(arrow))
      expect(t.rings()).toEqual([["41", "18"]])
      expect(t.attrsOf(TAG)["opacity"]).toBeUndefined()
      expect(t.said()).toBe("knob selected. Space picks it up.")
      yield* t.does(t.hands.key(arrow))
      expect(t.rings()).toEqual([["191", "18"]])
      yield* TestClock.adjust(A11y.WINDOW_MS)
      yield* t.does(Effect.void)
      expect(t.said()).toBe("tag selected. Space picks it up.")
      yield* t.does(t.hands.hover(at(120, 80)))
      expect(t.rings()).toEqual([])
    })))

  it.effect("marks what moves as the state has it, a state drawn as the one before it was too", () =>
    run(Effect.gen(function*() {
      const stage = yield* Stage.make({ state: { value: 50, locked: true }, target: lock })
      const t = yield* viewOf(stage)
      expect(t.attrsOf(KNOB)["data-drag"]).toBeUndefined()
      yield* t.does(stage.setState({ value: 50, locked: false }))
      expect(t.attrsOf(KNOB)).toMatchObject({ x: "45", "data-drag": "" })
      expect(attrs(t.page.get(Locator.attr("role", "application")))["aria-roledescription"]).toBe("drawing board")
    })))

  it.effect("reads the stage through its adapter's fields alone", () =>
    Testing.InteractionLaws.viewAdapterProxyLaw((over) =>
      run(Effect.gen(function*() {
        const stage = yield* stageOf()
        const given: Array<unknown> = []
        const adapter: Stage.ViewAdapter = {
          ...stage.viewAdapter,
          // A sample's time is the page's clock's, another in each run.
          dispatch: (input) =>
            Effect.andThen(
              Effect.sync(() => void given.push("sample" in input ? { ...input, sample: input.sample.at } : input)),
              stage.viewAdapter.dispatch(input)
            )
        }
        const t = yield* viewOf(stage, [BoardView.plugins.zoomHud(), BoardView.plugins.minimap()], over(adapter))
        const shown = () => JSON.stringify([t.attrsOf(KNOB), t.attrsOf(TAG), t.rings(), t.transform() ?? "", t.said()])
        const content = [shown()]
        const step = (act: Effect.Effect<void>) =>
          Effect.andThen(t.does(act), Effect.sync(() => void content.push(shown())))
        yield* step(t.hands.key(arrow))
        yield* step(t.hands.down(at(50)))
        yield* step(t.hands.move(at(148)))
        yield* answered(stage, 2)
        yield* step(Effect.void)
        yield* step(t.hands.up(at(148)))
        yield* step(Effect.sync(() => Locator.fire(t.page.get(Locator.attr("data-ed-zoom", "+")), "click", {})))
        yield* step(t.answer("TrackMinimap", { x: 200, y: 50 }))
        expect(stage.state.value).toEqual({ value: 150 })
        return { content, given }
      }))
    ))

  it.effect("speaks through the page's announcer where the page gives one", () =>
    run(
      Effect.gen(function*() {
        const stage = yield* stageOf()
        const t = yield* viewOf(stage)
        yield* t.does(t.hands.key(arrow))
        const { said } = yield* A11y.AnnouncementLog
        expect(Array.map(yield* said, (a) => a.message)).toEqual(["knob selected. Space picks it up."])
        expect(t.said()).toBe("")
      }).pipe(Effect.provide(A11y.layerRecorder))
    ))

  it.effect("zooms and pans under the board's own plugins, its camera the scene point at the view's corner", () =>
    run(Effect.gen(function*() {
      const stage = yield* stageOf()
      const t = yield* viewOf(stage, [BoardView.plugins.zoomHud(), BoardView.plugins.minimap()])
      const level = () => Locator.textOf(t.page.get(Locator.attr("data-ed-zoom-level")))
      const shown = () => attrs(t.page.get(Locator.attr("data-ed-viewport")))
      expect([level(), t.transform()]).toEqual(["100%", undefined])
      yield* t.does(Effect.sync(() => Locator.fire(t.page.get(Locator.attr("data-ed-zoom", "+")), "click", {})))
      expect([level(), t.transform()]).toEqual(["150%", "matrix(1.5 0 0 1.5 -75 -25)"])
      expect(t.said()).toBe("Zoomed to 150%.")
      yield* t.does(t.answer("TrackMinimap", { x: 200, y: 50 }))
      expect(t.transform()).toBe("matrix(1.5 0 0 1.5 -150 -25)")
      expect([shown()["x"], shown()["width"]]).toEqual(["100", "200"])
      expect(SubscriptionRef.getUnsafe(stage.camera)).toMatchObject({ x: 100, zoom: 1.5 })
    })))
})
