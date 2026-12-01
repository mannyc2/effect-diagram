/**
 * TOML: Effect's TOML parser, the walk that finds where each key of its tables is written, and the writer, which
 * says why where TOML can't hold a value. It imports no other language's parser.
 */
import { Result } from "effect"
import { Toml as Parser } from "effect/encoding"
import * as Data from "./Data.ts"
import * as Locate from "../internal/formats/Locate.ts"
import * as Write from "../internal/formats/Write.ts"

/** Where each key and item of a TOML text starts: its tables by their headers, and its values as a flow. */
const positions = (text: string): Locate.Positions => {
  const found: Locate.Positions = new Map()
  const record = (path: Locate.Path, at: number) => {
    if (!found.has(Locate.keyOf(path))) found.set(Locate.keyOf(path), at)
  }
  const counters = new Map<string, number>()
  const arrays = new Set<string>()
  let table: Locate.Path = []
  let offset = 0
  let skipUntil = -1
  const keyFlow: Locate.Flow = { text, separator: "=", hashComments: true, record: () => undefined }
  /** A header's keys, with the index of the array of tables each prefix names, where it names one. */
  const resolve = (keys: ReadonlyArray<string>, last: boolean): Locate.Path => {
    const out: Array<Locate.Segment> = []
    keys.forEach((key, index) => {
      out.push(key)
      const name = Locate.keyOf(out)
      const isLast = index === keys.length - 1
      if (isLast && last) {
        const count = (counters.get(name) ?? -1) + 1
        counters.set(name, count)
        arrays.add(name)
        out.push(count)
      } else if (arrays.has(name)) out.push(counters.get(name) ?? 0)
    })
    return out
  }
  for (const line of text.split("\n")) {
    const start = offset
    offset += line.length + 1
    if (start < skipUntil) continue
    const content = line.replace(/^[ \t]+/, "")
    const at = start + line.length - content.length
    if (content === "" || content.startsWith("#")) continue
    if (content.startsWith("[")) {
      const many = content.startsWith("[[")
      const [keys] = Locate.readKeys(keyFlow, at + (many ? 2 : 1) + (content.slice(many ? 2 : 1).length - content.slice(many ? 2 : 1).replace(/^[ \t]+/, "").length))
      table = resolve(keys, many)
      for (let i = 1; i <= table.length; i++) record(table.slice(0, i), at)
      continue
    }
    const [keys, next] = Locate.readKeys(keyFlow, at)
    if (keys.length === 0 || text[next] !== "=") continue
    const keyPath = [...table, ...keys]
    for (let i = table.length + 1; i <= keyPath.length; i++) record(keyPath.slice(0, i), at)
    const flow: Locate.Flow = { text, separator: "=", hashComments: true, record: (path, place) => record([...keyPath, ...path], place) }
    skipUntil = Locate.flowValue(flow, next + 1, [])
  }
  return found
}

/**
 * TOML as a data format: any type's diagram read from it through the type's Schema, and written back where TOML can hold it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const Toml = Data.make({
  name: "toml",
  title: "TOML",
  extensions: ["toml"],
  // TOML can't be told from prose, so a text in it names its format, or its file's extension does.
  recognizes: () => false,
  parse: (text) => Result.mapError(Parser.parse(text), (error) => error.message),
  locate: (text) => {
    const found = positions(text)
    return (path) => Locate.nearest(found, path)
  },
  write: Write.toml
})
