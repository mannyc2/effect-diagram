/**
 * Agent flow, part 4 of 4: the Mermaid grammar and codec (`agentflow-beta`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { AgentFlow } from "./index.ts"
import { Kind } from "./model.ts"
import type { AgentFlow as Model } from "./model.ts"

type Step = R.Mut<Model["steps"][number]>
type Flow = R.Mut<NonNullable<Model["flows"]>[number]>
type Line = R.Mut<Model["lines"][number]>
const init = () => ({
  ...R.graphHead(),
  steps: new Map<string, Step>(),
  flows: new Map<string, Flow>(),
  owner: new Map<string, string>(),
  lines: R.arr<Line>(),
  dirs: R.arr<Layout.Rule>(),
  styled: R.arr<readonly [string, Look.Style]>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

const KEYWORD = "agentflow-beta"
const NAME = `[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*(?:-[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*)*`
const NODE = `(${NAME})(?:\\s*\\[\\s*("[^"]*"|[^\\]]*?)\\s*\\])?(?:\\s*@\\{([^}]*)\\})?(?:\\s*:::\\s*([\\w,-]+))?`
const LINK = /*#__PURE__*/ new RegExp(
  `\\s*${NODE}(?:\\s*(?:(\\w+)@)?(?:--(?:\\s+|(?=[^-xo>\\s]))("[^"]*"|[^"\\s][^"]*?)\\s*)?` +
    `(-{2,}[>xo]?|-\\.+-[>xo]?|={2,}[>xo]?)(?:\\s*\\|("[^"]*"|[^|]*)\\|)?)?`,
  "uy"
)
const WHOLE = /*#__PURE__*/ new RegExp(`^\\s*${NODE}\\s*$`, "u")
const ID = /*#__PURE__*/ new RegExp(`^${NAME}$`, "u")
const isKind = /*#__PURE__*/ Schema.is(Kind)

const declare = (
  s: State,
  cx: Cx,
  id: string,
  label?: string,
  meta = "",
  classes?: string,
  kind?: Step["kind"]
): string => {
  const seen = cx.blocks.at(-1)?.state["seen"]
  if (seen instanceof Set) seen.add(id)
  const f = s.flows.get(id)
  const p: Step = f ?? R.ensure(s.steps, id, () => ({ id }), s.spans, cx.span, `s:${id}`)
  if (kind !== undefined) p.kind = kind
  if (label !== undefined) p.label = R.clean(label)
  if (meta !== "") {
    for (const [k, v] of R.metaOf(meta)) {
      if (k === "label") p.label = v
      else if (k === "view" && v === "collapsed" && f !== undefined) f.collapsed = true
      else if (k === "shape" && f === undefined) {
        if (isKind(v)) p.kind = v
        else R.lossy(cx, `the shape ${v} of ${id} is drawn as a task`)
      } else p.meta = { ...p.meta, [k]: v }
    }
  }
  if (classes !== undefined) { for (const c of String.split(classes, ",")) R.classify(p, c) }
  return id
}

const link = (from: string, arrow: string, id?: string, said?: string): Line => ({
  from,
  to: "",
  ...(id === undefined ? {} : { id }),
  ...(String.endsWith(arrow, "x")
    ? { kind: "failure" as const }
    : /[>o]$/.test(arrow)
    ? {}
    : { kind: "reference" as const }),
  ...(said === undefined ? {} : { label: R.clean(said) })
})

const stmt = /*#__PURE__*/ R.stmt<State>((s, text, cx) => {
  const [, id = "", meta] = /^\s*(\w+)@\{([^}]*)\}\s*$/.exec(text) ?? []
  if (meta !== undefined && !s.flows.has(id) && !s.steps.has(id) && Array.some(s.lines, (l) => l.id === id)) {
    return R.lossy(cx, `${Array.join([...R.metaOf(meta).keys()], ", ")} on the line ${id} is not kept`)
  }
  let [cur, at]: [Line | undefined, number] = [undefined, 0]
  do {
    LINK.lastIndex = at
    const hit = LINK.exec(text)
    if (hit === null) return R.expected(cx, `a step, found "${String.trim(String.slice(text, at))}"`)
    const [, raw = "", label, m, classes, lid, said, arrow, piped] = hit
    const name = declare(s, cx, raw, label, m, classes)
    if (cur !== undefined) cx.track("lines", s.lines.push({ ...cur, to: name }) - 1)
    cur = arrow === undefined ? undefined : link(name, arrow, lid, said ?? piped)
    at = LINK.lastIndex
  } while (cur !== undefined)
  if (String.trim(String.slice(text, at)) !== "") {
    R.expected(cx, `a line, found "${String.trim(String.slice(text, at))}"`)
  }
})

