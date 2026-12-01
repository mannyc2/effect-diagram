// A page that draws Mermaid text of any kind through `Format.render`, with effect-diagram/mermaid's `lazy`: each
// kind's grammar, which holds its type, loads the first time a text is of it, so the page loads no kind at first.
// budgets.json measures what it loads at first, as it measured the loader of effect-diagram/load before step 14, and
// test/load.test.ts splits it as a bundler does and finds each kind in chunks of its own.
import { Effect } from "effect"
import * as Core from "../../src/index.ts"
import { lazy } from "../../src/mermaid/index.ts"

const page = Core.Format.Formats.layer([lazy])

/** Mermaid text drawn as an SVG once the kind its first line names is loaded, or what keeps it from being drawn. */
export const draw = (text: string) => Effect.runPromise(Effect.result(Core.Format.render({ text, format: "mermaid" }).pipe(Effect.provide(page))))
