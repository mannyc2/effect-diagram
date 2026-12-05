/**
 * Flowchart, part 4 of 4: the Mermaid grammar and codec. Only pages and tools that read or write Mermaid import
 * it, so the grammar never rides along with a drawing.
 *
 * Lines: the header and its direction (`flowchart LR`, `graph TD`), `subgraph ... end` blocks (a subgraph's
 * `direction` becomes a `Group` rule), `classDef`, `class`, `style` and `linkStyle` (look rules and classes),
 * `click` (a link), `accTitle` and `accDescr`, and statements: groups of nodes (`a & b`) joined by links, with every
 * bracket shape, `@{ shape, label }`, `:::class`, edge ids (`e1@-->`), labels in pipes or inline, end marks and
 * extra dashes for length. Front matter `config.flowchart.curve` (and `%%{init}%%`) sets `layout.routes`.
 *
 * Mermaid's rules kept: a node belongs to the first subgraph, in closing order, whose body names it; a node whose id
 * names a subgraph is that subgraph; labels keep their markdown (the drawing shows the words). What the model cannot
 * hold (icons and images, callbacks, tooltips and targets, animation, an edge's own curve, a collapsed group) is
 * reported `lossy`.
 *
 * The writer puts in the text what Mermaid reads (direction, subgraph directions, classes, styles, links), and in
 * front matter only the rest of `layout:` and `look:`, so a hand-tuned diagram round-trips without a rule twice.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import { keysOf } from "../../internal/keys.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Flowchart, Shape as Shapes } from "./index.ts"
import type { Flowchart as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Node = Mut<Model["nodes"][number]>
type Edge = Mut<Model["edges"][number]>
type Group = Mut<NonNullable<Model["groups"]>[number]>
type Shape = NonNullable<Node["shape"]>
type End = NonNullable<Edge["head"]>
type Style = Mut<Look.Style>
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>
/** The model as a read builds it: nodes and edges in text order, the layout the text sets. */
interface Draft {
  readonly nodes: Array<Node>
  readonly edges: Array<Edge>
  layout?: Layout.Settings
}
/** What a read keeps besides the model: parts by id, who claimed each node, and rules in line order. */
interface State {
  readonly draft: Draft
  headed: boolean
  readonly nodes: Map<string, Node>
  readonly groups: Map<string, Group>
  readonly edges: Map<string, Edge>
  readonly owner: Map<string, string>
  readonly rules: Array<(keys: ReadonlyArray<string>) => Look.Rule | undefined>
  readonly dirs: Array<Layout.Rule>
}

const EDGES = { key: "edges", id: "id", ends: ["from", "to"] as const }
// dprint-ignore: a table
const DIRECTIONS: Readonly<Record<string, Layout.Direction>> = {
  TB: "TB", TD: "TB", BT: "BT", LR: "LR", RL: "RL", v: "TB", "^": "BT", ">": "LR", "<": "RL"
}

/** Mermaid's shape names and aliases by the model's shape; every model name reads as itself. */
// dprint-ignore: a table, one shape per entry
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
/** The model's shape for a Mermaid name, or undefined. */
const shapeOf = (name: string): string | undefined =>
  (aliases ??= new Map(
    TABLE.split(/;\s*/).flatMap((entry) => {
      const [shape = "", names = ""] = entry.split("=")
      return [shape, ...names.split(" ").filter(Boolean)].map((n) => [n, shape] as const)
    })
  )).get(name)

/** The name Mermaid knows a shape by, where the model's differs. */
// dprint-ignore: a table
const WRITTEN: Readonly<Record<string, string>> = {
  box: "rect", round: "rounded", subroutine: "fr-rect", cylinder: "cyl", diamond: "diam", hexagon: "hex", parallelogram: "lean-r"
}

