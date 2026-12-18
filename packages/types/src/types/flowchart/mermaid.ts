/**
 * Flowchart, part 4 of 4: the Mermaid grammar and codec (`flowchart`, `graph`, `flowchart-elk`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { Flowchart, Shape as Shapes } from "./index.ts"
import type { Flowchart as Model } from "./model.ts"
import { EDGES, write, writeFront } from "./write.ts"

type Node = R.Mut<Model["nodes"][number]>
type Edge = R.Mut<Model["edges"][number]>
type Group = R.Mut<NonNullable<Model["groups"]>[number]>
type End = NonNullable<Edge["head"]>

const init = () => ({
  ...R.titled(),
  scan: scanners(),
  layout: R.opt<Layout.Settings>(),
  nodeList: R.arr<Node>(),
  edgeList: R.arr<Edge>(),
  nodes: new Map<string, Node>(),
  groups: new Map<string, Group>(),
  edges: new Map<string, Edge>(),
  spans: R.spans(),
  owner: new Map<string, string>(),
  rules: R.arr<(keys: ReadonlyArray<string>) => Look.Rule>(),
  dirs: R.arr<Layout.Rule>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State, R.Group>

/** Each shape's other names in an `@{ shape: … }`, as Mermaid spells them. */
const ALIASES: Readonly<Record<typeof Shapes.Type, ReadonlyArray<string>>> = {
  box: ["rect", "proc", "process", "rectangle", "square", "squareRect"],
  round: ["rounded", "event", "roundedRect"],
  stadium: ["terminal", "pill"],
  subroutine: ["fr-rect", "subproc", "subprocess", "framed-rectangle"],
  cylinder: ["cyl", "db", "database"],
  datastore: ["data-store"],
  folder: ["directory"],
  circle: ["circ"],
  diamond: ["diam", "decision", "question"],
  hexagon: ["hex", "prepare"],
  parallelogram: ["lean-r", "lean-right", "in-out", "lean_right"],
  "lean-l": ["lean-left", "out-in", "lean_left"],
  "trap-b": ["priority", "trapezoid-bottom", "trapezoid"],
  "trap-t": ["manual", "trapezoid-top", "inv-trapezoid", "inv_trapezoid"],
  "dbl-circ": ["double-circle", "doublecircle"],
  "notch-rect": ["card", "notched-rectangle"],
  "lin-rect": ["lined-rectangle", "lined-process", "lin-proc", "shaded-process"],
  "sm-circ": ["start", "small-circle", "stateStart"],
  "fr-circ": ["stop", "framed-circle", "stateEnd"],
  fork: ["join", "forkJoin"],
  hourglass: ["collate"],
  brace: ["comment", "brace-l"],
  bolt: ["com-link", "lightning-bolt"],
  doc: ["document"],
  delay: ["half-rounded-rectangle"],
  "h-cyl": ["das", "horizontal-cylinder"],
  "lin-cyl": ["disk", "lined-cylinder"],
  "curv-trap": ["curved-trapezoid", "display"],
  "div-rect": ["div-proc", "divided-rectangle", "divided-process"],
  tri: ["extract", "triangle"],
  "win-pane": ["internal-storage", "window-pane"],
  "f-circ": ["junction", "filled-circle"],
  "notch-pent": ["loop-limit", "notched-pentagon"],
  "flip-tri": ["manual-file", "flipped-triangle"],
  "sl-rect": ["manual-input", "sloped-rectangle"],
  docs: ["documents", "st-doc", "stacked-document"],
  "st-rect": ["procs", "processes", "stacked-rectangle"],
  "bow-rect": ["stored-data", "bow-tie-rectangle"],
  "cross-circ": ["summary", "crossed-circle"],
  "tag-doc": ["tagged-document"],
  "tag-rect": ["tagged-rectangle", "tag-proc", "tagged-process"],
  flag: ["paper-tape"],
  odd: ["rect_left_inv_arrow"],
  "lin-doc": ["lined-document"],
  text: [],
  note: [],
  bucket: [],
  console: [],
  browser: [],
  person: [],
  bang: [],
  cloud: [],
  "brace-r": [],
  braces: []
}

/** A shape by any of its names, its own included. */
const SHAPES: ReadonlyMap<string, typeof Shapes.Type> = /*#__PURE__*/ new Map(
  /*#__PURE__*/ Array.flatMap(
    /*#__PURE__*/ Record.toEntries(ALIASES),
    ([shape, names]) => Array.map([shape, ...names], (n) => [n, shape] as const)
  )
)
const shapeOf = (name: string): string | undefined => SHAPES.get(name)

