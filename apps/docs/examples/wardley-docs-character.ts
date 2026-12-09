import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const facts = dataJson(
  "docs-character.json",
  Schema.Struct({
    at: Schema.String,
    docs: Schema.Struct({ private: Schema.Boolean, version: Schema.NullOr(Schema.String) }),
    library: Schema.Struct({ version: Schema.String }),
    character: Schema.Struct({ modules: Schema.Finite, imports: Schema.Array(Schema.String) }),
    tours: Schema.Struct({ files: Schema.Finite, steps: Schema.Record(Schema.String, Schema.Finite) })
  })
)
const inventory = dataJson(
  "effect-inventory.json",
  Schema.Struct({
    version: Schema.String,
    modules: Schema.Array(Schema.Struct({ module: Schema.String, stability: Schema.String }))
  })
)
const { docs, library, character, tours } = facts.value

// wardley-diagram-on-page's rule, with one more stage for what has no release of its own. Visibility: 0.95 for the
// reader, less 0.15 for each step of the longest chain of needs down to the part. Evolution: the reader 0.5; no
// release (the docs app is private and unversioned: its pages, the character, the tours) 0.1; a 0.x release, or
// modules Effect tags unstable, 0.3; a 1.0 or later release 0.6; a W3C standard 0.85.
const ui = Array.filter(inventory.value.modules, (m) => String.startsWith(m.module, "ui/"))
const imports = (prefix: string) => Array.some(character.imports, (i) => String.startsWith(i, prefix))
const needs: ReadonlyArray<readonly [string, string]> = [
  ["Reader", "Docs page"],
  ["Docs page", "Character"],
  ["Character", "Score"],
  ["Character", "Effect UI"],
  ["Character", "effect-diagram"],
  ["Score", "effect-diagram"],
  ["Effect UI", "Browser"],
  ["effect-diagram", "Browser"]
]
// The needs the data shows: the character imports the library and Effect UI, and the tours draw and edit diagrams,
// which the library reads and checks.
const shown = imports("effect-diagram/") && imports("effect/ui") && (tours.steps["draw"] ?? 0) > 0 &&
  (tours.steps["edit"] ?? 0) > 0
if (!shown) throw new Error("the character's facts no longer show the needs this map draws")
const unreleased = docs.private && docs.version === null ? 0.1 : 0.3
const evolution: Record.ReadonlyRecord<string, number> = {
  "Docs page": unreleased,
  Character: unreleased,
  Score: unreleased,
  "effect-diagram": String.startsWith(library.version, "0.") ? 0.3 : 0.6,
  "Effect UI": Array.every(ui, (m) => m.stability === "stable") ? 0.6 : 0.3,
  Browser: 0.85
}
const steps = (part: string): number =>
  part === "Reader"
    ? 0
    : Number.ReducerMax.combineAll(Array.map(Array.filter(needs, ([, to]) => to === part), ([from]) => steps(from) + 1))
const visibility = (part: string) => Number.round(0.95 - 0.15 * steps(part), 2)
const kinds = Record.keys(tours.steps).length

export default Example.make({
  id: "wardley-docs-character",
  title: "The docs character's value chain, mapped by rule",
  types: ["wardley"],
  features: ["mermaid", "character"],
  level: 2,
  source: {
    from: "own",
    cite:
      `apps/docs/package.json (private, no version; effect ${inventory.value.version}); packages/effect-diagram/package.json (${library.version}); the imports of apps/docs/src/character; apps/docs/tours; effect ${inventory.value.version}'s @stability tags`,
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/charts.ts",
    at: facts.value.at
  },
  story:
    `The character on this page, mapped by wardley-diagram-on-page's rule with a stage for what has no release: the docs app is private, so its pages, the character (${character.modules} modules) and the score it plays (${tours.files} tour files, steps of ${kinds} kinds) sit at the far left. The character imports the library and Effect UI; the score's draw and edit steps carry diagrams the library reads and checks, so the library sits a step further down. Everything stands on the browser's standards. Ask it to show you where it is.`,
  format: "mermaid",
  // At 390 px the labels of Score, by the visibility axis, and of effect-diagram, among its links, find no clear
  // spot: the overlap the library reports.
  problems: ["overlap"],
  data: [facts.data, inventory.data],
  text: Array.join([
    "wardley-beta",
    "  title The docs character's value chain",
    "  anchor Reader [0.95, 0.5]",
    ...Array.map(Record.toEntries(evolution), ([part, e]) => `  component ${part} [${visibility(part)}, ${e}]`),
    ...Array.map(needs, ([from, to]) => `  ${from} -> ${to}`)
  ], "\n")
})
