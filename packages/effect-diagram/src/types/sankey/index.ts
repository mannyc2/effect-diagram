/**
 * Sankey, part 3 of 4: the diagram type, the model Schema with the Schema-free `drawable` attached, and how a CSV
 * table reads (`Data.csv`): a row per flow, its source, its target and its value (the header is any), the nodes
 * named in the order the rows first use them. A value that is not a number stays text, so the Schema reports it.
 *
 * ```ts
 * import { Sankey } from "effect-diagram/types/sankey"
 * const model = { nodes: [{ name: "Coal" }, { name: "Power" }], links: [{ source: "Coal", target: "Power", value: 5 }] }
 * const { scene } = yield* Diagram.draw(Sankey)(model) // with Text.metricsBuiltin, or your own TextMetrics
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Link, Model, Node } from "./model.ts"
export type { Sankey as Model_ } from "./model.ts"

const table = (_: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>): unknown => {
  const names = new Set<string>()
  const node = (cell: string | undefined) => {
    const name = (cell ?? "").trim()
    names.add(name)
    return name
  }
  const links = rows.map((r) => {
    const [source, target, cell = ""] = [node(r[0]), node(r[1]), (r[2] ?? "").trim()]
    const value = Number(cell.replace(/,/g, ""))
    return { source, target, value: cell !== "" && Number.isFinite(value) ? value : cell }
  })
  return { nodes: [...names].map((name) => ({ name })), links }
}

export const Sankey = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    table,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "sankey/empty", severity: "warning", summary: "The diagram has no links." },
      { code: "sankey/zero", severity: "warning", summary: "Every flow is 0, so no band has a thickness." },
      { code: "sankey/self", severity: "warning", summary: "A node that flows into itself: it has no column." },
      { code: "sankey/cycle", severity: "warning", summary: "Flows that loop: the bands into the loop are drawn thin." },
      { code: "sankey/color", severity: "warning", summary: "A node colour that is not a CSS colour (the look's is drawn), or a link colour that is neither source, target, gradient nor a colour (bands take their source's)." }
    ],
    guide: {
      use: "Where a quantity goes: energy from sources to uses, money from budgets to spending, users through steps.",
      avoid: "Flows that loop back (a flowchart), or many small flows from few nodes (a table or an xychart).",
      example: {
        title: "Energy",
        nodes: [{ name: "Coal" }, { name: "Gas" }, { name: "Power" }, { name: "Homes" }, { name: "Losses" }],
        links: [
          { source: "Coal", target: "Power", value: 40 },
          { source: "Gas", target: "Power", value: 25 },
          { source: "Power", target: "Homes", value: 45 },
          { source: "Power", target: "Losses", value: 20 }
        ]
      }
    }
  }))()
