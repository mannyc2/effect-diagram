import * as Array from "effect/Array"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const Row = Schema.Struct({ dir: Schema.String, description: Schema.String })
const Table = Schema.Struct({ required: Schema.Array(Row), options: Schema.Array(Row) })
const encodeString = Schema.encodeResult(Schema.fromJsonString(Schema.String))
const quote = (s: string) => Result.getOrThrow(encodeString(s))
const { data, value } = dataJson("fhs-3.0.json", Schema.Struct({ root: Table, usr: Table, var: Table }))

// The specification's tables for /, /usr and /var, in the order `ls` lists them; a specific option is muted by a look
// rule. Each directory's description is its note, which the tree view wraps in the room after the widest name.
const id = (parent: string, dir: string) => `${parent === "" ? "" : `${parent}-`}${String.replace(dir, /\W/g, "")}`
const entries = (parent: string, t: typeof Table.Type) => {
  const rows = [
    ...Array.map(t.required, (r) => ({ ...r, option: false })),
    ...Array.map(t.options, (r) => ({ ...r, option: true }))
  ].sort((a, b) => String.localeCompare(a.dir, b.dir))
  return Array.flatMap(rows, (r) => [
    `  - id: ${id(parent, r.dir)}`,
    `    name: "${r.dir}"`,
    `    parent: ${parent === "" ? "top" : parent}`,
    "    kind: directory",
    `    note: ${quote(r.description)}`,
    ...(r.option ? ["    class: option"] : [])
  ])
}
const opened = (dir: "usr" | "var") => {
  const at = entries("", value.root).indexOf(`  - id: ${dir}`)
  if (at < 0) throw new Error(`no /${dir} at the top`)
  return dir
}

export default Example.make({
  id: "treeview-fhs",
  title: "The Filesystem Hierarchy Standard: /, /usr and /var",
  types: ["treeview"],
  features: ["yaml", "look"],
  level: 1,
  source: {
    from: "spec",
    cite:
      "Filesystem Hierarchy Standard 3.0, as FreeDesktop republished it: the requirements and specific options for /, /usr and /var. The Linux Foundation's copy (refspecs.linuxfoundation.org) answers automated reads with a bot check, so this is the specification's maintained home.",
    url: "https://specifications.freedesktop.org/fhs/latest/",
    at: "2026-12-04"
  },
  story:
    `/bin to /var as the standard lays them out, each with its description: ${value.root.required.length} directories required at the top and ${value.root.options.length} optional, then those inside /usr and /var, the optional ones muted.`,
  format: "yaml",
  data: [data],
  text: Array.join([
    "title: The Filesystem Hierarchy Standard 3.0",
    "look:",
    "  rules:",
    "    - when: { collection: entries, class: option }",
    "      set: { color: text2 }",
    "entries:",
    "  - id: top",
    "    name: \"/\"",
    "    kind: directory",
    ...entries("", value.root),
    ...entries(opened("usr"), value.usr),
    ...entries(opened("var"), value.var)
  ], "\n")
})