const openFlow = (s: State, cx: Cx, id: string, shared?: true): string => {
  const parent = cx.blocks.at(-2)?.state["id"]
  const f = R.ensure(
    s.flows,
    id,
    () => (typeof parent === "string" ? { id, parent } : { id }),
    s.spans,
    cx.span,
    `f:${id}`
  )
  if (shared) f.shared = true
  Object.assign(cx.blocks.at(-1)?.state ?? {}, { id, seen: new Set<string>() })
  return id
}

const closed = /*#__PURE__*/ R.closeOwner<State>((s) => s.owner)
const flowBlock: Grammar.Block<State> = {
  open: /*#__PURE__*/ R.rest("flow", (s, t, cx) => {
    const hit = WHOLE.exec(t)
    if (hit === null) return R.expected(cx, "flow id[\"label\"]")
    const [, id = "", label, meta, classes] = hit
    declare(s, cx, openFlow(s, cx, id), label, meta, classes)
  }),
  close: "end",
  closed
}
const globalBlock: Grammar.Block<State> = {
  open: {
    pattern: "global",
    read: (s, _, cx) => {
      // Every `global` block opens the one shared flow.
      const shared = Array.findFirst([...s.flows.values()], (f) => f.shared === true)
      openFlow(s, cx, Option.match(shared, { onNone: () => "global", onSome: (f) => f.id }), true)
    }
  },
  close: "end",
  closed
}

const keyOf = (m: Pick<Model, "steps" | "flows" | "lines">, id: string) =>
  R.findKey([["flows", m.flows], ["steps", m.steps], ["lines", m.lines]], id)

const finish = (s: State, cx: Cx): Model => {
  const flows = [...s.flows.values()]
  const steps = Array.flatMap([...s.steps.values()], (p): Array<Step> => {
    const flow = s.owner.get(p.id)
    return s.flows.has(p.id) ? [] : flow === undefined ? [p] : [{ ...p, flow }]
  })
  R.applyStyles(cx, s.styled, s.rules, (id) => keyOf({ steps, flows, lines: s.lines }, id))
  R.flushSpans(cx, "steps", steps, (p) => s.spans.get(`s:${p.id}`))
  R.flushSpans(cx, "flows", flows, (f) => s.spans.get(`f:${f.id}`))
  const layout = R.defined({ direction: s.way, rules: s.dirs.length > 0 ? s.dirs : undefined })
  return {
    ...R.plainFront(s),
    ...(layout && { layout }),
    ...(s.rules.length > 0 && { look: { rules: s.rules } }),
    steps,
    ...(flows.length > 0 && { flows }),
    lines: s.lines
  }
}

