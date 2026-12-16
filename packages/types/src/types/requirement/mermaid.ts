/**
 * Requirement diagram, part 4 of 4: the Mermaid grammar and codec (`requirementDiagram`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { RequirementDiagram } from "./index.ts"
import type { RequirementDiagram as Model } from "./model.ts"

type Req = R.Mut<Model["requirements"][number]>
type El = R.Mut<NonNullable<Model["elements"]>[number]>
type Kind = NonNullable<Req["kind"]>
const init = () => ({
  ...R.graphHead(),
  reqs: new Map<string, Req>(),
  els: new Map<string, El>(),
  links: R.arr<Model["relations"][number]>()
})
type State = ReturnType<typeof init>
/** An open requirement's or element's scope: its id, and whether it is an element. */
type Scope = { readonly id: string; readonly el: boolean }
type Cx = Grammar.Context<State, Scope>

// dprint-ignore: a table
const KINDS: Readonly<Record<string, Kind>> = {
  requirement: "requirement", functionalRequirement: "functional", interfaceRequirement: "interface",
  performanceRequirement: "performance", physicalRequirement: "physical", designConstraint: "design-constraint"
}
const RISKS = ["low", "medium", "high"] as const
const WAYS = ["analysis", "demonstration", "inspection", "test"] as const
const TYPES = ["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"] as const
const REL = /^("[^"]*"|\w[^:,{<>=\-"]*?)\s*(?:-\s*(\w+)\s*->|<-\s*(\w+)\s*-)\s*("[^"]*"|\w[^:,{<>=\-"]*?)\s*$/
const CLASSED = /^("[^"]*"|\w[^:,{<>=\-"]*?)\s*:::\s*(.+)$/
const KEYWORD =
  /^(\w+requirement|requirement(diagram)?|designconstraint|element|id|text|risk|verifymethod|type|docref|low|medium|high|analysis|demonstration|inspection|test|contains|copies|derives|satisfies|verifies|refines|traces|style|classdef|class|title)$/i

