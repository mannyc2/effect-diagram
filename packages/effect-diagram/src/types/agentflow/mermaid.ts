/**
 * Agent flow, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: `agentflow-beta` and its direction; steps (`id`, `id["label"]`, then `@{ shape, label, ... }` and
 * `:::classes`), alone or in chains of lines (`-->` follows, `-.-` or `---` reads, `--x` fails to; a label as
 * `-- text -->` or `|text|`, `id@` before the line); `connector id["label"]`; `flow id["label"]` and `global` blocks
 * to `end`, a `direction` line inside; `id@{ ... }` on a step or flow named before (`view: "collapsed"` folds a flow);
 * `classDef`, `class`, `style`, `accTitle` and `accDescr`; and `config.agentflow`'s spacing in front matter. A step
 * is in the first flow to close that names it, as in Mermaid's flowchart, and a name that is a flow's is that flow;
 * the other keys of `@{ ... }` are kept as written. Lossy: `click`, `linkStyle`, a line's meta, shapes no kind is for.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { AgentFlow } from "./index.ts"
import { Kind } from "./model.ts"
import type { AgentFlow as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Step = Mut<Model["steps"][number]>
type Flow = Mut<NonNullable<Model["flows"]>[number]>
type Line = Mut<Model["lines"][number]>
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>

/** What a read keeps besides the model: parts by id as first named, the flow that holds each, styles by id. */
class State {
  readonly steps = new Map<string, Step>()
  readonly flows = new Map<string, Flow>()
  readonly owner = new Map<string, string>()
  readonly lines: Array<Line> = []
  readonly rules: Array<Look.Rule> = []
  readonly dirs: Array<Layout.Rule> = []
  readonly styled: Array<readonly [string, Look.Style]> = []
  way?: Layout.Direction
}
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  return s instanceof State ? s : Object.assign(cx.state, { s: new State() }).s
}

const KEYWORD = "agentflow-beta"
const NAME = `[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*(?:-[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*)*`
/** A step or a flow: name, `["label"]`, `@{ meta }`, `:::classes`. */
const NODE = `(${NAME})(?:\\s*\\[\\s*("[^"]*"|[^\\]]*?)\\s*\\])?(?:\\s*@\\{([^}]*)\\})?(?:\\s*:::\\s*([\\w,-]+))?`
/** A link of a chain: a step, then perhaps a line: its id, a label between dashes, the line, a label in pipes. */
const LINK = /*#__PURE__*/ new RegExp(
  `\\s*${NODE}(?:\\s*(?:(\\w+)@)?(?:--(?:\\s+|(?=[^-xo>\\s]))("[^"]*"|[^"\\s][^"]*?)\\s*)?` +
    `(-{2,}[>xo]?|-\\.+-[>xo]?|={2,}[>xo]?)(?:\\s*\\|("[^"]*"|[^|]*)\\|)?)?`,
  "uy"
)
const WHOLE = /*#__PURE__*/ new RegExp(`^\\s*${NODE}\\s*$`, "u")
const ID = /*#__PURE__*/ new RegExp(`^${NAME}$`, "u")
const isKind = /*#__PURE__*/ Schema.is(Kind)

