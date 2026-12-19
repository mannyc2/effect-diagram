/**
 * What a newcomer stumbled on (goal 4: six programs written from the docs alone), each as its guide now shows it and
 * run: a board's input waited for, its log asked until it holds a commit, its view's overlays once it has a width and
 * a patch's paths by id; a scene's size and the ids of what an overlay draws; a selection run over a model and a
 * problem's fields; ELK behind a worker, under a route and a plan; where a script places a clip, what an audit lists
 * and what a morph's contrast guard holds. Each expected value is worked by hand in the comment beside it, and the
 * guides' prose says the same.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Color from "effect-diagram/Color"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Elk from "effect-diagram/Elk"
import * as Layers from "effect-diagram/Layers"
import * as Motion from "effect-diagram/Motion"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Story from "effect-diagram/Story"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Viewport from "effect-diagram/Viewport"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { TestAnimationFrames } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import * as boardMain from "../examples/code/guide-boards.ts"
import * as reelMain from "../examples/code/guide-motion.ts"
import * as cardMain from "../examples/code/guide-visual.ts"
import * as board from "../guides/boards/board.ts"
import * as mistakes from "../guides/check-and-fix/mistakes.ts"
import * as repair from "../guides/check-and-fix/repair.ts"
import * as shelves from "../guides/dragging/shelves.ts"
import * as providers from "../guides/effect/providers.ts"
import { guides } from "../guides/index.ts"
import * as reel from "../guides/motion/reel.ts"
import { read } from "../src/files.ts"
import { isProse } from "./tags.ts"

const { $is: logEventIs } = /*#__PURE__*/ Data.taggedEnum<BoardEventLog.DiagramEvent>()
/** A log's snapshot of a document, which holds no patch. */
const isSnapshot = /*#__PURE__*/ logEventIs("SnapshotCompacted")

const proseOf = (id: string): string => {
  const pages = Array.map(guides, (guide) => guide.page(read))
  const doc = Option.getOrThrowWith(Array.findFirst(pages, (p) => p.id === id), () => new Error(`no guide ${id}`))
  return Array.join(Array.flatMap(doc.blocks, (b) => (isProse(b) ? [b.text] : [])), "\n")
}