const GROUPED_BRACKETS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> =
  /*#__PURE__*/ (() => {
    const by = new Map<string, Array<readonly [string, string]>>()
    for (const [o, c, sh] of R.BRACKETS) {
      const list = by.get(o)
      if (list === undefined) by.set(o, [[c, sh]])
      else list.push([c, sh])
    }
    return [...by]
  })()

const idOf = (title: string, n: number): string =>
  String.replace(String.replace(String.replace(title, /[*_`]/g, ""), /[^\p{L}\p{N}_.-]+/gu, "-"), /^[-.]+|-+$/g, "") ||
  `group-${n}`

// dprint-ignore: a table
const CURVES: Readonly<Record<string, NonNullable<Layout.Settings["routes"]>>> = {
  linear: "straight", step: "orthogonal", stepBefore: "orthogonal", stepAfter: "orthogonal"
}

/** What a statement is read with, made for each parse: an expression keeps its place in the text (`lastIndex`). */
const scanners = () => ({
  id: /[\p{L}\p{N}_.](?:[\p{L}\p{N}_.]|-(?=[\p{L}\p{N}_]))*/uy,
  cls: /:::([\p{L}\p{N}_-]+)/uy,
  edgeId: /([\p{L}\p{N}_][\p{L}\p{N}_.-]*)@(?=[-=~.<ox])/uy,
  link: /([<ox]?)(?:(-{2,})([->ox])|(={2,})([=>ox])|-?(\.+)-([>ox]?)|(~{3,}))/y,
  open: /([<ox]?)(--|==|-\.)/y,
  dash: /\s*(-{2,})([->ox])/g,
  thick: /\s*(={2,})([=>ox])/g,
  dots: /\s*(\.+)-([>ox]?)/g
})
const END: Readonly<Record<string, End>> = { ">": "arrow", "<": "arrow", o: "circle", x: "cross" }

interface Link {
  readonly line: NonNullable<Edge["line"]>
  readonly head: End
  readonly tail: End
  readonly length: number
  label?: string | undefined
  id?: string | undefined
}

const tokenLink = (m: RegExpExecArray): Link => {
  const [, tail = "", solid, sEnd, thick, tEnd, dots, dEnd, tildes] = m
  const [line, head, length] = solid !== undefined
    ? ["solid", sEnd, solid.length - 1] as const
    : thick !== undefined
    ? ["thick", tEnd, thick.length - 1] as const
    : dots !== undefined
    ? ["dotted", dEnd, dots.length] as const
    : ["invisible", "", (tildes?.length ?? 3) - 2] as const
  return { line, head: END[head ?? ""] ?? "none", tail: END[tail] ?? "none", length }
}

const statement = (text: string, s: State, cx: Cx): void => {
  let i = 0
  let failed = false
  const ws = () => {
    while (i < text.length && /\s/.test(text[i] ?? "")) i++
  }
  const fail = (what: string): undefined => {
    if (!failed) cx.fail(`expected ${what} at column ${i + 1}, found "${String.slice(text, i, i + 16)}"`)
    failed = true
    return undefined
  }
  const sticky = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = i
    const m = re.exec(text)
    if (m !== null) i = re.lastIndex
    return m
  }
  const quoted = (): string | null | undefined => {
    if (text[i] !== "\"") return undefined
    let j = i + 1
    while (j < text.length && text[j] !== "\"") {
      if (text[j] === "\\") j++
      j++
    }
    if (j >= text.length) return (fail("a closing quote"), null)
    const out = String.slice(text, i, j + 1)
    i = j + 1
    return out
  }
  const readBracket = (id: string): { label?: string | undefined; shape?: string | undefined } | undefined => {
    // pattern-exception: PAT-04 — the bracket a node's shape opens with, for every node read (bench: flowchart parse 1.017 with this and the closing search through effect/Array and effect/String, 0.982 native)
    // oxlint-disable-next-line effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string
    const bracket = GROUPED_BRACKETS.find(([open]) => text.startsWith(open, i))
    if (bracket === undefined) return {}
    const [open, closes] = bracket
    i += open.length
    ws()
    const q = quoted()
    if (q === null) return undefined
    if (q !== undefined) ws()
    // The closing bracket that ends the label: the nearest after it, or the one right after a quoted label; on a tie,
    // the first in `closes`.
    let hit: { readonly at: number; readonly close: string; readonly shape: string } | undefined
    for (const [close, shape] of closes) {
      // pattern-exception: PAT-04 — each closing bracket of a node's shape, for every node read (bench: flowchart parse 1.017 with this and the opening search through effect/Array and effect/String, 0.982 native)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      const at = q === undefined ? text.indexOf(close, i) : text.startsWith(close, i) ? i : -1
      if (at >= 0 && (hit === undefined || at < hit.at)) hit = { at, close, shape }
    }
    if (hit === undefined) return fail(`the end of ${id}'s shape`)
    const label = R.clean(q ?? String.slice(text, i, hit.at))
    i = hit.at + hit.close.length
    return { label, shape: hit.shape }
  }
  const readAttrs = (
    id: string,
    cur: { label?: string | undefined; shape?: string | undefined }
  ): boolean | undefined => {
    const end = String.indexOf(text, "}", i)
    if (Option.isNone(end)) return fail("}")
    const props = String.slice(text, i + 2, end.value)
    i = end.value + 1
    const edge = s.edges.get(id)
    const isGroup = s.groups.has(id)
    const isNode = edge === undefined && !isGroup
    const at = edge !== undefined ? `line ${id}` : isGroup ? `group ${id}` : `node ${id}`
    for (const [, k = "", v = ""] of String.matchAll(props, /([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]*)/g)) {
      if (isNode && k === "label") cur.label = R.clean(v)
      else if (isNode && k === "shape") {
        cur.shape = shapeOf(String.trim(v))
        if (cur.shape === undefined) R.warn(cx, `${at}'s shape ${String.trim(v)} is drawn as a box`)
      } else R.lossy(cx, `${at}'s ${k} is not kept`)
    }
    return isNode
  }
  const vertex = (): string | undefined => {
    const id = sticky(s.scan.id)?.[0]
    if (id === undefined) return fail("a node id")
    const cur = readBracket(id)
    if (cur === undefined) return undefined
    if (String.startsWith(text, "@{", i)) {
      const keep = readAttrs(id, cur)
      if (keep === undefined) return undefined
      if (!keep) return id
    }
    const cls = sticky(s.scan.cls)?.[1]
    if (!s.nodes.has(id) && s.groups.has(id) && cur.label === undefined && cur.shape === undefined) return id
    const n = R.ensure(
      s.nodes,
      id,
      () => {
        const v: Node = { id }
        s.nodeList.push(v)
        return v
      },
      s.spans,
      cx.span,
      `n:${id}`
    )
    if (cur.label !== undefined) n.label = cur.label
    if (cur.shape === "box") delete n.shape
    else if (cur.shape !== undefined) {
      const sh = Array.findFirst(Shapes.literals, (x) => x === cur.shape)
      if (Option.isSome(sh)) n.shape = sh.value
    }
    if (cls !== undefined) R.classify(n, cls)
    cx.scope.seen?.add(id)
    return id
  }
  const vertices = (): Array<string> | undefined => {
    const first = vertex()
    if (first === undefined) return undefined
    const out = [first]
    for (ws(); text[i] === "&"; ws()) {
      i++
      ws()
      const next = vertex()
      if (next === undefined) return undefined
      out.push(next)
    }
    return out
  }
  const inlineLink = (): Link | undefined => {
    const open = sticky(s.scan.open)
    if (open === null) return fail("a link")
    const [, tail = "", kind = "--"] = open
    const close = kind === "==" ? s.scan.thick : kind === "-." ? s.scan.dots : s.scan.dash
    close.lastIndex = i
    const c = close.exec(text)
    if (c === null) return fail("the end of the link's label")
    const [, marks = "", head = ""] = c
    const label = R.clean(String.slice(text, i, c.index))
    i = close.lastIndex
    return {
      line: kind === "==" ? "thick" : kind === "-." ? "dotted" : "solid",
      head: END[head] ?? "none",
      tail: END[tail] ?? "none",
      length: kind === "-." ? marks.length : marks.length - 1,
      label
    }
  }
  const link = (): Link | undefined => {
    const id = sticky(s.scan.edgeId)?.[1]
    const m = sticky(s.scan.link)
    const out = m !== null ? tokenLink(m) : inlineLink()
    if (out === undefined) return undefined
    ws()
    if (text[i] === "|") {
      i++
      ws()
      const q = quoted()
      if (q === null) return undefined
      const j = String.indexOf(text, "|", i)
      if (Option.isNone(j)) return fail("the closing |")
      out.label = R.clean(q ?? String.slice(text, i, j.value))
      i = j.value + 1
    }
    if (id !== undefined) out.id = id
    return out
  }
  let from = vertices()
  if (from === undefined) return
  for (ws(); i < text.length; ws()) {
    const l = link()
    if (l === undefined) return
    ws()
    const to = vertices()
    if (to === undefined) return
    let first = true
    for (const a of from) {
      for (const b of to) {
        const e: Edge = { from: a, to: b }
        if (first && l.id !== undefined) {
          e.id = l.id
          s.edges.set(l.id, e)
        }
        first = false
        if (l.label !== undefined) e.label = l.label
        if (l.line !== "solid") e.line = l.line
        if (l.head !== "arrow") e.head = l.head
        if (l.tail !== "none") e.tail = l.tail
        if (l.length > 1) e.length = l.length
        cx.track("edges", s.edgeList.push(e) - 1)
      }
    }
    from = to
  }
}

const statements = (t: string): Array<string> => {
  const out: Array<string> = []
  let depth = 0
  let quoted = false
  let start = 0
  for (let i = 0; i < t.length; i++) {
    const c = t[i] ?? ""
    if (quoted && c === "\\") {
      i++
      continue
    }
    // Compared one by one, not looked up in a string: this runs for every character of the text.
    if (c === "\"") quoted = !quoted
    else if (!quoted && (c === "(" || c === "[" || c === "{")) depth++
    else if (!quoted && (c === ")" || c === "]" || c === "}")) depth--
    else if (!quoted && depth <= 0 && c === ";") {
      out.push(String.slice(t, start, i))
      start = i + 1
    }
  }
  return Array.filter([...out, String.slice(t, start)], (s) => String.trim(s) !== "")
}

const header: Grammar.Pattern<State> = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["flowchart", "graph", "flowchart-elk"] } },
  read: (s, v, cx) => {
    const word = String.trim(globalThis.String(v["rest"] ?? ""))
    if (v["kw"] === "flowchart-elk") R.lossy(cx, "flowchart-elk is drawn with the layered engine")
    if (word === "") return
    const direction = R.DIRECTIONS[word]
    if (direction === undefined) return cx.fail(`${word} is not a direction (TB, TD, BT, LR or RL)`)
    s.layout = { direction }
  }
}

