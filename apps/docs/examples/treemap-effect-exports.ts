import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "effect-inventory.json",
  Schema.Struct({
    version: Schema.String,
    modules: Schema.Array(Schema.Struct({ module: Schema.String, exports: Schema.Finite }))
  })
)

// An area is a module's folder under effect/ (ui/kit is ui's), the modules at the top the core. The four largest
// areas open into their largest modules and the rest; the others stand as one cell each. A cell is a count of exports.
const areaOf = (module: string) => String.includes(module, "/") ? String.split(module, "/")[0] : "core"
const sum = (ms: ReadonlyArray<{ readonly exports: number }>) => Number.sumAll(Array.map(ms, (m) => m.exports))
const areas = Array.map([...new Set(Array.map(value.modules, (m) => areaOf(m.module)))], (area) => {
  const modules = Array.filter(value.modules, (m) => areaOf(m.module) === area).sort((a, b) => b.exports - a.exports)
  return { area, modules, exports: sum(modules) }
}).sort((a, b) => b.exports - a.exports)
const opened = areas.slice(0, 4)
const shown = (area: string) => area === "core" ? 8 : 3
const name = (module: string) => Array.lastNonEmpty(String.split(module, "/"))
const total = sum(value.modules)
const core = Option.getOrThrowWith(Array.findFirst(areas, (a) => a.area === "core"), () => new Error("no core modules"))

export default Example.make({
  id: "treemap-effect-exports",
  title: `Effect ${value.version}'s exports, by area and module`,
  types: ["treemap"],
  features: ["mermaid"],
  level: 2,
  source: {
    from: "data",
    cite:
      `effect ${value.version} as published: the symbols each module exports, read by the TypeScript checker over the package's src/ (internal/ and index barrels left out)`,
    url: `https://www.npmjs.com/package/effect/v/${value.version}`,
    at: "2026-12-04",
    licence: "MIT"
  },
  story: `${total.toLocaleString("en-US")} exports in ${value.modules.length} modules: the core holds ${
    Math.round(100 * core.exports / total)
  }% of them, Schema alone ${core.modules[0]?.exports}, and the UI, AI and HTTP areas follow.`,
  // A cell too small for its name cuts it short, said as `overflow`; smaller ones drop it, said as `omitted`.
  problems: ["omitted", "overflow"],
  format: "mermaid",
  data: [data],
  text: Array.join([
    "---",
    "config:",
    "  treemap:",
    "    nodeWidth: 110",
    "    nodeHeight: 60",
    "---",
    "treemap-beta",
    ...Array.flatMap(opened, (a) => [
      `  "${a.area === "core" ? "core (effect/*)" : a.area}"`,
      ...Array.map(a.modules.slice(0, shown(a.area)), (m) => `    "${name(m.module)}": ${m.exports}`),
      `    "${a.modules.length - shown(a.area)} more modules": ${sum(a.modules.slice(shown(a.area)))}`
    ]),
    ...Array.map(areas.slice(4), (a) => `  "${a.area}": ${a.exports}`)
  ], "\n")
})