/** `key: value` pairs of `@{ ... }`, quotes off. */
const metaOf = (t: string): Map<string, string> =>
  new Map([...t.matchAll(/(\w+)\s*:\s*("[^"]*"|[^,]*?)\s*(?:,|$)/g)].map(([, k = "", v = ""]) => [k, R.clean(v)]))

/** A name in a statement: a flow's, or a step's (made where first named), with what follows it set on it. */
const declare = (cx: Cx, id: string, label?: string, meta = "", classes?: string, kind?: Step["kind"]): string => {
  const s = stateOf(cx)
  const seen = cx.blocks.at(-1)?.state["seen"]
  if (seen instanceof Set) seen.add(id)
  const f = s.flows.get(id)
  const p: Step = f ?? s.steps.get(id) ?? { id }
  if (f === undefined) s.steps.set(id, p)
  if (kind !== undefined) p.kind = kind
  if (label !== undefined) p.label = R.clean(label)
  for (const [k, v] of metaOf(meta)) {
    if (k === "label") p.label = v
    else if (k === "view" && v === "collapsed" && f !== undefined) f.collapsed = true
    else if (k === "shape" && f === undefined && isKind(v)) p.kind = v
    else if (k === "shape" && f === undefined) R.lossy(cx, `the shape ${v} of ${id} is drawn as a task`)
    else p.meta = { ...p.meta, [k]: v }
  }
  for (const c of classes?.split(",") ?? []) R.classify(p, c)
  return id
}

/** A line from a step, by its arrow: a cross fails to, a head follows, no head reads. */
const link = (from: string, arrow: string, id?: string, said?: string): Line => ({
  from,
  to: "",
  ...(id === undefined ? {} : { id }),
  ...(arrow.endsWith("x") ? { kind: "failure" as const } : /[>o]$/.test(arrow) ? {} : { kind: "reference" as const }),
  ...(said === undefined ? {} : { label: R.clean(said) })
})

/** A statement: steps and flows, with lines between them. */
const statement = (text: string, cx: Cx): void => {
  const s = stateOf(cx)
  const [, id = "", meta] = /^\s*(\w+)@\{([^}]*)\}\s*$/.exec(text) ?? []
  if (meta !== undefined && !s.flows.has(id) && !s.steps.has(id) && s.lines.some((l) => l.id === id)) {
    return R.lossy(cx, `${[...metaOf(meta).keys()].join(", ")} on the line ${id} is not kept`)
  }
  let [line, at]: [Line | undefined, number] = [undefined, 0]
  do {
    LINK.lastIndex = at
    const [, raw = "", label, meta, classes, lid, said, arrow, piped] = LINK.exec(text) ??
      R.fail(`a step, found "${text.slice(at).trim()}"`)
    const name = declare(cx, raw, label, meta, classes)
    if (line !== undefined) s.lines.push({ ...line, to: name })
    line = arrow === undefined ? undefined : link(name, arrow, lid, said ?? piped)
    at = LINK.lastIndex
  } while (line !== undefined)
  if (text.slice(at).trim() !== "") R.fail(`a line, found "${text.slice(at).trim()}"`)
}

/** Opens a flow's block: the flow, made where first opened, in the flow round it. */
const open = (cx: Cx, id: string, shared?: true): string => {
  const s = stateOf(cx)
  const parent = cx.blocks.at(-2)?.state["id"]
  const f: Flow = s.flows.get(id) ?? (typeof parent === "string" ? { id, parent } : { id })
  if (shared) f.shared = true
  s.flows.set(id, f)
  Object.assign(cx.blocks.at(-1)?.state ?? {}, { id, seen: new Set<string>() })
  return id
}
/** At `end`, what the block's lines named and no flow inside it took is its flow's. */
const closed = (m: Model, cx: Cx): Model => {
  const { id, seen } = cx.blocks.at(-1)?.state ?? {}
  const { owner } = stateOf(cx)
  if (typeof id === "string" && seen instanceof Set) {
    for (const n of seen) if (typeof n === "string" && !owner.has(n)) owner.set(n, id)
  }
  return m
}
const flowBlock: Grammar.Block<Model> = {
  open: {
    pattern: "flow {rest:Rest}",
    slots: {},
    read: (m, v, cx) => {
      const [, id = "", label, meta, classes] = WHOLE.exec(String(v["rest"])) ?? R.fail("flow id[\"label\"]")
      return (declare(cx, open(cx, id), label, meta, classes), m)
    }
  },
  close: "end",
  closed
}
const globalBlock: Grammar.Block<Model> = {
  open: {
    pattern: "global",
    slots: {},
    read: (m, _, cx) => (open(cx, [...stateOf(cx).flows.values()].find((f) => f.shared)?.id ?? "global", true), m)
  },
  close: "end",
  closed
}

const header: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: [KEYWORD] } },
  read: (m, v, cx) => {
    const d = String(v["rest"] ?? "").trim()
    if (d !== "") stateOf(cx).way = R.DIRECTIONS[d] ?? R.fail(`a direction (TB, TD, BT, LR or RL), found "${d}"`)
    return m
  }
}
const direction = /*#__PURE__*/ R.direction<Model>((cx, d) => {
  const group = cx.blocks.at(-1)?.state["id"]
  if (typeof group === "string") stateOf(cx).dirs.push({ _tag: "Group", group, direction: d })
  else stateOf(cx).way = d
})
const connector = /*#__PURE__*/ R.rest<Model>("connector", (m, t, cx) => {
  const [, id = "", label, meta, classes] = WHOLE.exec(t) ?? R.fail("connector id[\"label\"]")
  return (declare(cx, id, label, meta, classes, "connector"), m)
})
const classDef = /*#__PURE__*/ R.rest<Model>("classDef", (m, t, cx) => {
  stateOf(cx).rules.push(...R.classDefs(t, "steps", cx))
  return m
})
const classLine = /*#__PURE__*/ R.rest<Model>("class", (m, t, cx) => {
  const s = stateOf(cx)
  const [ids = "", names = ""] = t.trim().split(/\s+/)
  for (const id of ids.split(",")) {
    const p = s.flows.get(id) ?? s.steps.get(id) ?? s.lines.find((l) => l.id === id)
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
const skip = (word: string) => R.rest<Model>(word, (m, _, cx) => (R.lossy(cx, `${word} lines are not kept`), m))
const stmt: P = { pattern: "{s:Rest}", slots: {}, read: (m, v, cx) => (statement(String(v["s"]), cx), m) }

/** The part a `style` or `class` line's id names: a flow, else a step, else a line. */
const keyOf = (m: Pick<Model, "steps" | "flows" | "lines">, id: string): string | undefined =>
  (m.flows ?? []).some((f) => f.id === id)
    ? `flows/${id}`
    : m.steps.some((p) => p.id === id)
    ? `steps/${id}`
    : m.lines.some((l) => l.id === id)
    ? `lines/${id}`
    : undefined

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  const flows = [...s.flows.values()]
  const steps = [...s.steps.values()].flatMap((p): Array<Step> => {
    const flow = s.owner.get(p.id)
    return s.flows.has(p.id) ? [] : flow === undefined ? [p] : [{ ...p, flow }]
  })
  for (const [id, set] of s.styled) {
    const key = keyOf({ steps, flows, lines: s.lines }, id)
    if (key === undefined) R.lossy(cx, `the style of ${id} names no part`)
    else s.rules.push({ when: { ids: [key] }, set })
  }
  const layout = { ...(s.way && { direction: s.way }), ...(s.dirs.length > 0 && { rules: s.dirs }) }
  return {
    ...m,
    ...(Object.keys(layout).length === 0 ? {} : { layout }),
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } }),
    steps,
    ...(flows.length === 0 ? {} : { flows }),
    lines: s.lines
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

const ARROWS = { sequence: "-->", reference: "-.-", failure: "--x" } as const

/** The rules `direction` lines carry: the run at the end of the rules that set a flow's direction alone. */
const dirsOf = (m: Model): ReadonlyArray<Layout.Rule> => {
  const [rules, flows] = [m.layout?.rules ?? [], new Set((m.flows ?? []).map((f) => f.id))]
  const held = (r: Layout.Rule) => r._tag === "Group" && flows.has(r.group) && r.direction !== undefined
  return rules.slice(R.tail(rules, (r) => held(r) && Object.keys(r).length === 3))
}

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const say = (s: string): Row => ({ pattern: stmt, values: { s } })
  const fail = (message: string) => report({ code: "unsupported", severity: "error", at: "", message })
  const [flows, dirs, out] = [m.flows ?? [], dirsOf(m), new Array<Row>()]
  const label = (p: { readonly label?: string | undefined }) => (p.label === undefined ? "" : `[${R.quote(p.label)}]`)
  const meta = (pairs: Readonly<Record<string, string>> = {}, first: ReadonlyArray<string> = []) => {
    const all = [...first, ...Object.entries(pairs).map(([k, v]) => `${k}: ${R.quote(v)}`)]
    return all.length === 0 ? "" : `@{ ${all.join(", ")} }`
  }
  if (m.description !== undefined && !m.description.includes("\n")) out.push(say(`accDescr: ${m.description}`))
  for (const p of [...m.steps, ...flows]) if (!ID.test(p.id)) fail(`the id ${p.id} does not read back in Mermaid`)
  for (const p of m.steps) {
    if (flows.some((f) => f.id === p.id)) fail(`the step ${p.id} shares its id with a flow`)
    if (p.kind !== "connector") out.push(say(`${p.id}${label(p)}${meta(p.meta, p.kind ? [`shape: ${p.kind}`] : [])}`))
    else out.push({ pattern: connector, values: { rest: `${p.id}${label(p)}` } })
    if (p.kind === "connector" && p.meta !== undefined) out.push(say(`${p.id}${meta(p.meta)}`))
  }
  const order: Array<string> = []
  const tree = (parent?: string): Array<Row> =>
    flows.filter((f) => f.parent === parent).map((f): Row => {
      order.push(f.id)
      if (f.shared === true && (f.id !== "global" || f.label !== undefined)) {
        R.lossy({ report }, `the shared flow ${f.id} is written as Mermaid's global, unnamed`)
      }
      const children = [
        ...dirs.flatMap((r): Array<Row> =>
          r._tag === "Group" && r.group === f.id ? [{ pattern: direction, values: { d: r.direction ?? "TB" } }] : []
        ),
        ...m.steps.filter((p) => p.flow === f.id).map((p) => say(p.id)),
        ...tree(f.id)
      ]
      if (f.shared === true) return { pattern: globalBlock.open, values: {}, children }
      return { pattern: flowBlock.open, values: { rest: `${f.id}${label(f)}` }, children }
    })
  out.push(...tree())
  if (order.join(" ") !== flows.map((f) => f.id).join(" ")) R.lossy({ report }, "flows are written as a tree")
  for (const f of flows) {
    const said = meta(f.meta, f.collapsed === true ? ["view: \"collapsed\""] : [])
    if (said !== "") out.push(say(`${f.id}${said}`))
  }
  for (const l of m.lines) {
    if (l.id !== undefined && !/^\w+$/.test(l.id)) fail(`the line id ${l.id} does not read back in Mermaid`)
    const at = l.id === undefined ? "" : `${l.id}@`
    const said = l.label === undefined ? "" : `|${R.quote(l.label)}|`
    out.push(say(`${l.from} ${at}${ARROWS[l.kind ?? "sequence"]}${said} ${l.to}`))
  }
  for (const p of [...m.steps, ...flows, ...m.lines]) {
    if (p.class === undefined) continue
    if (p.id === undefined) fail("a line without an id cannot carry a class in Mermaid")
    else out.push({ pattern: classLine, values: { rest: `${p.id} ${p.class.split(" ").join(",")}` } })
  }
  for (const l of R.carry(m.look, lineOf(m)).lines) out.push(say(l))
  const dir = m.layout?.direction
  return [{ pattern: header, values: { kw: KEYWORD, rest: dir === undefined ? "" : ` ${dir}` }, children: out }]
}
/** A look rule as a `classDef` or `style` line, when its id reads back as the part it names. */
const lineOf = (m: Model) => (r: Look.Rule) => {
  const [key = ""] = r.when.ids ?? []
  const coll = key.slice(0, key.indexOf("/"))
  return R.ruleLine(r, coll === "" ? "steps" : coll, (id) => keyOf(m, id) === key)
}

