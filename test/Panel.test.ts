/**
 * A panel of a type's look, built from the look's Schema (REWRITE.md at f57f40e5a, character idea 5): the engine's
 * Design tab is one table of rows, a key, a group, a label and a line of help each, and `Panel.rows(module)` reads the
 * same from `Figure.lookOf(module)`, for any type. What a reader sets is a look, as data, which the figure draws.
 */
import { describe, expect, it } from "@effect/vitest"
import { Predicate, Result, Schema } from "effect"
import { Figure, Look, Panel } from "effect-diagram"
import * as Types from "effect-diagram/types"
import { Pie } from "effect-diagram/types"

const strict = { errors: "all", onExcessProperty: "error" } as const

/** Every type's module, each named here so one without its `Layout` fails to compile. */
const MODULES: ReadonlyArray<Parameters<typeof Figure.lookOf>[0] & Readonly<{ type: Readonly<{ name: string }> }>> = [
  Types.Agentflow, Types.Architecture, Types.Block, Types.C4, Types.Class, Types.Cynefin, Types.Er, Types.EventModeling,
  Types.Flowchart, Types.Gantt, Types.GitGraph, Types.Info, Types.Ishikawa, Types.Journey, Types.Kanban, Types.Mindmap,
  Types.Packet, Types.Pie, Types.Quadrant, Types.Radar, Types.Railroad, Types.Requirement, Types.Sankey, Types.Sequence,
  Types.State, Types.Swimlane, Types.Timeline, Types.TreeView, Types.Treemap, Types.Usecase, Types.Venn, Types.Wardley,
  Types.XyChart
]

const PETS = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 2], ["Fish", 1]] })

const ROWS = Panel.rows(Pie)

/** The pie's row at a key. */
const row = (...key: ReadonlyArray<string>): Panel.Row => {
  const found = ROWS.find((each) => each.key.join(".") === key.join("."))
  if (found === undefined) throw new Error(`the pie's panel has no ${key.join(".")}`)
  return found
}

/** A value a row's control can set: a number between its ends, true, its first word, or words. */
const valueFor = (control: Panel.Control): unknown => {
  switch (control._tag) {
    case "Number":
      return control.min === undefined || control.max === undefined ? (control.min ?? control.max ?? 1) : (control.min + control.max) / 2
    case "Toggle":
      return true
    case "Choice":
      return control.choices[0]
    case "Text":
      return "Words"
  }
}

describe("a panel of a type's look", () => {
  it("reads the pie's rows from its look's Schema: each layout option with its range and help, and each guide's settings in a group of its own", () => {
    expect(row("layout", "ring")).toEqual({
      key: ["layout", "ring"],
      group: "Layout",
      label: "Ring",
      help: "The hole in the middle, as a share of the radius from 0 up to 0.9, in place of the model's",
      control: { _tag: "Number", min: 0, max: 0.9 }
    })
    expect(row("layout", "labelAt").label).toBe("Label at")
    expect(row("guides", "legend", "at")).toMatchObject({ group: "Legend", control: { _tag: "Choice", choices: ["right", "left", "above", "below", "center"] } })
    expect([row("guides", "title", "shown").control, row("guides", "title", "words").control]).toEqual([{ _tag: "Toggle" }, { _tag: "Text" }])
    expect([...new Set(ROWS.map((each) => each.group))]).toEqual(["Layout", "Title", "Legend", "Label"])
  })

  it("sets a row as data, the look the figure draws, marks it moved off the type's default, takes it back, and keeps the look where the value is no look's", () => {
    const ringed = Panel.set(Look.empty, row("layout", "ring"), 0.6)
    expect(ringed).toEqual({ layout: { ring: 0.6 } })
    expect([Panel.valueOf(ringed, row("layout", "ring")), Panel.isMoved(ringed, row("layout", "ring")), Panel.isMoved(ringed, row("layout", "labelAt"))]).toEqual([0.6, true, false])
    expect(Figure.draw(Figure.make(Pie, ringed), PETS)).toEqual(Figure.draw(Figure.make(Pie, { layout: { ring: 0.6 } }), PETS))
    expect(Panel.set(ringed, row("layout", "ring"), undefined)).toEqual({})
    expect(Panel.set(ringed, row("guides", "title", "shown"), "yes")).toBe(ringed)
  })

  it("reads a guide written `false` as not shown, and sets its other settings with it still off", () => {
    const off = Schema.decodeUnknownSync(Look.Look)({ guides: { legend: false } })
    expect(Panel.valueOf(off, row("guides", "legend", "shown"))).toBe(false)
    expect(Panel.set(off, row("guides", "legend", "at"), "below")).toEqual({ guides: { legend: { shown: false, at: "below" } } })
  })

  it("gives every type a panel, a row with a line of help for each of its layout options, each of whose rows set is a look its type takes", () => {
    for (const module of MODULES) {
      const rows = Panel.rows(module)
      const options = "fields" in module.Layout && Predicate.isObject(module.Layout.fields) ? Object.keys(module.Layout.fields) : []
      expect(rows.filter((each) => each.key[0] === "layout").map((each) => each.key[1]), module.type.name).toEqual(options)
      expect(rows.filter((each) => each.help === "").map((each) => each.key.join(".")), module.type.name).toEqual([])
      for (const each of rows) {
        const decoded = Schema.decodeUnknownResult(Figure.lookOf(module))(Panel.set(Look.empty, each, valueFor(each.control)), strict)
        expect(Result.isSuccess(decoded), `${module.type.name} ${each.key.join(".")}`).toBe(true)
      }
    }
  })
})
