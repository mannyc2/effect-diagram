/**
 * Flowchart, part 4 of 4: the Mermaid grammar and codec (`flowchart`, `graph`, `flowchart-elk`).
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import { keysOf } from "../../internal/keys.ts"
import * as R from "../../internal/mermaid/index.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Flowchart, Shape as Shapes } from "./index.ts"
import type { Flowchart as Model } from "./model.ts"

type Node = R.Mut<Model["nodes"][number]>
type Edge = R.Mut<Model["edges"][number]>
type Group = R.Mut<NonNullable<Model["groups"]>[number]>
type End = NonNullable<Edge["head"]>

const init = () => ({
  title: R.opt<string>(),
  description: R.opt<string>(),
  layout: R.opt<Layout.Settings>(),
  nodeList: R.arr<Node>(),
  edgeList: R.arr<Edge>(),
  nodes: new Map<string, Node>(),
  groups: new Map<string, Group>(),
  edges: new Map<string, Edge>(),
  spans: R.spans(),
  owner: new Map<string, string>(),
  rules: R.arr<(keys: ReadonlyArray<string>) => Look.Rule | undefined>(),
  dirs: R.arr<Layout.Rule>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

const EDGES = { key: "edges", id: "id", ends: ["from", "to"] as const }

// dprint-ignore: shape alias table
const TABLE = `box=rect proc process rectangle square squareRect;round=rounded event roundedRect;stadium=terminal pill;
subroutine=fr-rect subproc subprocess framed-rectangle;cylinder=cyl db database;datastore=data-store;folder=directory;
circle=circ;diamond=diam decision question;hexagon=hex prepare;parallelogram=lean-r lean-right in-out lean_right;
lean-l=lean-left out-in lean_left;trap-b=priority trapezoid-bottom trapezoid;
trap-t=manual trapezoid-top inv-trapezoid inv_trapezoid;dbl-circ=double-circle doublecircle;notch-rect=card notched-rectangle;
lin-rect=lined-rectangle lined-process lin-proc shaded-process;sm-circ=start small-circle stateStart;
fr-circ=stop framed-circle stateEnd;fork=join forkJoin;hourglass=collate;brace=comment brace-l;bolt=com-link lightning-bolt;
doc=document;delay=half-rounded-rectangle;h-cyl=das horizontal-cylinder;lin-cyl=disk lined-cylinder;
curv-trap=curved-trapezoid display;div-rect=div-proc divided-rectangle divided-process;tri=extract triangle;
win-pane=internal-storage window-pane;f-circ=junction filled-circle;notch-pent=loop-limit notched-pentagon;
flip-tri=manual-file flipped-triangle;sl-rect=manual-input sloped-rectangle;docs=documents st-doc stacked-document;
st-rect=procs processes stacked-rectangle;bow-rect=stored-data bow-tie-rectangle;cross-circ=summary crossed-circle;
tag-doc=tagged-document;tag-rect=tagged-rectangle tag-proc tagged-process;flag=paper-tape;odd=rect_left_inv_arrow;
lin-doc=lined-document;text;note;bucket;console;browser;person;bang;cloud;brace-r;braces`

let aliases: Map<string, string> | undefined
const shapeOf = (name: string): string | undefined =>
  (aliases ??= new Map(
    TABLE.split(/;\s*/).flatMap((entry) => {
      const [shape = "", names = ""] = entry.split("=")
      return [shape, ...names.split(" ").filter(Boolean)].map((n) => [n, shape] as const)
    })
  )).get(name)

// dprint-ignore: tables
const WRITTEN: Readonly<Record<string, string>> = {
  box: "rect", round: "rounded", subroutine: "fr-rect", cylinder: "cyl", diamond: "diam", hexagon: "hex", parallelogram: "lean-r"
}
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
const OPENER: Readonly<Record<string, readonly [string, string]>> =
  /*#__PURE__*/ (() => Object.fromEntries(R.BRACKETS.map(([o, c, sh]) => [sh, [o, c] as const])))()

