/**
 * Rows of facts with a head: a type's problem codes, a component's props. The table scrolls sideways inside its own
 * box when its columns outgrow the page; the page never does.
 */
import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { define, type Slot } from "./Design.ts"

export interface TableProps<M> {
  readonly head: ReadonlyArray<string>
  /** Each row's cells, in the head's order. */
  readonly rows: ReadonlyArray<{ readonly key: string; readonly cells: ReadonlyArray<Slot<M>> }>
  /** What the table holds, for a screen reader's table list. */
  readonly caption: string
}

export const Table = <M>(h: Html.H<M>, { caption, head, rows }: TableProps<M>) =>
  h.div.attrs({ class: "table", role: "region", "aria-label": caption, tabindex: "0" }).children(
    h.table.attrs({ class: "table-grid" }).children(
      h.caption.attrs({ class: "table-caption" }).children(caption),
      h.thead(h.tr(...Array.map(head, (name) => h.th.key(name).attrs({ scope: "col" }).children(name)))),
      h.tbody(
        ...Array.map(
          rows,
          (r) => h.tr.key(r.key).children(...Array.map(r.cells, (cell, i) => h.td.key(`${i}`).children(cell)))
        )
      )
    )
  )

export const spec = define<TableProps<never>>()({
  name: "Table",
  group: "Primitives",
  summary: "Rows of facts under a head, scrolling sideways inside their own box.",
  variants: {},
  props: {
    head: { type: "ReadonlyArray<string>", about: "The columns' names." },
    rows: { type: "ReadonlyArray<{ key, cells }>", about: "Each row's cells, in the head's order." },
    caption: { type: "string", about: "What the table holds, for a screen reader; not shown." }
  },
  stage: "stretch",
  demo: (h) =>
    Table(h, {
      caption: "The problem codes a drawing raises to fit its width",
      head: ["Code", "Severity", "What it means"],
      rows: Array.map(Array.filter(Problem.codes, (c) => fitting.has(c.code)), (c) => ({
        key: c.code,
        cells: [h.code(c.code), c.severity, c.summary]
      }))
    })
})

/** The library's own codes, read from its table, so the demo never states a code the library does not raise. */
const fitting: ReadonlySet<string> = new Set(["form-changed", "wrapped", "too-narrow", "text-floor", "scrolls"])
