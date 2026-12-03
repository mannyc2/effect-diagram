/**
 * Block diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `block` (or `block-beta`), `columns 3` (or `auto`), blocks written in a row (`a b["words"]:2 c`, a block's
 * words in its shape's brackets, `:2` its span), `space` or `space:2`, arrow blocks (`id<["words"]>(right)`, ways
 * right, left, up, down, x and y), `block` or `block:id:2` ... `end` for a group with a grid of its own, edges
 * between blocks (`a --> b`, `a -- "words" --> b`, `-.->`, `==>`, `---`, `<-->`), `classDef`, `class`, `style`,
 * `accTitle` and `accDescr`. A block takes its place where a line names it first, unless an edge named it first and a
 * later line places it; a group without an id is `group-1`, `group-2`, ... in the order written. `&nbsp;` and
 * Mermaid's other entities in words are decoded.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import { lines as cut } from "../../internal/grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { BlockDiagram } from "./index.ts"
import type { BlockDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type B = Mut<Model["blocks"][number]>
type E = Mut<Model["edges"][number]>
type P = Grammar.Pattern<Model>
type Cx = Grammar.Context<Model>

// dprint-ignore: a table, the longest brackets first; `[` with `/` or `\` inside is a slanted shape
const SHAPES: ReadonlyArray<readonly [string, string, B["shape"]]> = [
  ["(((", ")))", "dbl-circ"], ["((", "))", "circle"], ["([", "])", "stadium"], ["(", ")", "round"],
  ["[[", "]]", "subroutine"], ["[(", ")]", "cylinder"], ["[/", "/]", "parallelogram"], ["[/", "\\]", "trap-b"],
  ["[\\", "\\]", "lean-l"], ["[\\", "/]", "trap-t"], ["[", "]", undefined], ["{{", "}}", "hexagon"],
  ["{", "}", "diamond"], [">", "]", "odd"]
]
const esc = (s: string) => s.replace(/[[\]()/\\{}]/g, "\\$&")
const ID = "[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_.]|-(?=[\\p{L}\\p{N}_]))*"
/** A block: its id, its words in a shape's brackets or an arrow's `<[...]>(ways)`, and its span. */
const NODE = /*#__PURE__*/ (() =>
  new RegExp(
    `(${ID})(?:${
      SHAPES.map(([o, c]) => `${esc(o)}\\s*("[^"]*"|[^"]*?)\\s*${esc(c)}`).join("|")
    }|<\\[\\s*("[^"]*"|[^"]*?)\\s*\\]>\\(([\\w\\s,]*)\\))?(?::(\\S*))?`,
    "uy"
  ))()
/** An edge: an end mark, a line (`--`, `==`, `-.`), its words (`-- "x" -->` or `-->|x|`), and a head. */
const EDGE =
  /([<xo]?)(?:(--|==|-\.)\s*("[^"]*"|[^\s"-][^"]*?)\s*(-{2,}|={2,}|\.+-)|(-{3,}|-{2}(?=[>xo])|={2,}|-?\.+-))([>xo]?)(?:\s*\|([^|]*)\|)?/y
const SPACE = /space(?::(\S+))?(?![\p{L}\p{N}_.-])/uy
const WAYS = /*#__PURE__*/ new Set(["right", "left", "up", "down", "x", "y"])
const ENTITY = /&(#\d+|nbsp|amp|lt|gt|quot|apos);/g
const CHARS: Readonly<Record<string, string>> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" }
const words = (raw: string) =>
  R.clean(raw).replace(
    ENTITY,
    (_, e: string) => (e.startsWith("#") ? String.fromCodePoint(Number(e.slice(1))) : CHARS[e] ?? "")
  )
const count = (raw: string | undefined): number | undefined => {
  if (raw === undefined) return undefined
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 1000) R.fail(`a span of 1 to 1000, found ":${raw}"`)
  return Number(raw) === 1 ? undefined : Number(raw)
}

/** What a read keeps besides the model: blocks in order and by id, those an edge named before a line placed them. */
class State {
  readonly blocks: Array<B> = []
  readonly byId = new Map<string, B>()
  readonly early = new Set<B>()
  readonly edges: Array<E> = []
  readonly rules: Array<Look.Rule> = []
  readonly classes: Array<readonly [string, string]> = []
  columns: number | undefined
  n = 0
}
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  return s instanceof State ? s : Object.assign(cx.state, { s: new State() }).s
}
/** The group a line is in: the innermost open `block` (its own open line is still outside it). */
const parentOf = (cx: Cx): string | undefined => {
  const id = cx.blocks.findLast((b) => typeof b.state["id"] === "string")?.state["id"]
  return typeof id === "string" ? id : undefined
}