const idOf = (title: string, n: number): string =>
  title.replace(/[*_`]/g, "").replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^[-.]+|-+$/g, "") || `group-${n}`
const asSet = (u: unknown): Set<string> | undefined => (u instanceof Set ? u : undefined)

// dprint-ignore: a table
const CURVES: Readonly<Record<string, NonNullable<Layout.Settings["routes"]>>> = {
  linear: "straight", step: "orthogonal", stepBefore: "orthogonal", stepAfter: "orthogonal"
}

const ID = /[\p{L}\p{N}_.](?:[\p{L}\p{N}_.]|-(?=[\p{L}\p{N}_]))*/uy
const CLS = /:::([\p{L}\p{N}_-]+)/uy
const EDGE_ID = /([\p{L}\p{N}_][\p{L}\p{N}_.-]*)@(?=[-=~.<ox])/uy
const LINK = /([<ox]?)(?:(-{2,})([->ox])|(={2,})([=>ox])|-?(\.+)-([>ox]?)|(~{3,}))/y
const OPEN = /([<ox]?)(--|==|-\.)/y
const CLOSE_DASH = /\s*(-{2,})([->ox])/g
const CLOSE: Readonly<Record<string, RegExp>> = {
  "--": CLOSE_DASH,
  "==": /\s*(={2,})([=>ox])/g,
  "-.": /\s*(\.+)-([>ox]?)/g
}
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
    if (!failed) cx.fail(`expected ${what} at column ${i + 1}, found "${text.slice(i, i + 16)}"`)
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
    const out = text.slice(i, j + 1)
    i = j + 1
    return out
  }
  const readBracket = (id: string): { label?: string | undefined; shape?: string | undefined } | undefined => {
    const bracket = GROUPED_BRACKETS.find(([open]) => text.startsWith(open, i))
    if (bracket === undefined) return {}
    i += bracket[0].length
    ws()
    const q = quoted()
    if (q === null) return undefined
    if (q !== undefined) ws()
    const ends = bracket[1].map(([close, sh]) => [q === undefined ? text.indexOf(close, i) : i, close, sh] as const)
    const hit = ends.filter(([j, c]) => j >= 0 && text.startsWith(c, j)).sort((a, b) => a[0] - b[0])[0]
    if (hit === undefined) return fail(`the end of ${id}'s shape`)
    const [at, close, shape] = hit
    const label = R.clean(q ?? text.slice(i, at))
    i = at + close.length
    return { label, shape }
  }
  const readAttrs = (
    id: string,
    cur: { label?: string | undefined; shape?: string | undefined }
  ): boolean | undefined => {
    const end = text.indexOf("}", i)
    if (end < 0) return fail("}")
    const props = text.slice(i + 2, end)
    i = end + 1
    const edge = s.edges.get(id)
    const isGroup = s.groups.has(id)
    const isNode = edge === undefined && !isGroup
    const at = edge !== undefined ? `line ${id}` : isGroup ? `group ${id}` : `node ${id}`
    for (const [, k = "", v = ""] of props.matchAll(/([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]*)/g)) {
      if (isNode && k === "label") cur.label = R.clean(v)
      else if (isNode && k === "shape") {
        cur.shape = shapeOf(v.trim())
        if (cur.shape === undefined) R.warn(cx, `${at}'s shape ${v.trim()} is drawn as a box`)
      } else R.lossy(cx, `${at}'s ${k} is not kept`)
    }
    return isNode
  }
  const vertex = (): string | undefined => {
    const id = sticky(ID)?.[0]
    if (id === undefined) return fail("a node id")
    const cur = readBracket(id)
    if (cur === undefined) return undefined
    if (text.startsWith("@{", i)) {
      const keep = readAttrs(id, cur)
      if (keep === undefined) return undefined
      if (!keep) return id
    }
    const cls = sticky(CLS)?.[1]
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
      const sh = Shapes.literals.find((x) => x === cur.shape)
      if (sh !== undefined) n.shape = sh
    }
    if (cls !== undefined) R.classify(n, cls)
    asSet(cx.blocks.at(-1)?.state["seen"])?.add(id)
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
    const open = sticky(OPEN)
    if (open === null) return fail("a link")
    const [, tail = "", kind = "--"] = open
    const close = CLOSE[kind] ?? CLOSE_DASH
    close.lastIndex = i
    const c = close.exec(text)
    if (c === null) return fail("the end of the link's label")
    const [, marks = "", head = ""] = c
    const label = R.clean(text.slice(i, c.index))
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
    const id = sticky(EDGE_ID)?.[1]
    const m = sticky(LINK)
    const out = m !== null ? tokenLink(m) : inlineLink()
    if (out === undefined) return undefined
    ws()
    if (text[i] === "|") {
      i++
      ws()
      const q = quoted()
      if (q === null) return undefined
      const j = text.indexOf("|", i)
      if (j < 0) return fail("the closing |")
      out.label = R.clean(q ?? text.slice(i, j))
      i = j + 1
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
  let [depth, quoted, start] = [0, false, 0]
  for (let i = 0; i < t.length; i++) {
    const c = t.charAt(i)
    if (quoted && c === "\\") {
      i++
      continue
    }
    if (c === "\"") quoted = !quoted
    else if (!quoted && "([{".includes(c)) depth++
    else if (!quoted && ")]}".includes(c)) depth--
    else if (!quoted && depth <= 0 && c === ";") {
      out.push(t.slice(start, i))
      start = i + 1
    }
  }
  return [...out, t.slice(start)].filter((s) => s.trim() !== "")
}

const header: Grammar.Pattern<State> = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["flowchart", "graph", "flowchart-elk"] } },
  read: (s, v, cx) => {
    const word = String(v["rest"] ?? "").trim()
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
  const parent = cx.blocks.at(-2)?.state["id"]
  const g = R.ensure(
    s.groups,
    id,
    () => (typeof parent === "string" ? { id, parent } : { id }),
    s.spans,
    cx.span,
    `g:${id}`
  )
  if (title !== undefined) g.label = R.clean(title)
  Object.assign(cx.blocks.at(-1)?.state ?? {}, { id, seen: new Set<string>() })
})

