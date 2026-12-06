/**
 * A note beside running text: something the reader should not miss, in a sentence or two. `warning` is for what
 * goes wrong if it is missed. It says so in words; the colour only repeats it.
 */
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"

export const tones = ["note", "warning"] as const

export interface NoteProps<M> {
  readonly tone?: (typeof tones)[number]
  readonly children: View.Children<M, never>
}

export const Note = <M>(h: Html.H<M>, { children, tone = "note" }: NoteProps<M>) =>
  h.aside.attrs({ class: "note", "data-tone": tone }).children(children)

export const spec = define<NoteProps<never>>()({
  name: "Note",
  group: "Primitives",
  summary: "A note beside running text, for what the reader should not miss.",
  variants: { tone: tones },
  props: {
    tone: { default: `"note"`, about: "A warning when missing it makes something go wrong." },
    children: { type: "content", about: "A sentence or two." }
  },
  stage: "stretch",
  demo: (h, { tone }) =>
    Note(h, {
      tone,
      children: [
        tone === "note"
          ? "A drawing re-forms at a phone's width instead of shrinking: its words stay the size you set."
          : "A text that names a node twice draws it once: check it first, and the problem names the line."
      ]
    })
})
