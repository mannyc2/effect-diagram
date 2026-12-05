/**
 * Requirement diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `requirementDiagram`, `direction`, requirements (`requirement`, `functionalRequirement`,
 * `interfaceRequirement`, `performanceRequirement`, `physicalRequirement` or `designConstraint`, a name, classes after
 * `:::`, a body of `id:`, `text:`, `risk:` and `verifymethod:`), elements (`element`, a body of `type:` and `docref:`),
 * relations (`a - satisfies -> b`, or `b <- satisfies - a`), `a:::class`, `classDef`, `class`, `style`, `accTitle` and
 * `accDescr`; keywords in any case. A quoted name an id cannot hold keeps its text as the label. As Mermaid has it, of
 * a field given twice the first counts, and `class`, `:::` and `style` lines style the parts named before them, a
 * `style` line up to its first name that is none.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { RequirementDiagram } from "./index.ts"
import type { RequirementDiagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Req = Mut<Model["requirements"][number]>
type El = Mut<NonNullable<Model["elements"]>[number]>
type Kind = NonNullable<Req["kind"]>
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>

/** What a read keeps besides the model: requirements and elements by id as declared, the rest in line order. */
interface State {
  readonly reqs: Map<string, Req>
  readonly els: Map<string, El>
  readonly links: Array<Model["relations"][number]>
  readonly rules: Array<Look.Rule>
  way?: Layout.Direction | undefined
}
const stateOf = /*#__PURE__*/ R.state<State>(() => ({
  reqs: new Map(),
  els: new Map(),
  links: [],
  rules: []
}))

// dprint-ignore: a table
const KINDS: Readonly<Record<string, Kind>> = {
  requirement: "requirement", functionalRequirement: "functional", interfaceRequirement: "interface",
  performanceRequirement: "performance", physicalRequirement: "physical", designConstraint: "design-constraint"
}
const [RISKS, WAYS] = [["low", "medium", "high"], ["analysis", "demonstration", "inspection", "test"]] as const
const TYPES = ["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"] as const
/** A relation: name, the type of `a - type -> b`, the type of `a <- type - b`, name. */
const REL = /^("[^"]*"|\w[^:,{<>=\-"]*?)\s*(?:-\s*(\w+)\s*->|<-\s*(\w+)\s*-)\s*("[^"]*"|\w[^:,{<>=\-"]*?)\s*$/
const CLASSED = /^("[^"]*"|\w[^:,{<>=\-"]*?)\s*:::\s*(.+)$/

const idOf = (raw: string) => R.idOf(raw.trim(), "requirement")
const oneOf = <A extends string>(list: ReadonlyArray<A>, word: string, what: string): A =>
  list.find((w) => w === word.toLowerCase()) ?? R.fail(`${what}, found "${word}"`)
/** Each class named given to each part named that lines declared before. */
const classify = (s: State, ids: string, names: string): void => {
  const parts = ids.split(",").map((raw) => idOf(raw).id).flatMap((id) => s.reqs.get(id) ?? s.els.get(id) ?? [])
  for (const p of parts) for (const name of names.split(",")) R.classify(p, name.trim())
}

/** A statement: a relation, or a part's classes. */
const statement = (text: string, cx: Cx): void => {
  const s = stateOf(cx)
  const r = REL.exec(text)
  if (r === null) {
    const [, ids = "", names = ""] = CLASSED.exec(text) ?? R.fail(`a relation, found "${text.slice(0, 32)}"`)
    return classify(s, ids, names)
  }
  const [, a = "", ahead, back, b = ""] = r
  const [type, x, y] = [oneOf(TYPES, ahead ?? back ?? "", "a relation"), idOf(a).id, idOf(b).id]
  s.links.push(ahead === undefined ? { from: y, to: x, type } : { from: x, to: y, type })
}

const header = /*#__PURE__*/ R.header<Model>("requirementDiagram")
const direction = /*#__PURE__*/ R.direction<Model>((cx, d) => (stateOf(cx).way = d))
const { classDef } = /*#__PURE__*/ R.looks<Model>("requirements", (cx) => stateOf(cx).rules)
const style = /*#__PURE__*/ R.rest<Model>("style", (m, t, cx) => {
  const s = stateOf(cx)
  const [ids = "", ...css] = t.trim().split(/\s+/)
  const set = R.styleOf(css.join(" "), cx)
  for (const { id } of ids.split(",").map((raw) => idOf(raw.trim()))) {
    const coll = s.reqs.has(id) ? "requirements" : s.els.has(id) ? "elements" : undefined
    if (coll === undefined) break
    s.rules.push({ when: { ids: [`${coll}/${id}`] }, set })
  }
  return m
})
const classLine = /*#__PURE__*/ R.rest<Model>("class", (m, t, cx) => {
  const [ids = "", names = ""] = t.trim().split(/\s+/)
  return (classify(stateOf(cx), ids, names), m)
})
const stmt = /*#__PURE__*/ R.stmt<Model>(statement)
const accTitle = /*#__PURE__*/ R.accTitle<Model>()
const accDescr = /*#__PURE__*/ R.accDescr<Model>()

const setElement = (e: El | undefined, k: string, said: string): boolean => {
  if (e === undefined) return false
  if (k === "type") e.type ??= said
  else if (k === "docref") e.reference ??= said
  else return false
  return true
}
const setReq = (r: Req | undefined, k: string, said: string): boolean => {
  if (r === undefined) return false
  if (k === "id") r.number ??= said
  else if (k === "text") r.text ??= said
  else if (k === "risk") r.risk ??= oneOf(RISKS, said, "a risk")
  else if (k === "verifymethod") r.verification ??= oneOf(WAYS, said, "a way to verify")
  else return false
  return true
}

