/**
 * C4 diagram, part 4 of 4: the Mermaid grammar and codec.
 *
 * Lines: the header (`C4Context`, `C4Container`, `C4Component`, `C4Dynamic` or `C4Deployment`: the level), `title`,
 * elements (`Person(id, "label", "description")`, `System`, `SystemDb`, `SystemQueue`, `Container(id, "label",
 * "technology", "description")`, `ContainerDb`, `Component` ..., each with `_Ext` for an external one), boundaries
 * round their lines with `{` ... `}` (`Enterprise_Boundary`, `System_Boundary` and `Container_Boundary(id, "label")`,
 * `Boundary(id, "label", "type")`, `Node` or `Deployment_Node(id, "label", "type", "description")`, `Node_L`,
 * `Node_R`), relations (`Rel(from, to, "label", "technology", "description")`, `BiRel`, `Rel_U` or `Rel_Up`, `Rel_D`,
 * `Rel_L`, `Rel_R`, `Rel_Back`, `RelIndex(n, ...)`), `UpdateElementStyle`, `UpdateRelStyle`, `UpdateLayoutConfig`,
 * `accTitle` and `accDescr`. An argument is `"quoted"`, bare to the next comma, or named (`$tags="v1"`), which sets
 * what it names wherever it stands. As in Mermaid, a line naming an element or boundary again changes it where it was
 * first named, a relation between the same two ends again changes that relation, `UpdateLayoutConfig` sets by place
 * (its first argument the elements a row holds, whatever its name), and a style for a part not yet named is dropped.
 * What the model has no room for (sprites, shadows, legends, a relation's tags, offsets) is reported lossy.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/reader.ts"
import type * as Look from "../../Look.ts"
import * as Mermaid from "../../Mermaid.ts"
import { C4Diagram } from "./index.ts"
import type { C4Diagram as Model } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type El = Mut<Model["elements"][number]>
type Bd = Mut<NonNullable<Model["boundaries"]>[number]>
type Rl = Mut<Model["relations"][number]>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>
type Fields = Readonly<Record<string, string | undefined>>

// dprint-ignore: tables
const HEADERS = ["C4Context", "C4Container", "C4Component", "C4Dynamic", "C4Deployment"]
const LEVELS = ["context", "container", "component", "dynamic", "deployment"] as const
// dprint-ignore: tables
const KINDS: Readonly<Record<string, El["kind"]>> = { Person: "person", System: "system", Container: "container", Component: "component" }
const ELEMENTS = /*#__PURE__*/ (() => [
  "Person",
  "Person_Ext",
  ...["System", "Container", "Component"].flatMap((k) => ["", "Db", "Queue"].flatMap((v) => [k + v, `${k}${v}_Ext`]))
])()
// dprint-ignore: tables
const WAYS: Readonly<Record<string, Rl["way"] | "">> = {
  Rel: "", RelIndex: "", BiRel: "both", Rel_U: "up", Rel_Up: "up", Rel_D: "down", Rel_Down: "down",
  Rel_L: "left", Rel_Left: "left", Rel_R: "right", Rel_Right: "right", Rel_Back: "back"
}
// Each statement's places, as Mermaid fills them.
const PERSON = ["id", "label", "descr", "sprite", "tags", "link"]
const CONTAINER = ["id", "label", "techn", "descr", "sprite", "tags", "link"]
const FRAME = ["id", "label", "tags", "link"]
const PLAIN = ["id", "label", "type", "tags", "link"]
const NODE = ["id", "label", "type", "descr", "sprite", "tags", "link"]
const REL = ["from", "to", "label", "techn", "descr", "sprite", "tags", "link"]
const STYLE = ["id", "bgColor", "fontColor", "borderColor", "shadowing", "shape", "sprite", "techn", "legendText"]
const REL_STYLE = ["from", "to", "textColor", "lineColor", "offsetX", "offsetY"]
// dprint-ignore: a table of boundary keywords, their kind and places
const BOUNDS: Readonly<Record<string, readonly [Bd["kind"], ReadonlyArray<string>]>> = {
  Enterprise_Boundary: ["enterprise", FRAME], System_Boundary: ["system", FRAME], Container_Boundary: ["container", FRAME],
  Boundary: [undefined, PLAIN], Node: ["node", NODE], Deployment_Node: ["node", NODE], Node_L: ["node-left", NODE],
  Node_R: ["node-right", NODE]
}