/** Bracket shapes, longest opener first: the opener, then each closer with its shape. */
// dprint-ignore: a table
const BRACKETS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
  ["(((", [[")))", "dbl-circ"]]], ["((", [["))", "circle"]]], ["([", [["])", "stadium"]]], ["(", [[")", "round"]]],
  ["[[", [["]]", "subroutine"]]], ["[(", [[")]", "cylinder"]]], ["[/", [["/]", "parallelogram"], ["\\]", "trap-b"]]],
  ["[\\", [["\\]", "lean-l"], ["/]", "trap-t"]]], ["[", [["]", "box"]]], ["{{", [["}}", "hexagon"]]],
  ["{", [["}", "diamond"]]], [">", [["]", "odd"]]]
]
const OPENER: Readonly<Record<string, readonly [string, string]>> = /*#__PURE__*/ (() =>
  Object.fromEntries(
    BRACKETS.flatMap(([open, closes]) => closes.map(([close, shape]) => [shape, [open, close] as const]))
  ))()

const ENTITIES: Readonly<Record<string, string>> = { quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'" }

/** A label as the model keeps it: quotes and markdown backticks off, `<br>` as a new line, entities decoded. */
const clean = (raw: string): string => {
  let t = raw.trim()
  if (t.length > 1 && t.startsWith("\"") && t.endsWith("\"")) t = t.slice(1, -1)
  if (t.length > 1 && t.startsWith("`") && t.endsWith("`")) t = t.slice(1, -1)
  return t.replace(/<br\s*\/?>/gi, "\n").replace(
    /#(\w+);/g,
    (all, e: string) => (/^\d+$/.test(e) ? String.fromCodePoint(Number(e)) : ENTITIES[e] ?? all)
  )
}

/** A label as Mermaid text: quoted, a markdown string when it holds emphasis, quotes and `#` as entities. */
const quote = (s: string): string => {
  const t = s.replace(/#(?=\w+;)/g, "#35;").replace(/"/g, "#quot;")
  return /\*\*|(^|\s)_\S/.test(s) ? `"\`${t}\`"` : `"${t.replace(/\n/g, "<br>")}"`
}

/** An id from a subgraph title: letters, digits, `_`, `.` and `-`. */
const idOf = (title: string, n: number): string =>
  title.replace(/[*_`]/g, "").replace(/[^\p{L}\p{N}_.-]+/gu, "-").replace(/^[-.]+|-+$/g, "") || `group-${n}`

const lossy = (cx: Cx, message: string) => cx.report({ code: "lossy", severity: "info", at: "", message })
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "draft" in u
const stateOf = (cx: Cx): State => {
  const s = cx.state["s"]
  if (isState(s)) return s
  const maps = { nodes: new Map(), groups: new Map(), edges: new Map(), owner: new Map() }
  const fresh: State = { draft: { nodes: [], edges: [] }, headed: false, ...maps, rules: [], dirs: [] }
  cx.state["s"] = fresh
  return fresh
}
/** The ids a block's body names, kept in the block's state. */
const idsIn = (u: unknown): ReadonlySet<string> | undefined => (u instanceof Set ? u : undefined)
const seen = (cx: Cx): Set<string> | undefined => {
  const u = cx.blocks.at(-1)?.state["seen"]
  return u instanceof Set ? u : undefined
}
const isShape = (s: string): s is Shape => {
  const all: ReadonlyArray<string> = Shapes.literals
  return all.includes(s)
}

/** Adds a class name to a part's `class` list. */
const classify = (part: { class?: string | undefined }, name: string) => {
  const list = part.class?.split(" ") ?? []
  if (!list.includes(name)) part.class = [...list, name].join(" ")
}

/** Mermaid's CSS as a look style: fills, strokes, widths, dashes, colours, opacity and weight; the rest is lossy. */
const styleOf = (css: string, cx: Cx): Style => {
  const out: Style = {}
  const left: Array<string> = []
  for (const part of css.split(/,(?![^(]*\))/).map((p) => p.trim()).filter(Boolean)) {
    const at = part.indexOf(":")
    const [k, v] = [part.slice(0, at).trim(), part.slice(at + 1).trim()]
    const n = Number.parseFloat(v)
    if (k === "fill" || k === "stroke" || k === "color") out[k] = v
    else if (k === "stroke-width" && Number.isFinite(n)) out.strokeWidth = n
    else if (k === "stroke-dasharray") out.dash = v.split(/[\s,]+/).map(Number).filter(Number.isFinite)
    else if (k === "opacity" && Number.isFinite(n)) out.opacity = n
    else if (k === "font-weight") out.weight = v === "bold" ? 700 : Number.isFinite(n) && n >= 550 ? 700 : 400
    else left.push(part)
  }
  if (left.length > 0) lossy(cx, `the style ${left.map((p) => `"${p}"`).join(", ")} is not kept`)
  return out
}

// dprint-ignore: a table
const CURVES: Readonly<Record<string, NonNullable<Layout.Settings["routes"]>>> = {
  linear: "straight", step: "orthogonal", stepBefore: "orthogonal", stepAfter: "orthogonal"
}

// ---------------------------------------------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------------------------------------------

const ID = /[\p{L}\p{N}_.](?:[\p{L}\p{N}_.]|-(?=[\p{L}\p{N}_]))*/uy
const EDGE_ID = /([\p{L}\p{N}_][\p{L}\p{N}_.-]*)@(?=[-=~.<ox])/uy
/** A whole link token: tail, then dashes, equals, dots or tildes, then the head. */
const LINK = /([<ox]?)(?:(-{2,})([->ox])|(={2,})([=>ox])|-?(\.+)-([>ox]?)|(~{3,}))/y
/** The opening of a labelled link (`-- text -->`), and each closing by kind. */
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
  readonly label?: string | undefined
  readonly id?: string | undefined
}

/** One statement: groups of nodes joined by links. Throws what does not read; the grammar reports it at the line. */
const statement = (text: string, d: Draft, s: State, cx: Cx): void => {
  let i = 0
  const ws = () => {
    while (i < text.length && /\s/.test(text.charAt(i))) i++
  }
  const fail = (what: string): never => {
    throw new Error(`expected ${what} at column ${i + 1}, found "${text.slice(i, i + 16)}"`)
  }
  const sticky = (re: RegExp): RegExpExecArray | null => {
    re.lastIndex = i
    const m = re.exec(text)
    if (m !== null) i = re.lastIndex
    return m
  }
  /** A quoted string at the cursor, its quotes kept, or undefined. */
  const quoted = (): string | undefined => {
    if (text.charAt(i) !== "\"") return undefined
    const j = text.indexOf("\"", i + 1)
    if (j < 0) fail("a closing quote")
    const out = text.slice(i, j + 1)
    i = j + 1
    return out
  }
  const vertex = (): string => {
    const id = sticky(ID)?.[0] ?? fail("a node id")
    let label: string | undefined
    let shape: string | undefined
    const bracket = BRACKETS.find(([open]) => text.startsWith(open, i))
    if (bracket !== undefined) {
      i += bracket[0].length
      ws()
      const q = quoted()
      if (q !== undefined) ws()
      const ends = bracket[1].map(([close, sh]) => [q === undefined ? text.indexOf(close, i) : i, close, sh] as const)
      const [at, close, sh] = ends.filter(([j, c]) => j >= 0 && text.startsWith(c, j)).sort((a, b) => a[0] - b[0])[0] ??
        fail(`the end of ${id}'s shape`)
      label = clean(q ?? text.slice(i, at))
      shape = sh
      i = at + close.length
    }
    if (text.startsWith("@{", i)) {
      const end = text.indexOf("}", i)
      const props = text.slice(i + 2, end < 0 ? fail("}") : end)
      i = end + 1
      const pairs = [...props.matchAll(/([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]*)/g)]
      const edge = s.edges.get(id)
      const at = edge !== undefined ? `line ${id}` : s.groups.has(id) ? `group ${id}` : `node ${id}`
      for (const [, k = "", v = ""] of pairs) {
        if (edge === undefined && !s.groups.has(id) && k === "label") label = clean(v)
        else if (edge === undefined && !s.groups.has(id) && k === "shape") {
          shape = shapeOf(v.trim())
          if (shape === undefined) {
            cx.report({
              code: "unsupported",
              severity: "warning",
              at: "",
              message: `${at}'s shape ${v.trim()} is drawn as a box`
            })
          }
        } else lossy(cx, `${at}'s ${k} is not kept`)
      }
      if (edge !== undefined || s.groups.has(id)) return id
    }
    const cls = /^:::([\p{L}\p{N}_-]+)/u.exec(text.slice(i))
    if (cls !== null) i += cls[0].length
    const known = s.nodes.get(id)
    if (known === undefined && s.groups.has(id) && label === undefined && shape === undefined) return id
    const n: Node = known ?? { id }
    if (known === undefined) {
      s.nodes.set(id, n)
      d.nodes.push(n)
    }
    if (label !== undefined) n.label = label
    if (shape === "box") delete n.shape
    else if (shape !== undefined && isShape(shape)) n.shape = shape
    if (cls?.[1] !== undefined) classify(n, cls[1])
    seen(cx)?.add(id)
    return id
  }
  const vertices = (): Array<string> => {
    const out = [vertex()]
    for (ws(); text.charAt(i) === "&"; ws()) {
      i++
      ws()
      out.push(vertex())
    }
    return out
  }
  const link = (): Link => {
    const id = sticky(EDGE_ID)?.[1]
    const m = sticky(LINK)
    let out: Link
    if (m !== null) {
      const [, tail = "", solid, sEnd, thick, tEnd, dots, dEnd, tildes] = m
      const [line, head, length] = solid !== undefined
        ? ["solid", sEnd, solid.length - 1] as const
        : thick !== undefined
        ? ["thick", tEnd, thick.length - 1] as const
        : dots !== undefined
        ? ["dotted", dEnd, dots.length] as const
        : ["invisible", "", (tildes?.length ?? 3) - 2] as const
      out = { line, head: END[head ?? ""] ?? "none", tail: END[tail] ?? "none", length }
    } else {
      const o = sticky(OPEN) ?? fail("a link")
      const [, tail = "", kind = "--"] = o
      const close = CLOSE[kind] ?? CLOSE_DASH
      close.lastIndex = i
      const c = close.exec(text) ?? fail("the end of the link's label")
      const [, marks = "", head = ""] = c
      const label = clean(text.slice(i, c.index))
      i = close.lastIndex
      const line = kind === "==" ? "thick" : kind === "-." ? "dotted" : "solid"
      out = {
        line,
        head: END[head] ?? "none",
        tail: END[tail] ?? "none",
        length: kind === "-." ? marks.length : marks.length - 1,
        label
      }
    }
    ws()
    if (text.charAt(i) === "|") {
      i++
      ws()
      const q = quoted()
      const j = text.indexOf("|", i)
      if (j < 0) fail("the closing |")
      out = { ...out, label: clean(q ?? text.slice(i, j)) }
      i = j + 1
    }
    return id === undefined ? out : { ...out, id }
  }
  let from = vertices()
  for (ws(); i < text.length; ws()) {
    const l = link()
    ws()
    const to = vertices()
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
        d.edges.push(e)
      }
    }
    from = to
  }
}