/** The agent flow grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: KEYWORD,
  empty: () => ({ steps: [], lines: [] }),
  patterns: [
    header,
    direction,
    connector,
    classDef,
    classLine,
    style,
    /*#__PURE__*/ skip("click"),
    /*#__PURE__*/ skip("linkStyle"),
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    stmt
  ],
  blocks: [flowBlock, globalBlock],
  finish,
  readFront: (m, path, value) => {
    const at = /^config\.agentflow\.(node|rank)Spacing$/.exec(path)?.[1]
    if (at === undefined || typeof value !== "number") return undefined
    const spacing = { ...m.layout?.spacing, ...(at === "node" ? { node: value } : { rank: value }) }
    return { ...m, layout: { ...m.layout, spacing } }
  },
  writeFront: (m) => {
    const dirs = dirsOf(m)
    const { layout = {}, ...front } = R.front(m, "steps", () => false, (r) => dirs.includes(r))
    const { spacing: { node, rank, ...spacing } = {}, ...rest } = layout
    const kept = { ...rest, ...(Object.keys(spacing).length > 0 && { spacing }) }
    const agentflow = {
      ...(node !== undefined && { nodeSpacing: node }),
      ...(rank !== undefined && { rankSpacing: rank })
    }
    return {
      ...front,
      ...(Object.keys(agentflow).length > 0 && { config: { agentflow } }),
      layout: Object.keys(kept).length === 0 ? undefined : kept,
      look: R.carry(m.look, lineOf(m)).look
    }
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(AgentFlow, grammar)
