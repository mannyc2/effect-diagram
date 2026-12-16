/**
 * Use case diagram, part 4 of 4: the Mermaid grammar and codec (`usecase-beta`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { UseCaseDiagram } from "./index.ts"
import type { UseCaseDiagram as Model } from "./model.ts"

type Actor = R.Mut<NonNullable<Model["actors"]>[number]>
type Use = R.Mut<Model["useCases"][number]>
type Nd = Actor & Use & { actor?: boolean }
type Rel = R.Mut<Model["relationships"][number]>
type Bound = R.Mut<NonNullable<Model["boundaries"]>[number]>
type Dat = R.Mut<NonNullable<Model["data"]>[number]>
type End = NonNullable<Rel["head"]>
const init = () => ({
  ...R.graphHead(),
  nodes: new Map<string, Nd>(),
  bounds: new Map<string, Bound>(),
  data: new Map<string, Dat>(),
  notes: R.arr<R.Mut<NonNullable<Model["notes"]>[number]>>(),
  links: R.arr<Rel>(),
  styled: R.arr<readonly [string, Look.Style]>()
})
type State = ReturnType<typeof init>
/** An open boundary's scope: its id. */
type Scope = { readonly id: string }
type Cx = Grammar.Context<State, Scope>

const NAME = `("[^"]*"|[\\w.]+)`
const DECL =
  /^("[^"]*"|[^\s"([@:<]+)\s*(?:\(\s*("[^"]*"|[^)]*?)\s*\)|\[\s*("[^"]*"|[^\]]*?)\s*\])?\s*(?:@\{([^}]*)\})?\s*(?:<<\s*([^>]*?)\s*>>)?\s*(?::::\s*([\w,-]+))?\s*(?:<<\s*([^>]*?)\s*>>)?$/
const REL = /*#__PURE__*/ new RegExp(
  `^${NAME}\\s*(?:(\\w+)@)?([<ox])?(-{2,}|\\.{2,})(?:\\s*("[^"]*"|[^"\\s-][^"]*?)\\s*(-{2,}))?(\\|>|[>ox])?\\s*` +
    `(?::\\s*(include|extend)\\s+)?${NAME}$`
)
const JSON_OBJECT = /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Record(Schema.String, Schema.Json))
const decodeJsonObject = /*#__PURE__*/ Schema.decodeResult(JSON_OBJECT)
const encodeJsonObject = /*#__PURE__*/ Schema.encodeUnknownResult(JSON_OBJECT)
const ENDS: Readonly<Record<string, End>> = { ">": "arrow", "<": "arrow", o: "circle", x: "cross" }
const META = { actor: ["hollow", "awesome", "business", "icon"], use: ["business"], bound: ["package"] } as const
const idOf = (raw: string) => R.idOf(String.trim(raw), "usecase")

const named = (s: State, cx: Cx, raw: string): Nd => {
  const { id, label } = idOf(raw)
  const at = cx.scope.id
  return R.ensure(
    s.nodes,
    id,
    () => ({ id, ...(label === undefined ? {} : { label }), ...(at === undefined ? {} : { boundary: at }) }),
    s.spans,
    cx.span,
    `n:${id}`
  )
}

const dress = (cx: Cx, p: Nd | Bound, of: keyof typeof META, meta = "", stereo?: string, classes?: string): void => {
  const allowed: ReadonlyArray<string> = META[of]
  for (const [k, v] of R.metaOf(meta)) {
    if (!allowed.includes(k === "type" ? v : k)) R.lossy(cx, `${k}: ${v} on ${p.id} is not kept`)
    else {Object.assign(
        p,
        k === "type" ? { kind: v } : k === "icon" ? { icon: v } : v === "true" ? { business: true } : {}
      )}
  }
  if (stereo) Object.assign(p, { stereotype: stereo })
  if (classes !== undefined) { for (const c of String.split(classes, ",")) R.classify(p, c) }
}

const declare = (s: State, cx: Cx, text: string, actor: boolean): void => {
  const hit = DECL.exec(String.trim(text))
  if (hit === null) return R.expected(cx, `a name, found "${text}"`)
  const [, raw = "", round, square, meta, s1, classes, s2] = hit
  const n = named(s, cx, raw)
  const said = round ?? square
  if (said !== undefined && R.clean(said) !== n.id) n.label = R.clean(said)
  if (square !== undefined) n.shape = "rect"
  const at = cx.scope.id
  if (at !== undefined) n.boundary = at
  if (actor) n.actor = true
  dress(cx, n, n.actor === true ? "actor" : "use", meta, s1 ?? s2, classes)
}

const readRel = (s: State, r: RegExpExecArray, cx: Cx): Rel => {
  const [, a = "", id, tail, line = "", said, line2, head, include, b = ""] = r
  const link: Rel = { from: named(s, cx, a).id, to: named(s, cx, b).id }
  if (id !== undefined) link.id = id
  if (include !== undefined) link.type = include === "include" ? "include" : "extend"
  if (head === "|>") link.type = "generalization"
  else if (head !== ">" && include === undefined) link.head = ENDS[head ?? ""] ?? "none"
  if (tail !== undefined) link.tail = ENDS[tail] ?? "none"
  if (said !== undefined) link.label = R.clean(said)
  if ((line2 ?? line).length > 2) link.length = (line2 ?? line).length - 1
  return link
}

