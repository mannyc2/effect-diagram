/**
 * The Effect examples (services, streams, a component, a program's spans) and the answers streamed from a model:
 * each program runs here as a reader would run it, and gives what its story says.
 */
import { expect } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Number from "effect/Number"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as boardComponent from "../../examples/code/effect-board-component.ts"
import * as spansOf from "../../examples/code/effect-devtools-spans.ts"
import * as layers from "../../examples/code/effect-layers-fonts.ts"
import * as renderRepo from "../../examples/code/effect-render-repo.ts"
import * as schemaProblems from "../../examples/code/effect-schema-problems.ts"
import * as quakes from "../../examples/code/effect-stream-earthquakes.ts"
import * as genui from "../../examples/code/genui-answers.ts"
import * as ghost from "../../examples/code/genui-ghost-diagram.ts"
import * as pageEdit from "../../examples/code/genui-page-edit.ts"
import * as paste from "../../examples/code/genui-paste-text.ts"
import * as edit from "../../examples/code/motion-edit-plays.ts"
import * as downloads from "../../examples/code/xychart-effect-downloads.ts"
import * as Document from "../../src/character/Document.ts"
import { appDir } from "../../src/files.ts"
import { exampleOf, register } from "./checks.ts"

register("effect", {
  "effect-stream-earthquakes": Effect.map(quakes.run, ({ drawings, plays }) => {
    // One drawing per quake; each transition brings in exactly the new quake's bar and takes nothing away.
    expect(drawings).toHaveLength(quakes.quakes.length)
    for (const [i, t] of plays.entries()) {
      const next = quakes.quakes[i + 1]
      if (next === undefined) throw new Error(`no quake after the ${i + 1}th`)
      const { came, went } = edit.changes(t.from, t.to)
      expect(came).toEqual([`rows/${String.slice(next.time, 11, 16)}`])
      expect(went).toEqual([])
    }
  }),
  "effect-devtools-spans": Effect.map(spansOf.spans, (spans) => {
    // The program's own spans around the library's: draw, and inside it measuring, the layout and the paint, each with
    // the visuals it lays out.
    const visual = Array.filter(spans, (s) => String.startsWith(s.name, "effect-diagram/Visual/"))
    expect(Array.every(visual, (s) => s.parent === "effect-diagram/layout" || s.parent === "effect-diagram/paint"))
      .toBe(true)
    const stages = Array.filter(spans, (s) => !String.startsWith(s.name, "effect-diagram/Visual/"))
    expect(Array.map(stages, (s) => [s.name, s.parent ?? null])).toEqual([
      ["program", null],
      ["read", "program"],
      ["check", "program"],
      ["effect-diagram/draw", "program"],
      ["effect-diagram/measure", "effect-diagram/draw"],
      ["effect-diagram/layout", "effect-diagram/draw"],
      ["effect-diagram/paint", "effect-diagram/draw"]
    ])
  }),
  "effect-render-repo": Effect.gen(function*() {
    // Two of the corpus's files, every text a PNG in a folder of the test's own, removed after with all it holds.
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const out = yield* fs.makeTempDirectoryScoped({ prefix: "docs-render-" })
    const corpus = path.join(appDir, "../../packages/effect-diagram/test/corpus")
    const done = yield* renderRepo.render(corpus, out, ["pie-docs.json", "gantt-docs.json"]).pipe(
      Effect.provide(renderRepo.platform)
    )
    expect(done.length).toBeGreaterThan(2)
    expect(Array.filter(done, (d) => d.failed !== undefined)).toEqual([])
    for (const d of done) expect(new TextDecoder().decode((yield* fs.readFile(d.file)).subarray(1, 4))).toBe("PNG")
  }),
  "effect-schema-problems": Effect.sync(() => {
    // The Schema alone fails; the problems name both issues at their pointers, and the fix makes the input check.
    expect(schemaProblems.decoded._tag).toBe("Failure")
    expect(Array.map(schemaProblems.problems, (p) => [p.code, p.at])).toEqual([
      ["unknown-field", "/entities/NODE/attributes/1/nmae"],
      ["missing-field", "/entities/NODE/attributes/1/name"]
    ])
    expect(schemaProblems.fixed._tag).toBe("Success")
  }),
  "effect-layers-fonts": Effect.sync(() => {
    // The same program under two Layers: Geist's tables and the test font measure the same label apart.
    expect(layers.widthOf(layers.drawn.geist.scene, "Mermaid text")).toBeCloseTo(87.7, 1)
    expect(layers.widthOf(layers.drawn.testFont.scene, "Mermaid text")).toBe(84)
  }),
  "effect-board-component": Effect.map(boardComponent.session, (said) => {
    // The page's buttons pin messages on the board, and the board's own keys move the page: both ways, one state.
    const [first, second, third] = boardComponent.steps
    expect(Array.map(said, ([action, , board]) => [action, board])).toEqual([
      ["load", ""],
      ["Next", first],
      ["Next", second],
      ["ArrowDown on the board", third],
      ["Back", second]
    ])
    expect(Array.map(said, ([, page]) => String.split(page, ":")[0])).toEqual([
      "Nothing pinned.",
      "Message 1 of 4",
      "Message 2 of 4",
      "Message 3 of 4",
      "Message 2 of 4"
    ])
  }),
  "genui-recorded-tour": Effect.gen(function*() {
    // One drawing per chunk, the same every replay; parts only arrive, and only the last has nothing left unread.
    const replay = genui.replay(Flowchart, genui.recordings.tour.chunks)
    const once = yield* replay
    expect(once).toHaveLength(genui.recordings.tour.chunks.length)
    expect(yield* replay).toEqual(once)
    const nodes = Array.map(
      once,
      (d) => Array.filter(Scene.parts(d!.scene), (p) => String.startsWith(p.part, "nodes/")).length
    )
    expect(nodes).toEqual(Array.sort(nodes, Number.Order))
    expect(Array.map(once, (d) => Array.some(d!.problems, (p) => p.code === "omitted"))).toEqual(
      Array.map(once, (_, i) => i < once.length - 1)
    )
  }),
  "genui-paste-text": Effect.sync(() => {
    // The first answer's one problem goes back with its fix; the second answer checks clean.
    expect(Array.map(paste.sentBack, (p) => [p.code, p.at])).toEqual([
      ["dangling-ref", "/transitions/FINWAIT_2->TIMEWAIT/to"]
    ])
    expect(paste.sentBack[0]?.fix?.[0]).toMatchObject({ op: "replace", value: "TIME_WAIT" })
    expect(paste.after).toEqual([])
  }),
  "genui-stress": Effect.map(genui.replay(Flowchart, genui.recordings.stress.chunks), (drawn) => {
    // Every prefix draws; the whole answer ends with salvage's three problems, each at its pointer.
    expect(Array.every(drawn, (d) => d !== undefined)).toBe(true)
    const last = Array.filter(drawn.at(-1)?.problems ?? [], (p) => p.severity !== "info")
    expect(Array.map(last, (p) => [p.code, p.at])).toEqual([
      ["unknown-field", "/nodes/draw/lable"],
      ["duplicate-id", "/nodes/1"],
      ["dangling-ref", "/edges/write->paint/to"]
    ])
  }),
  "genui-ghost-diagram": Effect.gen(function*() {
    // Word by word, the ghost is sankey's example from the first word and flowchart's from "decision" to the end.
    const ghosts = yield* ghost.ghosts
    expect(ghosts).toHaveLength(String.split(ghost.question, " ").length)
    expect(Array.map(ghost.changes(ghosts), (g) => [g.words, g.word, g.type])).toEqual([
      [1, "Where", "sankey"],
      [9, "decision", "flowchart"]
    ])
    // Every ghost reads and checks clean, and the page draws the last one.
    for (const g of ghosts) expect(g.problems ?? 0, `${g.words}`).toBe(0)
    expect((yield* exampleOf("genui-ghost-diagram")).text).toBe(ghosts.at(-1)?.example)
  }),
  "genui-page-edit": Effect.sync(() => {
    // The guide's edit lands whole: one block, after the drawing it follows; its inverse puts the page back.
    if (Result.isFailure(pageEdit.yours)) throw new Error(pageEdit.yours.failure)
    const yours = pageEdit.yours.success
    const ids = (blocks: ReadonlyArray<{ id: string }>) => Array.map(blocks, (b) => b.id)
    const added = Array.filter(ids(yours.blocks), (id) => !ids(pageEdit.page.blocks).includes(id))
    expect(added).toHaveLength(1)
    expect(ids(yours.blocks)[ids(yours.blocks).indexOf(added[0] ?? "") - 1]).toBe("draw-drawn")
    const back = Document.apply(yours, pageEdit.undo, pageEdit.checked)
    expect(Result.isSuccess(back) && back.success).toEqual(pageEdit.page)
    // Each refusal is whole, and says why.
    const why = Record.map(pageEdit.refused, (r) => (Result.isFailure(r) ? r.failure : "applied"))
    expect(why.outside).toMatch(/^the edit breaks the policy/)
    expect(why.broken).toMatch(/^the page no longer decodes/)
    expect(why.unchecked).toBe("block mine: a diagram the library did not check")
    expect(why.long).toMatch(/^the edit breaks the policy.*at most 20/)
  }),
  "xychart-effect-downloads": Effect.gen(function*() {
    // The program reads the committed answer through HttpClient: every day decoded, the weeks summing to the days
    // they hold, the chart drawn at a phone's width with nothing to report, and the example's text that chart.
    const { a, drawn } = yield* downloads.run
    const weeks = downloads.weekly(a)
    expect([a.downloads.length, weeks.length]).toEqual([365, 52])
    expect(Number.sumAll(Array.map(weeks, (w) => w.total))).toBe(
      Number.sumAll(Array.map(a.downloads.slice(1), (d) => d.downloads))
    )
    expect(Array.filter(drawn.problems, (p) => p.severity !== "info")).toEqual([])
    expect((yield* exampleOf("xychart-effect-downloads")).text).toBe(downloads.text)
  })
})