/** Splits a line at `;` outside quotes and brackets. */
const statements = (t: string): Array<string> => {
  const out: Array<string> = []
  let [depth, quoted, start] = [0, false, 0]
  for (let i = 0; i < t.length; i++) {
    const c = t.charAt(i)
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

// ---------------------------------------------------------------------------------------------------------------
// Line kinds
// ---------------------------------------------------------------------------------------------------------------

/** A line kind read by hand from its rest: `classDef a fill:#f96`. */
const line = (word: string, read: (d: Draft, s: State, rest: string, cx: Cx) => void): P => ({
  pattern: `${word} {rest:Rest}`,
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    read(s.draft, s, String(v["rest"] ?? ""), cx)
    return m
  }
})

const header: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["flowchart", "graph", "flowchart-elk"] } },
  read: (m, v, cx) => {
    const s = stateOf(cx)
    if (s.headed) return stmt.read(m, { s: `${String(v["kw"])}${String(v["rest"] ?? "")}` }, cx)
    s.headed = true
    const word = String(v["rest"] ?? "").trim()
    if (v["kw"] === "flowchart-elk") lossy(cx, "flowchart-elk is drawn with the layered engine")
    if (word !== "") {
      const direction = DIRECTIONS[word] ?? (() => {
        throw new Error(`${word} is not a direction (TB, TD, BT, LR or RL)`)
      })()
      s.draft.layout = { direction }
    }
    return m
  }
}

