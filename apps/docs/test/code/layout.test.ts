/**
 * The layout examples: the room a drawing is given, zooming and pinning in it without laying out again, edits drawn
 * near the drawing before them, and what laying out costs, each giving what its story says.
 */
import { expect } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import type * as Problem from "effect-diagram/Problem"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Result from "effect/Result"
import * as String from "effect/String"
import * as nearEdits from "../../examples/code/layout-near-edits.ts"
import * as cards from "../../examples/code/layout-page-cards.ts"
import * as zoomLarge from "../../examples/code/layout-zoom-large.ts"
import * as bytesPer from "../../examples/code/perf-bytes-per-import.ts"
import * as longSequence from "../../examples/code/perf-large-sequence.ts"
import * as layoutLive from "../../examples/code/perf-layout-budgets.ts"
import * as semverCheck from "../../examples/code/railroad-semver.ts"
import * as uriZoom from "../../examples/code/railroad-uri-abnf.ts"
import * as room from "../../examples/code/room-phone-desktop.ts"
import { drawAlso, isDrawing, prepareExample } from "../../src/draw.ts"
import * as Timing from "../../src/islands/Timing.ts"
import { codecs } from "../../src/types.ts"
import { exampleOf, register } from "./checks.ts"

/** Whether a drawing is one scene at a fixed width. */
const isAt = /*#__PURE__*/ isDrawing("at")

const { $is: reasonIs } = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>()
/** Whether a reading failed on text it could not read. */
const isUnreadable = /*#__PURE__*/ reasonIs("Unreadable")

/** The zoom a step leaves the board's camera at: the first number of the camera noted. */
const scale = (step: { readonly zoom: string } | undefined): number =>
  step === undefined ? NaN : globalThis.Number(String.split(step.zoom, " ")[0])

