/**
 * The programs the guides show whole, run: a graphic of cards (Graphics of your own), an answer repaired and drawn
 * (Check and fix), providers swapped (With Effect), a drag over state of one's own (Dragging), a board (Boards in
 * code) and a story filmed (Motion). Each expected value is worked by hand from what the file says, in the comment
 * beside it, and the guide's prose says the same. Each guide's entry point (`examples/code/guide-<guide>.ts`),
 * which provides the services its program leaves open, is run as it stands.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Frames from "effect-diagram/Frames"
import * as Layers from "effect-diagram/Layers"
import * as Layout from "effect-diagram/Layout"
import * as Look from "effect-diagram/Look"
import * as Motion from "effect-diagram/Motion"
import * as Patch from "effect-diagram/Patch"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Solver from "effect-diagram/Solver"
import * as Story from "effect-diagram/Story"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as boardMain from "../examples/code/guide-boards.ts"
import * as repairMain from "../examples/code/guide-check-and-fix.ts"
import * as shelvesMain from "../examples/code/guide-dragging.ts"
import * as reelMain from "../examples/code/guide-motion.ts"
import * as fitsMain from "../examples/code/guide-responsive.ts"
import * as cardMain from "../examples/code/guide-visual.ts"
import * as board from "../guides/boards/board.ts"
import * as repair from "../guides/check-and-fix/repair.ts"
import * as shelves from "../guides/dragging/shelves.ts"
import * as providers from "../guides/effect/providers.ts"
import { guides } from "../guides/index.ts"
import * as reel from "../guides/motion/reel.ts"
import * as card from "../guides/visual/card.ts"
import * as pen from "../guides/visual/pen.ts"
import { read } from "../src/files.ts"
import { isDragging, isProse, isRect, isText } from "./tags.ts"

const proseOf = (id: string): string => {
  const pages = Array.map(guides, (guide) => guide.page(read))
  const doc = Option.getOrThrowWith(Array.findFirst(pages, (p) => p.id === id), () => new Error(`no guide ${id}`))
  return Array.join(Array.flatMap(doc.blocks, (b) => (isProse(b) ? [b.text] : [])), "\n")
}

/** The test is the programs' entry point: it provides what they leave open. */
const headless = <A, E>(self: Effect.Effect<A, E, Layer.Success<typeof Layers.headless>>) =>
  Effect.provide(self, Layers.headless)
const underTest = <A, E>(self: Effect.Effect<A, E, Layer.Success<typeof Layers.test>>) =>
  Effect.provide(self, Layers.test)

const rectOf = (scene: Scene.Scene, id: string) =>
  Option.getOrThrowWith(
    Array.findFirst(scene.marks, (m) => (isRect(m) && m.id === id ? Option.some(m) : Option.none())),
    () => new Error(`no rect ${id}`)
  )

const widestText = (scene: Scene.Scene, group: string): number =>
  Array.reduce(
    Array.flatMap(scene.marks, (m) => (isText(m) && m.group === group ? m.widths : [])),
    0,
    Number.max
  )

describe("Drawings that fit: one page for phones and desktops", () => {
  it.effect("holds a phone's form and a wide one, none past its own width, with the font in it once", () =>
    Effect.gen(function*() {
      const { forms, page } = yield* fitsMain.main
      expect(forms[0]?.from).toBe(320)
      expect(forms.length).toBeGreaterThan(1)
      const caps = Array.map([...String.matchAll(page, /style="max-width:([\d.]+)px"/g)], (m) => m[1])
      expect(caps).toEqual(Array.map(forms, (f) => `${Number.round(f.scene.width, 2)}`))
      expect(String.split(page, "@font-face")).toHaveLength(2)
    }))

  it.effect("stands on the look's own canvas, light and dark, as the drawing does", () =>
    Effect.gen(function*() {
      const { page } = yield* fitsMain.main
      expect(page).toContain(`background: light-dark(${Look.standard.light.canvas}, ${Look.standard.dark?.canvas})`)
      expect(page).toContain("@media (prefers-color-scheme:dark)")
    }))

  it.effect("gives a graphic of your own a column to a narrow room and a row to a wide one", () =>
    Effect.gen(function*() {
      const { graphic } = yield* fitsMain.main
      expect(graphic).toContain("@container (width < 720px)")
      expect(graphic).toContain("@container (min-width:720px)")
      expect(String.split(graphic, "<svg ")).toHaveLength(3)
    }))
})