const stateOf = /*#__PURE__*/ R.state(() => ({
  elements: new Map<string, El>(),
  bounds: new Map<string, Bd>(),
  rels: new Map<string, Rl>(),
  rules: new Array<Look.Rule>()
}))
/** The boundary a line is in: the innermost open one (its own open line is still outside it). */
const parentOf = (cx: Cx): string => {
  const id = cx.blocks.findLast((b) => typeof b.state["id"] === "string")?.state["id"]
  return typeof id === "string" ? id : ""
}
/** Sets a field to a value given, or takes it off for an empty one. */
const put = (o: object, key: string, v: string | undefined): void => {
  if (v === "") Reflect.deleteProperty(o, key)
  else if (v !== undefined) Reflect.set(o, key, v)
}

/** An argument: `"quoted"`, `$key="value"`, or bare to the next comma. */
const ARG = /\s*(?:"([^"]*)"\s*|\$(\w+)\s*=\s*"([^"]*)"\s*|([^,]*))(?:,|$)/y
/**
 * The arguments by the names of their places (a named one by its own, unless `byPlace`); what `kept` does not name
 * is reported lossy.
 */
const fields = (cx: Cx, kw: string, raw: string, places: ReadonlyArray<string>, kept: ReadonlyArray<string>) => {
  const f: Record<string, string | undefined> = {}
  ARG.lastIndex = 0
  for (let i = 0; ARG.lastIndex < raw.length; i++) {
    const a = ARG.exec(raw) ?? R.fail("an argument")
    const key = a[2] === undefined || kw === "UpdateLayoutConfig" ? places[i] : a[2]
    const value = R.clean(a[1] ?? a[3] ?? a[4] ?? "")
    if (key !== undefined && kept.includes(key)) f[key] = value
    else if (value !== "") R.lossy(cx, `${kw}'s ${key ?? "extra argument"} "${value}" is not kept`)
  }
  return f
}

/** A look rule for the part `key` from a style line, dropped (and said) when the part is not yet named. */
const rule = (cx: Cx, key: string, named: boolean, paint: Fields) => {
  const set: { -readonly [K in "fill" | "color" | "stroke"]?: string } = {}
  for (const k of ["fill", "color", "stroke"] as const) {
    const v = paint[k]
    if (v) set[k] = v
  }
  if (Object.keys(set).length === 0) return
  if (named) stateOf(cx).rules.push({ when: { ids: [key] }, set })
  else R.lossy(cx, `the style for ${key}, not yet named, is not kept`)
}

const element = (cx: Cx, kw: string, raw: string): void => {
  const [, k = "", variant, ext] = /^([A-Za-z]+?)(Db|Queue)?(_Ext)?$/.exec(kw) ?? []
  const kind = KINDS[k] ?? "system"
  const places = kind === "person" || kind === "system" ? PERSON : CONTAINER
  const f = fields(cx, kw, raw, places, ["id", "label", "techn", "descr", "tags", "link"])
  const s = stateOf(cx)
  const id = f["id"] || R.fail("an element's id")
  let e = s.elements.get(id)
  if (e === undefined) s.elements.set(id, e = { id, kind })
  e.kind = kind
  put(e, "variant", variant === "Db" ? "database" : variant === "Queue" ? "queue" : "")
  if (ext === undefined) delete e.external
  else e.external = true
  put(e, "label", f["label"] ?? "")
  put(e, "technology", f["techn"])
  put(e, "description", f["descr"])
  put(e, "tags", f["tags"])
  put(e, "link", f["link"])
  put(e, "boundary", parentOf(cx))
}

const relation = (cx: Cx, kw: string, raw: string): void => {
  const places = kw === "RelIndex" ? ["index", ...REL] : REL
  const f = fields(cx, kw, raw, places, ["index", "from", "to", "label", "techn", "descr"])
  const [from, to, label] = [f["from"], f["to"], f["label"]]
  if (!from || !to || label === undefined) return R.lossy(cx, `a ${kw} without its two ends and words is not kept`)
  const s = stateOf(cx)
  let r = s.rels.get(`${from}->${to}`)
  if (r === undefined) s.rels.set(`${from}->${to}`, r = { from, to })
  put(r, "way", WAYS[kw] ?? "")
  put(r, "label", label)
  put(r, "technology", f["techn"])
  put(r, "description", f["descr"])
}

const style = (cx: Cx, kw: string, raw: string): void => {
  const s = stateOf(cx)
  if (kw === "UpdateRelStyle") {
    const f = fields(cx, kw, raw, REL_STYLE, ["from", "to", "textColor", "lineColor"])
    const key = `${f["from"] ?? ""}->${f["to"] ?? ""}`
    return rule(cx, `relations/${key}`, s.rels.has(key), { color: f["textColor"], stroke: f["lineColor"] })
  }
  const f = fields(cx, kw, raw, STYLE, ["id", "bgColor", "fontColor", "borderColor", "techn"])
  const id = f["id"] ?? ""
  const [e, b] = [s.elements.get(id), s.bounds.get(id)]
  put(e ?? b ?? {}, "technology", f["techn"])
  const paint = { fill: f["bgColor"], color: f["fontColor"], stroke: f["borderColor"] }
  rule(cx, `${e === undefined ? "boundaries" : "elements"}/${id}`, (e ?? b) !== undefined, paint)
}

/** `UpdateLayoutConfig`: by place, the elements a row holds, then the boundaries. */
const layoutConfig = (m: Model, cx: Cx, raw: string): Model => {
  const f = fields(cx, "UpdateLayoutConfig", raw, ["shapes", "boundaries"], ["shapes", "boundaries"])
  const n = (t: string | undefined) => Math.min(Number.parseInt(t ?? "") || 0, 1000)
  const [a, b] = [n(f["shapes"]), n(f["boundaries"])]
  return { ...m, ...(a > 0 && { elementsInRow: a }), ...(b > 0 && { boundariesInRow: b }) }
}

const header: Grammar.Pattern<Model> = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: HEADERS } },
  read: (m, v) => {
    const level = LEVELS[HEADERS.indexOf(String(v["kw"]))]
    return level === undefined || level === "context" ? m : { ...m, level }
  }
}
const title: Grammar.Pattern<Model> = {
  pattern: "title {t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, title: R.clean(String(v["t"])) })
}
const STATEMENTS = /*#__PURE__*/ (() => [...ELEMENTS, ...Object.keys(WAYS), "UpdateElementStyle", "UpdateRelStyle"])()
const statement: Grammar.Pattern<Model> = {
  pattern: "{kw}({args:Rest})",
  slots: { kw: { _tag: "Word", of: STATEMENTS } },
  read: (m, v, cx) => {
    const [kw, raw] = [String(v["kw"]), String(v["args"])]
    if (WAYS[kw] !== undefined) relation(cx, kw, raw)
    else if (kw.startsWith("Update")) style(cx, kw, raw)
    else element(cx, kw, raw)
    return m
  }
}
const config: Grammar.Pattern<Model> = {
  pattern: "UpdateLayoutConfig({args:Rest})",
  slots: {},
  read: (m, v, cx) => layoutConfig(m, cx, String(v["args"]))
}
const FRAME_WORDS = /*#__PURE__*/ Object.keys(BOUNDS)
/** A boundary, round its lines to its `}`. */
const frame: Grammar.Block<Model> = {
  open: {
    pattern: "{kw}({args:Rest}) {",
    slots: { kw: { _tag: "Word", of: FRAME_WORDS } },
    read: (m, v, cx) => {
      const kw = String(v["kw"])
      const [kind, places] = BOUNDS[kw] ?? [undefined, PLAIN]
      const typed = kind === undefined || kind.startsWith("node") ? ["type"] : []
      const f = fields(cx, kw, String(v["args"]), places, ["id", "label", "descr", "tags", "link", ...typed])
      const s = stateOf(cx)
      const id = f["id"] || R.fail("a boundary's id")
      let b = s.bounds.get(id)
      if (b === undefined) s.bounds.set(id, b = { id })
      put(b, "kind", kind ?? "")
      put(b, "label", f["label"] ?? "")
      put(b, "technology", f["type"])
      put(b, "description", f["descr"])
      put(b, "tags", f["tags"])
      put(b, "link", f["link"])
      put(b, "boundary", parentOf(cx))
      Object.assign(cx.blocks.at(-1)?.state ?? {}, { id })
      return m
    }
  },
  close: "}"
}

