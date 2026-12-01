/**
 * Where a path into a model is written in a text: the offset of the key, or of the array item, that the path
 * names. Effect's parsers return values with no positions, so a Schema issue's path is found again by a walk over
 * the text's structure that records where each key and item starts. This module holds the walk over a flow of
 * braces and brackets, which is the whole of JSON and JSON5 and the inline parts of YAML and TOML. YAML's blocks
 * and TOML's tables are walked in their own modules, so a page that reads JSON loads neither. A path the text
 * doesn't hold, such as a key that's missing, falls back to the nearest part of it that the text does hold.
 */
export type Segment = string | number

export type Path = ReadonlyArray<Segment>

/** Where each key and item a walk found starts, by its path as `keyOf` writes it. */
export type Positions = Map<string, number>

export const keyOf = (path: Path): string => JSON.stringify(path.map((segment) => (typeof segment === "number" ? segment : String(segment))))

// ---------------------------------------------------------------- JSON, JSON5, and flow collections in YAML and TOML

export type Flow = Readonly<{ text: string; record: (path: Path, at: number) => void; separator: ":" | "="; hashComments: boolean }>

const skipSpace = (flow: Flow, from: number): number => {
  const text = flow.text
  let at = from
  while (at < text.length) {
    const char = text[at]
    if (char === " " || char === "\t" || char === "\n" || char === "\r" || char === ",") at++
    else if (flow.hashComments && char === "#") while (at < text.length && text[at] !== "\n") at++
    else if (!flow.hashComments && char === "/" && text[at + 1] === "/") while (at < text.length && text[at] !== "\n") at++
    else if (!flow.hashComments && char === "/" && text[at + 1] === "*") {
      const end = text.indexOf("*/", at + 2)
      at = end === -1 ? text.length : end + 2
    } else break
  }
  return at
}

/** The end of a quoted string that starts at `at`: double or single quotes, and TOML's triple ones. */
const skipString = (text: string, at: number): number => {
  const quote = text[at] ?? '"'
  if (text.startsWith(quote.repeat(3), at)) {
    const end = text.indexOf(quote.repeat(3), at + 3)
    return end === -1 ? text.length : end + 3
  }
  let index = at + 1
  while (index < text.length) {
    const char = text[index]
    if (char === "\\" && quote === '"') index += 2
    else if (char === quote) return index + 1
    else index++
  }
  return text.length
}

export const readString = (text: string, at: number, end: number): string => {
  const raw = text.slice(at, end)
  if (raw.startsWith('"""') || raw.startsWith("'''")) return raw.slice(3, -3)
  if (raw.startsWith("'")) return raw.slice(1, -1).replace(/''/g, "'")
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === "string" ? parsed : raw.slice(1, -1)
  } catch {
    return raw.slice(1, -1)
  }
}

/** A key, or in TOML a dotted run of keys, and where it ends. */
export const readKeys = (flow: Flow, from: number): readonly [ReadonlyArray<string>, number] => {
  const text = flow.text
  const keys: Array<string> = []
  let at = from
  while (at < text.length) {
    const char = text[at]
    if (char === '"' || char === "'") {
      const end = skipString(text, at)
      keys.push(readString(text, at, end))
      at = end
    } else {
      const start = at
      while (at < text.length && !/[\s:=,{}[\]"'.]/.test(text[at] ?? "")) at++
      if (flow.separator === ":") while (at < text.length && text[at] === ".") { at++; while (at < text.length && !/[\s:=,{}[\]]/.test(text[at] ?? "")) at++ }
      keys.push(text.slice(start, at))
      if (at === start) break
    }
    let next = at
    while (text[next] === " " || text[next] === "\t") next++
    if (flow.separator === "=" && text[next] === ".") {
      at = next + 1
      while (text[at] === " " || text[at] === "\t") at++
      continue
    }
    return [keys, next]
  }
  return [keys, at]
}

/** Walks one value, recording where each key and item inside it starts, and returns where it ends. */
export const flowValue = (flow: Flow, from: number, path: Path, depth = 0): number => {
  const text = flow.text
  let at = skipSpace(flow, from)
  const char = text[at]
  if (depth > 200) return text.length
  if (char === "{") {
    at++
    for (;;) {
      at = skipSpace(flow, at)
      if (at >= text.length) return at
      if (text[at] === "}") return at + 1
      const start = at
      const [keys, next] = readKeys(flow, at)
      if (next === start) return text.length
      const keyPath = [...path, ...keys]
      for (let i = 1; i <= keys.length; i++) flow.record([...path, ...keys.slice(0, i)], start)
      at = next
      if (text[at] === flow.separator || text[at] === ":" || text[at] === "=") at = flowValue(flow, at + 1, keyPath, depth + 1)
    }
  }
  if (char === "[") {
    at++
    for (let index = 0; ; index++) {
      at = skipSpace(flow, at)
      if (at >= text.length) return at
      if (text[at] === "]") return at + 1
      flow.record([...path, index], at)
      const next = flowValue(flow, at, [...path, index], depth + 1)
      if (next === at) return text.length
      at = next
    }
  }
  if (char === '"' || char === "'") return skipString(text, at)
  while (at < text.length && !/[,\]}\n]/.test(text[at] ?? "") && !(flow.hashComments && text[at] === "#")) at++
  return at
}

/** Where each key and item of a text that is one flow value starts: a JSON or JSON5 text. */
export const flowPositions = (text: string, separator: ":" | "=", hashComments: boolean): Positions => {
  const positions: Positions = new Map()
  const flow: Flow = { text, separator, hashComments, record: (path, at) => positions.set(keyOf(path), at) }
  flowValue(flow, 0, [])
  return positions
}

// ---------------------------------------------------------------- the answer

/** The offset where the path, or the nearest part of it the text holds, is written; undefined if no part is. */
export const nearest = (positions: ReadonlyMap<string, number>, path: Path): number | undefined => {
  for (let length = path.length; length > 0; length--) {
    const at = positions.get(keyOf(path.slice(0, length)))
    if (at !== undefined) return at
  }
  return undefined
}