const stmt: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    for (const t of statements(String(v["s"]))) statement(t, s.draft, s, cx)
    return m
  }
}

const SUBGRAPH = /^\s*(?:"([^"]*)"|([^\s[]+))\s*(?:\[\s*("[^"]*"|[^\]]*)\s*\])?\s*$/u
const subgraph: P = {
  pattern: "subgraph {rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const s = stateOf(cx)
    const rest = String(v["rest"])
    const parts = SUBGRAPH.exec(rest)
    const title = parts === null ? rest : parts[1] ?? parts[3]
    const id = parts?.[2] ?? idOf(clean(title ?? ""), s.groups.size + 1)
    const g: Group = s.groups.get(id) ?? { id }
    const parent = cx.blocks.at(-2)?.state["id"]
    if (!s.groups.has(id)) {
      s.groups.set(id, g)
      if (typeof parent === "string") g.parent = parent
    }
    if (title !== undefined) g.label = clean(title)
    Object.assign(cx.blocks.at(-1)?.state ?? {}, { id, seen: new Set<string>() })
    return m
  }
}

const direction: P = {
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (m, v, cx) => {
    const to = DIRECTIONS[String(v["d"])] ?? "TB"
    const group = cx.blocks.at(-1)?.state["id"]
    const s = stateOf(cx)
    if (typeof group === "string") s.dirs.push({ _tag: "Group", group, direction: to })
    else s.draft.layout = { ...s.draft.layout, direction: to }
    return m
  }
}

