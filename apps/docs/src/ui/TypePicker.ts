/**
 * Which type of diagram a list shows. A button names the type picked, or every type, and opens a menu of the types,
 * each beside its icon, as the browser's own popover: it closes on Escape and on a click outside. Each choice is a
 * link (to the examples page with that type), so it works before a page's script is in; once it is, the page can
 * pick in place, moving the button's name and icon and the mark on the choice (islands/examples.ts).
 */
import type { Html } from "effect/ui/html"
import { ownTypeName } from "../Example.ts"
import { type Key, keys, names } from "../keys.ts"
import { define } from "./Design.ts"
import { Icon } from "./Icon.ts"
import { TypeIcon } from "./TypeIcon.ts"

export interface Choice {
  /** The type, or none for every type. */
  readonly type?: Key | "custom" | undefined
  readonly name: string
  readonly href: string
}

export interface TypePickerProps {
  /** The menu's id, which the button opens: one of its own on the page. */
  readonly id: string
  /** Every type first, then each type, in the menu's order. */
  readonly choices: ReadonlyArray<Choice>
  /** The type picked: none for every type. */
  readonly current?: Key | "custom" | undefined
  /** Drawn open, in place, as /design shows the menu. On a page the button opens it. */
  readonly open?: boolean
}

/** Every type the library draws, by name, then a type of an example's own; each a link to `path` with `?type=`. */
export const typeChoices = (
  path: string,
  has: (type: Key | "custom") => boolean = () => true
): ReadonlyArray<Choice> => [
  { name: "All types", href: path },
  ...[...keys].sort((a, b) => names[a].localeCompare(names[b])).filter(has).map((type) => ({
    type,
    name: names[type],
    href: `${path}?type=${type}`
  })),
  ...(has("custom") ? [{ type: "custom" as const, name: ownTypeName, href: `${path}?type=custom` }] : [])
]

export const TypePicker = <M>(h: Html.H<M>, { choices, current, id, open = false }: TypePickerProps) => {
  const picked = choices.find((c) => c.type === current) ?? choices[0]
  return h.div.attrs({ class: "type-picker", "data-open": `${open}` }).children(
    h.button.attrs({
      class: "type-picker-button",
      type: "button",
      popovertarget: id,
      style: `anchor-name: --${id}`
    }).children(
      h.span.attrs({ class: "type-picker-for" }).children("Type: "),
      h.span.attrs({ class: "type-picker-icon" }).children(
        picked?.type === undefined ? null : TypeIcon(h, { type: picked.type, size: "sm" })
      ),
      h.span.attrs({ class: "type-picker-name" }).children(picked?.name ?? ""),
      Icon(h, { name: "chevron-down", size: "sm" })
    ),
    h.div.attrs({
      class: "type-picker-menu",
      id,
      style: `position-anchor: --${id}`,
      ...(open ? {} : { popover: "auto" })
    }).children(
      h.ul.attrs({ class: "type-picker-list", "aria-label": "Types" }).children(
        ...choices.map((c) =>
          h.li.key(c.type ?? "all").children(
            h.a.attrs({
              class: "type-picker-choice",
              href: c.href,
              "data-type": c.type ?? "",
              ...(c.type === current ? { "aria-current": "true" } : {})
            }).children(
              c.type === undefined
                ? h.span.attrs({ class: "type-picker-all" })
                : TypeIcon(h, { type: c.type, size: "sm" }),
              h.span.attrs({ class: "type-picker-choice-name" }).children(c.name)
            )
          )
        )
      )
    )
  )
}

const demoChoices = typeChoices("/examples")

export const spec = define<TypePickerProps>()({
  name: "TypePicker",
  group: "Components",
  summary: "Which type of diagram a list shows: a button, and a menu of the types beside their icons.",
  variants: { open: [false, true] },
  data: ["current"],
  stage: "stretch",
  props: {
    id: { type: "string", about: "The menu's id, which the button opens: one of its own on the page." },
    choices: {
      type: "ReadonlyArray<{ type?, name, href }>",
      about: "Every type first, then each type, in the menu's order: `typeChoices(path)` makes them."
    },
    current: { type: "Key | \"custom\"", about: "The type picked: none for every type." },
    open: { default: "false", about: "Drawn open, in place, as /design shows the menu. On a page the button opens it." }
  },
  demo: (h, { open }, id) => TypePicker(h, { id: `${id}-types`, choices: demoChoices, open }),
  examples: [{
    title: "With a type picked",
    about: "The button names the type beside its icon, and the menu marks it.",
    view: (h, id) => TypePicker(h, { id: `${id}-types`, choices: demoChoices, current: "sequence", open: true })
  }]
})
