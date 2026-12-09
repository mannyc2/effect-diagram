import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "effect-inventory.json",
  Schema.Struct({
    version: Schema.String,
    modules: Schema.Array(Schema.Struct({
      module: Schema.String,
      stability: Schema.Literals(["stable", "unstable", "experimental"]),
      exports: Schema.Finite
    }))
  })
)

// An area is a module's folder under effect/ (ui/kit is ui's), and the modules at the top are the core. Each area's
// modules are counted by the @stability their own documentation gives; the count says the stability in words and a
// look rule tints it too. 552 leaves, one a module, would run some 14,000 px down a phone, so the leaves are counts.
const stabilities = ["stable", "unstable", "experimental"] as const
const areaOf = (module: string) =>
  Option.match(String.indexOf(module, "/"), { onNone: () => "core", onSome: (i) => String.slice(module, 0, i) })
const areas = [...new Set(Array.map(value.modules, (m) => areaOf(m.module)))].sort((a, b) =>
  a === "core" ? -1 : b === "core" ? 1 : String.localeCompare(a, b)
)
const id = (area: string) => String.replace(area, /\W/g, "_")
const nodes = Array.flatMap(areas, (area) => {
  const mine = Array.filter(value.modules, (m) => areaOf(m.module) === area)
  return [
    `  - id: ${id(area)}`,
    `    label: "${area === "core" ? "core (effect/*)" : area}"`,
    "    parent: effect",
    ...Array.flatMap(stabilities, (s) => {
      const n = Array.countBy(mine, (m) => m.stability === s)
      return n === 0
        ? []
        : [`  - id: ${id(area)}-${s}`, `    label: "${n} ${s}"`, `    parent: ${id(area)}`, `    class: ${s}`]
    })
  ]
})
const count = (s: string) => Array.countBy(value.modules, (m) => m.stability === s)
const stableAreas = Array.filter(
  areas,
  (a) => Array.some(value.modules, (m) => areaOf(m.module) === a && m.stability === "stable")
)

export default Example.make({
  id: "mindmap-effect-areas",
  title: `Effect ${value.version}'s modules by area and stability`,
  types: ["mindmap"],
  features: ["yaml", "look"],
  level: 3,
  source: {
    from: "data",
    cite:
      `effect ${value.version} as published: each module's @stability, read by the TypeScript checker over the package's src/ (internal/ and index barrels left out)`,
    url: `https://www.npmjs.com/package/effect/v/${value.version}`,
    at: "2026-12-04",
    licence: "MIT"
  },
  story: `${value.modules.length} modules in ${areas.length} areas: ${count("stable")} stable, ${
    count("unstable")
  } unstable and ${count("experimental")} experimental. Only ${
    Array.join(stableAreas, ", ")
  } hold stable modules; every other area is unstable or experimental.`,
  format: "yaml",
  data: [data],
  text: Array.join([
    `title: Effect ${value.version} by area and stability`,
    "look:",
    "  rules:",
    "    - when: { collection: nodes, class: stable }",
    "      set: { color: accentText, weight: 600 }",
    "    - when: { collection: nodes, class: experimental }",
    "      set: { color: text2 }",
    "nodes:",
    "  - id: effect",
    `    label: effect ${value.version}`,
    "    shape: circle",
    ...nodes
  ], "\n")
})