const SUBGRAPH = /^\s*(?:"([^"]*)"|([^\s[]+))\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*$/u
const subgraph = /*#__PURE__*/ R.rest<State>("subgraph", (s, rest, cx) => {
  const parts = SUBGRAPH.exec(rest)
  const title = parts === null ? rest : parts[1] ?? parts[3]
  const id = parts?.[2] ?? idOf(R.clean(title ?? ""), s.groups.size + 1)
  const g = R.openGroup(
    cx,
    s.groups,
    id,
    (parent) => (parent === undefined ? { id } : { id, parent }),
    s.spans,
    `g:${id}`
  )
  if (title !== undefined) g.label = R.clean(title)
})

const classDef = /*#__PURE__*/ R.rest<State>("classDef", (s, rest, cx) => {
  const [names, ...css] = String.split(rest, /\s+/)
  const set = R.styleOf(Array.join(css, " "), cx)
  for (const name of String.split(names, ",")) {
    s.rules.push(() => ({ when: name === "default" ? { collection: "nodes" } : { class: name }, set }))
  }
})

const classLine = /*#__PURE__*/ R.rest<State>("class", (s, rest, cx) => {
  const [ids, ...names] = String.split(String.trim(rest), /\s+/)
  for (const id of String.split(ids, ",")) {
    const part = s.nodes.get(id) ?? s.edges.get(id) ?? s.groups.get(id)
    if (part === undefined) R.warn(cx, `class names no part ${id}`)
    else for (const name of names) R.classify(part, name)
  }
})