/** A block a line names: made where first named, its words and shape from the latest brackets, placed by a line. */
const named = (cx: Cx, m: RegExpExecArray, placed: boolean): B => {
  const s = stateOf(cx)
  const id = m[1] ?? ""
  let b = s.byId.get(id)
  if (b === undefined || (placed && s.early.has(b))) {
    if (b !== undefined) s.blocks.splice(s.blocks.indexOf(b), 1)
    b = b ?? { id }
    const parent = parentOf(cx)
    if (parent === undefined) delete b.parent
    else b.parent = parent
    s.blocks.push(b)
    s.byId.set(id, b)
    if (placed) s.early.delete(b)
    else s.early.add(b)
  }
  const k = m.slice(2, 2 + SHAPES.length).findIndex((t) => t !== undefined)
  const raw = k >= 0 ? m[2 + k] : m[2 + SHAPES.length]
  if (raw !== undefined) {
    const label = words(raw)
    if (label !== "" && label !== id) b.label = label
    const shape = k >= 0 ? SHAPES[k]?.[2] : undefined
    if (shape === undefined) delete b.shape
    else b.shape = shape
  }
  const ways = m[3 + SHAPES.length]
  if (ways !== undefined) b.points = ways.split(",").map((w) => w.trim()).filter((w): w is never => WAYS.has(w))
  const span = count(m[4 + SHAPES.length])
  if (span !== undefined) b.span = span
  return b
}

/** A line of blocks, spaces and edges, read left to right. */
const items: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const text = String(v["s"])
    const linked = /--|==|-\./.test(text)
    let at = 0
    let last: B | undefined
    let edge: RegExpExecArray | undefined
    for (;;) {
      while (/\s/.test(text[at] ?? "")) at++
      if (at >= text.length) break
      EDGE.lastIndex = SPACE.lastIndex = NODE.lastIndex = at
      const e = last === undefined || edge !== undefined ? null : EDGE.exec(text)
      const gap = e !== null || edge !== undefined ? null : SPACE.exec(text)
      if (e !== null) [edge, at] = [e, EDGE.lastIndex]
      else if (gap !== null) {
        const [span, parent] = [count(gap[1]), parentOf(cx)]
        s.blocks.push({ kind: "space", ...(span && { span }), ...(parent && { parent }) })
        ;[at, last] = [SPACE.lastIndex, undefined]
      } else {
        const n = NODE.exec(text) ?? R.fail(`a block, found "${text.slice(at, at + 24)}"`)
        at = NODE.lastIndex
        const b = named(cx, n, !linked)
        if (edge !== undefined && last?.id !== undefined && b.id !== undefined) {
          s.edges.push(edgeOf(edge, last.id, b.id))
        }
        ;[last, edge] = [b, undefined]
      }
    }
    if (edge !== undefined) R.fail("a block after the edge")
    return m
  }
}
const edgeOf = (e: RegExpExecArray, from: string, to: string): E => {
  const [, start = "", , said, close, plain, end = "", piped] = e
  const line = close ?? plain ?? ""
  const raw = said ?? piped
  const out: E = { from, to }
  if (raw !== undefined && words(raw) !== "") out.label = words(raw)
  if (line.includes(".")) out.line = "dotted"
  else if (line.includes("=")) out.line = "thick"
  if (end === "") out.head = "none"
  if (start !== "") out.tail = "arrow"
  return out
}

/** `block` or `block:id:2`: a group, a grid of its own, to its `end`. */
const opened = (anonymous: boolean): Grammar.Block<Model> => ({
  open: {
    pattern: anonymous ? "block" : "block:{rest:Rest}",
    slots: {},
    read: (m, v, cx) => {
      const s = stateOf(cx)
      NODE.lastIndex = 0
      const n = anonymous ? undefined : NODE.exec(String(v["rest"]).trim()) ?? R.fail("a group's id")
      const id = n?.[1] ?? `group-${++s.n}`
      // A group an edge named first, or named again, takes its place here.
      const prior = s.byId.get(id)
      if (prior !== undefined) s.blocks.splice(s.blocks.indexOf(prior), 1)
      const parent = parentOf(cx)
      const g: B = { id, kind: "group", ...(parent && { parent }) }
      s.blocks.push(g)
      s.byId.set(id, g)
      if (n !== undefined) named(cx, n, true)
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id })
      return m
    }
  },
  close: "end"
})

