import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "inside-root.json",
  Schema.Struct({
    at: Schema.String,
    command: Schema.String,
    gzipped: Schema.Finite,
    minified: Schema.Finite,
    modules: Schema.Array(Schema.Struct({ file: Schema.String, bytes: Schema.Finite }))
  })
)

// The rewrite has no ./types entry (each type is its own), so this weighs the root entry, `effect-diagram`, as
// bench/lib/bytes.ts builds it. A section is a folder of the package's src (the top-level modules are one); a leaf is a
// module's bytes in the minified output, as Bun's metafile counts them. Bytes are minified; the title gives the
// gzipped whole.
const folderOf = (file: string) => file.includes("/") ? file.slice(0, file.indexOf("/")) : "modules"
const folders = [...new Set(value.modules.map((m) => folderOf(m.file)))]
const kb = (n: number) => `${(n / 1000).toFixed(1)} kB`
const total = value.modules.reduce((n, m) => n + m.bytes, 0)
const share = (folder: string) =>
  Math.round(100 * value.modules.filter((m) => folderOf(m.file) === folder).reduce((n, m) => n + m.bytes, 0) / total)

export default Example.make({
  id: "treemap-types-bundle",
  title: `What's inside the root entry (${value.gzipped.toLocaleString("en-US")} B gzipped)`,
  types: ["treemap"],
  features: ["mermaid", "perf"],
  level: 3,
  source: {
    from: "own",
    cite: "Bun's metafile of the root entry, built as bench/lib/bytes.ts builds it",
    command: value.command,
    at: value.at
  },
  story: `${value.modules.length} modules, ${kb(value.minified)} minified: the internal kit is ${
    share("internal")
  }%, the public modules ${share("modules")}%, the layout engines ${share("engines")}% and Geist's metrics ${
    share("fonts")
  }%.`,
  // A cell too small for its name cuts it short, said as `overflow`; smaller ones drop it, said as `omitted`.
  problems: ["omitted", "overflow"],
  format: "mermaid",
  data: [data],
  text: [
    "---",
    "config:",
    "  treemap:",
    "    nodeWidth: 110",
    "    nodeHeight: 60",
    "---",
    "treemap-beta",
    ...folders.flatMap((folder) => [
      `  "${folder === "modules" ? "src (the public modules)" : `src/${folder}`}"`,
      ...value.modules.filter((m) => folderOf(m.file) === folder).map((m) =>
        `    "${m.file.slice(m.file.lastIndexOf("/") + 1)}": ${m.bytes}`
      )
    ])
  ].join("\n")
})