const finish = (m: Model, cx: Cx): Model => {
  const s = stateOf(cx)
  const rules = [...(m.look?.rules ?? []), ...s.rules]
  return {
    ...m,
    elements: [...s.elements.values()],
    ...(s.bounds.size === 0 ? {} : { boundaries: [...s.bounds.values()] }),
    relations: [...s.rels.values()],
    ...(rules.length === 0 ? {} : { look: { ...m.look, rules } })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

/** Words as an argument: quoted, a quote and `#` as Mermaid's entities, a new line as `<br>`. */
const q = (s: string) => `"${s.replace(/#(?=\w+;)/g, "#35;").replace(/"/g, "#quot;").replace(/\n/g, "<br>")}"`
const bare = (id: string) => (/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(id) ? id : q(id))
/** Arguments: the places up to the last one given (an empty one `""`), then the rest named. */
const argsOf = (places: ReadonlyArray<string>, f: Fields): string => {
  const placed = places.slice(0, places.findLastIndex((k) => f[k] !== undefined) + 1)
  const named = Object.keys(f).filter((k) => f[k] !== undefined && !placed.includes(k))
  return [
    ...placed.map((k) => (k === "id" || k === "from" || k === "to" ? bare(f[k] ?? "") : q(f[k] ?? ""))),
    ...named.map((k) => `$${k}=${q(f[k] ?? "")}`)
  ].join(", ")
}
const plain = (t: string) => t === t.trim() && !/[#;{}<\n]|^["`]|["`]$/.test(t)
const KW: Readonly<Record<string, string>> =
  /*#__PURE__*/ (() => Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [v, k])))()
const FRAMES: Readonly<Record<string, string>> =
  /*#__PURE__*/ (() =>
    Object.fromEntries(Object.entries(BOUNDS).flatMap(([k, [kind]]) => (k === "Node" ? [] : [[kind ?? "", k]]))))()

/** A style rule as an `UpdateElementStyle` or `UpdateRelStyle` line, where one can hold it. */
const styleLine = (m: Model) => (r: Look.Rule): string | undefined => {
  const [key = "", more] = r.when.ids ?? []
  const { fill, color, stroke, ...rest } = r.set
  const paints = [fill, color, stroke]
  if (more !== undefined || Object.keys(r.when).length !== 1 || Object.keys(rest).length > 0) return undefined
  if (paints.every((p) => p === undefined) || paints.some((p) => p !== undefined && typeof p !== "string")) return
  const [coll = "", id = ""] = key.split(/\/(.*)/s)
  const rel = coll === "relations"
    ? m.relations.find((x) => x.id === undefined && `${x.from}->${x.to}` === id)
    : undefined
  if (rel !== undefined && fill === undefined) {
    return `UpdateRelStyle(${
      argsOf(["from", "to"], { from: rel.from, to: rel.to, textColor: color, lineColor: stroke })
    })`
  }
  const own = coll === "elements"
    ? m.elements
    : coll === "boundaries" && !m.elements.some((e) => e.id === id)
    ? m.boundaries
    : []
  if (!own?.some((p) => p.id === id)) return undefined
  return `UpdateElementStyle(${argsOf(["id"], { id, bgColor: fill, fontColor: color, borderColor: stroke })})`
}

const rows = (m: Model): Array<Row> => {
  const say = (t: string): Row => {
    const at = t.indexOf("(")
    return {
      pattern: t.startsWith("UpdateLayout") ? config : statement,
      values: { kw: t.slice(0, at), args: t.slice(at + 1, -1) }
    }
  }
  const body: Array<Row> = []
  const emitHead = () => {
    if (m.title !== undefined && plain(m.title)) body.push({ pattern: title, values: { t: m.title } })
    if (m.description !== undefined && !m.description.includes("\n")) {
      body.push({ pattern: acc, values: { t: `: ${m.description}` } })
    }
    if (m.elementsInRow !== undefined || m.boundariesInRow !== undefined) {
      const [a, b] = [m.elementsInRow, m.boundariesInRow]
      const rest = b === undefined ? "" : `, $c4BoundaryInRow="${b}"`
      body.push(say(`UpdateLayoutConfig(${a === undefined ? "\"\"" : `$c4ShapeInRow="${a}"`}${rest})`))
    }
  }
  emitHead()
  // Elements and boundaries in their orders, each line inside its boundaries, a boundary opened again where needed.
  const bounds = m.boundaries ?? []
  const byId = new Map(bounds.map((b) => [b.id, b]))
  const chain = (id: string | undefined): Array<string> => {
    const out: Array<string> = []
    for (let at = id; at !== undefined && byId.has(at) && !out.includes(at); at = byId.get(at)?.boundary) {
      out.unshift(at)
    }
    return out
  }
  const open: Array<readonly [string, Array<Row>]> = []
  const frames: Array<readonly [string, Array<Row>]> = []
  const shared = (c: ReadonlyArray<string>) => {
    let k = 0
    while (k < open.length && k < c.length && open[k]?.[0] === c[k]) k++
    return k
  }
  const go = (c: ReadonlyArray<string>): Array<Row> => {
    open.length = shared(c)
    for (const id of c.slice(open.length)) {
      const b = byId.get(id)
      const children: Array<Row> = []
      const kw = FRAMES[b?.kind ?? ""] ?? "Boundary"
      const places = BOUNDS[kw]?.[1] === FRAME
        ? ["id", "label"]
        : BOUNDS[kw]?.[1] === NODE
        ? NODE.slice(0, 4)
        : PLAIN.slice(0, 3)
      const typed = places.includes("type") ? b?.technology : undefined
      const f = { id, label: b?.label ?? "", type: typed, descr: b?.description, tags: b?.tags, link: b?.link }
      ;(open.at(-1)?.[1] ?? body).push({ pattern: frame.open, values: { kw, args: argsOf(places, f) }, children })
      open.push([id, children])
      frames.push([id, children])
    }
    return open.at(-1)?.[1] ?? body
  }
  const emitElement = (e: Model["elements"][number], ce: ReadonlyArray<string>) => {
    const kw = `${KW[e.kind] ?? "System"}${
      e.kind === "person" ? "" : e.variant === "database" ? "Db" : e.variant === "queue" ? "Queue" : ""
    }`
    const places = e.kind === "person" || e.kind === "system"
      ? ["id", "label", "descr"]
      : ["id", "label", "techn", "descr"]
    const f = { id: e.id, label: e.label ?? "", techn: e.technology, descr: e.description, tags: e.tags, link: e.link }
    go(ce).push(say(`${kw}${e.external === true ? "_Ext" : ""}(${argsOf(places, f)})`))
  }
  const declared = new Set<string>()
  const distance = (c: ReadonlyArray<string>) => open.length + c.length - 2 * shared(c)
  for (let [i, j] = [0, 0]; i < m.elements.length || j < bounds.length;) {
    const [e, b] = [m.elements[i], bounds[j]]
    const [ce, cb] = [chain(e?.boundary), b === undefined ? [] : [...chain(b.boundary), b.id]]
    if (e !== undefined && (b === undefined || (ce.every((id) => declared.has(id)) && distance(ce) <= distance(cb)))) {
      emitElement(e, ce)
      i++
    } else if (b !== undefined) {
      go(cb)
      for (const id of cb) declared.add(id)
      j++
    }
  }
  const emitTail = () => {
    // Mermaid refuses an empty boundary: one holds a style line that changes nothing.
    for (const [id, children] of frames) {
      if (children.length === 0) children.push(say(`UpdateElementStyle(${bare(id)})`))
    }
    for (const r of m.relations) {
      const kw = Object.keys(WAYS).find((k) => k !== "RelIndex" && (WAYS[k] || undefined) === r.way) ?? "Rel"
      const f = { from: r.from, to: r.to, label: r.label ?? "", techn: r.technology, descr: r.description }
      body.push(say(`${kw}(${argsOf(["from", "to", "label", "techn", "descr"], f)})`))
    }
    body.push(...R.carry(m.look, styleLine(m)).lines.map(say))
  }
  emitTail()
  const level = HEADERS[LEVELS.indexOf(m.level ?? "context")] ?? "C4Context"
  return [{ pattern: header, values: { kw: level }, children: body }]
}

const accTitle = /*#__PURE__*/ R.accTitle<Model>()
const acc = /*#__PURE__*/ R.accDescr<Model>()

/** Lines as written, a boundary's `{` on the line after it joined to it. */
const lines = (text: string): Array<Grammar.Line> =>
  R.braced(text).reduce<Array<Grammar.Line>>((out, l) => {
    const last = out.at(-1)
    if (l.text.trim() === "{" && last !== undefined) out[out.length - 1] = { ...last, text: `${last.text} {` }
    else out.push(l)
    return out
  }, [])

/** The C4 grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "C4Context",
  aliases: /*#__PURE__*/ HEADERS.slice(1),
  empty: () => ({ elements: [], relations: [] }),
  patterns: [header, title, accTitle, acc, config, statement],
  blocks: [frame],
  finish,
  lines,
  writeFront: (m) => ({
    ...(m.title === undefined || plain(m.title) ? {} : { title: m.title }),
    ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
    layout: m.layout,
    look: R.carry(m.look, styleLine(m)).look
  }),
  rows
})

export const mermaid = /*#__PURE__*/ Mermaid.make(C4Diagram, grammar)