const ARROWS = { sequence: "-->", reference: "-.-", failure: "--x" } as const
const lineOf = (m: Model) => (r: Look.Rule) => R.multiRuleLine(r, "steps", (id) => keyOf(m, id))

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void => {
  const dir = m.layout?.direction
  w.block(`${KEYWORD}${dir === undefined ? "" : ` ${dir}`}`, () => {
    const [flows, dirs] = [m.flows ?? [], R.groupDirs(m.layout?.rules, m.flows)]
    const label = (
      p: { readonly label?: string | undefined }
    ) => (p.label === undefined ? "" : `[${R.quote(p.label)}]`)
    R.writeDescr(m, w)
    for (const p of [...m.steps, ...flows]) {
      if (!ID.test(p.id)) R.unsupported(report, `the id ${p.id} does not read back in Mermaid`)
    }
    const emitStep = (p: Model["steps"][number]) => {
      if (Array.some(flows, (f) => f.id === p.id)) R.unsupported(report, `the step ${p.id} shares its id with a flow`)
      if (p.kind !== "connector") {
        return w.line(`${p.id}${label(p)}${R.formatMeta(p.meta, p.kind ? [`shape: ${p.kind}`] : [])}`)
      }
      w.line(`connector ${p.id}${label(p)}`)
      if (p.meta !== undefined) w.line(`${p.id}${R.formatMeta(p.meta)}`)
    }
    Array.forEach(m.steps, emitStep)
    const order: Array<string> = []
    const emitTree = (parent?: string): void => {
      for (const f of flows) {
        if (f.parent !== parent) continue
        order.push(f.id)
        if (f.shared === true && (f.id !== "global" || f.label !== undefined)) {
          R.lossy({ report }, `the shared flow ${f.id} is written as Mermaid's global, unnamed`)
        }
        w.block(f.shared === true ? "global" : `flow ${f.id}${label(f)}`, () => {
          for (const r of dirs) if (r._tag === "Group" && r.group === f.id) w.line(`direction ${r.direction ?? "TB"}`)
          for (const p of m.steps) if (p.flow === f.id) w.line(p.id)
          emitTree(f.id)
        }, "end")
      }
    }
    emitTree()
    if (Array.join(order, " ") !== Array.join(Array.map(flows, (f) => f.id), " ")) {
      R.lossy({ report }, "flows are written as a tree")
    }
    for (const f of flows) {
      const said = R.formatMeta(f.meta, f.collapsed === true ? ["view: \"collapsed\""] : [])
      if (said !== "") w.line(`${f.id}${said}`)
    }
    for (const l of m.lines) {
      if (l.id !== undefined && !/^\w+$/.test(l.id)) {
        R.unsupported(report, `the line id ${l.id} does not read back in Mermaid`)
      }
      w.line(
        `${l.from} ${l.id ? `${l.id}@` : ""}${ARROWS[l.kind ?? "sequence"]}${
          l.label === undefined ? "" : `|${R.quote(l.label)}|`
        } ${l.to}`
      )
    }
    R.emitClasses(
      [...m.steps, ...flows, ...m.lines],
      w.line,
      () => R.unsupported(report, "a line without an id cannot carry a class in Mermaid")
    )
    for (const l of R.carry(m.look, lineOf(m)).lines) w.line(l)
  })
}

/** The agent flow grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: KEYWORD,
  init,
  header: /*#__PURE__*/ R.directedHeader([KEYWORD], (s, d) => void (s.way = d)),
  patterns: [
    /*#__PURE__*/ R.direction((s, d, cx) => {
      const group = cx.blocks.at(-1)?.state["id"]
      if (typeof group === "string") s.dirs.push({ _tag: "Group", group, direction: d })
      else s.way = d
    }),
    /*#__PURE__*/ R.rest("connector", (s, t, cx) => {
      const hit = WHOLE.exec(t)
      if (hit === null) return R.expected(cx, "connector id[\"label\"]")
      const [, id = "", label, meta, classes] = hit
      declare(s, cx, id, label, meta, classes, "connector")
    }),
    /*#__PURE__*/ R.classDefLine("steps", (s) => s.rules),
    /*#__PURE__*/ R.classLine((s, id, name) => {
      const p = s.flows.get(id) ?? s.steps.get(id)
      if (p !== undefined) return R.classify(p, name)
      const line = Array.findFirst(s.lines, (l) => l.id === id)
      if (Option.isSome(line)) R.classify(line.value, name)
    }),
    /*#__PURE__*/ R.deferStyle((s) => s.styled),
    /*#__PURE__*/ R.skipLine("click"),
    /*#__PURE__*/ R.skipLine("linkStyle"),
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    stmt
  ],
  blocks: [flowBlock, globalBlock],
  finish,
  readFront: (m, path, value) => {
    const at = /^config\.agentflow\.(node|rank)Spacing$/.exec(path)?.[1]
    if (at === undefined || typeof value !== "number") return undefined
    const layout: Layout.Settings = m.layout ?? {}
    return { ...m, layout: { ...layout, spacing: { ...layout.spacing, [at]: value } } }
  },
  writeFront: (m) => {
    const dirs = R.groupDirs(m.layout?.rules, m.flows)
    const { layout = {}, ...front } = R.graphFront(m, "steps", () => false, (r) => dirs.includes(r), lineOf(m))
    const { spacing: { node, rank, ...spacing } = {}, ...rest } = layout
    const agentflow = R.defined({ nodeSpacing: node, rankSpacing: rank })
    return {
      ...front,
      ...(agentflow && { config: { agentflow } }),
      layout: R.defined({ ...rest, spacing: R.defined(spacing) })
    }
  },
  write
})

export const mermaid = /*#__PURE__*/ Mermaid.make(AgentFlow, grammar)
