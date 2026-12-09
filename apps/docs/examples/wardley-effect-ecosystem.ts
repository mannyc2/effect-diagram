import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const registry = dataJson(
  "effect-registry-latest.json",
  Schema.Struct({
    fetched: Schema.String,
    packages: Schema.Array(Schema.Struct({ name: Schema.String, latest: Schema.String, published: Schema.String }))
  })
)
const inventory = dataJson(
  "effect-inventory.json",
  Schema.Struct({
    version: Schema.String,
    modules: Schema.Array(Schema.Struct({ module: Schema.String, stability: Schema.String }))
  })
)
const peers = dataJson("peers.json", Schema.Struct({ at: Schema.String, version: Schema.String }))

// wardley-diagram-on-page's rule, applied to Effect's parts. Visibility: 0.95 for the developer, less 0.15 for each
// step of the longest chain of needs down to the part. Evolution: the developer 0.5; a 0.x release, or a module whose
// @stability is not stable, 0.3; a release 1.0 or later 0.6.
const latest = (name: string) => {
  const p = Option.getOrThrowWith(
    Array.findFirst(registry.value.packages, (x) => x.name === name),
    () => new Error(`the registry data has no ${name}`)
  )
  return p.latest
}
const ui = Array.filter(inventory.value.modules, (m) => String.startsWith(m.module, "ui/"))
const unstable = Array.filter(ui, (m) => m.stability !== "stable").length
const evolution = (version: string, stable = true) => (!stable || String.startsWith(version, "0.") ? 0.3 : 0.6)
const needs: ReadonlyArray<readonly [string, string]> = [
  ["Developer", "effect-diagram"],
  ["effect-diagram", "Effect UI"],
  ["effect-diagram", "platform-bun"],
  ["effect-diagram", "effect"],
  ["Effect UI", "effect"],
  ["platform-bun", "effect"]
]
const steps = (part: string): number =>
  part === "Developer"
    ? 0
    : Number.ReducerMax.combineAll(Array.map(Array.filter(needs, ([, to]) => to === part), ([from]) => steps(from) + 1))
const visibility = (part: string) => Number.round(0.95 - 0.15 * steps(part), 2)
const placed = [
  ["effect-diagram", evolution(peers.value.version)],
  ["Effect UI", evolution(inventory.value.version, unstable === 0)],
  ["platform-bun", evolution(latest("@effect/platform-bun"))],
  ["effect", evolution(latest("effect"))]
] as const

export default Example.make({
  id: "wardley-effect-ecosystem",
  title: "The Effect parts this library stands on, mapped by rule",
  types: ["wardley"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "data",
    cite: `the npm registry (effect ${latest("effect")}, @effect/platform-bun ${
      latest("@effect/platform-bun")
    }); effect ${inventory.value.version}'s @stability tags; packages/effect-diagram/package.json (${peers.value.version})`,
    url: "https://registry.npmjs.org/effect",
    at: registry.value.fetched
  },
  story:
    `wardley-diagram-on-page's rule, applied to the Effect parts under this library: visibility falls 0.15 a step down the longest chain of needs, and evolution goes by release. effect and @effect/platform-bun are ${
      latest("effect")
    } releases; Effect UI ships inside effect, but all ${unstable} of its ${ui.length} modules are tagged unstable, so it sits with this library's own ${peers.value.version} among the things still being made.`,
  format: "mermaid",
  // At 390 px effect-diagram's label, between its links and the visibility axis, finds no clear spot: the overlap
  // the library reports.
  problems: ["overlap"],
  data: [registry.data, inventory.data, peers.data],
  text: Array.join([
    "wardley-beta",
    "  title What effect-diagram stands on",
    "  anchor Developer [0.95, 0.5]",
    ...Array.map(placed, ([part, e]) => `  component ${part} [${visibility(part)}, ${e}]`),
    ...Array.map(needs, ([from, to]) => `  ${from} -> ${to}`)
  ], "\n")
})
