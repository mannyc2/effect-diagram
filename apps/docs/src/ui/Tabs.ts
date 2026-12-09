/**
 * One thing seen several ways (a drawing, its text, its numbers) with a segmented control to pick the view.
 * Picking never moves the page: every pane shares one place, so the box keeps one height from the first paint.
 * `tallest` sizes it to the tallest pane; `first` to the first, and a taller pane scrolls inside that height. The
 * control is a group of radio buttons, which the arrow keys move between, and CSS shows the checked one's pane, so
 * it needs no script. It sits in a bar with the caption, above the panes or below them; `plate` sets the whole on a
 * raised plate, as the homepage shows a drawing with its text.
 */
import * as Array from "effect/Array"
import type { Html } from "effect/ui/html"
import { CodeBlock } from "./CodeBlock.ts"
import { define, type Slot } from "./Design.ts"
import { formsDrawing, samples } from "./samples.ts"

/** The most panes CSS shows one of (Tabs.css has a rule for each place). */
export const most = 6

export const sizes = ["tallest", "first"] as const
export const lists = ["above", "below"] as const
export const frames = ["none", "plate"] as const

export interface Tab<M> {
  readonly id: string
  readonly label: string
  readonly pane: Slot<M>
}

export interface TabsProps<M> {
  /** The radio group's name: unique on the page. */
  readonly name: string
  /** What the control picks, for a screen reader. */
  readonly label: string
  readonly tabs: ReadonlyArray<Tab<M>>
  /** What the panes show, in a sentence, in the bar beside the control. */
  readonly caption?: string
  readonly size?: (typeof sizes)[number]
  readonly list?: (typeof lists)[number]
  readonly frame?: (typeof frames)[number]
}

export const Tabs = <M>(
  h: Html.H<M>,
  { caption, frame = "none", label, list = "above", name, size = "tallest", tabs }: TabsProps<M>
) => {
  if (tabs.length > most) throw new Error(`Tabs ${name}: ${tabs.length} panes, more than the ${most} CSS shows`)
  const bar = h.div.attrs({ class: "tabs-bar" }).children(
    caption === undefined ? null : h.p.attrs({ class: "tabs-caption" }).children(caption),
    h.div.attrs({ class: "tabs-list", role: "radiogroup", "aria-label": label }).children(
      ...Array.map(tabs, (t, i) =>
        h.label.key(t.id).attrs({ class: "tabs-tab" }).children(
          h.input.attrs({ class: "tabs-input", type: "radio", name, value: t.id }).checked(i === 0),
          t.label
        ))
    )
  )
  const panes = h.div.attrs({ class: "tabs-panes" }).children(
    ...Array.map(tabs, (t) => h.div.key(t.id).attrs({ class: "tabs-pane", id: `${name}-${t.id}` }).children(t.pane))
  )
  const root = h.div.attrs({ class: "tabs", "data-size": size, "data-list": list, "data-frame": frame })
  return list === "above" ? root.children(bar, panes) : root.children(panes, bar)
}

const steps = (lines: number) => Array.join(Array.makeBy(lines, (i) => `  step${i} --> step${i + 1}`), "\n")

export const spec = define<TabsProps<never>>()({
  name: "Tabs",
  group: "Primitives",
  summary: "One thing seen several ways, with a control to pick the view that never moves the page.",
  variants: { size: sizes, list: lists, frame: frames },
  props: {
    name: { type: "string", about: "The radio group's name, unique on the page; the panes' ids start with it." },
    label: { type: "string", about: "What the control picks, for a screen reader." },
    tabs: { type: "ReadonlyArray<{ id, label, pane }>", about: `Up to ${most} views, the first shown at first.` },
    caption: { type: "string", about: "What the panes show, in a sentence, in the bar beside the control." },
    size: { default: `"tallest"`, about: "The tallest pane sets the height, or the first does and others scroll." },
    list: { default: `"above"`, about: "The bar above the panes, or below them, as under a drawing." },
    frame: { default: `"none"`, about: "Bare, or on a raised plate with the bar along its edge." }
  },
  stage: "stretch",
  demo: (h, { frame, list, size }, id) =>
    h.div.attrs({ class: "tabs-demo" }).children(
      Tabs(h, {
        name: id,
        label: "Text",
        caption: "A flowchart's text, short and long",
        size,
        list,
        frame,
        tabs: [
          { id: "short", label: "Two lines", pane: CodeBlock(h, { code: "flowchart LR\n  a --> b" }) },
          { id: "long", label: "Twelve lines", pane: CodeBlock(h, { code: `flowchart TD\n${steps(11)}` }) }
        ]
      })
    ),
  examples: [{
    title: "A drawing and its text",
    about: "The homepage's figures: the drawing sets the height, and its text scrolls inside it.",
    view: (h, id) =>
      Tabs(h, {
        name: id,
        label: "Show",
        caption: samples.pie.title,
        size: "first",
        list: "below",
        frame: "plate",
        tabs: [
          { id: "drawing", label: "Drawing", pane: formsDrawing(h, samples.pie) },
          { id: "text", label: "Mermaid", pane: CodeBlock(h, { code: samples.pie.text }) }
        ]
      })
  }]
})
