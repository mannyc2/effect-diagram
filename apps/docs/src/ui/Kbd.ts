/** A key on the keyboard, as a shortcut names it: `/` to search. */
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"

export interface KbdProps {
  readonly keys: string
}

export const Kbd = <M>(h: Html.H<M>, { keys }: KbdProps) => h.kbd.attrs({ class: "kbd" }).children(keys)

export const spec = define<KbdProps>()({
  name: "Kbd",
  group: "Primitives",
  summary: "A key on the keyboard, as a shortcut names it.",
  variants: {},
  props: { keys: { type: "string", about: "The key, or keys, as they are pressed." } },
  stage: "compact",
  demo: (h) => Kbd(h, { keys: "/" }),
  examples: [{ title: "A chord", view: (h) => Kbd(h, { keys: "⌘ K" }) }]
})