const classDef = /*#__PURE__*/ line("classDef", (_, s, rest, cx) => {
  const [names = "", ...css] = rest.split(/\s+/)
  const set = styleOf(css.join(" "), cx)
  for (const name of names.split(",")) {
    s.rules.push(() => ({ when: name === "default" ? { collection: "nodes" } : { class: name }, set }))
  }
})

const classLine = /*#__PURE__*/ line("class", (_, s, rest, cx) => {
  const [ids = "", ...names] = rest.trim().split(/\s+/)
  for (const id of ids.split(",")) {
    const part = s.nodes.get(id) ?? s.edges.get(id) ?? s.groups.get(id)
    if (part === undefined) {
      cx.report({ code: "unsupported", severity: "warning", at: "", message: `class names no part ${id}` })
    } else for (const name of names) classify(part, name)
  }
})

const style = /*#__PURE__*/ line("style", (_, s, rest, cx) => {
  const [id = "", ...css] = rest.trim().split(/\s+/)
  const set = styleOf(css.join(" "), cx)
  s.rules.push(() => ({ when: { ids: [`${s.groups.has(id) && !s.nodes.has(id) ? "groups" : "nodes"}/${id}`] }, set }))
})

const linkStyle = /*#__PURE__*/ line("linkStyle", (d, s, rest, cx) => {
  const [list = "", ...more] = rest.trim().split(/\s+/)
  const curve = more[0] === "interpolate" ? more.splice(0, 2)[1] : undefined
  const set = styleOf(more.join(" "), cx)
  if (curve !== undefined && list === "default") d.layout = { ...d.layout, routes: CURVES[curve] ?? "curved" }
  else if (curve !== undefined) lossy(cx, `the curve ${curve} of line ${list} is not kept`)
  if (Object.keys(set).length === 0) return
  for (const n of list.split(",")) {
    const k = Number(n)
    if (n !== "default" && !(Number.isInteger(k) && k >= 0 && k < d.edges.length)) {
      throw new Error(`linkStyle ${n} names no line`)
    }
    s.rules.push((keys) => ({ when: n === "default" ? { collection: "edges" } : { ids: [`edges/${keys[k]}`] }, set }))
  }
})

