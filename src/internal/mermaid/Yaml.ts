/**
 * Mermaid's YAML helper over `effect/encoding`'s `Yaml`: reads front matter and `@{ ... }` node/card metadata
 * without a second YAML parser. Retries duplicate block keys (last-wins) as Mermaid front matter allows.
 */
import { Result } from "effect"
import { Yaml } from "effect/encoding"

export type YamlValue = unknown

const KEY_LINE = /^([ ]*)([^#\s][^:]*?):(?:[ \t]|$)/

/** Drops earlier occurrences of a repeated block mapping key at the same indentation (last-wins). */
const dedupeBlockKeys = (text: string): string => {
  const lines = text.split("\n")
  const drop = new Set<number>()
  const seen = new Map<string, { line: number; end: number }>()
  const stack: Array<{ indent: number; key: string }> = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const trimmed = line.trim()
    if (trimmed === "" || trimmed.startsWith("#")) continue
    const indent = line.length - line.trimStart().length
    while (stack.length > 0 && (stack[stack.length - 1]?.indent ?? -1) >= indent) stack.pop()
    const match = KEY_LINE.exec(line)
    if (match === null) continue
    const key = (match[2] ?? "").trim()
    const scope = `${stack.map((entry) => `${entry.indent}:${entry.key}`).join("/")}/${indent}:${key}`
    let end = i
    while (end + 1 < lines.length) {
      const next = lines[end + 1] ?? ""
      if (next.trim() === "" || next.length - next.trimStart().length > indent) end++
      else break
    }
    const prev = seen.get(scope)
    if (prev !== undefined) {
      for (let k = prev.line; k <= prev.end; k++) drop.add(k)
    }
    seen.set(scope, { line: i, end })
    stack.push({ indent, key })
  }
  return drop.size === 0 ? text : lines.filter((_, index) => !drop.has(index)).join("\n")
}

/** Parses YAML through `effect/encoding`'s `Yaml`, tolerating duplicate block keys in front matter. */
export const parseYaml = (text: string): Result.Result<unknown, unknown> => {
  const first = Result.try({ try: () => Yaml.parse(text), catch: (error) => error })
  if (Result.isSuccess(first)) return first
  if (first.failure instanceof Error && first.failure.message.includes("Duplicate key")) {
    const deduped = dedupeBlockKeys(text)
    if (deduped !== text) return Result.try({ try: () => Yaml.parse(deduped), catch: (error) => error })
  }
  return first
}