const idOf = (raw: string) => R.idOf(String.trim(raw), "requirement")
const nameOf = (id: string) => (/^\w+$/.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
const wordOf = (k: Kind | undefined) =>
  Option.getOrElse(Array.findFirst(Record.keys(KINDS), (w) => KINDS[w] === k), () => "requirement")
/** The word of `list` that `word` is, in any case; else the line fails. */
const oneOf = <A extends string>(list: ReadonlyArray<A>, word: string, what: string, cx: Cx): A | undefined =>
  Option.getOrElse(
    Array.findFirst(list, (w) => w === String.toLowerCase(word)),
    () => R.expected(cx, `${what}, found "${word}"`)
  )
const classify = (s: State, ids: string, names: string): void => {
  for (const id of Array.map(String.split(ids, ","), (raw) => idOf(raw).id)) {
    const p = s.reqs.get(id) ?? s.els.get(id)
    if (p) { for (const name of String.split(names, ",")) R.classify(p, String.trim(name)) }
  }
}
const lineOf = (m: Model) => (r: Look.Rule) =>
  R.multiRuleLine(
    r,
    "requirements",
    (id) => R.findKey([["requirements", m.requirements], ["elements", m.elements]], id)
  )

const finish = (s: State, cx: Cx): Model => {
  const requirements = [...s.reqs.values()]
  const elements = [...s.els.values()]
  R.flushSpans(cx, "requirements", requirements, (r) => s.spans.get(`r:${r.id}`))
  R.flushSpans(cx, "elements", elements, (e) => s.spans.get(`e:${e.id}`))
  return {
    ...R.plainFront(s),
    ...(s.way ? { layout: { direction: s.way } } : {}),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    requirements,
    ...(elements.length === 0 ? {} : { elements }),
    relations: s.links
  }
}

/** The requirement diagram grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model, State, Scope>({
    keyword: "requirementDiagram",
    init,
    header: R.header("requirementDiagram"),
    patterns: [
      R.direction((s, d) => void (s.way = d)),
      R.classDefLine("requirements", (s) => s.rules),
      R.rest("style", (s, t, cx) => {
        const [ids, ...css] = String.split(String.trim(t), /\s+/)
        const set = R.styleOf(Array.join(css, " "), cx)
        for (const { id } of Array.map(String.split(ids, ","), (raw) => idOf(String.trim(raw)))) {
          const coll = s.reqs.has(id) ? "requirements" : s.els.has(id) ? "elements" : undefined
          if (!coll) break
          s.rules.push({ when: { ids: [`${coll}/${id}`] }, set })
        }
      }),
      R.rest("class", (s, t) => {
        const [ids, names = ""] = String.split(String.trim(t), /\s+/)
        classify(s, ids, names)
      }),
      R.accTitle(),
      R.accDescr(),
      R.stmt((s, text, cx) => {
        const r = REL.exec(text)
        if (!r) {
          const hit = CLASSED.exec(text)
          return hit
            ? classify(s, hit[1] ?? "", hit[2] ?? "")
            : R.expected(cx, `a relation, found "${String.slice(text, 0, 32)}"`)
        }
        const [, a = "", ahead, back, b = ""] = r
        const type = oneOf(TYPES, ahead ?? back ?? "", "a relation", cx)
        if (!type) return
        const x = idOf(a).id
        const y = idOf(b).id
        cx.track(
          "relations",
          s.links.push(ahead === undefined ? { from: y, to: x, type } : { from: x, to: y, type }) - 1
        )
      })
    ],
    blocks: [{
      open: {
        pattern: "{kind:Word} {rest:Rest}{",
        slots: { kind: { _tag: "Word", of: Record.keys(KINDS).concat("element") } },
        read: (s, v, cx) => {
          const hit = /^("[^"]*"|[^:]+?)\s*(?::::\s*(.+))?$/.exec(String.trim(globalThis.String(v["rest"])))
          if (!hit) return R.expected(cx, "a name before `{`")
          const { id, label } = idOf(hit[1] ?? "")
          const kind = KINDS[globalThis.String(v["kind"])]
          const at = label === undefined ? { id } : { id, label }
          if (kind === undefined) R.ensure(s.els, id, () => at, s.spans, cx.span, `e:${id}`)
          else {R.ensure(
              s.reqs,
              id,
              () => (kind === "requirement" ? at : { ...at, kind }),
              s.spans,
              cx.span,
              `r:${id}`
            )}
          cx.scope.id = id
          cx.scope.el = kind === undefined
          if (hit[2] !== undefined) classify(s, id, hit[2])
        }
      },
      close: "}",
      body: [{
        pattern: "{k:Word}: {v:Rest}",
        slots: { k: { _tag: "Word", of: ["id", "text", "risk", "verifymethod", "type", "docref"] } },
        read: (s, v, cx) => {
          const k = globalThis.String(v["k"])
          const said = R.clean(globalThis.String(v["v"]))
          const id = cx.scope.id ?? ""
          const bad = (what: string) => R.expected(cx, `a field of ${what}, found "${k}"`)
          if (cx.scope.el === true) {
            const e = s.els.get(id)
            if (e && k === "type") return void (e.type ??= said)
            if (e && k === "docref") return void (e.reference ??= said)
            return bad("an element")
          }
          const r = s.reqs.get(id)
          if (!r) return bad("a requirement")
          const setOpt = <T>(cur: T | undefined, next: T | undefined, put: (v: T) => void) => {
            if (cur === undefined && next !== undefined) put(next)
          }
          switch (k) {
            case "id":
              return void (r.number ??= said)
            case "text":
              return void (r.text ??= said)
            case "risk":
              return setOpt(r.risk, oneOf(RISKS, said, "a risk", cx), (x) => (r.risk = x))
            case "verifymethod":
              return setOpt(r.verification, oneOf(WAYS, said, "a way to verify", cx), (x) => (r.verification = x))
            default:
              return bad("a requirement")
          }
        }
      }]
    }],
    lines: R.braced,
    ignoreCase: true,
    finish,
    writeFront: (m) => R.graphFront(m, "requirements", () => false, undefined, lineOf(m)),
    write: (m, w, report) =>
      w.block("requirementDiagram", () => {
        const head = (p: { readonly id: string; readonly label?: string | undefined }) => {
          const back = p.label !== undefined && !String.includes(p.label, "\"") && idOf(p.label).id === p.id
          if (p.label !== undefined && !back) R.lossy({ report }, `the label of ${p.id} is not kept`)
          return back ? `"${p.label}"` : nameOf(p.id)
        }
        const emit = (list: ReadonlyArray<readonly [string, string | undefined, boolean?]>) => () => {
          for (const [k, v, word] of list) if (v !== undefined) w.line(`${k}: ${word ? v : R.quote(v)}`)
        }
        R.writeDescr(m, w)
        if (m.layout?.direction) w.line(`direction ${m.layout.direction}`)
        for (const r of m.requirements) {
          w.block(
            `${wordOf(r.kind)} ${head(r)} {`,
            emit([["id", r.number], ["text", r.text], ["risk", r.risk, true], ["verifymethod", r.verification, true]]),
            "}"
          )
        }
        for (const e of m.elements ?? []) {
          w.block(`element ${head(e)} {`, emit([["type", e.type], ["docref", e.reference]]), "}")
        }
        for (const r of m.relations) {
          w.line(`${nameOf(r.from)} - ${r.type} -> ${nameOf(r.to)}`)
        }
        for (const p of [...m.requirements, ...(m.elements ?? [])]) {
          if (p.class !== undefined) w.line(`class ${nameOf(p.id)} ${Array.join(String.split(p.class, " "), ",")}`)
        }
        for (const l of R.carry(m.look, lineOf(m)).lines) w.line(l)
      })
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(RequirementDiagram, grammar)