const stmt = /*#__PURE__*/ R.stmt<State>((s, text, cx) => {
  const r = REL.exec(text)
  if (r !== null) {
    cx.track("relationships", s.links.push(readRel(s, r, cx)) - 1)
    return
  }
  const [, id = "", meta = ""] = /^([\w.]+)@\{([^}]*)\}$/.exec(text) ?? []
  const b = s.bounds.get(id)
  if (b !== undefined) return dress(cx, b, "bound", meta)
  const n = s.nodes.get(id)
  if (n !== undefined) return dress(cx, n, n.actor === true ? "actor" : "use", meta)
  if (Array.some(s.links, (l) => l.id === id)) {
    return R.lossy(cx, `${Array.join([...R.metaOf(meta).keys()], ", ")} on ${id} is not kept`)
  }
  declare(s, cx, text, false)
})

const json = /*#__PURE__*/ R.rest<State>("json", (s, t, cx) => {
  const hit = /^([\w.]+)\s*@(\{[\s\S]*\})\s*(?::::\s*([\w,-]+))?$/.exec(String.trim(t))
  if (hit === null) return R.expected(cx, "json Id@{ ... }")
  const [, id = "", body = "", classes] = hit
  const r = decodeJsonObject(body)
  if (Result.isFailure(r)) return R.expected(cx, `a JSON object after ${id}@`)
  const d: Dat = { id, json: r.success }
  s.data.set(id, d)
  s.spans.set(`d:${id}`, cx.span)
  if (classes !== undefined) { for (const c of String.split(classes, ",")) R.classify(d, c) }
})

const note = /*#__PURE__*/ R.rest<State>("note for", (s, t, cx) => {
  const hit = /^("[^"]*"|[\w.]+)\s+([\s\S]+)$/.exec(String.trim(t))
  if (hit === null) return R.expected(cx, "note for Id \"text\"")
  const [, target = "", text = ""] = hit
  cx.track("notes", s.notes.push({ id: `note${s.notes.length}`, text: R.clean(text), for: idOf(target).id }) - 1)
})

const boundary: Grammar.Block<State, Scope> = {
  open: /*#__PURE__*/ R.rest<State, Scope>("systemBoundary", (s, rest, cx) => {
    const hit = DECL.exec(String.trim(rest))
    if (hit === null) return R.expected(cx, "a boundary's name")
    const [, raw = "", round, square, meta, s1, classes] = hit
    const { id, label } = idOf(raw)
    const b = R.ensure(s.bounds, id, () => (label === undefined ? { id } : { id, label }), s.spans, cx.span, `b:${id}`)
    const said = round ?? square
    if (said !== undefined && R.clean(said) !== id) b.label = R.clean(said)
    dress(cx, b, "bound", meta, s1, classes)
    cx.scope.id = id
  }),
  close: "end"
}

const finish = (s: State, cx: Cx): Model => {
  const all = Array.filter([...s.nodes.values()], (n) => !s.data.has(n.id) && !s.bounds.has(n.id))
  const actors = Array.map(Array.filter(all, (n) => n.actor === true), ({ actor: _, shape: __, ...a }) => a)
  const useCases = Array.map(Array.filter(all, (n) => n.actor !== true), ({ actor: _, kind: __, icon: ___, ...u }) => u)
  const boundaries = [...s.bounds.values()]
  const data = [...s.data.values()]
  const keyOf = (id: string) =>
    R.findKey([
      ["boundaries", boundaries],
      ["data", data],
      ["actors", actors],
      ["useCases", useCases],
      ["relationships", s.links]
    ], id)
  R.applyStyles(cx, s.styled, s.rules, keyOf)
  const notes = Array.map(
    s.notes,
    (n) => (n.for !== undefined && keyOf(n.for) === undefined ? { id: n.id, text: n.text } : n)
  )
  R.flushSpans(cx, "actors", actors, (a) => s.spans.get(`n:${a.id}`))
  R.flushSpans(cx, "useCases", useCases, (u) => s.spans.get(`n:${u.id}`))
  R.flushSpans(cx, "boundaries", boundaries, (b) => s.spans.get(`b:${b.id}`))
  R.flushSpans(cx, "data", data, (d) => s.spans.get(`d:${d.id}`))
  return {
    ...R.plainFront(s),
    ...(s.way !== undefined && { layout: { direction: s.way } }),
    ...(s.rules.length > 0 && { look: { rules: s.rules } }),
    ...(actors.length > 0 && { actors }),
    useCases,
    ...(boundaries.length > 0 && { boundaries }),
    ...(data.length > 0 && { data }),
    ...(notes.length > 0 && { notes }),
    relationships: s.links
  }
}