/** A body's line: `text: ...`, the first of a field counting. */
const field: P = {
  pattern: "{k:Word}: {v:Rest}",
  slots: { k: { _tag: "Word", of: ["id", "text", "risk", "verifymethod", "type", "docref"] } },
  read: (m, v, cx) => {
    const [{ reqs, els }, at] = [stateOf(cx), cx.blocks.at(-1)?.state ?? {}]
    const [k, said, el, id] = [String(v["k"]), R.clean(String(v["v"])), at["el"] === true, String(at["id"])]
    if (!(el ? setElement(els.get(id), k, said) : setReq(reqs.get(id), k, said))) {
      R.fail(`a field of ${el ? "an element" : "a requirement"}, found "${k}"`)
    }
    return m
  }
}
/** `requirement name:::class {` or `element name {`, its fields to `}`. */
const part: Grammar.Block<Model> = {
  open: {
    pattern: "{kind:Word} {rest:Rest}{",
    slots: { kind: { _tag: "Word", of: /*#__PURE__*/ Object.keys(KINDS).concat("element") } },
    read: (m, v, cx) => {
      const s = stateOf(cx)
      const [, raw = "", names] = /^("[^"]*"|[^:]+?)\s*(?::::\s*(.+))?$/.exec(String(v["rest"]).trim()) ??
        R.fail("a name before `{`")
      const { id, label } = idOf(raw)
      const [kind, at] = [KINDS[String(v["kind"])], label === undefined ? { id } : { id, label }]
      if (kind === undefined && !s.els.has(id)) s.els.set(id, at)
      if (kind !== undefined && !s.reqs.has(id)) s.reqs.set(id, kind === "requirement" ? at : { ...at, kind })
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id, el: kind === undefined })
      if (names !== undefined) classify(s, id, names)
      return m
    }
  },
  close: "}",
  dividers: [field]
}

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  return {
    ...m,
    ...(s.way === undefined ? {} : { layout: { direction: s.way } }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    requirements: [...s.reqs.values()],
    ...(s.els.size === 0 ? {} : { elements: [...s.els.values()] }),
    relations: s.links
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const wordOf = (k: Kind | undefined) => Object.keys(KINDS).find((w) => KINDS[w] === k) ?? "requirement"
// Words Mermaid's lexer takes for keywords wherever they stand alone, so a name that is one goes in quotes.
const KEYWORD =
  /^(\w+requirement|requirement(diagram)?|designconstraint|element|id|text|risk|verifymethod|type|docref|low|medium|high|analysis|demonstration|inspection|test|contains|copies|derives|satisfies|verifies|refines|traces|style|classdef|class|title)$/i
const nameOf = (id: string) => (/^\w+$/.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  /** A part's name: the label in quotes when it reads back to the id, else the id. */
  const head = (p: { readonly id: string; readonly label?: string | undefined }) => {
    const back = p.label !== undefined && !p.label.includes("\"") && idOf(p.label).id === p.id
    if (p.label !== undefined && !back) R.lossy({ report }, `the label of ${p.id} is not kept`)
    return `${back ? `"${p.label}"` : nameOf(p.id)} `
  }
  const fields = (list: ReadonlyArray<readonly [string, string | undefined, boolean?]>): Array<Row> =>
    list.flatMap((
      [k, v, word]
    ) => (v === undefined ? [] : [{ pattern: fieldRow, values: { k, v: word ? v : R.quote(v) } }]))
  const lines: Array<Row> = []
  if (m.description !== undefined && !m.description.includes("\n")) lines.push(say(`accDescr: ${m.description}`))
  if (m.layout?.direction !== undefined) lines.push({ pattern: direction, values: { d: m.layout.direction } })
  for (const r of m.requirements) {
    const [risk, verify] = [["risk", r.risk, true], ["verifymethod", r.verification, true]] as const
    const children = fields([["id", r.number], ["text", r.text], risk, verify])
    lines.push({ pattern: part.open, values: { kind: wordOf(r.kind), rest: head(r) }, children })
  }
  for (const e of m.elements ?? []) {
    const children = fields([["type", e.type], ["docref", e.reference]])
    lines.push({ pattern: part.open, values: { kind: "element", rest: head(e) }, children })
  }
  for (const r of m.relations) lines.push(say(`${nameOf(r.from)} - ${r.type} -> ${nameOf(r.to)}`))
  for (const p of [...m.requirements, ...(m.elements ?? [])]) {
    if (p.class !== undefined) lines.push(say(`class ${nameOf(p.id)} ${p.class.split(" ").join(",")}`))
  }
  for (const l of R.carry(m.look, lineOf(m)).lines) lines.push(say(l))
  return [{ pattern: header, values: { kw: "requirementDiagram" }, children: lines }]
}
/** A look rule as a `classDef` or `style` line, for requirements or elements. */
const lineOf = (m: Model) => (r: Look.Rule) =>
  R.ruleLine(r, "requirements", (id) => m.requirements.some((x) => x.id === id)) ??
    R.ruleLine(r, "elements", (id) => (m.elements ?? []).some((x) => x.id === id))
const fieldRow: P = { pattern: "{k:Word}: {v:Rest}", slots: {}, read: (m) => m }

/** The requirement diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "requirementDiagram",
  empty: () => ({ requirements: [], relations: [] }),
  patterns: [header, direction, classDef, style, classLine, accTitle, accDescr, stmt],
  blocks: [part],
  lines: R.braced,
  ignoreCase: true,
  finish,
  writeFront: (m) => ({ ...R.front(m, "requirements", () => false), look: R.carry(m.look, lineOf(m)).look }),
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(RequirementDiagram, grammar)
