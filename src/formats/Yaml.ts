/**
 * YAML: Effect's YAML parser, the walk that finds where each key of its blocks is written, and the writer. It
 * imports no other language's parser.
 */
import { Result } from "effect"
import { Yaml as Parser } from "effect/encoding"
import * as Data from "./Data.ts"
import * as Locate from "../internal/formats/Locate.ts"
import * as Write from "../internal/formats/Write.ts"
import { messageOf } from "../internal/Thrown.ts"

type Container = { indent: number; path: Locate.Path; kind: "map" | "seq"; index: number }

const YAML_KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"{}[\],:&*!|>%@`-][^#:]*?|-[^\s#:][^#:]*?)[ \t]*:(?=[ \t]|$)/

/** Where each key and item of a YAML text starts: its blocks walked by indent, and its inline parts as a flow. */
const positions = (text: string): Locate.Positions => {
  const found: Locate.Positions = new Map()
  const record = (path: Locate.Path, at: number) => found.set(Locate.keyOf(path), at)
  const stack: Array<Container> = []
  let pending: { path: Locate.Path; indent: number; fromKey: boolean } | undefined
  let skipUntil = -1
  let blockIndent = -1
  const lines = text.split("\n")
  let offset = 0
  const handle = (indent: number, content: string, at: number): void => {
    if (pending !== undefined) {
      const opens = indent > pending.indent || (indent === pending.indent && pending.fromKey && /^-(\s|$)/.test(content))
      if (opens) stack.push({ indent, path: pending.path, kind: /^-(\s|$)/.test(content) ? "seq" : "map", index: -1 })
      pending = undefined
    }
    while (stack.length > 0 && (stack[stack.length - 1]?.indent ?? 0) > indent) stack.pop()
    if (stack.length === 0) stack.push({ indent, path: [], kind: /^-(\s|$)/.test(content) ? "seq" : "map", index: -1 })
    const top = stack[stack.length - 1]
    if (top === undefined || top.indent !== indent) return
    if (/^-(\s|$)/.test(content)) {
      if (top.kind !== "seq") return
      top.index++
      const itemPath = [...top.path, top.index]
      const rest = content.slice(1).replace(/^[ \t]+/, "")
      const restAt = at + content.length - rest.length
      record(itemPath, rest === "" ? at : restAt)
      pending = { path: itemPath, indent, fromKey: false }
      if (rest !== "" && !rest.startsWith("#")) handle(indent + content.length - rest.length, rest, restAt)
      return
    }
    const match = YAML_KEY.exec(content)
    if (match === null || top.kind !== "map") return
    const raw = match[1] ?? ""
    const key = raw.startsWith('"') || raw.startsWith("'") ? Locate.readString(raw, 0, raw.length) : raw
    const keyPath = [...top.path, key]
    record(keyPath, at)
    const value = content.slice(match[0].length).replace(/^[ \t]+/, "")
    const valueAt = at + content.length - value.length
    if (value === "" || value.startsWith("#")) pending = { path: keyPath, indent, fromKey: true }
    else if (value.startsWith("{") || value.startsWith("[")) {
      const flow: Locate.Flow = { text, separator: ":", hashComments: true, record: (path, place) => record([...keyPath, ...path], place) }
      skipUntil = Locate.flowValue(flow, valueAt, [])
    } else if (/^[|>][-+0-9]*\s*(#.*)?$/.test(value)) blockIndent = indent
  }
  for (const line of lines) {
    const start = offset
    offset += line.length + 1
    if (start < skipUntil) continue
    const content = line.replace(/^[ \t]+/, "")
    const indent = line.length - content.length
    if (blockIndent !== -1) {
      if (content === "" || indent > blockIndent) continue
      blockIndent = -1
    }
    if (content === "" || content.startsWith("#") || /^(---|\.\.\.)(\s|$)/.test(content)) continue
    if (indent === 0 && (content.startsWith("{") || content.startsWith("["))) {
      const flow: Locate.Flow = { text, separator: ":", hashComments: true, record }
      skipUntil = Locate.flowValue(flow, start, [])
      continue
    }
    handle(indent, content, start + indent)
  }
  return found
}

/**
 * YAML as a data format: any type's diagram read from it through the type's Schema, and written back.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const Yaml = Data.make({
  name: "yaml",
  title: "YAML",
  extensions: ["yaml", "yml"],
  // YAML can't be told from prose, so a text in it names its format, or its file's extension does.
  recognizes: () => false,
  // Effect's YAML parser throws where the others return a failure.
  parse: (text) => Result.try({ try: (): unknown => Parser.parse(text), catch: (error) => messageOf(error) }),
  locate: (text) => {
    const found = positions(text)
    return (path) => Locate.nearest(found, path)
  },
  write: (value) => Result.succeed(Write.yaml(value))
})