const style = /*#__PURE__*/ R.rest<State>("style", (s, rest, cx) => {
  const [id, ...css] = String.split(String.trim(rest), /\s+/)
  const set = R.styleOf(Array.join(css, " "), cx)
  s.rules.push(() => ({ when: { ids: [`${s.groups.has(id) && !s.nodes.has(id) ? "groups" : "nodes"}/${id}`] }, set }))
})

const linkStyle = /*#__PURE__*/ R.rest<State>("linkStyle", (s, rest, cx) => {
  const [list, ...more] = String.split(String.trim(rest), /\s+/)
  const curve = more[0] === "interpolate" ? more.splice(0, 2)[1] : undefined
  const set = R.styleOf(Array.join(more, " "), cx)
  if (curve !== undefined) {
    const layout: Layout.Settings = s.layout ?? {}
    if (list === "default") s.layout = { ...layout, routes: CURVES[curve] ?? "curved" }
    else R.lossy(cx, `the curve ${curve} of line ${list} is not kept`)
  }
  if (Struct.keys(set).length === 0) return
  for (const n of String.split(list, ",")) {
    const k = Number(n)
    if (n !== "default" && !(Number.isInteger(k) && k >= 0 && k < s.edgeList.length)) {
      return cx.fail(`linkStyle ${n} names no line`)
    }
    s.rules.push((keys) => ({ when: n === "default" ? { collection: "edges" } : { ids: [`edges/${keys[k]}`] }, set }))
  }
})