describe("Boards in code: waits, widths and paths", () => {
  const prose = proseOf("boards")
  /** `initial` with api and queue renamed, as `rename` writes them. */
  const renamed: Model_ = {
    nodes: [{ id: "form", label: "Form" }, { id: "api", label: "Gateway" }, { id: "queue", label: "Jobs" }],
    edges: board.initial.edges
  }

  it.effect("an input is queued: waited for, `+` twice from zoom 1 is 4", () =>
    Effect.gen(function*() {
      // The board's zoom steps are 0.25, 0.5, 1, 2 and 4: from 1, `+` is 2, and `+` again 4.
      expect(yield* boardMain.zoomed).toEqual(Option.some(4))
      // A recorded board's `settle` waits until every input is handled. `+` three times: 2, 4, and 4 again, the last
      // step; then `0` puts the zoom back to 1.
      const recorded = yield* Board.makeRecorded(Flowchart)(board.initial, {
        camera: { zoomSteps: [0.25, 0.5, 1, 2, 4] }
      })
      const zooms = yield* Effect.forEach(["+", "+", "+", "0"] as const, (key) =>
        Effect.gen(function*() {
          yield* recorded.board.input({ _tag: "Key", key })
          yield* recorded.settle
          return (yield* SubscriptionRef.get(recorded.board.camera)).zoom
        }), { concurrency: 1 })
      expect(zooms).toEqual([2, 4, 4, 1])
      expect(prose).toContain("`board.input(event)` queues the event and returns before the board has handled it")
      expect(prose).toContain("presses `+` twice and waits for the camera's zoom to be 4")
    }).pipe(Effect.scoped, Effect.provide(Layers.test)))

  it.effect("a path names a part by id or by place, and the library's own patches name it by id", () =>
    Effect.gen(function*() {
      const made = yield* board.make(board.initial)
      // `api` by its id, and `queue`, the third node, by its place.
      yield* made.edit([{ op: "replace", path: "/nodes/api/label", value: "Gateway" }])
      yield* made.edit([{ op: "replace", path: "/nodes/2/label", value: "Jobs" }])
      expect((yield* SubscriptionRef.get(made.state)).model).toEqual(renamed)
      // What `update` and `modify` write: the type's diff, each path naming its node by id.
      expect(Flowchart.differ.diff(board.initial, renamed)).toEqual([
        { op: "replace", path: "/nodes/api/label", value: "Gateway" },
        { op: "replace", path: "/nodes/queue/label", value: "Jobs" }
      ])
      // `Patch.remove`: the node, and the one edge that names it.
      expect(Patch.remove(Flowchart)(board.initial, { collection: "nodes", id: "queue" })).toEqual([
        { op: "remove", path: "/nodes/queue" },
        { op: "remove", path: "/edges/enqueue" }
      ])
      expect(prose).toContain("`/nodes/queue` or `/nodes/api/label`, or by its place, `/nodes/2`")
    }).pipe(Effect.scoped, Effect.provide(Layers.test)))

  it.live(
    "a commit reaches the log after the edit returns: asked until it holds both, each naming its node by id",
    () =>
      Effect.gen(function*() {
        const events = yield* boardMain.soloMain.pipe(Effect.timeout("10 seconds"))
        // `rename`'s two edits, in the order it made them: a batch squashes history, not the log.
        expect(Array.map(events, (e) => [e._tag, isSnapshot(e) ? [] : e.payload.patch])).toEqual([
          ["ModelPatched", [{ op: "replace", path: "/nodes/api/label", value: "Gateway" }]],
          ["ModelPatched", [{ op: "replace", path: "/nodes/queue/label", value: "Jobs" }]]
        ])
        expect(prose).toContain("A commit reaches the log after the edit returns")
        expect(prose).toContain("`/nodes/api/label` and `/nodes/queue/label`, each naming its node by id")
      }),
    30_000
  )

  /** A page with nothing in it but a view. */
  const pageOf = (view: (h: Html.H<never>) => View.Content<never>) =>
    Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
      init: () => null,
      update: ($) => $.model,
      view
    })

  /** How many of each the mounted view of the guide's board holds: the zoom, the overlays, the minimap, the guides. */
  const shown = (width: number | undefined) =>
    Effect.gen(function*() {
      const made = yield* board.make(board.initial)
      if (width !== undefined) yield* made.resize(width)
      const root = yield* TestHost.mount(pageOf(board.viewOf(made)), {})
      yield* TestHost.settle
      return Array.map(
        ["ed-zoom-hud", "ed-overlay", "ed-minimap", "ed-guides"],
        (name) => root.all(Locator.className(name)).length
      )
    }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(TestHost.layer(), TestAnimationFrames.layer, Layers.test)))

  it.effect("a view shows its plugins' overlays once the board has a width: none before, two after resize(480)", () =>
    Effect.gen(function*() {
      // The view has three plugins. The zoom is in the toolbar, which shows either way; the minimap and the guides
      // are each an overlay, drawn only once the board has a width, and the test host measures nothing.
      expect(yield* shown(undefined)).toEqual([1, 0, 0, 0])
      expect(yield* shown(480)).toEqual([1, 2, 1, 1])
      expect(prose).toContain("after `board.resize(480)` the minimap and the guides as well")
    }))
})

describe("Graphics of your own: the scene's size and what an overlay draws", () => {
  const prose = proseOf("visual")

  it.effect("the scene's height, a callout's content and leader, and a connector's label, by arithmetic", () =>
    Effect.gen(function*() {
      const { places } = yield* cardMain.main
      const test = Option.getOrThrow(places.test)
      const deploy = Option.getOrThrow(places.deploy)
      const tall = 15 * 20 / 14 + 4 + 12 * 20 / 14 + 2 * 12
      // The whole graphic: the cards' top at 64, a card, the frame's padding 16 and the outer pad 24; across, the
      // outer pad past the last card.
      expect(64 + tall + 16 + 24).toBeCloseTo(170.57, 2)
      expect(places.size.height).toBeCloseTo(64 + tall + 16 + 24, 6)
      expect(places.size.width).toBeCloseTo(deploy.x + deploy.width + 24, 6)
      // The callout's content, the mark `main-only.0`: its middle over Deploy's, 28 px above the card's top edge at
      // 64. A text's mark is its ink, 1.2 times its size tall, set in a line of 20/14: their middles agree to well
      // under half a px.
      const middle = deploy.x + deploy.width / 2
      expect(places.note.x + places.note.width / 2).toBeCloseTo(middle, 6)
      expect(Math.abs(places.note.y + places.note.height / 2 - (64 - 28))).toBeLessThan(0.5)
      // Its leader, the mark `main-only`: straight down from the note's lower edge (the note's line is 11 × 20/14
      // tall, about its middle at 36) to Deploy's top edge at 64.
      expect(places.leader.x).toBeCloseTo(middle, 6)
      expect(places.leader.width).toBeCloseTo(0, 6)
      expect(places.leader.y).toBeCloseTo(36 + 11 * 20 / 14 / 2, 6)
      expect(places.leader.y + places.leader.height).toBeCloseTo(64, 6)
      // The second line's label, the mark `test-deploy.0`: its middle over the line's, half the row's gap of 48 on
      // from Test's right edge, and above the line, which runs at the cards' middle.
      expect(places.label.x + places.label.width / 2).toBeCloseTo(test.x + test.width + 48 / 2, 6)
      expect(places.label.y + places.label.height).toBeLessThan(64 + tall / 2)
      expect(prose).toContain("64 + 66.6 + 16 + 24, about 170.6 px")
      expect(prose).toContain("at 64 - 28 = 36")
    }))

  it.effect("a content that is a container numbers its children on from the callout's id", () =>
    Effect.gen(function*() {
      const target = Visual.ref("target")
      const scene = yield* Visual.compile(
        Visual.text("Target", { size: 14 }).pipe(
          Visual.bind(target),
          Visual.withOverlay([
            Visual.callout(
              target.top,
              Visual.column([Visual.text("one", { size: 11 }), Visual.text("two", { size: 11 })]),
              {
                id: "note"
              }
            )
          ]),
          Visual.pad(40)
        )
      )
      // The leader is `note`; the column is `note.0`, which draws no mark, and its two texts `note.0.0` and `note.0.1`.
      expect(Array.filter(Array.map(scene.marks, (m) => m.id), String.startsWith("note"))).toEqual([
        "note",
        "note.0.0",
        "note.0.1"
      ])
      expect(prose).toContain("a container's children are numbered on, `<id>.0.0`, `<id>.0.1`")
    }).pipe(Effect.provide(Layers.headless)))
})

