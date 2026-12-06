/**
 * The controls over a list that narrow it, a search and a picker, in a row that wraps on a phone. Its status says
 * in words what they leave, "12 examples", for a screen reader, which reads it out when it changes; it is not shown,
 * since the list itself shows it.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import { SearchField } from "./SearchField.ts"
import { typeChoices, TypePicker } from "./TypePicker.ts"

export interface FiltersProps<M> {
  /** What the controls leave, in words. */
  readonly status: string
  /** The controls, in reading order. */
  readonly children: View.Children<M, never>
}

export const Filters = <M>(h: Html.H<M>, { children, status }: FiltersProps<M>) =>
  h.div.attrs({ class: "filters" }).children(
    ...children,
    h.p.attrs({ class: "filters-status", role: "status" }).children(status)
  )

export const spec = define<FiltersProps<never>>()({
  name: "Filters",
  group: "Layout",
  summary: "The controls over a list that narrow it, in a row that wraps on a phone.",
  variants: {},
  props: {
    status: { type: "string", about: "What the controls leave, in words, read out when it changes: not shown." },
    children: { type: "content", about: "The controls: a search field, a type picker." }
  },
  stage: "stretch",
  demo: (h, _, id) =>
    Filters(h, {
      status: "196 examples",
      children: [
        SearchField(h, { action: "/examples", placeholder: "Search the examples" }),
        TypePicker(h, { id: `${id}-types`, choices: typeChoices("/examples") })
      ]
    })
})