register("layout", {
  "perf-layout-budgets": Effect.gen(function*() {
    // The island carries the gate's three graphs and limits; the code it runs places every node and times each one.
    const e = yield* exampleOf("perf-layout-budgets")
    const props = Timing.propsOf(e)
    expect(Array.map(props.rows, (r) => [r.nodes, r.limitMs])).toEqual([[20, 0.5], [50, 1], [200, 5]])
    for (const r of props.rows) {
      const graph = r.graph as layoutLive.Graph
      expect(layoutLive.layOut(graph).x.length, `${r.nodes}`).toBe(r.nodes)
      expect(layoutLive.medianMs(graph, 3), `${r.nodes}`).toBeGreaterThan(0)
    }
    // Served, the table's browser column is empty until a reader presses the button.
    const served = yield* Timing.render("timing", e)
    expect(served.html).toContain("Time it in this browser")
  }),
  "perf-large-sequence": Effect.sync(() => {
    // All 300 messages drawn, narrow and wide, and no word shrinks: the drawing grows down instead.
    for (const width of [390, 1440]) {
      const d = longSequence.drawnAt(width)
      expect(d.steps, `${width}`).toBe(longSequence.count)
      expect(d.smallestText, `${width}`).toBeGreaterThanOrEqual(14)
      expect(d.height, `${width}`).toBeGreaterThan(width)
      expect(Array.filter(d.problems, (p) => p.severity !== "info"), `${width}`).toEqual([])
    }
  }),
  "perf-bytes-per-import": Effect.map(exampleOf("perf-bytes-per-import"), (e) => {
    // Each group heaviest first, and the treemap's leaves add up to the groups' totals.
    expect(bytesPer.modules[0]?.gzipped).toBeGreaterThanOrEqual(bytesPer.modules.at(-1)?.gzipped ?? 0)
    expect(bytesPer.types.length).toBeGreaterThan(20)
    const leaves = Array.map(
      Array.fromIterable(String.matchAll(e.text, /: ([\d.]+)$/gm)),
      (m) => globalThis.Number(m[1])
    )
    const total = Number.sumAll(Array.map([...bytesPer.modules, ...bytesPer.types], (r) => r.gzipped))
    expect(Number.sumAll(leaves)).toBeCloseTo(total / 1000, 0)
  }),
  "layout-near-edits": Effect.map(exampleOf("layout-near-edits"), (e) => {
    // Drawn from the drawing before, the nodes an edit leaves alone move less at 1440 px; at 390 px the rail ignores
    // the last scene, so both ways place them the same.
    const wide = nearEdits.moves(nearEdits.wide)
    const narrow = nearEdits.moves(nearEdits.narrow)
    expect(Array.map([1, 2, 3, 4, 5], (k) => nearEdits.untouched(k).length)).toEqual([11, 12, 13, 14, 14])
    expect(wide.near.median).toBeLessThan(wide.fresh.median / 10)
    expect(wide.near.largest).toBeLessThan(wide.fresh.largest)
    expect(narrow.near).toEqual(narrow.fresh)
    // The story says these figures, to a tenth of a pixel.
    const figures = [wide.near.median, wide.near.largest, wide.fresh.median, wide.fresh.largest, narrow.near.largest]
    for (const n of [...figures, narrow.near.median]) expect(e.story).toContain(`${n.toFixed(1)} px`)
    // The sheet draws the same chain: each edit near the one before it, and fresh.
    const sheet = Array.map(
      drawAlso(e, prepareExample(e)),
      (a) => (isAt(a.drawing) ? a.drawing.scene : undefined)
    )
    expect(sheet).toEqual(Array.flatMap(nearEdits.wide.near.slice(1), (near, i) => [near, nearEdits.wide.fresh[i + 1]]))
    // The first edit plays from the drawing before it to its own.
    expect(nearEdits.played.at(0)).toEqual(nearEdits.wide.near[0])
    expect(nearEdits.played.at(nearEdits.played.duration)).toEqual(nearEdits.wide.near[1])
  }),
  "layout-zoom-large": Effect.map(zoomLarge.session, (steps) => {
    // + twice steps the board's camera to 1.5, then 2 (v1's zoom went in by a quarter a step: 1.25, then 1.56); 200 px
    // of wheel up zooms on by 2 ^ (200 / 500), about the pointer; a pin keeps the zoom, and 0 sets it back to 1. No
    // zoom and no pin lays out again.
    const wheeled = expect.closeTo(2 * 2 ** 0.4, 6)
    expect(Array.map(steps, scale)).toEqual([1, 1.5, 2, wheeled, wheeled, 1])
    expect(steps[4]?.said).toMatch(/, pinned\.$/)
    for (const s of steps) expect(s.draws, s.did).toBe(0)
  }),
  "layout-page-cards": Effect.map(cards.session, ({ after, before }) => {
    // The node holds the card the page measured; the nodes after it move to clear it, and nothing overlaps.
    const box = cards.boxOf(after, cards.card.part)
    expect(box?.width).toBeGreaterThanOrEqual(cards.card.width - 0.01)
    expect(box?.height).toBeGreaterThanOrEqual(cards.card.height - 0.01)
    expect(cards.boxOf(after, "nodes/svg")?.x).toBeGreaterThan(cards.boxOf(before, "nodes/svg")?.x ?? Infinity)
    expect(Scene.lint(after)).toEqual([])
  }),
  "room-phone-desktop": Effect.sync(() => {
    // Two forms between 320 and 1440 px: the narrow one on a phone, wide at 1200; neither sets text under 12 px.
    expect(Array.map(room.forms, (f) => f.form)).toEqual(["rail", "wide"])
    expect([room.formAt(390), room.formAt(1200)]).toEqual(["rail", "wide"])
    for (const f of room.forms) expect(f.smallestText).toBeGreaterThanOrEqual(12)
  }),
  "railroad-uri-abnf": Effect.map(uriZoom.session, (steps) => {
    expect(Array.map(steps, (s) => s.did)).toEqual(["mounted", "+", "Control and the wheel", "0"])
    // + steps the board's camera to 1.5 (v1's zoom went in by a quarter, to 1.25); 200 px of wheel up zooms on by
    // 2 ^ (200 / 500); 0 sets it back to 1.
    expect(Array.map(steps, scale)).toEqual([1, 1.5, expect.closeTo(1.5 * 2 ** 0.4, 6), 1])
    for (const s of steps) expect(s.draws, s.did).toBe(0)
  }),
  "railroad-semver": Effect.sync(() => {
    expect(semverCheck.cleanProblems).toEqual([])
    expect(Array.map(semverCheck.duplicateProblems, (p) => [p.code, p.severity])).toEqual([["duplicate-id", "error"]])
    expect(Result.isSuccess(semverCheck.repaired)).toBe(true)
    if (Result.isSuccess(semverCheck.repaired)) {
      expect(Diagram.problems(codecs.railroad.diagram, semverCheck.repaired.success)).toEqual([])
    }
    expect(Result.isFailure(semverCheck.unclosed)).toBe(true)
    if (Result.isFailure(semverCheck.unclosed) && isUnreadable(semverCheck.unclosed.failure.reason)) {
      const [first] = semverCheck.unclosed.failure.reason.problems
      expect([first?.code, first?.severity, first?.span?.line]).toEqual(["syntax", "error", 13])
    }
  })
})