const columns: P = {
  pattern: "columns {n:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const raw = String(v["n"]).trim()
    const n = raw === "auto" ? undefined : count(raw) ?? 1
    const s = stateOf(cx)
    const g = s.byId.get(parentOf(cx) ?? "")
    if (g === undefined) s.columns = n
    else if (n === undefined) delete g.columns
    else g.columns = n
    return m
  }
}
const { classDef, style } = /*#__PURE__*/ R.looks<Model>("blocks", (cx) => stateOf(cx).rules)
const cls = /*#__PURE__*/ R.rest<Model>("class", (m, t, cx) => {
  const [ids = "", name = ""] = t.trim().split(/\s+/)
  for (const id of ids.split(",")) stateOf(cx).classes.push([id.trim(), name])
  return m
})

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  for (const [id, name] of s.classes) {
    const b = s.byId.get(id)
    if (b !== undefined) R.classify(b, name)
  }
  const rules = [...(m.look?.rules ?? []), ...s.rules]
  return {
    ...m,
    ...(s.columns === undefined ? {} : { columns: s.columns }),
    blocks: s.blocks,
    edges: s.edges,
    ...(rules.length === 0 ? {} : { look: { ...m.look, rules } })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const OPEN: Partial<Record<NonNullable<B["shape"]> | "box", readonly [string, string]>> =
  /*#__PURE__*/ (() => Object.fromEntries(SHAPES.map(([o, c, shape]) => [shape ?? "box", [o, c]])))()
const text = (b: Model["blocks"][number]): string => {
  const said = b.label === undefined ? "" : R.quote(b.label).replace(/&/g, "&amp;")
  const [o, c] = OPEN[b.shape ?? "box"] ?? ["[", "]"]
  const words = b.points !== undefined
    ? `<[${said === "" ? "\"\"" : said}]>(${b.points.join(", ")})`
    : said === "" && b.shape === undefined
    ? ""
    : `${o}${said === "" ? R.quote(b.id ?? "") : said}${c}`
  return `${b.id ?? ""}${words}${b.span === undefined ? "" : `:${b.span}`}`
}
const rows = (m: Model): Array<Grammar.Row<Model>> => {
  const say = (s: string): Grammar.Row<Model> => ({ pattern: items, values: { s } })
  const ids = new Set(m.blocks.flatMap((b) => (b.kind === "group" && b.id !== undefined ? [b.id] : [])))
  const inside = (p: string | undefined): Array<Grammar.Row<Model>> => {
    const own = m.blocks.filter((b) => (b.parent !== undefined && ids.has(b.parent) ? b.parent : undefined) === p)
    const g = m.blocks.find((b) => b.id === p && b.kind === "group")
    const n = p === undefined ? m.columns : g?.columns
    return [
      ...(n === undefined ? [] : [say(`columns ${n}`)]),
      ...own.map((b): Grammar.Row<Model> =>
        b.kind === "group"
          ? { pattern: group.open, values: { rest: text(b) }, children: inside(b.id) }
          : b.kind === "space"
          ? say(`space${b.span === undefined ? "" : `:${b.span}`}`)
          : say(text(b))
      )
    ]
  }
  const edges = m.edges.map((e) => {
    const [l, r] = e.line === "dotted" ? ["-.", ".-"] : e.line === "thick" ? ["==", "=="] : ["--", "--"]
    const [tail, head] = [e.tail === "arrow" ? "<" : "", e.head === "none" ? "" : ">"]
    const plain = e.line === "dotted" ? `-.-${head}` : `${(e.line === "thick" ? "==" : "--") + (head || l[0])}`
    const op = e.label === undefined ? plain : `${l} ${R.quote(e.label).replace(/&/g, "&amp;")} ${r}${head}`
    return say(`${e.from} ${tail}${op} ${e.to}`)
  })
  const lines = [
    ...(m.description !== undefined && !m.description.includes("\n") ? [say(`accDescr: ${m.description}`)] : []),
    ...inside(undefined),
    ...edges,
    ...m.blocks.flatMap((b) => (b.class === undefined || b.id === undefined ? [] : [say(`class ${b.id} ${b.class}`)]))
  ]
  const has = (id: string) => m.blocks.some((b) => b.id === id)
  const looks = R.carry(m.look, (r) => R.ruleLine(r, "blocks", has)).lines.map(say)
  return [{ pattern: header, values: { kw: "block" }, children: [...lines, ...looks] }]
}

const header = /*#__PURE__*/ R.header<Model>("block", "block-beta")
const accTitle = /*#__PURE__*/ R.accTitle<Model>()
const accDescr = /*#__PURE__*/ R.accDescr<Model>()
const group = /*#__PURE__*/ opened(false)
const bare = /*#__PURE__*/ opened(true)

/** Lines as the grammar cuts them, without a closing `;`, the header as `block-beta` so it opens no group. */
const lines = (text: string): Array<Grammar.Line> => {
  let head = true
  return cut(text).map((l) => {
    const t = l.text.replace(/;\s*$/, "")
    if (!head || t.trim() === "" || t.trim().startsWith("%%")) return { ...l, text: t }
    head = false
    return { ...l, text: t.trim() === "block" ? "block-beta" : t }
  })
}

/** The block grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "block",
  aliases: ["block-beta"],
  empty: () => ({ blocks: [], edges: [] }),
  patterns: [header, accTitle, accDescr, columns, classDef, style, cls, items],
  blocks: [bare, group],
  finish,
  lines,
  writeFront: (m) => R.front(m, "blocks", (id) => m.blocks.some((b) => b.id === id)),
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(BlockDiagram, grammar)
