/**
 * Use case diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `usecase-beta`, `direction`, `actor` and a name, use cases by name (`Id`, `Id("label")`, `Id[label]` for a
 * box, a quoted name alone), each with `@{ type, business, icon }`, `<<stereotype>>` and `:::classes` after it;
 * `systemBoundary` blocks to `end` (`@{ type: package }`), `json Id@{ ... }`, `note for Id "text"`, relationships
 * (`-->`, `<--`, `--`, `--o`, `o--`, `--x`, `x--`, `--|>`, `..> : include` and `..> : extend`, a label between two
 * dashes, `id@` before the line, an extra dash a rank longer), `Id@{ ... }` on a part declared before, `classDef`,
 * `class`, `style`, `accTitle` and `accDescr`. A name met first in a relationship is a use case until an `actor` line
 * names it; a part declared in a boundary is in it. Lossy: icons as drawn, animation.
 *
 * @since 1.0.0
 */
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { UseCaseDiagram } from "./index.ts"
import type { UseCaseDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Actor = Mut<NonNullable<Model["actors"]>[number]>
type Use = Mut<Model["useCases"][number]>
type Nd = Actor & Use & { actor?: boolean }
type Rel = Mut<Model["relationships"][number]>
type Bound = Mut<NonNullable<Model["boundaries"]>[number]>
type Dat = Mut<NonNullable<Model["data"]>[number]>
type End = NonNullable<Rel["head"]>
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>

/** What a read keeps besides the model: parts by id as first named, styles by the id they name. */
class State {
  readonly nodes = new Map<string, Nd>()
  readonly bounds = new Map<string, Bound>()
  readonly data = new Map<string, Dat>()
  readonly notes: Array<Mut<NonNullable<Model["notes"]>[number]>> = []
  readonly links: Array<Rel> = []
  readonly rules: Array<Look.Rule> = []
  readonly styled: Array<readonly [string, Look.Style]> = []
  way?: Layout.Direction
}
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  return s instanceof State ? s : Object.assign(cx.state, { s: new State() }).s
}