describe("Graphics of your own: the ferries", () => {
  it.effect("puts each crossing at its hours, in the phone's 302 px and in the desktop's 672", () =>
    Effect.gen(function*() {
      const { forms } = yield* cardMain.main
      expect(Array.map(forms, (f) => [f.from, f.scene.width])).toEqual([[0, 358], [728, 728]])
      for (const [form, wide] of Array.zip(forms, [302, 672])) {
        // Seven to thirteen is six hours, inside a pad of 8: Alma leaves at 7:30 for an hour and a half.
        const alma = Scene.boundsOf(form.scene, ["Alma"])
        expect(alma.x).toBeCloseTo(8 + 0.5 / 6 * wide, 6)
        expect(alma.width).toBeCloseTo(1.5 / 6 * wide, 6)
        const cora = Scene.boundsOf(form.scene, ["Cora"])
        expect(cora.x + cora.width).toBeCloseTo(8 + 5.5 / 6 * wide, 6)
        expect(Scene.lint(form.scene)).toEqual([])
      }
    }))

  it.effect("is one page's figure, with a name for who doesn't see it and the letters once", () =>
    Effect.gen(function*() {
      const { figure } = yield* cardMain.main
      expect(figure).toContain(">Three ferries in a morning</title>")
      expect(figure).toContain(">Alma crosses from 7:30 to 9:00, ")
      expect(String.split(figure, "@font-face")).toHaveLength(2)
    }))
})

