import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Example from "../src/Example.ts"
import { code } from "../src/files.ts"
import { names } from "../src/types.ts"
import { ignoringRules, texts } from "./code/look-one-theme-all-types.ts"
import { uswds } from "./code/look-uswds-tokens.ts"
import tokens from "./look-uswds-tokens.ts"

// The flowchart first, the type people write most; then the other 32 in their order.
const first = Option.getOrThrowWith(
  Array.findFirst(texts, (t) => t.key === "flowchart"),
  () => new Error("no flowchart")
)
const rest = Array.filter(texts, (t) => t !== first)

export default Example.make({
  id: "look-one-theme-all-types",
  title: "One look over all 33 types",
  types: [first.key, ...Array.map(rest, (t) => t.key)],
  features: ["theme"],
  level: 3,
  source: {
    from: "own",
    cite:
      "each type's guide example (Diagram's guide.example, what effect-diagram guide --type answers), drawn in look-uswds-tokens' look: the U.S. Web Design System's colour tokens",
    ...(tokens.source.url === undefined ? {} : { url: tokens.source.url }),
    ...(tokens.source.at === undefined ? {} : { at: tokens.source.at })
  },
  story:
    `The USWDS look from look-uswds-tokens over every type's own example, all ${texts.length} on one sheet, light and dark. A look's palette names colours by the job they do, and every type paints with those names, so one table of tokens themes them all. Its rules are not type-free yet: a rule that picks every part changes nothing in ${ignoringRules.length} types (${
      Array.join(Array.map(ignoringRules, (k) => names[k]), ", ")
    }).`,
  format: "json",
  text: first.text,
  look: uswds,
  also: Array.map(rest, (t) => ({ caption: names[t.key], text: t.text, width: 390 })),
  code: code("look-one-theme-all-types.ts")
})
