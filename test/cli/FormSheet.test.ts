// The forms sheet (REWRITE.md at f57f40e5a, step 5, call 5): the sheet tool, asked for `forms`, draws the diagram in each of its
// type's forms by room, a cell each, in the form's name (`Type.At`'s `form`), and labels each cell with the form's
// name and the widths it's the first to hold in, so an agent sees at once each way the type draws in a room. A type
// with no forms gives one cell, as drawn. The CLI's `sheet --forms` writes the same sheet (test/cli.test.ts).
import { describe, expect, layer } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { RpcTest } from "effect/rpc"
import { readdirSync } from "node:fs"
import { Form, type Mark, Picture, Type } from "effect-diagram"
import { Diagrams, Handlers, Served } from "effect-diagram/cli/mcp"
import { corpus } from "../harness.ts"
import { readMermaid } from "../reading.ts"

const client = RpcTest.makeClient(Diagrams, { flatten: true })

const ENDING = "-docs.json"

/** The corpus's files, each named for the type its examples are of: one for each of the 33 types. */
const names = readdirSync(new URL("../corpus/", import.meta.url))
  .filter((name) => name.endsWith(ENDING))
  .map((name) => name.slice(0, -ENDING.length))
  .sort()

/** The widths a form is the first to hold in, as a cell's label says them, or where it's taken where it never is. */
const said = (band: Form.Band | undefined): string =>
  band === undefined ? "where none before it fits"
  : band.below === Infinity ? (band.from === 0 ? "any width" : `${band.from} wide and up`)
  : band.from === 0 ? `under ${band.below} wide`
  : `${band.from} to ${band.below} wide`

/** What the sheet's SVG writes in place of a character an attribute or a text can't hold. */
const ENTITIES: Readonly<Record<string, string>> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'" }
const decoded = (text: string): string => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)

/** The cells' labels, in order, as the sheet's SVG writes them. */
const labels = (svg: string): ReadonlyArray<string> =>
  [...svg.matchAll(/data-mark="ed-cell:\d+"[\s\S]*?<text[^>]*>(?:<tspan[^>]*>)?([^<]*)</g)].map((match) => decoded(match[1] ?? ""))

/** The ids of each cell's marks, sorted, by the cell's place on the sheet, as the sheet's SVG names them. */
const idsOf = (svg: string, cells: number): ReadonlyArray<ReadonlyArray<string>> =>
  Array.from({ length: cells }, (_, index) => [...new Set([...svg.matchAll(new RegExp(`data-mark="ed-${index + 1}/([^"]*)"`, "g"))].map((match) => decoded(match[1] ?? "")))].sort())

/** The marks' ids a picture draws, sorted. */
const own = (picture: Mark.Picture): ReadonlyArray<string> => [...new Set(Picture.listed(picture).map((mark) => mark.id))].sort()

/** How tall a cell's label stands, and how wide, as the sheet sets it. */
const label = (text: string) => Picture.words(text, { size: 12, weight: 600, align: "start" })

layer(Handlers.pipe(Layer.provideMerge(Served)))("the forms sheet", (it) => {
  describe.each(names)("%s", (name) => {
    it.effect("gives one cell for each of its first example's forms, drawn in it and labelled with its name and its widths", () =>
      Effect.gen(function*() {
        const [text = ""] = corpus(name)
        const [entry] = readMermaid(text).entries
        if (entry === undefined) throw new Error(`The first ${name} example isn't read`)
        const forms = entry.type.forms?.(entry.model) ?? []
        const bands = Form.bands(forms)
        // Each form's drawing, by its name, as a still draws it, and the cell's label; one cell as drawn where there are none.
        const cells = forms.length === 0
          ? [{ label: "As drawn", picture: Type.still(entry.type, entry.model), form: undefined }]
          : forms.map((form) => ({ label: `${form.name} (${said(bands.find((band) => band.form === form.name))})`, picture: Type.still(entry.type, entry.model, { form: form.name }), form: form.name }))
        expect(cells.map((cell) => cell.picture.form?.name)).toEqual(cells.map((cell) => cell.form))
        const sheet = yield* (yield* client)("sheet", { text, forms: true })
        const svg = sheet.svg ?? ""
        expect(labels(svg)).toEqual(cells.map((cell) => cell.label))
        expect(idsOf(svg, cells.length)).toEqual(cells.map((cell) => own(cell.picture)))
        // One row, each column as wide as its picture or its label and 32 apart, as tall as the tallest cell.
        const sizes = cells.map((cell) => ({ width: Math.max(cell.picture.width, label(cell.label).width), height: label(cell.label).height + 8 + cell.picture.height }))
        expect(sheet.width).toBeCloseTo(sizes.reduce((sum, size) => sum + size.width, 0) + 32 * (cells.length - 1), 6)
        expect(sheet.height).toBeCloseTo(Math.max(...sizes.map((size) => size.height)), 6)
      }))
  })

  it.effect("gives a row at each room, a cell in each for each form drawn in that room", () =>
    Effect.gen(function*() {
      const sheet = yield* (yield* client)("sheet", { text: "pie title Pets\n  \"Dogs\" : 1\n  \"Cats\" : 2\n", rooms: [300, 768], forms: true })
      expect(labels(sheet.svg ?? "")).toEqual(["300 wide, beside (any width)", "300 wide, below (where none before it fits)", "768 wide, beside (any width)", "768 wide, below (where none before it fits)"])
    }))

  it.effect("draws no step where it's asked for forms, which a sheet of the same walk draws where it isn't", () =>
    Effect.gen(function*() {
      const walk = JSON.stringify({ title: "A walk", nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }], edges: [{ from: "a", to: "b" }], steps: [{ nodes: ["a"], note: "A starts it." }, { nodes: ["b"], note: "B ends it." }] })
      const ask = yield* client
      const [plain, formed] = [yield* ask("sheet", { text: walk, type: "flowchart" }), yield* ask("sheet", { text: walk, type: "flowchart", forms: true })]
      expect(labels(plain.svg ?? "")).toEqual(["As drawn", "Step 1", "Step 2"])
      expect(labels(formed.svg ?? "").filter((cell) => /step/i.test(cell))).toEqual([])
    }))

  it.effect("draws a cell at each room and at each step, as before, where it isn't asked for forms", () =>
    Effect.gen(function*() {
      const sheet = yield* (yield* client)("sheet", { text: "pie title Pets\n  \"Dogs\" : 1\n  \"Cats\" : 2\n", rooms: [300] })
      expect(labels(sheet.svg ?? "")).toEqual(["300 wide"])
    }))
})
