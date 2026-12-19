/**
 * The look examples and the types of a project's own: each look draws in its system's colours and passes its
 * audit, and each custom type draws, re-forms for the room and checks as its story says.
 */
import { expect } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Grid } from "../../examples/code/custom-grid.ts"
import * as periodic from "../../examples/code/custom-periodic-table.ts"
import { RouteNetwork } from "../../examples/code/custom-route-strip.ts"
import * as govuk from "../../examples/code/look-govuk-colours.ts"
import * as lightDark from "../../examples/code/look-light-dark-system.ts"
import * as oneLook from "../../examples/code/look-one-theme-all-types.ts"
import * as uswds from "../../examples/code/look-uswds-tokens.ts"
import { alsoAs, at, prepareExample } from "../../src/draw.ts"
import { dataJson } from "../../src/files.ts"
import { isEllipse, isRect, isText } from "../tags.ts"
import { exampleOf, register } from "./checks.ts"

/** The commit log, a count of commits a day. */
const Days = Schema.Struct({ days: Schema.Array(Schema.Struct({ commits: Schema.Finite })) })

register("look", {
  "look-govuk-colours": Effect.map(exampleOf("look-govuk-colours"), (e) => {
    // Every promised pair passes; both models draw in the look; the sheet paints with GOV.UK's black and blue.
    expect(govuk.audit).toEqual([])
    for (const d of govuk.two) expect(Array.filter(d.problems, (p) => p.severity !== "info"), d.type).toEqual([])
    const scene = at(prepareExample(e), 1440).scene
    expect(scene.palette["text"]?.light).toBe("#0b0c0c")
  }),
  "look-one-theme-all-types": Effect.map(exampleOf("look-one-theme-all-types"), (e) => {
    // All 33 drawn in the look at both widths, each painting its text with USWDS's tokens, nothing above a note.
    expect(new Set(Array.map(oneLook.drawn, (d) => d.key)).size).toBe(33)
    for (const d of oneLook.drawn) {
      expect(d.text, `${d.key} ${d.width}`).toEqual({ light: "#1b1b1b", dark: "#f0f0f0" })
      expect(d.problems, `${d.key} ${d.width}`).toEqual([])
    }
    // The sheet holds the other 32 under the first; the story's count of types a rule leaves alone is measured.
    expect(e.also).toHaveLength(32)
    expect(e.story).toContain(`nothing in ${oneLook.ignoringRules.length} types`)
  }),
  "look-light-dark-system": Effect.sync(() => {
    // One scene written three ways: the same marks in the same places, only the colours differ.
    expect(lightDark.marks(lightDark.svg.dark)).toBe(lightDark.marks(lightDark.svg.light))
    expect(lightDark.marks(lightDark.svg.auto)).toBe(lightDark.marks(lightDark.svg.light))
    expect(lightDark.svg.dark).not.toBe(lightDark.svg.light)
    expect(lightDark.svg.auto).toContain("prefers-color-scheme:dark")
  }),
  "look-uswds-tokens": Effect.map(exampleOf("look-uswds-tokens"), (e) => {
    // Every pair the look promises passes, and six types draw in it with no problem but the narrow form's notes.
    expect(uswds.audit).toEqual([])
    expect(Array.map(uswds.six, (d) => d.type)).toEqual(["flowchart", "xychart", "gantt", "sequence", "pie", "er"])
    for (const d of uswds.six) expect(Array.filter(d.problems, (p) => p.severity !== "info"), d.id).toEqual([])
    // The sheet draws in it: the example's scene paints with the USWDS tokens, light and dark.
    const scene = at(prepareExample(e), 1440).scene
    expect(scene.palette["text"]).toEqual({ light: "#1b1b1b", dark: "#f0f0f0" })
    expect(scene.palette["border"]).toEqual({ light: "#71767a", dark: "#a9aeb1" })
  }),
  "custom-commit-calendar": Effect.map(exampleOf("custom-commit-calendar"), (e) => {
    // Every day in the range is a cell, its count written in it when it has commits; the counts add up to the log.
    const p = prepareExample(e)
    const model = p.checked as { cells: ReadonlyArray<{ id: string; value: number }>; columns: ReadonlyArray<unknown> }
    const { days } = dataJson("commits-per-day.json", Days).value
    expect(Number.sumAll(Array.map(model.cells, (c) => c.value))).toBe(Number.sumAll(Array.map(days, (d) => d.commits)))
    for (const width of [390, 1440]) {
      const scene = at(p, width).scene
      const numbers = Array.filter(scene.marks, (m) => isText(m) && String.endsWith(m.id, ":value"))
      expect(numbers, `${width}`).toHaveLength(Array.filter(model.cells, (c) => c.value > 0).length)
      expect(scene.width, `${width}`).toBeLessThanOrEqual(390)
    }
    // A cell in a week that isn't there is a dangling-ref before anything draws.
    const broken = { ...model, cells: [...model.cells, { id: "x", row: "mon", column: "w1999-01-04", value: 1 }] }
    expect(Array.map(Diagram.problems(Grid, broken), (x) => x.code)).toContain("dangling-ref")
  }),
  "custom-coverage-matrix": Effect.map(exampleOf("custom-coverage-matrix"), (e) => {
    // Wide, each column carries its group's name; narrow, a number, and the key below names the group.
    const p = prepareExample(e)
    const model = p.checked as { columns: ReadonlyArray<{ id: string; label: string }> }
    const heads = (width: number) =>
      Array.flatMap(
        at(p, width).scene.marks,
        (m) =>
          isText(m) && String.endsWith(m.id, ":label") && m.part !== undefined &&
            String.startsWith(m.part, "columns/")
            ? [Array.join(m.lines, " ")]
            : []
      )
    expect(heads(1440)).toEqual(Array.map(model.columns, (c) => c.label))
    expect(heads(390)).toEqual(Array.map(model.columns, (_, i) => `${i + 1}`))
    expect(Array.filter(at(p, 390).scene.marks, (m) => String.endsWith(m.id, ":key"))).toHaveLength(
      model.columns.length
    )
    for (const width of [390, 1440]) expect(at(p, width).scene.width, `${width}`).toBeLessThanOrEqual(width)
  }),
  "custom-route-strip": Effect.map(exampleOf("custom-route-strip"), (e) => {
    const p = prepareExample(e)
    const model = p.checked as { stops: ReadonlyArray<{ id: string }>; hops: ReadonlyArray<unknown> }
    // Across a wide screen every stop sits on one line; down a phone, one under another.
    const stopsAt = (width: number) => Array.filter(at(p, width).scene.marks, isEllipse)
    const ys = new Set(Array.map(stopsAt(1440), (m) => m.cy))
    const xs = new Set(Array.map(stopsAt(390), (m) => m.cx))
    expect([ys.size, xs.size]).toEqual([1, 1])
    expect(stopsAt(390)).toHaveLength(model.stops.length)
    // Diagram.network draws the same model from the Schema alone: a box for each stop, a line for each hop.
    const network = at(alsoAs(p, RouteNetwork), 1440).scene
    for (const s of model.stops) expect(Array.some(network.marks, (m) => m.part === `stops/${s.id}`), s.id).toBe(true)
    const hops = Array.filter(network.marks, (m) => m.part !== undefined && String.startsWith(m.part, "hops/"))
    expect(new Set(Array.map(hops, (m) => m.part)).size).toBe(model.hops.length)
    // The checks come from the two marks: a hop to a stop that isn't there is a dangling-ref, with a fix.
    const broken = { ...model, hops: [...model.hops, { from: "MLBR", to: "SFOO" }] }
    const [problem] = Diagram.problems(RouteNetwork, broken)
    expect(problem).toMatchObject({ code: "dangling-ref", at: "/hops/MLBR->SFOO/to" })
    expect(problem?.fix?.length).toBeGreaterThan(0)
  }),
  "custom-periodic-table": Effect.map(exampleOf("custom-periodic-table"), (e) => {
    const p = prepareExample(e)
    const model = p.checked as periodic.Model
    // Every element has a cell of its own, where the table puts it: the places come from the configurations.
    expect(model.elements).toHaveLength(118)
    expect(new Set(Array.map(model.elements, (el) => `${el.row}:${el.column}`)).size).toBe(model.elements.length)
    const place = (id: string) =>
      Array.map(Array.filter(model.elements, (el) => el.id === id), (el) => [el.row, el.column])
    expect(Array.flatMap(["H", "He", "Pd", "Og", "La", "Lr"], place)).toEqual([
      [1, 1],
      [1, 18],
      [5, 10],
      [7, 18],
      [8, 3],
      [9, 17]
    ])
    // Wide, hydrogen and helium share a row; at 390 the table turns and they share a column.
    const cell = (width: number, id: string) =>
      Option.getOrUndefined(
        Array.findFirst(
          at(p, width).scene.marks,
          (m) => isRect(m) && m.id === `elements/${id}` ? Option.some(m) : Option.none()
        )
      )
    const h = cell(1440, "H")
    const he = cell(1440, "He")
    expect(h !== undefined && he !== undefined && h.y === he.y && h.x < he.x).toBe(true)
    const hn = cell(390, "H")
    const hen = cell(390, "He")
    expect(hn !== undefined && hen !== undefined && hn.x === hen.x && hn.y < hen.y).toBe(true)
    for (const width of [390, 1440]) expect(at(p, width).scene.width, `${width}`).toBeLessThanOrEqual(width)
    // An element in a category that isn't there is a dangling-ref before anything draws.
    const [hydrogen] = model.elements
    if (hydrogen === undefined) throw new Error("no hydrogen")
    const broken = { ...model, elements: [...model.elements, { ...hydrogen, id: "Xx", category: "nowhere" }] }
    expect(Array.map(Diagram.problems(periodic.PeriodicTable, broken), (x) => x.code)).toContain("dangling-ref")
  })
})
