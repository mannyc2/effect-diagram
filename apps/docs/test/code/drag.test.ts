/**
 * The dragging examples, and the keys that do what a drag does: each plays its board as a reader would, by pointer
 * or by key, and gets what its story says.
 */
import { expect } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { Model as QuadrantModel, QuadrantChart } from "effect-diagram/types/quadrant"
import { Model as XyModel, XyChart } from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as TestClock from "effect/testing/TestClock"
import * as describeAll from "../../examples/code/a11y-describe-all.ts"
import * as keyboardBoard from "../../examples/code/a11y-keyboard-board.ts"
import * as dragChoices from "../../examples/code/drag-choices-sheet.ts"
import * as reconnect from "../../examples/code/drag-flowchart-reconnect.ts"
import * as kanbanDrag from "../../examples/code/drag-kanban-cards.ts"
import * as keyboard from "../../examples/code/drag-keyboard-only.ts"
import * as quadrantGuess from "../../examples/code/drag-quadrant-guess.ts"
import * as xychartGuess from "../../examples/code/drag-xychart-draw-guess.ts"
import { examples } from "../../src/files.ts"
import * as CurveGuess from "../../src/islands/CurveGuess.ts"
import * as Guess from "../../src/islands/Guess.ts"
import { keys } from "../../src/types.ts"
import { isDragging, isEdited, isRefused } from "../tags.ts"
import { exampleOf, folder, register } from "./checks.ts"

/** What a drop told: an edit that landed, or one refused. */
const isTold = /*#__PURE__*/ Predicate.or(isEdited, isRefused)

/** A board session in a test's own clock, measuring with the bundled tables, closed when it ends. */
const played = <A, E>(session: Effect.Effect<A, E, Text.TextMetrics | Scope.Scope>) =>
  session.pipe(
    Effect.scoped,
    Effect.provideService(Text.TextMetrics, Text.metricsBuiltin),
    Effect.provide(TestClock.layer())
  )

/** A point by its label. */
const pointOf = (model: typeof QuadrantModel.Type, label: string) =>
  Option.getOrUndefined(Array.findFirst(model.points, (p) => p.label === label))

/** A row's values by its label. */
const valuesOf = (model: typeof XyModel.Type, label: string) =>
  Array.findFirst(model.rows, (r) => r.label === label).pipe(Option.map((r) => r.values), Option.getOrUndefined)

/** Rust carried from the middle and dropped, then dragged again: where it was held, and what the page heard. */
const playQuadrant = (survey: typeof QuadrantModel.Type) =>
  played(Effect.gen(function*() {
    const s = yield* Testing.TestSession.make(QuadrantChart)(quadrantGuess.unplaced(survey), {
      animate: false,
      width: 640,
      target: Diagram.dragTarget(QuadrantChart, { drag: quadrantGuess.guess(survey) })
    })
    const from = yield* s.at("points/Rust")
    const to = { x: from.x + 150, y: from.y - 120 }
    yield* s.drag(from, to, { release: false })
    const cur = (yield* s.state).interaction
    const held = isDragging(cur)
      ? Option.getOrUndefined(Array.findFirst(cur.preview.scene.marks, (m) => m.id === "points/Rust"))
      : undefined
    yield* s.release(to)
    const rust = yield* s.at("points/Rust")
    yield* s.drag(rust, { x: rust.x - 100, y: rust.y + 100 })
    const told = Array.filter(yield* s.events, isTold)
    return { to, held: held && Scene.bounds([held]), told, state: yield* s.state }
  }))

/** 1995 dragged (it stays), 2021 guessed, 2025 dropped to reveal the measured curve, then 2023 dragged after. */
const playCurve = (truth: typeof XyModel.Type) =>
  played(Effect.gen(function*() {
    const s = yield* Testing.TestSession.make(XyChart)(xychartGuess.unplaced(truth), {
      animate: false,
      width: 960,
      target: Diagram.dragTarget(XyChart, { drag: xychartGuess.guess(truth) })
    })
    // Historical point stays fixed.
    const hist = yield* s.at("rows/1995")
    yield* s.drag(hist, { x: hist.x, y: hist.y - 60 })
    const afterHist = (yield* s.state).version
    // Mid-decade point updates the single-series guess.
    const mid = yield* s.at("rows/2021")
    yield* s.drag(mid, { x: mid.x, y: mid.y - 50 })
    const afterMid = yield* s.state
    // Dropping 2025 reveals NOAA's measured series beside "Your guess".
    const end = yield* s.at("rows/2025")
    yield* s.drag(end, { x: end.x, y: end.y - 90 })
    const afterReveal = yield* s.state
    // Once revealed, dragging 2023 is refused / stays.
    const again = yield* s.at("rows/2023")
    yield* s.drag(again, { x: again.x, y: again.y - 40 })
    return { afterHist, afterMid, afterReveal, final: yield* s.state }
  }))