const click = /*#__PURE__*/ line("click", (_, s, rest, cx) => {
  const [ids = "", ...more] = rest.trim().split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (more[0] === "href") more.shift()
  const target = more.shift() ?? ""
  if (!target.startsWith("\"")) return lossy(cx, `the click on ${ids} calls a function, which is not kept`)
  const link = clean(target)
  for (const id of ids.split(",")) {
    const n = s.nodes.get(id)
    if (n === undefined) throw new Error(`click names no node ${id}`)
    n.link = link
  }
  if (/^[a-z][\w+.-]*:/i.test(link) && !/^(https?|mailto|tel):/i.test(link)) {
    cx.report({ code: "unsupported", severity: "warning", at: "", message: `a drawing does not open ${link}` })
  }
  if (more.length > 0) lossy(cx, `the click's ${more.join(" ")} (tooltip or target) is not kept`)
})

const accTitle: P = {
  pattern: "accTitle:{t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, title: String(v["t"]).trim() })
}
const accDescr: P = {
  pattern: "accDescr{t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, description: String(v["t"]).trim().replace(/^:|^\{([\s\S]*)\}$/, "$1").trim() })
}

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  const d = s.draft
  const nodes = d.nodes.filter((n) => !s.groups.has(n.id))
  for (const n of nodes) {
    const g = s.owner.get(n.id)
    if (g !== undefined) n.group = g
  }
  const keys = keysOf(d.edges, EDGES)
  const rules = s.rules.flatMap((r) => r(keys) ?? [])
  const own = m.layout === undefined && d.layout === undefined ? undefined : { ...m.layout, ...d.layout }
  const layout = s.dirs.length === 0 ? own : { ...own, rules: s.dirs }
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description === undefined ? {} : { description: m.description }),
    ...(layout === undefined ? {} : { layout }),
    ...(rules.length === 0 ? {} : { look: { rules } }),
    nodes,
    edges: d.edges,
    ...(s.groups.size === 0 ? {} : { groups: [...s.groups.values()] })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

// dprint-ignore: a table
const CSS: ReadonlyArray<readonly [keyof Look.Style, string]> = [
  ["fill", "fill"], ["stroke", "stroke"], ["strokeWidth", "stroke-width"], ["color", "color"],
  ["dash", "stroke-dasharray"], ["opacity", "opacity"], ["weight", "font-weight"]
]

/** A look style as Mermaid's CSS, or undefined when Mermaid's lines cannot hold it. */
const cssOf = (set: Look.Style): string | undefined => {
  const keys = Object.keys(set)
  if (keys.length === 0 || keys.some((k) => !CSS.some(([c]) => c === k)) || typeof set.strokeWidth === "string") {
    return undefined
  }
  return CSS.flatMap(([k, name]) => {
    const v = set[k]
    if (v === undefined) return []
    return [`${name}:${Array.isArray(v) ? v.join(" ") : k === "strokeWidth" ? `${v}px` : v}`]
  }).join(",")
}