const KEYWORD = /^(actor|systemBoundary|end|json|note|for|class|classDef|style|direction|accTitle|accDescr)$/
const nameOf = (id: string) => (/^[\w.]+$/.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
const HEADS: Readonly<Record<End, string>> = { arrow: ">", none: "", circle: "o", cross: "x" }
const TAILS: Readonly<Record<End, string>> = { arrow: "<", none: "", circle: "o", cross: "x" }

type Decl = { readonly [K in "label" | "kind" | "icon" | "shape" | "stereotype" | "class"]?: string | undefined }
const decl = (p: Decl & { readonly id: string; readonly business?: boolean | undefined }, box = p.shape === "rect") => {
  const first: Array<string> = []
  if (p.kind !== undefined) first.push(`type: ${p.kind}`)
  if (p.business === true) first.push("business: true")
  if (p.icon !== undefined) first.push(`icon: ${R.quote(p.icon)}`)
  const said = p.label ?? (p.shape === "rect" ? p.id : undefined)
  const label = said === undefined ? "" : box ? `[${R.quote(said)}]` : `(${R.quote(said)})`
  return `${nameOf(p.id)}${label}${R.formatMeta({}, first)}` +
    `${p.stereotype ? ` <<${p.stereotype}>>` : ""}${p.class ? `:::${String.replace(p.class, / /g, ",")}` : ""}`
}

const lineOf = (m: Model) => (r: Look.Rule) => {
  const ids = new Set(
    Array.map([...(m.actors ?? []), ...m.useCases, ...(m.boundaries ?? []), ...(m.data ?? [])], (p) => p.id)
  )
  for (const l of m.relationships) if (l.id !== undefined) ids.add(l.id)
  const [key = ""] = r.when.ids ?? []
  const coll = Option.match(String.indexOf(key, "/"), { onNone: () => "", onSome: (at) => String.slice(key, 0, at) })
  return R.ruleLine(r, coll || "useCases", (id) => ids.has(id))
}

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void =>
  w.block("usecase-beta", () => {
    R.writeDescr(m, w)
    if (m.layout?.direction !== undefined) w.line(`direction ${m.layout.direction}`)
    const emitParts = (b?: string) => {
      for (const a of m.actors ?? []) if (a.boundary === b) w.line(`actor ${decl(a)}`)
      for (const u of m.useCases) if (u.boundary === b) w.line(decl(u))
    }
    emitParts()
    for (const b of m.boundaries ?? []) w.block(`systemBoundary ${decl(b, true)}`, () => emitParts(b.id), "end")
    for (const d of m.data ?? []) {
      const encoded = encodeJsonObject(d.json)
      const cls = d.class ? `:::${String.replace(d.class, / /g, ",")}` : ""
      w.line(`json ${nameOf(d.id)}@${Result.isSuccess(encoded) ? encoded.success : "{}"}${cls}`)
    }
    for (const n of m.notes ?? []) {
      if (n.for === undefined) R.lossy({ report }, `the note ${n.id} is for no part; it is not written`)
      else w.line(`note for ${nameOf(n.for)} ${R.quote(n.text)}`)
    }
    const emitRel = (r: Model["relationships"][number]) => {
      const from = nameOf(r.from)
      const to = nameOf(r.to)
      const at = r.id ? `${r.id}@` : ""
      if (r.type === "include" || r.type === "extend") {
        if (r.label !== undefined || (r.head ?? "arrow") !== "arrow" || r.tail !== undefined) {
          R.lossy({ report }, `the ${r.type} ${r.from}->${r.to} is written with its arrow alone`)
        }
        return w.line(`${from} ${at}..> : ${r.type} ${to}`)
      }
      const dashes = String.repeat("-", 1 + (r.length ?? 1))
      const head = r.type === "generalization" ? "|>" : HEADS[r.head ?? "arrow"]
      const line = r.label === undefined ? dashes : `-- ${R.quote(r.label)} ${dashes}`
      w.line(`${from} ${at}${TAILS[r.tail ?? "none"]}${line}${head} ${to}`)
    }
    Array.forEach(m.relationships, emitRel)
    R.emitClasses(m.relationships, w.line)
    for (const l of R.carry(m.look, lineOf(m)).lines) w.line(l)
  })

/** The use case grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State, Scope>({
  keyword: "usecase-beta",
  init,
  header: /*#__PURE__*/ R.header("usecase-beta"),
  patterns: [
    /*#__PURE__*/ R.direction((s, d) => void (s.way = d)),
    /*#__PURE__*/ R.rest("actor", (s, t, cx) => declare(s, cx, t, true)),
    json,
    note,
    /*#__PURE__*/ R.classDefLine("useCases", (s) => s.rules),
    /*#__PURE__*/ R.classLine((s, id, name) => {
      const p = s.nodes.get(id) ?? s.bounds.get(id) ?? s.data.get(id)
      if (p !== undefined) return R.classify(p, name)
      const link = Array.findFirst(s.links, (l) => l.id === id)
      if (Option.isSome(link)) R.classify(link.value, name)
    }),
    /*#__PURE__*/ R.deferStyle((s) => s.styled),
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    stmt
  ],
  blocks: [boundary],
  finish,
  writeFront: (m) => R.graphFront(m, "useCases", () => false, undefined, lineOf(m)),
  write
})

export const mermaid = /*#__PURE__*/ Mermaid.make(UseCaseDiagram, grammar)