describe("Check and fix: a problem's fields, and a selection run", () => {
  const prose = proseOf("check-and-fix")

  it.effect("a selection picks parts of a model: over the repaired answer, the one diamond", () =>
    Effect.gen(function*() {
      // The repaired answer has three nodes, and only `review` is a diamond.
      expect(yield* repair.picked.pipe(Effect.provide(Layers.headless))).toEqual([{
        collection: "nodes",
        id: "review"
      }])
      expect(prose).toContain("`Part.select(Flowchart)(model, selection)`")
    }))

  it("a problem says where it is in `at`, and its fix is a patch whose operation says what it does", () => {
    const [problem] = mistakes.problems
    // The edge from `write` to `chek`, by its ends, and its field `to`; the nearest id to `chek` is `check`.
    expect(problem).toMatchObject({ code: "dangling-ref", severity: "error", at: "/edges/write->chek/to" })
    expect(typeof problem?.message).toBe("string")
    expect(problem).not.toHaveProperty("path")
    expect(problem?.fix).toEqual([
      {
        op: "replace",
        path: "/edges/write->chek/to",
        value: "check",
        description: "retargets chek to check, the nearest id"
      }
    ])
    expect(prose).toContain("`at` (where it is, a JSON Pointer into the model)")
    for (const readme of ["../../README.md", "../../packages/effect-diagram/README.md"]) {
      expect(read(readme)).toContain("a problem (`code`, `severity`, `at`: a JSON Pointer, `message`, `fix`)")
    }
  })
})

/** `n` steps in a chain. */
const chain = (n: number): Model_ => ({
  nodes: Array.makeBy(n, (i) => ({ id: `s${i}`, label: `Step ${i}` })),
  edges: Array.makeBy(n - 1, (i) => ({ from: `s${i}`, to: `s${i + 1}` }))
})