const NAME = `("[^"]*"|[\\w.]+)`
/** A declaration: name, `(label)`, `[label]`, `@{ meta }`, stereotype, classes, stereotype. */
const DECL =
  /^("[^"]*"|[^\s"([@:<]+)\s*(?:\(\s*("[^"]*"|[^)]*?)\s*\)|\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*(?:@\{([^}]*)\})?\s*(?:<<\s*([^>]*?)\s*>>)?\s*(?::::\s*([\w,-]+))?\s*(?:<<\s*([^>]*?)\s*>>)?$/
/** A relationship: name, id, tail, line, label, second line, head, include or extend, name. */
const REL = /*#__PURE__*/ new RegExp(
  `^${NAME}\\s*(?:(\\w+)@)?([<ox])?(-{2,}|\\.{2,})(?:\\s*("[^"]*"|[^"\\s-][^"]*?)\\s*(-{2,}))?(\\|>|[>ox])?\\s*` +
    `(?::\\s*(include|extend)\\s+)?${NAME}$`
)
const JSON_OBJECT = /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Record(Schema.String, Schema.Json))
const ENDS: Readonly<Record<string, End>> = { ">": "arrow", "<": "arrow", o: "circle", x: "cross" }

const idOf = (raw: string) => R.idOf(raw.trim(), "usecase")
/** `key: value` pairs of `@{ ... }`, quotes off. */
const metaOf = (t: string): Map<string, string> =>
  new Map([...t.matchAll(/(\w+)\s*:\s*("[^"]*"|[^,]*?)\s*(?:,|$)/g)].map(([, k = "", v = ""]) => [k, R.clean(v)]))

/** The part a name gives, made a use case where first named, in the boundary the line is in. */
const named = (cx: Cx, raw: string): Nd => {
  const { nodes } = stateOf(cx)
  const { id, label } = idOf(raw)
  const n = nodes.get(id) ?? (label === undefined ? { id } : { id, label })
  if (!nodes.has(id)) {
    nodes.set(id, n)
    const at = cx.blocks.at(-1)?.state["id"]
    if (typeof at === "string") n.boundary = at
  }
  return n
}
/** What `@{ ... }` may set on each kind of part: `type` values and other keys. */
const META = { actor: ["hollow", "awesome", "business", "icon"], use: ["business"], bound: ["package"] } as const
/** Meta, stereotype and classes on a part. */
const dress = (cx: Cx, p: Nd | Bound, of: keyof typeof META, meta = "", stereo?: string, classes?: string): void => {
  const allowed: ReadonlyArray<string> = META[of]
  for (const [k, v] of metaOf(meta)) {
    if (!allowed.includes(k === "type" ? v : k)) R.lossy(cx, `${k}: ${v} on ${p.id} is not kept`)
    else {Object.assign(
        p,
        k === "type" ? { kind: v } : k === "icon" ? { icon: v } : v === "true" ? { business: true } : {}
      )}
  }
  if (stereo !== undefined && stereo !== "") Object.assign(p, { stereotype: stereo })
  for (const c of classes?.split(",") ?? []) R.classify(p, c)
}
/** `Id`, `Id("label")` or `Id[label]` (a box) with what follows, for a use case or an actor. */
const declare = (cx: Cx, text: string, actor: boolean): Nd => {
  const [, raw = "", round, square, meta, s1, classes, s2] = DECL.exec(text.trim()) ?? R.fail(`a name, found "${text}"`)
  const n = named(cx, raw)
  const said = round ?? square
  if (said !== undefined && R.clean(said) !== n.id) n.label = R.clean(said)
  if (square !== undefined) n.shape = "rect"
  const at = cx.blocks.at(-1)?.state["id"]
  if (typeof at === "string") n.boundary = at
  if (actor) n.actor = true
  dress(cx, n, n.actor === true ? "actor" : "use", meta, s1 ?? s2, classes)
  return n
}

/** A statement: a relationship, meta on a part named before, or a use case. */
const statement = (text: string, cx: Cx): void => {
  const s = stateOf(cx)
  const r = REL.exec(text)
  if (r === null) {
    const [, id = "", meta = ""] = /^([\w.]+)@\{([^}]*)\}$/.exec(text) ?? []
    const [n, b] = [s.nodes.get(id), s.bounds.get(id)]
    if (b !== undefined) return dress(cx, b, "bound", meta)
    if (n !== undefined) return dress(cx, n, n.actor === true ? "actor" : "use", meta)
    if (s.links.some((l) => l.id === id)) {
      return R.lossy(cx, `${[...metaOf(meta).keys()].join(", ")} on ${id} is not kept`)
    }
    return void declare(cx, text, false)
  }
  const [, a = "", id, tail, line = "", said, line2, head, include, b = ""] = r
  const link: Rel = { from: named(cx, a).id, to: named(cx, b).id }
  if (id !== undefined) link.id = id
  if (include !== undefined) link.type = include === "include" ? "include" : "extend"
  if (head === "|>") link.type = "generalization"
  else if (head !== ">" && include === undefined) link.head = ENDS[head ?? ""] ?? "none"
  if (tail !== undefined) link.tail = ENDS[tail] ?? "none"
  if (said !== undefined) link.label = R.clean(said)
  if ((line2 ?? line).length > 2) link.length = (line2 ?? line).length - 1
  s.links.push(link)
}

const header = /*#__PURE__*/ R.header<Model>("usecase-beta")
const direction = /*#__PURE__*/ R.direction<Model>((cx, d) => (stateOf(cx).way = d))
const actor = /*#__PURE__*/ R.rest<Model>("actor", (m, t, cx) => (declare(cx, t, true), m))
const json = /*#__PURE__*/ R.rest<Model>("json", (m, t, cx) => {
  const [, id = "", body = "", classes] = /^([\w.]+)\s*@(\{[\s\S]*\})\s*(?::::\s*([\w,-]+))?$/.exec(t.trim()) ??
    R.fail("json Id@{ ... }")
  const r = Schema.decodeUnknownResult(JSON_OBJECT)(body)
  const d: Dat = { id, json: Result.isSuccess(r) ? r.success : R.fail(`a JSON object after ${id}@`) }
  stateOf(cx).data.set(id, d)
  for (const c of classes?.split(",") ?? []) R.classify(d, c)
  return m
})
const note = /*#__PURE__*/ R.rest<Model>("note for", (m, t, cx) => {
  const [, target = "", text = ""] = /^("[^"]*"|[\w.]+)\s+([\s\S]+)$/.exec(t.trim()) ?? R.fail("note for Id \"text\"")
  const { notes } = stateOf(cx)
  notes.push({ id: `note${notes.length}`, text: R.clean(text), for: idOf(target).id })
  return m
})
const classDef = /*#__PURE__*/ R.rest<Model>("classDef", (m, t, cx) => {
  stateOf(cx).rules.push(...R.classDefs(t, "useCases", cx))
  return m
})
const classLine = /*#__PURE__*/ R.rest<Model>("class", (m, t, cx) => {
  const s = stateOf(cx)
  const [ids = "", names = ""] = t.trim().split(/\s+/)
  for (const id of ids.split(",")) {
    const p = s.nodes.get(id) ?? s.bounds.get(id) ?? s.data.get(id) ?? s.links.find((l) => l.id === id)
    if (p !== undefined) { for (const name of names.split(",")) R.classify(p, name) }
  }
  return m
})
const style = /*#__PURE__*/ R.rest<Model>("style", (m, t, cx) => {
  const [ids = "", ...css] = t.trim().split(/\s+/)
  const set = R.styleOf(css.join(" "), cx)
  for (const id of ids.split(",")) stateOf(cx).styled.push([id, set])
  return m
})
const stmt: P = { pattern: "{s:Rest}", slots: {}, read: (m, v, cx) => (statement(String(v["s"]), cx), m) }

/** `systemBoundary name` to `end`: the parts declared in it are in it. */
const boundary: Grammar.Block<Model> = {
  open: {
    pattern: "systemBoundary {rest:Rest}",
    slots: {},
    read: (m, v, cx) => {
      const s = stateOf(cx)
      const [, raw = "", round, square, meta, s1, classes] = DECL.exec(String(v["rest"]).trim()) ??
        R.fail("a boundary's name")
      const { id, label } = idOf(raw)
      const b: Bound = s.bounds.get(id) ?? (label === undefined ? { id } : { id, label })
      const said = round ?? square
      if (said !== undefined && R.clean(said) !== id) b.label = R.clean(said)
      s.bounds.set(id, b)
      dress(cx, b, "bound", meta, s1, classes)
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id })
      return m
    }
  },
  close: "end"
}

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  // A name a relationship met before its `json` or `systemBoundary` line is that part, not a use case.
  const all = [...s.nodes.values()].filter((n) => !s.data.has(n.id) && !s.bounds.has(n.id))
  const keyOf = (id: string): string | undefined =>
    s.bounds.has(id)
      ? `boundaries/${id}`
      : s.data.has(id)
      ? `data/${id}`
      : s.nodes.has(id)
      ? `${s.nodes.get(id)?.actor === true ? "actors" : "useCases"}/${id}`
      : s.links.some((l) => l.id === id)
      ? `relationships/${id}`
      : undefined
  for (const [id, set] of s.styled) {
    const key = keyOf(id)
    if (key === undefined) R.lossy(cx, `the style of ${id} names no part`)
    else s.rules.push({ when: { ids: [key] }, set })
  }
  const notes = s.notes.map((n) => (n.for !== undefined && keyOf(n.for) === undefined ? { id: n.id, text: n.text } : n))
  return {
    ...m,
    ...(s.way === undefined ? {} : { layout: { direction: s.way } }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    ...(all.some((n) => n.actor)
      ? { actors: all.filter((n) => n.actor).map(({ actor: _, shape: __, ...a }) => a) }
      : {}),
    useCases: all.filter((n) => n.actor !== true).map(({ actor: _, kind: __, icon: ___, ...u }) => u),
    ...(s.bounds.size === 0 ? {} : { boundaries: [...s.bounds.values()] }),
    ...(s.data.size === 0 ? {} : { data: [...s.data.values()] }),
    ...(notes.length === 0 ? {} : { notes }),
    relationships: s.links
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

// Words Mermaid's lexer takes for keywords, so a name that is one goes in quotes.
const KEYWORD = /^(actor|systemBoundary|end|json|note|for|class|classDef|style|direction|accTitle|accDescr)$/
const nameOf = (id: string) => (/^[\w.]+$/.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
const HEADS: Readonly<Record<End, string>> = { arrow: ">", none: "", circle: "o", cross: "x" }
const TAILS: Readonly<Record<End, string>> = { arrow: "<", none: "", circle: "o", cross: "x" }

/** A part's name and what follows it: label, meta, stereotype, classes. */
type Decl = { readonly [K in "label" | "kind" | "icon" | "shape" | "stereotype" | "class"]?: string | undefined }
const decl = (p: Decl & { readonly id: string; readonly business?: boolean | undefined }, box = p.shape === "rect") => {
  const meta = [
    ...(p.kind === undefined ? [] : [`type: ${p.kind}`]),
    ...(p.business === true ? ["business: true"] : []),
    ...(p.icon === undefined ? [] : [`icon: ${R.quote(p.icon)}`])
  ]
  const said = p.label ?? (p.shape === "rect" ? p.id : undefined)
  const label = said === undefined ? "" : box ? `[${R.quote(said)}]` : `(${R.quote(said)})`
  return `${nameOf(p.id)}${label}${meta.length === 0 ? "" : `@{ ${meta.join(", ")} }`}` +
    `${p.stereotype === undefined ? "" : ` <<${p.stereotype}>>`}${
      p.class === undefined ? "" : `:::${p.class.split(" ").join(",")}`
    }`
}

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  const lines: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) lines.push(say(`accDescr: ${m.description}`))
  if (m.layout?.direction !== undefined) lines.push({ pattern: direction, values: { d: m.layout.direction } })
  const parts = (b?: string): Array<Row> => [
    ...(m.actors ?? []).filter((a) => a.boundary === b).map((a) => ({ pattern: actor, values: { rest: decl(a) } })),
    ...m.useCases.filter((u) => u.boundary === b).map((u) => say(decl(u)))
  ]
  lines.push(...parts())
  for (const b of m.boundaries ?? []) {
    lines.push({ pattern: boundary.open, values: { rest: decl(b, true) }, children: parts(b.id) })
  }
  for (const d of m.data ?? []) {
    const [text, classes] = [Schema.encodeUnknownResult(JSON_OBJECT)(d.json), d.class?.split(" ").join(",")]
    const rest = `${nameOf(d.id)}@${Result.isSuccess(text) ? text.success : "{}"}${
      classes === undefined ? "" : `:::${classes}`
    }`
    lines.push({ pattern: json, values: { rest } })
  }
  for (const n of m.notes ?? []) {
    if (n.for === undefined) R.lossy({ report }, `the note ${n.id} is for no part; it is not written`)
    else lines.push({ pattern: note, values: { rest: `${nameOf(n.for)} ${R.quote(n.text)}` } })
  }
  for (const r of m.relationships) {
    const at = r.id === undefined ? "" : `${r.id}@`
    const dashes = "-".repeat(1 + (r.length ?? 1))
    if (r.type === "include" || r.type === "extend") {
      if (r.label !== undefined || (r.head ?? "arrow") !== "arrow" || r.tail !== undefined) {
        R.lossy({ report }, `the ${r.type} ${r.from}->${r.to} is written with its arrow alone`)
      }
      lines.push(say(`${nameOf(r.from)} ${at}..> : ${r.type} ${nameOf(r.to)}`))
      continue
    }
    const [tail, head] = [TAILS[r.tail ?? "none"], r.type === "generalization" ? "|>" : HEADS[r.head ?? "arrow"]]
    const line = r.label === undefined ? dashes : `-- ${R.quote(r.label)} ${dashes}`
    lines.push(say(`${nameOf(r.from)} ${at}${tail}${line}${head} ${nameOf(r.to)}`))
  }
  for (const p of m.relationships) {
    if (p.class !== undefined && p.id !== undefined) lines.push(say(`class ${p.id} ${p.class.split(" ").join(",")}`))
  }
  for (const l of R.carry(m.look, lineOf(m)).lines) lines.push(say(l))
  return [{ pattern: header, values: { kw: "usecase-beta" }, children: lines }]
}
/** A look rule as a `classDef` or `style` line. */
const lineOf = (m: Model) => (r: Look.Rule) => {
  const ids = new Set([...(m.actors ?? []), ...m.useCases, ...(m.boundaries ?? []), ...(m.data ?? [])].map((p) => p.id))
  for (const l of m.relationships) if (l.id !== undefined) ids.add(l.id)
  const [key = ""] = r.when.ids ?? []
  const coll = key.slice(0, key.indexOf("/"))
  return R.ruleLine(r, coll === "" ? "useCases" : coll, (id) => ids.has(id))
}

/** The use case grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "usecase-beta",
  empty: () => ({ useCases: [], relationships: [] }),
  patterns: [
    header,
    direction,
    actor,
    json,
    note,
    classDef,
    classLine,
    style,
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    stmt
  ],
  blocks: [boundary],
  finish,
  writeFront: (m) => ({ ...R.front(m, "useCases", () => false), look: R.carry(m.look, lineOf(m)).look }),
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(UseCaseDiagram, grammar)