const classDef = /*#__PURE__*/ R.rest<State>("classDef", (s, rest, cx) => {
  const [names = "", ...css] = rest.split(/\s+/)
  const set = R.styleOf(css.join(" "), cx)
  for (const name of names.split(",")) {
    s.rules.push(() => ({ when: name === "default" ? { collection: "nodes" } : { class: name }, set }))
  }
})

const classLine = /*#__PURE__*/ R.rest<State>("class", (s, rest, cx) => {
  const [ids = "", ...names] = rest.trim().split(/\s+/)
  for (const id of ids.split(",")) {
    const part = s.nodes.get(id) ?? s.edges.get(id) ?? s.groups.get(id)
    if (part === undefined) R.warn(cx, `class names no part ${id}`)
    else for (const name of names) R.classify(part, name)
  }
})

const style = /*#__PURE__*/ R.rest<State>("style", (s, rest, cx) => {
  const [id = "", ...css] = rest.trim().split(/\s+/)
  const set = R.styleOf(css.join(" "), cx)
  s.rules.push(() => ({ when: { ids: [`${s.groups.has(id) && !s.nodes.has(id) ? "groups" : "nodes"}/${id}`] }, set }))
})

const linkStyle = /*#__PURE__*/ R.rest<State>("linkStyle", (s, rest, cx) => {
  const [list = "", ...more] = rest.trim().split(/\s+/)
  const curve = more[0] === "interpolate" ? more.splice(0, 2)[1] : undefined
  const set = R.styleOf(more.join(" "), cx)
  if (curve !== undefined) {
    if (list === "default") s.layout = { ...s.layout, routes: CURVES[curve] ?? "curved" }
    else R.lossy(cx, `the curve ${curve} of line ${list} is not kept`)
  }
  if (Object.keys(set).length === 0) return
  for (const n of list.split(",")) {
    const k = Number(n)
    if (n !== "default" && !(Number.isInteger(k) && k >= 0 && k < s.edgeList.length)) {
      return cx.fail(`linkStyle ${n} names no line`)
    }
    s.rules.push((keys) => ({ when: n === "default" ? { collection: "edges" } : { ids: [`edges/${keys[k]}`] }, set }))
  }
})

