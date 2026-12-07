/**
 * What the pages built from the design system (src/ui) share: each is a component rendered once on the server, with
 * its title, its description and its language in the head, and a footer that says what the pages were built from.
 */
import * as Schema from "effect/Schema"
import { Head } from "effect/ui"
import { Html, HtmlHead } from "effect/ui/html"
import type { Content, H } from "./ui/Design.ts"

/** What the footer says the pages were built from. */
export interface Built {
  readonly commit: string
  readonly day: string
  readonly effect: string
}

export const builtSentence = (b: Built): string =>
  `Built from commit ${b.commit} on ${b.day}, with Effect ${b.effect}. Every drawing on these pages is the library's.`

/** A page that renders once on the server: no Model, no messages. `indexed: false` asks search engines to pass. */
export const page = (
  name: string,
  title: string,
  description: string,
  view: (h: H) => Content,
  { indexed = true }: { readonly indexed?: boolean } = {}
) =>
  Html.component({ name, model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    head: () => [
      Head.title(title),
      HtmlHead.lang("en"),
      HtmlHead.meta({ name: "description", content: description }),
      ...(indexed ? [] : [HtmlHead.meta({ name: "robots", content: "noindex" })])
    ],
    view
  })
