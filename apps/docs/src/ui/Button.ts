/**
 * An action, or a link drawn as one: a pill with its label, and an icon if it helps. `primary` is the one thing a
 * part of a page asks for, in ink; `quiet` sits beside it on a card; `ghost` is for the least of them, as in a bar.
 * With an `href` it is a link (`<a>`), else a button. An arrow or the outward sign goes after the label, any other
 * icon before it.
 */
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import { Icon, type Name } from "./Icon.ts"

export const variants = ["primary", "quiet", "ghost"] as const
export const sizes = ["md", "sm"] as const

export interface ButtonProps {
  readonly label: string
  readonly href?: string
  readonly icon?: Name
  readonly variant?: (typeof variants)[number]
  readonly size?: (typeof sizes)[number]
}

const after: ReadonlySet<Name> = new Set(["arrow-right", "external"])

export const Button = <M>(h: Html.H<M>, { href, icon, label, size = "md", variant = "quiet" }: ButtonProps) => {
  const glyph = icon === undefined ? null : Icon(h, { name: icon, size: size === "sm" ? "sm" : "md" })
  const children = icon !== undefined && after.has(icon) ? [label, glyph] : [glyph, label]
  const attrs = { class: "button", "data-variant": variant, "data-size": size }
  return href === undefined
    ? h.button.attrs({ ...attrs, type: "button" }).children(...children)
    : h.a.attrs({ ...attrs, href }).children(...children)
}

/** Buttons side by side, wrapping when the room runs out. */
export const Buttons = <M>(h: Html.H<M>) => h.div.attrs({ class: "button-row" })

export const spec = define<ButtonProps>()({
  name: "Button",
  group: "Primitives",
  summary: "An action, or a link drawn as one.",
  variants: { variant: variants, size: sizes },
  data: ["icon"],
  props: {
    label: { type: "string", about: "What it does, in words: the label is its name." },
    href: { type: "string", about: "Where it goes: a link, drawn as a button. Without one it is a `<button>`." },
    icon: { type: "Icon name", about: "An icon beside the label: an arrow or `external` after it, any other before." },
    variant: { default: `"quiet"`, about: "Primary for the one thing a part of the page asks for." },
    size: { default: `"md"`, about: "Small in bars and beside a figure's caption." }
  },
  demo: (h, choice) => Button(h, { label: "Open in the playground", href: "/play", ...choice }),
  examples: [
    {
      title: "With an icon",
      about: "An arrow goes after the label; any other icon before it.",
      view: (h) =>
        Buttons(h).children(
          Button(h, { label: "Browse examples", href: "/examples", icon: "arrow-right", variant: "primary" }),
          Button(h, { label: "Download", href: "/e/pie-corpus-by-type.mmd", icon: "download" }),
          Button(h, { label: "Read the guide", href: "/guides/getting-started", icon: "book", variant: "ghost" })
        )
    }
  ]
})