/** The Mermaid line a look rule is, or undefined when only front matter holds it. */
const ruleLine = (r: Look.Rule, m: Model, keys: ReadonlyArray<string>): string | undefined => {
  const css = cssOf(r.set)
  const w = r.when
  const fields = Object.keys(w)
  if (css === undefined || fields.length !== 1) return undefined
  if (w.class !== undefined && /^[\p{L}\p{N}_-]+$/u.test(w.class) && w.class !== "default") {
    return `classDef ${w.class} ${css}`
  }
  if (w.collection === "nodes") return `classDef default ${css}`
  if (w.collection === "edges") return `linkStyle default ${css}`
  const [key = "", more] = w.ids ?? []
  if (more !== undefined) return undefined
  const [coll, id = ""] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)]
  if (coll === "nodes" && m.nodes.some((n) => n.id === id)) return `style ${id} ${css}`
  if (coll === "groups" && m.groups?.some((g) => g.id === id) && !m.nodes.some((n) => n.id === id)) {
    return `style ${id} ${css}`
  }
  const k = coll === "edges" ? keys.indexOf(id) : -1
  return k >= 0 ? `linkStyle ${k} ${css}` : undefined
}

/** The longest run at the end of a list that the text holds; the rest goes to front matter. */
const tail = <A>(list: ReadonlyArray<A>, held: (a: A) => boolean): number => {
  let cut = list.length
  for (let a = list[cut - 1]; cut > 0 && a !== undefined && held(a); a = list[cut - 1]) cut--
  return cut
}

/** What the text holds and what front matter must: look rules, subgraph directions, the rest of the settings. */
const carried = (m: Model) => {
  const keys = keysOf(m.edges, EDGES)
  const rules = m.look?.rules ?? []
  const cut = tail(rules, (r) => ruleLine(r, m, keys) !== undefined)
  const groups = new Set((m.groups ?? []).map((g) => g.id))
  const lr = m.layout?.rules ?? []
  const isDir = (r: Layout.Rule) =>
    r._tag === "Group" && r.direction !== undefined && r.engine === undefined && r.gap === undefined &&
    groups.has(r.group)
  const lcut = tail(lr, isDir)
  const { direction: _, routes, rules: __, ...settings } = m.layout ?? {}
  const front = lcut === 0 ? settings : { ...settings, rules: lr.slice(0, lcut) }
  const { rules: ___, ...look } = m.look ?? {}
  const lookFront = cut === 0 ? look : { ...look, rules: rules.slice(0, cut) }
  return {
    keys,
    lines: rules.slice(cut).flatMap((r) => ruleLine(r, m, keys) ?? []),
    dirs: lr.slice(lcut).flatMap((r) => (r._tag === "Group" ? [r] : [])),
    layout: Object.keys(front).length === 0 ? undefined : front,
    look: Object.keys(lookFront).length === 0 ? undefined : lookFront,
    routes
  }
}

/** An arrow as Mermaid writes it, from the line, ends and length. */
const arrowOf = (e: Model["edges"][number]): string => {
  const n = Math.max(1, e.length ?? 1)
  const end = (x: End | undefined, arrow: string) =>
    x === "circle" ? "o" : x === "cross" ? "x" : x === "none" ? "" : arrow
  const [t, h] = [end(e.tail ?? "none", "<"), end(e.head ?? "arrow", ">")]
  if (e.line === "invisible") return "~".repeat(n + 2)
  if (e.line === "dotted") return `${t}-${".".repeat(n)}-${h}`
  const c = e.line === "thick" ? "=" : "-"
  return `${t}${c.repeat(n + 1)}${h === "" ? c : h}`
}

const nodeText = (n: Model["nodes"][number]): string => {
  const shape = n.shape ?? "box"
  const br = OPENER[shape]
  if (n.label !== undefined && br !== undefined) return `${n.id}${br[0]}${quote(n.label)}${br[1]}`
  if (n.shape === undefined && n.label === undefined) return n.id
  const label = n.label === undefined ? "" : `, label: ${quote(n.label)}`
  return `${n.id}@{ shape: ${WRITTEN[shape] ?? shape}${label} }`
}