const click = /*#__PURE__*/ R.rest<State>("click", (s, rest, cx) => {
  const [ids, ...more] = String.split(String.trim(rest), /\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (more[0] === "href") more.shift()
  const target = more.shift() ?? ""
  if (!String.startsWith(target, "\"")) return R.lossy(cx, `the click on ${ids} calls a function, which is not kept`)
  const link = R.clean(target)
  for (const id of String.split(ids, ",")) {
    const n = s.nodes.get(id)
    if (n === undefined) return cx.fail(`click names no node ${id}`)
    n.link = link
  }
  if (/^[a-z][\w+.-]*:/i.test(link) && !/^(https?|mailto|tel):/i.test(link)) {
    R.warn(cx, `a drawing does not open ${link}`)
  }
  if (more.length > 0) R.lossy(cx, `the click's ${Array.join(more, " ")} (tooltip or target) is not kept`)
})

const finish = (s: State, cx: Cx): Model => {
  const nodes = Array.filter(s.nodeList, (n) => !s.groups.has(n.id))
  for (const n of nodes) {
    const g = s.owner.get(n.id)
    if (g !== undefined) n.group = g
  }
  const groups = [...s.groups.values()]
  const keys = Part.keysOf(s.edgeList, EDGES)
  const rules = Array.map(s.rules, (r) => r(keys))
  const settings: Layout.Settings = s.layout ?? {}
  const layout = s.dirs.length === 0 ? s.layout : { ...settings, rules: s.dirs }
  R.flushSpans(cx, "nodes", nodes, (n) => s.spans.get(`n:${n.id}`))
  R.flushSpans(cx, "groups", groups, (g) => s.spans.get(`g:${g.id}`))
  return {
    ...R.plainFront(s),
    ...(layout !== undefined && { layout }),
    ...(rules.length > 0 && { look: { rules } }),
    nodes,
    edges: s.edgeList,
    ...(groups.length > 0 && { groups })
  }
}

/** The flowchart grammar: `A[Label] --> B`, subgraphs, classDef and style lines, direction, front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State, R.Group>({
  keyword: "flowchart",
  aliases: ["graph", "flowchart-elk"],
  init,
  header,
  patterns: [
    /*#__PURE__*/ R.direction((s, to, cx) => {
      const group = cx.scope.id
      const layout: Layout.Settings = s.layout ?? {}
      if (group !== undefined) s.dirs.push({ _tag: "Group", group, direction: to })
      else s.layout = { ...layout, direction: to }
    }),
    classDef,
    classLine,
    style,
    linkStyle,
    click,
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    /*#__PURE__*/ R.stmt((s, raw, cx) => {
      for (const t of statements(raw)) statement(t, s, cx)
    })
  ],
  blocks: [{ open: subgraph, close: "end", closed: /*#__PURE__*/ R.closeOwner((s) => s.owner) }],
  finish,
  readFront: (m, path, value, report) => {
    if (path !== "config.flowchart.curve" || typeof value !== "string") return undefined
    if (!(value in CURVES)) R.lossy({ report }, `the curve ${value} is drawn curved`)
    const layout: Layout.Settings = m.layout ?? {}
    return { ...m, layout: { ...layout, routes: CURVES[value] ?? "curved" } }
  },
  writeFront,
  write
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Flowchart, grammar)
