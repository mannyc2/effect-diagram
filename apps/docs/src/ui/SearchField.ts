/**
 * The examples' search: a field that sends its words to the examples page, which filters as they change once its
 * script is in. Without the script it is a form, so pressing Enter still searches. `/` focuses it.
 */
import type { Html } from "effect/ui/html"
import { define } from "./Design.ts"
import { Icon } from "./Icon.ts"
import { Kbd } from "./Kbd.ts"

export interface SearchFieldProps {
  /** Where the words go: the examples page. */
  readonly action: string
  readonly placeholder: string
  readonly value?: string
}

export const SearchField = <M>(h: Html.H<M>, { action, placeholder, value = "" }: SearchFieldProps) =>
  h.form.attrs({ class: "search-field", action, method: "get", role: "search" }).children(
    Icon(h, { name: "search", size: "sm" }),
    h.input.attrs({
      class: "search-field-input",
      type: "search",
      name: "q",
      placeholder,
      "aria-label": placeholder,
      autocomplete: "off"
    }).value(value),
    Kbd(h, { keys: "/" })
  )

export const spec = define<SearchFieldProps>()({
  name: "SearchField",
  group: "Components",
  summary: "The examples' search, which works as a form before its script is in.",
  variants: {},
  props: {
    action: { type: "string", about: "Where the words go: the examples page." },
    placeholder: { type: "string", about: "What it searches, in words: also its name for a screen reader." },
    value: { type: "string", default: `""`, about: "The words already asked for." }
  },
  demo: (h) => SearchField(h, { action: "/", placeholder: "Search examples" }),
  examples: [{
    title: "With words in it",
    view: (h) => SearchField(h, { action: "/", placeholder: "Search examples", value: "sequence" })
  }]
})