/** Whether a value is kept at this many decimal places. */
const keptTo = (places: number) => (v: number | undefined) =>
  v !== undefined && Math.abs(v * 10 ** places - Math.round(v * 10 ** places)) < 1e-9

const decodeQuadrantModelJson = Schema.decodeEffect(Schema.fromJsonString(QuadrantModel))
const decodeXyModelJson = Schema.decodeEffect(Schema.fromJsonString(XyModel))

register("drag", {
  "a11y-keyboard-board": Effect.map(keyboardBoard.session, (said) => {
    // Every key is said: the arrows pin the parts they reach, Enter holds, Escape puts back, + and 0 zoom.
    expect(Array.map(said, ([key]) => key)).toEqual([...keyboardBoard.keys])
    // At 390 px the walk goes from step 1 to its "no" answer, which Enter picks up and Escape puts back.
    expect(said[1]?.[1]).toBe("No need to apply, pinned.")
    expect(said[2]?.[1]).toMatch(/^Holding No need to apply\./)
    expect(said[3]?.[1]).toBe("No need to apply put back.")
    for (const [key, words] of said) expect(words, key).not.toBe("")
    // + steps the board's camera in about the view's middle, so the point it centres stays and its zoom goes to 1.5,
    // the step after 1 (v1's zoom went in by a quarter, to 1.25); 0 sets it back to 1, where it started. The live
    // region says each.
    const camera = (i: number) => Array.map(String.split(said[i]?.[2] ?? "", " "), globalThis.Number)
    const [, x, y] = camera(0)
    expect(camera(6)).toEqual([1.5, x, y])
    expect(said[6]?.[1]).toBe("Zoomed to 150%.")
    expect(said[7]).toEqual(["0", "Zoomed to 100%.", `1 ${x} ${y}`])
  }),
  "a11y-describe-all": Effect.gen(function*() {
    // Every type's one-liner describes itself in words, and the sheet shows six of them.
    const all = yield* examples
    const firsts = Array.getSomes(
      Array.map(keys, (k) => Array.findFirst(all, (e) => e.types[0] === k && e.level === 1))
    )
    const said = describeAll.describeAll(firsts)
    expect(said.length).toBe(keys.length)
    for (const d of said) expect(d.said.length, d.type).toBeGreaterThan(20)
    const sheet = yield* exampleOf("a11y-describe-all")
    expect(Array.filter(String.split(sheet.text, "\n"), (l) => String.includes(l, "->>"))).toHaveLength(6)
  }),
  "drag-keyboard-only": Effect.map(keyboard.session, (run) => {
    // The keys reach the board through the view; the live region says the hold and the target, and the card moves.
    expect(Array.map(run.said, ([key]) => key)).toEqual([...keyboard.keys])
    expect(run.said[2]?.[1]).toBe("Holding 14-character. Arrow keys choose a place, Space drops, Escape cancels.")
    expect(run.said[3]?.[1]).toBe("Move 14-character into Merged into rewrite")
    expect([run.column, run.version]).toEqual(["merged", 1])
  }),
  "drag-flowchart-reconnect": Effect.gen(function*() {
    // To Forward the request, the no reconnects and the board edits; to Reuse, where the yes goes, the page refuses.
    const kept = yield* reconnect.reconnect("edges/stale->validate", "end:to:nodes/fwd")
    expect(kept.told).toEqual([
      {
        _tag: "Edited",
        version: 1,
        hlc: expect.anything(),
        by: "user",
        patch: [{ op: "replace", path: "/edges/stale->validate/to", value: "fwd" }]
      }
    ])
    expect(Array.map(kept.from, (e) => [e.label, e.to])).toEqual([["yes", "reuse"], ["no", "fwd"]])
    const refused = yield* reconnect.reconnect("edges/stale->validate", "end:to:nodes/reuse")
    expect(Array.map(refused.told, (e) => e._tag)).toEqual(["Refused"])
    expect([refused.version, Array.map(refused.from, (e) => e.to)]).toEqual([0, ["reuse", "validate"]])
  }),
  "drag-quadrant-guess": Effect.gen(function*() {
    // Rust carried from the middle: held, its dot sits under the pointer; dropped, the guess stays where it landed and
    // Rust takes the survey's figures; a second drag of Rust is offered nothing.
    const survey = yield* decodeQuadrantModelJson(
      (yield* exampleOf("drag-quadrant-guess")).text
    )
    const truth = pointOf(survey, quadrantGuess.language)
    const { held, state, to, told } = yield* playQuadrant(survey)
    expect(held).toBeDefined()
    if (held === undefined) return
    expect(Math.hypot(held.x + held.width / 2 - to.x, held.y + held.height / 2 - to.y)).toBeLessThan(1)
    const mine = pointOf(state.model, quadrantGuess.yours)
    expect([mine !== undefined && mine.x > 0.5 && mine.y > 0.5, state.version]).toEqual([true, 1])
    // The guess is kept in thousandths, as the quadrant's own drop is, not as the drag solved it.
    expect(Array.every([mine?.x, mine?.y], keptTo(3))).toBe(true)
    expect(told).toEqual([{
      _tag: "Edited",
      version: 1,
      hlc: expect.anything(),
      by: "user",
      patch: [
        { op: "add", path: "/points/-", value: { label: quadrantGuess.yours, x: mine?.x, y: mine?.y } },
        { op: "replace", path: "/points/Rust/x", value: truth?.x },
        { op: "replace", path: "/points/Rust/y", value: truth?.y }
      ]
    }])
    expect(pointOf(state.model, quadrantGuess.language)).toEqual(truth)
    // The page's board renders from the survey's chart.
    const page = yield* Guess.render("board", { model: survey, width: 640, label: "guess" })
    expect(page.html).toContain("Rust")
  }),
  "drag-choices-sheet": Effect.gen(function*() {
    // The verbs and the bin give the same choices; the column move first, then each place in the column.
    expect(dragChoices.choices[0]?.key).toBe("into:column:columns/merged")
    for (const c of dragChoices.choices.slice(1)) expect(c.key).toMatch(/^order:\d+$/)
    expect(yield* dragChoices.fromBin(yield* folder)).toEqual(dragChoices.choices)
    expect((yield* exampleOf("drag-choices-sheet")).also?.length).toBe(dragChoices.choices.length)
  }),
  "drag-kanban-cards": Effect.map(kanbanDrag.mergeLane("ex-features"), (merged) => {
    // The card goes into Merged, and the page was asked once to keep it.
    expect(merged).toEqual({
      asked: [{ by: "user", patch: [{ op: "replace", path: "/cards/lane_ex_features/column", value: "merged" }] }],
      column: "merged",
      version: 1
    })
  }),
  "drag-xychart-draw-guess": Effect.gen(function*() {
    // Drag 2021 up to place a mid-decade guess, then drag 2025 up and drop to reveal NOAA's measured curve; a third
    // drag after reveal is offered nothing, and historical points (1995) stay fixed.
    const truth = yield* decodeXyModelJson(
      (yield* exampleOf("drag-xychart-draw-guess")).text
    )
    const { afterHist, afterMid, afterReveal, final } = yield* playCurve(truth)
    const base = valuesOf(truth, xychartGuess.anchor)?.[0] ?? 0
    expect(afterHist).toBe(0)
    expect(afterMid.version).toBe(1)
    expect(afterMid.model.series).toHaveLength(1)
    const midGuess = valuesOf(afterMid.model, "2021")?.[0] ?? 0
    expect(midGuess).toBeGreaterThan(base)
    expect(afterReveal.version).toBe(2)
    expect(Array.map(afterReveal.model.series, (s) => s.title)).toEqual([xychartGuess.yours, xychartGuess.measured])
    const row2021 = valuesOf(afterReveal.model, "2021")
    const row2025 = valuesOf(afterReveal.model, "2025")
    expect(row2021?.[0]).toBe(midGuess)
    expect(row2025?.[0]).toBeGreaterThan(base)
    expect(row2025?.[1]).toBe(valuesOf(truth, "2025")?.[0] ?? 0)
    expect(keptTo(2)(row2025?.[0] ?? 0)).toBe(true)
    expect(final.version).toBe(2)
    const page = yield* CurveGuess.render("board", { model: truth, width: 960, label: "curve guess" })
    expect(page.html).toContain("Mauna Loa")
  })
})
