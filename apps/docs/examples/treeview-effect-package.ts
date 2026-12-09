import * as Array from "effect/Array"
import * as Number from "effect/Number"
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

// The package's src as an explorer lists it: folders first, each noting how many modules it holds directly, then the
// modules at the top, each noting its exports. internal/ and the index barrels are not modules here.
type Dir = { readonly name: string; readonly dirs: Map<string, Dir>; files: number }
const top: Dir = { name: "src", dirs: new Map(), files: 0 }
for (const m of value.modules) {
  const parts = String.split(m.module, "/")
  let at = top
  for (const p of parts.slice(0, -1)) {
    const next = at.dirs.get(p) ?? { name: p, dirs: new Map(), files: 0 }
    at.dirs.set(p, next)
    at = next
  }
  at.files += 1
}
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`
const lines = (d: Dir, depth: number): ReadonlyArray<string> =>
  Array.flatMap([...d.dirs.values()].sort((a, b) => String.localeCompare(a.name, b.name)), (sub) => [
    `${String.repeat("  ", depth)}${sub.name}/${sub.files > 0 ? ` ## ${plural(sub.files, "module")}` : ""}`,
    ...lines(sub, depth + 1)
  ])
const files = Array.filter(value.modules, (m) => !String.includes(m.module, "/")).sort((a, b) =>
  String.localeCompare(a.module, b.module)
)
const count = (d: Dir): number => 1 + Number.sumAll(Array.map([...d.dirs.values()], count))

export default Example.make({
  id: "treeview-effect-package",
  title: `The effect ${value.version} package's src, folder by folder`,
  types: ["treeview"],
  features: ["mermaid", "stress"],
  level: 3,
  source: {
    from: "data",
    cite:
      `effect ${value.version} as published: its src/ folders and the modules in them (internal/ and index barrels left out), each module's exports by the TypeScript checker`,
    url: `https://www.npmjs.com/package/effect/v/${value.version}`,
    at: "2026-12-04",
    licence: "MIT"
  },
  story: `${count(top) - 1} folders and the ${files.length} modules at the top, ${
    files.length + count(top)
  } rows: a long tree that stays one column wide on any screen.`,
  format: "mermaid",
  data: [data],
  text: Array.join([
    "treeView-beta",
    "  src/",
    ...lines(top, 2),
    ...Array.map(files, (m) => `    ${m.module}.ts ## ${plural(m.exports, "export")}`)
  ], "\n")
})