const click = /*#__PURE__*/ R.rest<State>("click", (s, rest, cx) => {
  const [ids = "", ...more] = rest.trim().split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (more[0] === "href") more.shift()
  const target = more.shift() ?? ""
  if (!target.startsWith("\"")) return R.lossy(cx, `the click on ${ids} calls a function, which is not kept`)
  const link = R.clean(target)
  for (const id of ids.split(",")) {
    const n = s.nodes.get(id)
    if (n === undefined) return cx.fail(`click names no node ${id}`)
    n.link = link
  }
  if (/^[a-z][\w+.-]*:/i.test(link) && !/^(https?|mailto|tel):/i.test(link)) {
    R.warn(cx, `a drawing does not open ${link}`)
  }
  if (more.length > 0) R.lossy(cx, `the click's ${more.join(" ")} (tooltip or target) is not kept`)
})

const finish = (s: State, cx: Cx): Model => {
  const nodes = s.nodeList.filter((n) => !s.groups.has(n.id))
  for (const n of nodes) {
    const g = s.owner.get(n.id)
    if (g !== undefined) n.group = g
  }
  const groups = [...s.groups.values()]
  const keys = keysOf(s.edgeList, EDGES)
  const rules = s.rules.flatMap((r) => r(keys) ?? [])
  const layout = s.dirs.length === 0 ? s.layout : { ...s.layout, rules: s.dirs }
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

const ruleLine = (r: Look.Rule, m: Model, keys: ReadonlyArray<string>): string | undefined => {
  const css = R.cssOf(r.set)
  const w = r.when
  if (css === undefined || Object.keys(w).length !== 1) return undefined
  if (w.collection === "edges") return `linkStyle default ${css}`
  const basic = R.ruleLine(r, "nodes", (id) => m.nodes.some((n) => n.id === id))
  if (basic !== undefined) return basic
  const [key = "", more] = w.ids ?? []
  if (more !== undefined) return undefined
  const at = key.indexOf("/")
  const [coll, id] = [key.slice(0, at), key.slice(at + 1)]
  if (coll === "groups" && !m.nodes.some((n) => n.id === id) && m.groups?.some((g) => g.id === id)) {
    return `style ${id} ${css}`
  }
  const k = coll === "edges" ? keys.indexOf(id) : -1
  return k >= 0 ? `linkStyle ${k} ${css}` : undefined
}

const carried = (m: Model) => {
  const keys = keysOf(m.edges, EDGES)
  const { lines, look } = R.carry(m.look, (r) => ruleLine(r, m, keys))
  const dirs = R.groupDirs(m.layout?.rules, m.groups)
  const lr = m.layout?.rules ?? []
  const lcut = lr.length - dirs.length
  const { direction: _, routes, rules: __, ...settings } = m.layout ?? {}
  const front = lcut === 0 ? settings : { ...settings, rules: lr.slice(0, lcut) }
  return {
    lines,
    dirs: dirs.flatMap((r) => (r._tag === "Group" ? [r] : [])),
    layout: Object.keys(front).length === 0 ? undefined : front,
    look,
    routes
  }
}

const arrowOf = (e: Model["edges"][number]): string => {
  const n = Math.max(1, e.length ?? 1)
  const end = (
    x: End | undefined,
    arrow: string
  ) => (x === "circle" ? "o" : x === "cross" ? "x" : x === "none" ? "" : arrow)
  const [t, h] = [end(e.tail ?? "none", "<"), end(e.head ?? "arrow", ">")]
  if (e.line === "invisible") return "~".repeat(n + 2)
  if (e.line === "dotted") return `${t}-${".".repeat(n)}-${h}`
  const c = e.line === "thick" ? "=" : "-"
  return `${t}${c.repeat(n + 1)}${h === "" ? c : h}`
}

const nodeText = (n: Model["nodes"][number]): string => {
  const shape = n.shape ?? "box"
  const br = OPENER[shape]
  if (n.label !== undefined && br !== undefined) return `${n.id}${br[0]}${R.quote(n.label)}${br[1]}`
  if (!n.shape && n.label === undefined) return n.id
  return `${n.id}@{ shape: ${WRITTEN[shape] ?? shape}${n.label === undefined ? "" : `, label: ${R.quote(n.label)}`} }`
}

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void => {
  const dir = m.layout?.direction
  w.block(`flowchart${dir === undefined ? "" : ` ${dir}`}`, () => {
    const c = carried(m)
    const groups = m.groups ?? []
    R.writeDescr(m, w)
    for (const n of m.nodes) {
      if (groups.some((g) => g.id === n.id)) R.unsupported(report, `node ${n.id} shares its id with a group`)
      w.line(nodeText(n))
    }
    const order: Array<string> = []
    const emitTree = (parent: string | undefined): void => {
      for (const g of groups) {
        if (order.includes(g.id)) continue
        if (!(g.parent === parent || (parent === undefined && !groups.some((p) => p.id === g.parent)))) continue
        order.push(g.id)
        const title = g.label === undefined ? "" : ` [${R.quote(g.label)}]`
        w.block(`subgraph ${g.id}${title}`, () => {
          for (const r of c.dirs) if (r.group === g.id) w.line(`direction ${r.direction}`)
          for (const n of m.nodes) if (n.group === g.id) w.line(n.id)
          emitTree(g.id)
        }, "end")
      }
    }
    emitTree(undefined)
    if (order.join(" ") !== groups.map((g) => g.id).join(" ")) {
      R.lossy({ report }, "groups are written as a tree, in its order")
    }
    for (const e of m.edges) {
      const label = e.label === undefined ? "" : `|${R.quote(e.label)}|`
      if (e.line === "invisible" && label) {
        R.unsupported(report, `the invisible line ${e.from} ~~~ ${e.to} has a label`)
      }
      w.line(`${e.from} ${e.id ? `${e.id}@` : ""}${arrowOf(e)}${label} ${e.to}`)
    }
    for (const part of [...m.nodes, ...m.edges, ...groups]) {
      if (part.class === undefined) continue
      if (part.id === undefined) R.unsupported(report, "a line without an id cannot carry a class in Mermaid")
      else for (const name of part.class.split(" ")) w.line(`class ${part.id} ${name}`)
    }
    for (const n of m.nodes) if (n.link !== undefined) w.line(`click ${n.id} href ${R.quote(n.link)}`)
    for (const l of c.lines) w.line(l)
  })
}

/** The flowchart grammar: `A[Label] --> B`, subgraphs, classDef and style lines, direction, front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "flowchart",
  aliases: ["graph", "flowchart-elk"],
  init,
  header,
  patterns: [
    /*#__PURE__*/ R.direction((s, to, cx) => {
      const group = cx.blocks.at(-1)?.state["id"]
      if (typeof group === "string") s.dirs.push({ _tag: "Group", group, direction: to })
      else s.layout = { ...s.layout, direction: to }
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
    return { ...m, layout: { ...m.layout, routes: CURVES[value] ?? "curved" } }
  },
  writeFront: (m) => {
    const c = carried(m)
    const curve = c.routes === "straight" ? "linear" : c.routes === "orthogonal" ? "step" : c.routes && "basis"
    return {
      ...(m.title !== undefined && { title: m.title }),
      ...(m.description?.includes("\n") === true && { description: m.description }),
      ...(curve !== undefined && { config: { flowchart: { curve } } }),
      layout: c.layout,
      look: c.look
    }
  },
  write
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Flowchart, grammar)