describe("Graphics of your own: the cards", () => {
  const prose = proseOf("visual")

  it.effect("places the cards by the row's gap, the texts' lines and the pads", () =>
    Effect.gen(function*() {
      const scene = yield* headless(card.scene)
      const build = rectOf(scene, "build.0")
      const test = rectOf(scene, "test.0")
      const deploy = rectOf(scene, "deploy.0")
      // A line of text is size × 20/14 tall: 15 × 20/14 + the column's gap 4 + 12 × 20/14 + the pad's 2 × 12.
      const tall = 15 * 20 / 14 + 4 + 12 * 20 / 14 + 2 * 12
      expect(tall).toBeCloseTo(66.571, 3)
      for (const r of [build, test, deploy]) expect(r.height).toBeCloseTo(tall, 6)
      // A card is its wider line and the pad's 2 × 18.
      expect(build.width).toBeCloseTo(widestText(scene, "build") + 36, 6)
      expect(test.width).toBeCloseTo(widestText(scene, "test") + 36, 6)
      // The row's gap, 48, between each card and the next.
      expect(test.x - (build.x + build.width)).toBeCloseTo(48, 6)
      expect(deploy.x - (test.x + test.width)).toBeCloseTo(48, 6)
      // The outer pad, 24, then the frame's label band, 24, then the frame's padding, 16: the cards' top is at 64,
      // and the first card's left at 24 + 16 = 40.
      expect([build.x, build.y, test.y, deploy.y]).toEqual([40, 64, 64, 64])
      expect(prose).toContain("24 + 24 + 16 = 64")
      expect(prose).toContain("about 66.6 px tall")
    }))

  it.effect("frames the first two cards, 16 px out, and leaves the third outside", () =>
    Effect.gen(function*() {
      const scene = yield* headless(card.scene)
      const build = rectOf(scene, "build.0")
      const test = rectOf(scene, "test.0")
      const deploy = rectOf(scene, "deploy.0")
      const frame = rectOf(scene, "surround(build,test)")
      expect([frame.x, frame.y]).toEqual([build.x - 16, 24])
      expect(frame.x + frame.width).toBeCloseTo(test.x + test.width + 16, 6)
      expect(frame.y + frame.height).toBeCloseTo(build.y + build.height + 16, 6)
      expect(deploy.x).toBeGreaterThan(frame.x + frame.width)
      // The scene ends the outer pad past the last card.
      expect(scene.width).toBeCloseTo(deploy.x + deploy.width + 24, 6)
    }))

  it.effect("writes the accent the override names, once, as a custom property, and lints clean", () =>
    Effect.gen(function*() {
      const svg = yield* headless(card.svg)
      expect(svg).toMatch(/^<svg /)
      expect(Array.map(Array.fromIterable(String.matchAll(svg, /--ed-accent:[^;"]*/g)), (m) => m[0]))
        .toEqual(["--ed-accent:#0f766e"])
      expect(prose).toContain("`--ed-accent:#0f766e`")
      expect(yield* headless(card.problems)).toEqual([])
    }))

  it.effect("its entry point runs it whole: the first line runs from Build's right edge to Test's left", () =>
    Effect.gen(function*() {
      const { places, problems, svg } = yield* cardMain.main
      const build = Option.getOrThrow(places.build)
      const test = Option.getOrThrow(places.test)
      const deploy = Option.getOrThrow(places.deploy)
      // The same places the marks have, above: the first card at (40, 64), a card about 66.6 tall.
      const tall = 15 * 20 / 14 + 4 + 12 * 20 / 14 + 2 * 12
      expect([build.x, build.y]).toEqual([40, 64])
      expect(build.height).toBeCloseTo(tall, 6)
      // The line with its arrowhead: from Build's right edge, across the row's gap of 48, to Test's left edge, at the
      // cards' middle, 64 + tall / 2. The head is 7.2 tall, so the box round both is 3.6 either side of that.
      expect(places.line.x).toBeCloseTo(build.x + build.width, 6)
      expect(places.line.x + places.line.width).toBeCloseTo(test.x, 6)
      expect(places.line.width).toBeCloseTo(48, 6)
      expect(places.line.y + places.line.height / 2).toBeCloseTo(64 + tall / 2, 6)
      expect(64 + tall / 2).toBeCloseTo(97.3, 1)
      // The frame: 16 out from Build on the left and from Test on the right, its top at the outer pad, 24.
      const frame = Option.getOrThrow(places.frame)
      expect([frame.x, frame.y]).toEqual([build.x - 16, 24])
      expect(frame.x + frame.width).toBeCloseTo(test.x + test.width + 16, 6)
      expect(deploy.x).toBeGreaterThan(frame.x + frame.width)
      expect(problems).toEqual([])
      expect(svg).toMatch(/^<svg /)
      expect(prose).toContain("48 px on, and runs at the cards' middle, 64 + 66.6 / 2, about 97.3 px down")
    }))

  it.effect("lint reports a text set in a surface's colour: low-contrast, 1.14:1 on white", () =>
    Effect.gen(function*() {
      const pale = yield* Visual.compile(Visual.text("pale", { size: 12, fill: "muted" }).pipe(Visual.pad(8))).pipe(
        Effect.provide(Layers.headless)
      )
      const problems = Scene.lint(pale)
      expect(Array.map(problems, (p) => p.code)).toEqual(["low-contrast", "low-contrast"])
      expect(problems[0]?.message).toContain("on #ffffff in light is 1.14:1, under 4.5:1")
      expect(prose).toContain("`low-contrast` for each: 1.14:1 on white, under 4.5:1")
    }))

  it.effect("a pen's note: three lines of words, the command in pieces of its own, and a box that holds them", () =>
    Effect.gen(function*() {
      const scene = yield* headless(pen.scene)
      expect(Array.map(scene.marks, (m) => [m.id, m.part])).toEqual([
        ["note", "note"],
        ["note#bar", "note"],
        ["note#words", "note"]
      ])
      const words = Option.getOrThrow(Array.findFirst(scene.marks, isText))
      // The face that measured them is the bundled one, which a page or a picture draws them with.
      expect(words.font.family).toBe(Look.standard.metrics.font.family)
      expect(words.lines).toEqual([
        "Run bun run ready before you push.",
        "It checks the types, the tests and",
        "every drawing."
      ])
      expect(Array.map(words.pieces?.[0] ?? [], (piece) => [piece.text, piece.font?.weight, piece.fill])).toEqual([
        ["Run ", undefined, undefined],
        ["bun run ready", 600, "accent"],
        [" before you push.", undefined, undefined]
      ])
      // Three lines of 14 × 1.25, and 16 px above and below them; the box stands 8 px inside the scene.
      const box = rectOf(scene, "note")
      expect([box.x, box.y, box.width, box.height]).toEqual([8, 8, 280, 3 * 14 * 1.25 + 2 * 16])
      expect([scene.width, scene.height]).toEqual([296, 100.5])
      expect(prose).toContain("three lines are 52.5 px, and the box, with 16 px above and below them, is 84.5 px tall")
      expect(Scene.lint(scene)).toEqual([])
    }))
})

describe("Check and fix: an answer repaired", () => {
  const prose = proseOf("check-and-fix")

  it.effect("the first draw lists both mistakes with their fixes, and salvage dropped what they repair", () =>
    Effect.gen(function*() {
      const first = yield* Diagram.drawUnknown(Flowchart, repair.answer, { width: 640 }).pipe(
        Effect.provide(Layers.headless)
      )
      expect(Array.map(first.problems, (p) => [p.code, p.at, p.fix?.[0]?.description])).toEqual([
        ["wrong-value", "/nodes/review/shape", "replaces it with diamond"],
        ["dangling-ref", "/edges/review->merg/to", "retargets merg to merge, the nearest id"]
      ])
      // Salvage keeps what checks: `review` without the shape that is none, and the edge to it; the one to `merg` is out.
      expect(Array.map(first.model.nodes, (n) => [n.id, n.shape])).toEqual([
        ["draft", undefined],
        ["review", undefined],
        ["merge", undefined]
      ])
      expect(first.model.edges).toEqual([{ from: "draft", to: "review" }])
      expect(prose).toContain("three nodes, `review` a plain box, and one edge")
    }))

  it.effect("the repaired draw has no problems, all three nodes, the diamond and both edges", () =>
    Effect.gen(function*() {
      const drawn = yield* headless(repair.repaired)
      expect(drawn.problems).toEqual([])
      expect(Array.map(drawn.model.nodes, (n) => [n.id, n.shape])).toEqual([
        ["draft", undefined],
        ["review", "diamond"],
        ["merge", undefined]
      ])
      expect(Array.map(drawn.model.edges, (e) => [e.from, e.to])).toEqual([["draft", "review"], ["review", "merge"]])
      expect(drawn.scene.width).toBeLessThanOrEqual(640)
      // An answer with no mistake is drawn once, as it is.
      const clean = yield* headless(repair.drawAndRepair(drawn.model, 640))
      expect(clean.model).toEqual(drawn.model)
    }))

  it.effect("its entry point draws the repaired answer, and under a text service that dies ends in that defect", () =>
    Effect.gen(function*() {
      const drawn = yield* repairMain.main
      expect([drawn.problems, drawn.model.nodes.length, drawn.model.edges.length]).toEqual([[], 3, 2])
      // A bug is not a problem: the Exit is a failure that died with the very error, and lists no problem.
      const exit = yield* repairMain.underDown
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
      expect(Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined).toBe(repairMain.down)
    }))

  it("selects by a field's value", () => {
    expect(repair.decisions).toMatchObject({
      type: "flowchart",
      collection: "nodes",
      where: { shape: { is: "diamond" } }
    })
    expect(prose).toContain("`wrong-value` at `/nodes/review/shape`")
    expect(prose).toContain("`dangling-ref` at `/edges/review->merg/to`")
  })
})

/** `n` steps in a chain. */
const chain = (n: number): Flowchart => ({
  nodes: Array.makeBy(n, (i) => ({ id: `s${i}`, label: `Step ${i}` })),
  edges: Array.makeBy(n - 1, (i) => ({ from: `s${i}`, to: `s${i + 1}` }))
})

describe("With Effect: providers swapped", () => {
  const BYTES = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 1, 2, 3)

  /** An engine that records each call and answers `BYTES`, and a solver that records each graph's nodes. */
  const host = () => {
    const calls: Array<{ readonly svg: string; readonly scale: number }> = []
    const seen: Array<number> = []
    const rasterizer = providers.layerRasterizer((svg, scale) => {
      calls.push({ svg, scale })
      return Promise.resolve(BYTES)
    })
    return { calls, seen, rasterizer, watched: providers.layerWatched((nodes) => seen.push(nodes)) }
  }

  it.effect("the PNG is the engine's very bytes, asked for once at scale 2, and the solver given laid it out", () =>
    Effect.gen(function*() {
      const { calls, rasterizer, seen, watched } = host()
      expect(yield* providers.drawPng(chain(41), watched, rasterizer)).toBe(BYTES)
      expect(Array.map(calls, (c) => c.scale)).toEqual([2])
      expect(calls[0]?.svg).toMatch(/^<svg /)
      expect(seen).toEqual([41])
    }))

  it.effect("routes a chain of 41 nodes to the solver given, and one of 40 to the built-in engines", () =>
    Effect.gen(function*() {
      const { rasterizer, seen, watched } = host()
      // 41 > 40: the route's `when` holds.
      yield* providers.drawPng(chain(41), providers.layerRouted(watched), rasterizer)
      expect(seen).toEqual([41])
      // 40 > 40 does not: `otherwise`, which tells `seen` nothing.
      yield* providers.drawPng(chain(40), providers.layerRouted(watched), rasterizer)
      expect(seen).toEqual([41])
    }))

  it.effect("a solver that fails is tried twice, then the built-in engines draw", () =>
    Effect.gen(function*() {
      const { calls, rasterizer } = host()
      const tried: Array<number> = []
      // A solver with the built-in engines' capabilities that fails every request.
      const down = Layer.effect(
        Solver.Solver,
        Effect.map(Solver.Solver, (builtin) =>
          Solver.Solver.of({
            capabilities: builtin.capabilities,
            solve: (request) => {
              tried.push(request.nodes.length)
              return Effect.fail(
                new Solver.LayoutError({ reason: "SolverFailed", node: "s0", dimensions: [], owners: [] })
              )
            }
          }))
      ).pipe(Layer.provide(Layout.layerBuiltins))
      // `attempts: 2` on the plan's first step: two tries of the 3-node chain, then the second step's solver.
      expect(yield* providers.drawPng(chain(3), down, rasterizer)).toBe(BYTES)
      expect(tried).toEqual([3, 3])
      expect(calls).toHaveLength(1)
    }))

  it.effect("what the engine rejects with is the PngError's cause", () =>
    Effect.gen(function*() {
      const cause = new Error("down")
      const failed = yield* Effect.flip(
        providers.drawPng(chain(3), Layout.layerBuiltins, providers.layerRasterizer(() => Promise.reject(cause)))
      )
      expect(failed).toBeInstanceOf(Png.PngError)
      expect(failed).toMatchObject({ reason: "ExternalFailed" })
      expect(failed.cause).toBe(cause)
    }))
})

describe("Dragging: state of your own", () => {
  const prose = proseOf("dragging")
  const initial: shelves.Shelves = {
    shelves: [{ id: "reading", books: ["Dune", "Emma"] }, { id: "done", books: ["Ulysses"] }]
  }
  /** Emma as the second book of the other shelf. */
  const landed = shelves.move(initial, "Emma", "done", 1)
  // A book is 160 × 40 (a 14 px text's 20 px line and 10 above and below), inset 12, with 10 between books: Emma,
  // second on the first shelf, has its middle at (12 + 80, 12 + 40 + 10 + 20). The second shelf starts at 184 + 20.
  const from = { x: 12 + 80, y: 12 + 40 + 10 + 20 }
  const to = { x: 184 + 20 + 12 + 80, y: 12 + 40 + 10 + 20 }

  const middleOf = (state: shelves.Shelves, book: string) =>
    Effect.map(Visual.compile(shelves.draw(state)).pipe(Effect.provide(Layers.headless)), (scene) => {
      const box = rectOf(
        scene,
        Option.getOrThrow(
          Array.findFirst(
            scene.marks,
            (m) => isRect(m) && m.part === `book:${book}` ? Option.some(m.id) : Option.none()
          )
        )
      )
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    })

  it.effect("draws Emma where the arithmetic says, before the move and after", () =>
    Effect.gen(function*() {
      expect([from, to]).toEqual([{ x: 92, y: 82 }, { x: 296, y: 82 }])
      expect(landed).toEqual({
        shelves: [{ id: "reading", books: ["Dune"] }, { id: "done", books: ["Ulysses", "Emma"] }]
      })
      expect(yield* middleOf(initial, "Emma")).toEqual(from)
      expect(yield* middleOf(landed, "Emma")).toEqual(to)
      expect(prose).toContain("(92, 82)")
      expect(prose).toContain("(296, 82)")
    }))

  it.effect("dragged to its place on the other shelf, the last preview's choice is that move", () =>
    Effect.gen(function*() {
      const last = yield* underTest(shelves.dragged(initial, "book:Emma", [from, { x: 200, y: 82 }, to]))
      expect(Option.flatMap(last, (preview) => preview.choice)).toEqual(Option.some(landed))
    }))

  it.effect("dragged past gapOut from every place, the choice is none", () =>
    Effect.gen(function*() {
      // Emma's places are (92, 32), (92, 82), (296, 32) and (296, 82); from (300, 200) the nearest is
      // √(4² + 118²) ≈ 118.1 px away, past the 56 px `gapOut`.
      expect(Math.hypot(300 - 296, 200 - 82)).toBeGreaterThan(56)
      const last = yield* underTest(shelves.dragged(initial, "book:Emma", [from, { x: 300, y: 200 }]))
      expect(Option.isSome(last)).toBe(true)
      expect(Option.flatMap(last, (preview) => preview.choice)).toEqual(Option.none())
    }))

  it.effect(
    "holds the feel laws a discrete drag can be held to, and says which found nothing to check",
    () =>
      Effect.gen(function*() {
        const results = yield* underTest(shelves.feel(initial, ["reach", "still", "small", "escape", "follow"]))
        expect(Array.map(results, (r) => [r.law, r.ok, r.checked > 0])).toEqual([
          ["reach", true, true],
          ["still", true, true],
          ["small", true, true],
          ["escape", true, true],
          // The drag has no continuous state, so nothing reaches `follow`: not ok, and it says so.
          ["follow", false, false]
        ])
        expect(Array.findFirst(results, (r) => r.law === "follow").pipe(Option.flatMapNullishOr((r) => r.message)))
          .toEqual(Option.some("follow checked nothing: no case reached it"))
        // `checked` counts moves, so the laws that apply are those above 0: the four hold, though not every law is ok.
        expect([shelves.holds(results), Array.every(results, (r) => r.ok)]).toEqual([true, false])
        expect(prose).toContain("`results.filter((r) => r.checked > 0).every((r) => r.ok)`")
      }),
    30_000
  )

  it.effect(
    "planted: with no stickiness, `small` fails and names the part, the zoom and the seed",
    () =>
      Effect.gen(function*() {
        const loose = Drag.target({
          render: (state: shelves.Shelves) => Visual.compile(shelves.draw(state)),
          specAt: (state: shelves.Shelves, _scene, part) => {
            if (!String.startsWith(part, "book:")) return Drag.state(state)
            const book = String.slice(part, "book:".length)
            const places = Array.flatMap(state.shelves, (shelf) =>
              Array.makeBy(
                Array.filter(shelf.books, (b) => b !== book).length + 1,
                (i) => Drag.state(shelves.move(state, book, shelf.id, i), { key: `${shelf.id}:${i}` })
              ))
            return Drag.closest(places, { stickiness: 0 }).pipe(
              Drag.whenFar(Drag.state(state), { gapIn: 36, gapOut: 56 })
            )
          }
        })
        const prepared = yield* Visual.prepare(shelves.draw(initial))
        const [small] = yield* DragTesting.feel(loose, [{ state: initial, scene: prepared.scene }], { laws: ["small"] })
        expect(small?.ok).toBe(false)
        expect(small?.message).toMatch(/^small fails on case 0, part book:\w+, zoom [\d.]+, seed \d+: /)
        expect(prose).toContain("Set `stickiness` to 0 and `small` fails, naming the part, the zoom and the seed.")
      }).pipe(Effect.provide(Layers.test)),
    30_000
  )

  it.live(
    "on a stage: a press on Emma holds it",
    () =>
      Effect.gen(function*() {
        // A page provides `Layers.browser`; the same stage runs here, with no window, under `Layers.test`.
        const stage = yield* shelves.stage(initial)
        yield* stage.input({ _tag: "Down", pointer: 1, sample: Drag.sample(from, 0, 0) })
        const held = yield* SubscriptionRef.get(stage.interaction)
        expect(isDragging(held) && held.part).toBe("book:Emma")
      }).pipe(Effect.scoped, Effect.provide(Layers.test)),
    30_000
  )

  it.live(
    "its entry point: pressed, moved, the settled preview awaited and released, the state is the move, or the start",
    () =>
      Effect.gen(function*() {
        expect(yield* shelvesMain.dropped(initial, from, to).pipe(Effect.timeout("10 seconds"))).toEqual(landed)
        // (300, 200) is 118 px from Emma's nearest place, past the 56 px `gapOut`: the book goes back.
        expect(yield* shelvesMain.dropped(initial, from, { x: 300, y: 200 }).pipe(Effect.timeout("10 seconds")))
          .toEqual(initial)
        expect(prose).toContain("Released at (300, 200), past `gapOut` from every place, it answers `initial`")
      }),
    30_000
  )
})

describe("Boards in code: the board", () => {
  const prose = proseOf("boards")
  const stateOf = (b: Board.Board<Flowchart>) => Effect.map(SubscriptionRef.get(b.state), (s) => s.model)
  /** `initial` with api and queue renamed, as `rename` writes them. */
  const renamed: Flowchart = {
    nodes: [{ id: "form", label: "Form" }, { id: "api", label: "Gateway" }, { id: "queue", label: "Jobs" }],
    edges: board.initial.edges
  }
  /** `initial` with queue gone, and `enqueue`, the edge that named it. */
  const withoutQueue: Flowchart = {
    nodes: [{ id: "form", label: "Form" }, { id: "api", label: "API" }],
    edges: [{ id: "submit", from: "form", to: "api" }]
  }

  it.effect("rename's two edits take the version from 0 to 2, and one undo gives back both labels", () =>
    Effect.gen(function*() {
      const made = yield* board.make(board.initial)
      expect((yield* SubscriptionRef.get(made.state)).version).toBe(0)
      yield* board.rename(made)
      const after = yield* SubscriptionRef.get(made.state)
      expect([after.model, after.version, after.canUndo]).toEqual([renamed, 2, true])
      yield* made.undo
      const undone = yield* SubscriptionRef.get(made.state)
      expect([undone.model, undone.canUndo, undone.canRedo]).toEqual([board.initial, false, true])
      expect(prose).toContain("version goes from 0 to 2, and one `undo` gives back both labels")
    }).pipe(Effect.scoped, Effect.provide(Layers.test)))

  it.effect("its entry point: one board renamed and undone, the board made beside it untouched", () =>
    Effect.gen(function*() {
      const { renamed: after, undone, untouched } = yield* boardMain.main
      // Two edits, version 0 to 2. An undo is a commit too, so the version goes on to 3 while the model goes back.
      expect([after.model, after.version]).toEqual([renamed, 2])
      expect([undone.model, undone.version, undone.canUndo]).toEqual([board.initial, 3, false])
      expect([untouched.model, untouched.version, untouched.canUndo]).toEqual([board.initial, 0, false])
      expect(prose).toContain("A second board made from the same model stays at version 0")
    }))

  it.effect("removing queue removes the edge that named it, in one commit that one undo gives back", () =>
    Effect.gen(function*() {
      const made = yield* board.make(board.initial)
      yield* made.edit([{ op: "remove", path: "/nodes/queue" }])
      const after = yield* SubscriptionRef.get(made.state)
      expect([after.model, after.version]).toEqual([withoutQueue, 1])
      yield* made.undo
      expect(yield* stateOf(made)).toEqual(board.initial)
      // `Patch.remove` builds the whole patch itself: the same model, binding or none.
      yield* made.edit(Patch.remove(Flowchart)(board.initial, { collection: "nodes", id: "queue" }))
      expect(yield* stateOf(made)).toEqual(withoutQueue)
      // With no binding the plain remove is refused, and the board stays as it was.
      const bare = yield* Board.make(Flowchart, board.initial)
      const refused = yield* Effect.flip(bare.edit([{ op: "remove", path: "/nodes/2" }]))
      expect(refused._tag).toBe("DiagramError")
      expect(yield* stateOf(bare)).toEqual(board.initial)
    }).pipe(Effect.scoped, Effect.provide(Layers.test)))

  it.effect("a binding mends only what it answers for: a second node `form` is refused with duplicate-id", () =>
    Effect.gen(function*() {
      const made = yield* board.make(board.initial)
      const refused = yield* Effect.flip(
        made.edit([{ op: "add", path: "/nodes/-", value: { id: "form", label: "Again" } }])
      )
      expect(refused).toMatchObject({
        _tag: "DiagramError",
        reason: { _tag: "Invalid", problems: [{ code: "duplicate-id", at: "/nodes/3" }] }
      })
      const after = yield* SubscriptionRef.get(made.state)
      expect([after.model, after.version]).toEqual([board.initial, 0])
      expect(typeof board.viewOf(made)).toBe("function")
    }).pipe(Effect.scoped, Effect.provide(Layers.test)))

  it.live(
    "boards that share a document: a rename on one reaches the other, as two events",
    () =>
      Effect.gen(function*() {
        // The entry point's second half, under the host it builds: the boards' store over the log, beside a preset.
        const { events, reached } = yield* boardMain.sharedMain.pipe(Effect.timeout("10 seconds"))
        expect(reached).toEqual(Option.some(renamed))
        // Two edits, two events: a batch squashes history, not the log.
        expect(events).toHaveLength(2)
        expect(prose).toContain("two after `rename`'s two edits")
      }),
    30_000
  )
})

describe("Motion: the reel", () => {
  const prose = proseOf("motion")

  it.effect("is 2,800 ms long, each clip where the script puts it: 85 frames at 30 a second", () =>
    Effect.gen(function*() {
      const timeline = yield* reel.timeline
      // The first show takes 0. The camera runs to 600, and the circumscribe, placed with it 200 ms after its start
      // and 400 long, from 200 to 600. The morph follows that end: it shows its start for 200, to 800, and moves for
      // 900, to 1,700. The reset ends at 2,200 and the hold at 2,800.
      expect(Array.map(Motion.windows(timeline), (w) => [w.start, w.end])).toEqual([
        [0, 0],
        [0, 600],
        [200, 600],
        [600, 800],
        [800, 1700],
        [1700, 2200],
        [2200, 2800]
      ])
      expect(timeline.durationMs).toBe(2800)
      // 2,800 × 30 / 1,000 = 84 steps, and a film ends on its last moment: 85 frames. At 5 a second, 14 and 15.
      expect(Frames.times(timeline, 30)).toHaveLength(85)
      expect(Frames.times(timeline, 5)).toHaveLength(15)
      expect(prose).toContain("84 frame steps, so 85 frames")
    }).pipe(Effect.provide(Layers.headless)))

  it.effect("audits empty at 14 px, and at 80 reports every label: 14 px shows at about 68", () =>
    Effect.gen(function*() {
      expect(yield* reel.findings(14)).toEqual([])
      const [before, after] = yield* Story.drawAll(reel.story)
      // Reset, the camera fits the drawing's width across the viewport's 1,920 px: a 14 px label at 14 × 1,920 / w.
      const shown = Array.map([before, after], (d) => 14 * 1920 / (d?.scene.width ?? 0))
      expect(Array.map(shown, (px) => Math.round(px))).toEqual([69, 68])
      expect(after?.scene.width).toBeCloseTo(394.6, 1)
      expect(prose).toContain("394.6 px wide across 1,920 px, 4.87 times, so a 14 px label shows at 68 px")
      expect(1920 / 394.6).toBeCloseTo(4.87, 2)
      const found = yield* reel.findings(80)
      // The five labels there from the start, the whole film; `queue` and its edge from the first frame after the
      // morph starts to move at 800 ms, which at 30 a second is frame 25, to the end.
      expect(Array.map(found, (f) => [f.problem.code, f.problem.at, Math.round(f.start), f.end])).toEqual([
        ["small-text", "/nodes/web", 0, 2800],
        ["small-text", "/nodes/api", 0, 2800],
        ["small-text", "/nodes/mail", 0, 2800],
        ["small-text", "/edges/call", 0, 2800],
        ["small-text", "/edges/send", 0, 2800],
        ["small-text", "/nodes/queue", Math.round(25 * 1000 / 30), 2800],
        ["small-text", "/edges/defer", Math.round(25 * 1000 / 30), 2800]
      ])
    }).pipe(Effect.provide(Layers.headless)))

  it.effect("a moment is a scene: queue is not drawn at 500 ms, and its box and label are at 2,700", () =>
    Effect.gen(function*() {
      // The morph starts to move at 800 ms and ends at 1,700: before it `queue` has no mark, after it its two.
      const early = yield* reelMain.sceneAt(500)
      const late = yield* reelMain.sceneAt(2700)
      expect([early.width, early.height]).toEqual([1920, 1080])
      expect(Scene.ofPart(early, "nodes/queue")).toEqual([])
      expect(Array.map(Scene.ofPart(late, "nodes/queue"), (m) => [m.id, m._tag])).toEqual([
        ["nodes/queue", "Rect"],
        ["nodes/queue#label", "Text"]
      ])
      expect(yield* reelMain.audited(14)).toEqual([])
      expect(yield* reelMain.audited(80)).toHaveLength(7)
    }))

  it.live(
    "films 15 frames of 1,920 × 1,080 at 5 a second through the encoder the host provides",
    () =>
      Effect.gen(function*() {
        // The entry point: the reel under `Layers.render` over Bun's files, and the encoder that tells of each frame.
        const frames: Array<reelMain.Captured> = []
        const report = yield* reelMain.filmed("reel.mp4", 5, (frame) => frames.push(frame))
        // 2,800 × 5 / 1,000 = 14 steps, so 15 frames, which at 5 a second play for 3,000 ms; the last is drawn at the
        // reel's last moment, 2,800 ms.
        expect(report).toEqual({ out: "reel.mp4", frames: 15, bytes: 0, durationMs: 3000 })
        expect(Array.map(frames, (f) => f.index)).toEqual(Array.makeBy(15, (i) => i))
        expect(Array.map(frames, (f) => f.timeMs)).toEqual(Array.makeBy(15, (i) => i * 200))
        // Raw RGBA: four bytes a pixel.
        expect(new Set(Array.map(frames, (f) => `${f.width}x${f.height}:${f.bytes}`))).toEqual(
          new Set([`1920x1080:${1920 * 1080 * 4}`])
        )
        expect(prose).toContain("2,800 × 5 / 1,000 = 14 steps, so 15 frames, each 1,920 × 1,080 × 4")
      }),
    120_000
  )
})