describe("With Effect: ELK behind a worker, under a route and a plan", () => {
  const BYTES = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 4, 5, 6)
  const rasterizer = providers.layerRasterizer(() => Promise.resolve(BYTES))
  const down = new Solver.LayoutError({ reason: "SolverFailed", node: "elk", dimensions: [], owners: [] })

  it.effect("a route builds every layer: a draw of 3 nodes connects the worker and asks it for nothing", () =>
    Effect.gen(function*() {
      const seen = { connects: 0, layouts: 0 }
      const connect = Effect.sync((): Elk.Api => {
        seen.connects += 1
        return {
          layout: () => {
            seen.layouts += 1
            return Promise.reject(new Error("a graph of 3 nodes is the built-in engines'"))
          }
        }
      })
      // The plan's first step builds the routed layer once, which builds ELK's, which connects: 1. 3 > 40 does not
      // hold, so the built-in engines lay the chain out and ELK is asked for nothing: 0.
      const routed = providers.layerRouted(providers.layerElkBehind(connect))
      expect(yield* providers.drawPng(chain(3), routed, rasterizer)).toBe(BYTES)
      expect(seen).toEqual({ connects: 1, layouts: 0 })
    }))

  it.effect("a worker that cannot connect fails a routed draw, and under the plan costs two attempts", () =>
    Effect.gen(function*() {
      const seen = { connects: 0 }
      const connect = Effect.suspend(() => {
        seen.connects += 1
        return Effect.fail(down)
      })
      const routed = providers.layerRouted(providers.layerElkBehind(connect))
      // The route alone: its layer does not build, so even 3 nodes are not drawn.
      const failed = yield* Effect.flip(
        Diagram.draw(Flowchart, chain(3)).pipe(Effect.provide([Layers.headless, routed]))
      )
      expect(failed).toBe(down)
      expect(seen.connects).toBe(1)
      // Inside the plan's first step: `attempts: 2`, so two more tries to connect, then the built-in engines draw.
      expect(yield* providers.drawPng(chain(3), routed, rasterizer)).toBe(BYTES)
      expect(seen.connects).toBe(1 + 2)
    }))

  it.effect("a chain of 41 nodes is laid out by the ELK the host connects", () =>
    Effect.gen(function*() {
      const seen = { connects: 0, layouts: 0 }
      // elkjs's bundled build, in process, stands in for the worker's: either is an `Elk.Api`.
      const connect = Effect.map(Layer.build(Elk.layerBundled), (context): Elk.Api => {
        seen.connects += 1
        const elk = Context.get(context, Elk.Elk)
        return {
          layout: (graph) => {
            seen.layouts += 1
            return elk.layout(graph)
          }
        }
      })
      // 41 > 40: the route's `when` holds, and the chain is one graph, so ELK is asked once.
      const routed = providers.layerRouted(providers.layerElkBehind(connect))
      expect(yield* providers.drawPng(chain(41), routed, rasterizer)).toBe(BYTES)
      expect(seen).toEqual({ connects: 1, layouts: 1 })
    }))
})

describe("Dragging: the shelves' states", () => {
  const prose = proseOf("dragging")

  it.effect("a book's slots are counted with the book out: four places and the way back, no state under two keys", () =>
    Effect.gen(function*() {
      const initial: shelves.Shelves = {
        shelves: [{ id: "reading", books: ["Dune", "Emma"] }, { id: "done", books: ["Ulysses"] }]
      }
      const scene = yield* Visual.compile(shelves.draw(initial))
      // Pressed at Emma's middle, (92, 82); this drag's spec does not read where.
      const reached = Drag.reach(shelves.target.specAt(initial, scene, "book:Emma", { x: 92, y: 82 }))
      // `reading` without Emma holds one book, so two slots; `done` holds one, so two; and the state a far release
      // goes back to, which is the one it started in.
      expect(Array.map(reached, (state) => Array.map(state.shelves, (shelf) => shelf.books))).toEqual([
        [["Emma", "Dune"], ["Ulysses"]],
        [["Dune", "Emma"], ["Ulysses"]],
        [["Dune"], ["Emma", "Ulysses"]],
        [["Dune"], ["Ulysses", "Emma"]],
        [["Dune", "Emma"], ["Ulysses"]]
      ])
      expect(prose).toContain("Emma has four places, two on each shelf, and `Drag.reach(spec)` lists five states")
    }).pipe(Effect.provide(Layers.headless)))
})