const rows = (m: Model, report: Grammar.Report): Array<Row> => {
  const unsupported = (message: string) => report({ code: "unsupported", severity: "error", at: "", message })
  const c = carried(m)
  const groups = m.groups ?? []
  const body: Array<Row> = []
  const say = (s: string): void => void body.push({ pattern: stmt, values: { s } })
  if (m.description !== undefined && !m.description.includes("\n")) {
    body.push({ pattern: accDescr, values: { t: `: ${m.description}` } })
  }
  for (const n of m.nodes) {
    if (groups.some((g) => g.id === n.id)) unsupported(`node ${n.id} shares its id with a group`)
    say(nodeText(n))
  }
  const order: Array<string> = []
  const tree = (parent: string | undefined): Array<Row> =>
    groups.filter((g) => g.parent === parent || (parent === undefined && !groups.some((p) => p.id === g.parent)))
      .filter((g) => !order.includes(g.id))
      .map((g) => {
        order.push(g.id)
        const dirs = c.dirs.filter((r) => r.group === g.id).map((r): Row => ({
          pattern: direction,
          values: { d: r.direction }
        }))
        const members = m.nodes.filter((n) => n.group === g.id).map((n): Row => ({
          pattern: stmt,
          values: { s: n.id }
        }))
        const title = g.label === undefined ? "" : ` [${quote(g.label)}]`
        return {
          pattern: subgraph,
          values: { rest: `${g.id}${title}` },
          children: [...dirs, ...members, ...tree(g.id)]
        }
      })
  body.push(...tree(undefined))
  if (order.join(" ") !== groups.map((g) => g.id).join(" ")) {
    report({ code: "lossy", severity: "info", at: "", message: "groups are written as a tree, in its order" })
  }
  for (const e of m.edges) {
    const label = e.label === undefined ? "" : `|${quote(e.label)}|`
    if (e.line === "invisible" && e.label !== undefined) {
      unsupported(`the invisible line ${e.from} ~~~ ${e.to} has a label`)
    }
    say(`${e.from} ${e.id === undefined ? "" : `${e.id}@`}${arrowOf(e)}${label} ${e.to}`)
  }
  for (const part of [...m.nodes, ...m.edges, ...groups]) {
    if (part.class === undefined) continue
    if (part.id === undefined) unsupported("a line without an id cannot carry a class in Mermaid")
    else {for (const name of part.class.split(" ")) {
        body.push({ pattern: classLine, values: { rest: `${part.id} ${name}` } })
      }}
  }
  for (const n of m.nodes) {
    if (n.link !== undefined) body.push({ pattern: click, values: { rest: `${n.id} href ${quote(n.link)}` } })
  }
  for (const l of c.lines) say(l)
  const dir = m.layout?.direction
  return [{ pattern: header, values: { kw: "flowchart", rest: dir === undefined ? "" : ` ${dir}` }, children: body }]
}

/** The flowchart grammar: `A[Label] --> B`, subgraphs, classDef and style lines, direction, front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "flowchart",
  aliases: ["graph", "flowchart-elk"],
  empty: () => ({ nodes: [], edges: [] }),
  patterns: [header, direction, classDef, classLine, style, linkStyle, click, accTitle, accDescr, stmt],
  blocks: [{
    open: subgraph,
    close: "end",
    closed: (m, cx) => {
      const s = stateOf(cx)
      const at = cx.blocks.at(-1)?.state
      const id = at?.["id"]
      if (typeof id === "string") {
        for (const n of idsIn(at?.["seen"]) ?? []) if (!s.owner.has(n)) s.owner.set(n, id)
      }
      return m
    }
  }],
  finish,
  readFront: (m, path, value, report) => {
    if (path !== "config.flowchart.curve" || typeof value !== "string") return undefined
    if (!(value in CURVES)) {
      report({ code: "lossy", severity: "info", at: "", message: `the curve ${value} is drawn curved` })
    }
    return { ...m, layout: { ...m.layout, routes: CURVES[value] ?? "curved" } }
  },
  writeFront: (m) => {
    const c = carried(m)
    const curve = c.routes === "straight" ? "linear" : c.routes === "orthogonal" ? "step" : c.routes && "basis"
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
      ...(curve === undefined ? {} : { config: { flowchart: { curve } } }),
      layout: c.layout,
      look: c.look
    }
  },
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Flowchart, grammar)
