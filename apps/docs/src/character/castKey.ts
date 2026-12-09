/**
 * The name of a page's cast, from the page's path: the character's chunk fetches `/c/<key>.json` by it, and the page's
 * tours are in `tours/<key>.json`. Its own module, so the build checks a page's tours by the name the chunk will
 * fetch without loading the chunk.
 */
import { pipe } from "effect/Function"
import * as String from "effect/String"

/** The cast file of a page: `/` is `index`, `/t/flowchart` is `t-flowchart`, `/guides/own-type` is `guides-own-type`. */
export const castKey = (path: string): string =>
  path === "/" || path === ""
    ? "index"
    : pipe(
      path,
      String.replace(/^\/+/, ""),
      String.replace(/\.html$/, ""),
      String.replace(/\/+$/, ""),
      String.replace(/\//g, "-")
    )