describe("Motion: where a clip goes, what an audit lists and what the guard holds", () => {
  const prose = proseOf("motion")
  const api = Flowchart.part("nodes", "api")
  const windowsOf = (timeline: Motion.Timeline) => Array.map(Motion.windows(timeline), (w) => [w.start, w.end])
  const first = Effect.map(
    Story.drawAll(reel.story),
    (drawn) => Option.getOrThrowWith(Array.head(drawn), () => new Error("the story draws its base")).prepared
  )

  it.effect("a clip is placed from the clip yielded just before it", () =>
    Effect.gen(function*() {
      const base = yield* first
      const camera = () => Motion.camera({ focus: api, duration: "600 millis" })
      // A `withPrev` after a `withPrev` counts from that one: the flash at 0 + 100, the ring at 100 + 300 = 400, and
      // the hold after the ring's end, 400 + 400.
      const chained = Motion.gen(function*(m) {
        yield* Motion.show(base)
        yield* camera()
        yield* m.withPrev(Motion.passingFlash(api, { duration: "200 millis" }), "100 millis")
        yield* m.withPrev(Motion.circumscribe(api, { duration: "400 millis" }), "300 millis")
        yield* Motion.hold("100 millis")
      })
      expect(windowsOf(chained)).toEqual([[0, 0], [0, 600], [100, 300], [400, 800], [800, 900]])
      // A plain `yield*` follows the end of the clip before it, 300, not the latest end, the camera's 600: the hold
      // is over at 400 and the timeline is as long as its camera.
      const early = Motion.gen(function*(m) {
        yield* Motion.show(base)
        yield* camera()
        yield* m.withPrev(Motion.circumscribe(api, { duration: "300 millis" }))
        yield* Motion.hold("100 millis")
      })
      expect(windowsOf(early)).toEqual([[0, 0], [0, 600], [0, 300], [300, 400]])
      expect(early.durationMs).toBe(600)
      // `m.all` ends with its last clip, so what follows it waits for both: the hold from 600 to 700.
      const both = Motion.gen(function*(m) {
        yield* Motion.show(base)
        yield* m.all([camera(), Motion.circumscribe(api, { duration: "300 millis" })])
        yield* Motion.hold("100 millis")
      })
      expect(windowsOf(both)).toEqual([[0, 0], [0, 600], [0, 300], [600, 700]])
      expect(both.durationMs).toBe(700)
      expect(prose).toContain("after a 600 ms camera and `m.withPrev` of a 300 ms clip, the next clip starts at 300")
    }).pipe(Effect.provide(Layers.headless)))

  it.effect("in a vertical frame, a camera zooming on api cuts the labels either side of it, and the audit leaves them out", () =>
    Effect.gen(function*() {
      const base = yield* first
      const zoomed = Motion.gen(function*() {
        yield* Motion.show(base)
        yield* Motion.camera({ focus: api, zoom: 1.65, duration: "600 millis" })
        yield* Motion.hold("400 millis")
      }).pipe(Motion.inViewport(Viewport.vertical()))
      // 1,080 × 1,920 less the top 220 and the bottom 420.
      expect(Viewport.safeBox(Viewport.vertical())).toEqual({ x: 0, y: 220, width: 1080, height: 1920 - 220 - 420 })
      expect(Viewport.safeBox(Viewport.landscape())).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
      // The drawing is web, api, mail in a row: zooming on the middle one pushes the outer two out by the sides. They
      // are off the subject the camera zooms in on, so the audit leaves them out of the safe-area check.
      expect(Motion.audit(zoomed, { fps: 30, minText: 14 })).toEqual([])
      // Each label is still checked for its size, off the subject too: at 400 px all five are under it, the three
      // nodes' and the two lines'.
      const small = Array.filter(
        Motion.audit(zoomed, { fps: 30, minText: 400 }),
        (f) => f.problem.code === "small-text"
      )
      expect(Array.sort(Array.map(small, (f) => f.problem.at ?? ""), String.Order)).toEqual([
        "/edges/call",
        "/edges/send",
        "/nodes/api",
        "/nodes/mail",
        "/nodes/web"
      ])
      expect(prose).toContain(
        "pushes the labels of `web` and `mail`, the nodes either side of `api`, out by the frame's sides"
      )
    }).pipe(Effect.provide(Layers.headless)))

  it.effect("the guard does not hold a text that comes in: at 1,250 ms queue's label is at half opacity, 3.2:1", () =>
    Effect.gen(function*() {
      // The morph moves from 800 to 1,700 ms along a symmetric curve: at 800 + 900 / 2 a mark coming in is half there.
      const scene = yield* reelMain.sceneAt(1250)
      const label = Option.getOrThrow(Scene.find(scene, "nodes/queue#label"))
      expect(Scene.effectiveOpacity(scene, label)).toBeCloseTo(0.5, 6)
      // Its colour is the one it ends in, the token `text`, on the box's `surface`: the guard has changed nothing.
      expect(label.paint?.fill).toBe("text")
      expect([scene.palette["text"]?.light, scene.palette["surface"]?.light]).toEqual(["#1a2028", "#ffffff"])
      // At half opacity each channel is halfway to white's 255: (26 + 255) / 2, (32 + 255) / 2 and (40 + 255) / 2,
      // which round to 141, 144 and 148.
      const shown = Color.over("#1a2028", "#ffffff", 0.5)
      expect(shown).toBe("#8d9094")
      expect(Option.getOrThrow(Color.ratio(shown, "#ffffff"))).toBeCloseTo(3.2, 1)
      expect(Option.getOrThrow(Color.ratio("#1a2028", "#ffffff"))).toBeCloseTo(16.4, 1)
      // A label both drawings have is whole throughout.
      expect(Scene.effectiveOpacity(scene, Option.getOrThrow(Scene.find(scene, "nodes/api#label")))).toBe(1)
      expect(prose).toContain("shows as `#8d9094`, 3.2:1 where at rest it is 16.4:1")
    }))
})
