/**
 * C4 diagram, part 4 of 4: the Mermaid grammar and codec (`C4Context`..`C4Deployment`).
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { C4Diagram } from "./index.ts"
import type { C4Diagram as Model } from "./model.ts"

type El = R.Mut<Model["elements"][number]>
type Bd = R.Mut<NonNullable<Model["boundaries"]>[number]>
type Rl = R.Mut<Model["relations"][number]>
type Fields = Readonly<Record<string, string | undefined>>
const init = () => ({
  ...R.titled(),
  level: R.opt<Model["level"]>(),
  elementsInRow: R.opt<number>(),
  boundariesInRow: R.opt<number>(),
  elements: new Map<string, El>(),
  bounds: new Map<string, Bd>(),
  rels: new Map<string, Rl>(),
  spans: R.spans(),
  rules: R.arr<Look.Rule>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

const HEADERS = ["C4Context", "C4Container", "C4Component", "C4Dynamic", "C4Deployment"]
const LEVELS = ["context", "container", "component", "dynamic", "deployment"] as const
// dprint-ignore: tables
const KINDS: Readonly<Record<string, El["kind"]>> = { Person: "person", System: "system", Container: "container", Component: "component" }
const ELEMENTS = /*#__PURE__*/ (() => [
  "Person",
  "Person_Ext",
  ...Array.flatMap(
    ["System", "Container", "Component"],
    (k) => Array.flatMap(["", "Db", "Queue"], (v) => [k + v, `${k}${v}_Ext`])
  )
])()
// dprint-ignore: tables
const WAYS: Readonly<Record<string, Rl["way"] | "">> = {
  Rel: "", RelIndex: "", BiRel: "both", Rel_U: "up", Rel_Up: "up", Rel_D: "down", Rel_Down: "down",
  Rel_L: "left", Rel_Left: "left", Rel_R: "right", Rel_Right: "right", Rel_Back: "back"
}
const PERSON = ["id", "label", "descr", "sprite", "tags", "link"]
const CONTAINER = ["id", "label", "techn", "descr", "sprite", "tags", "link"]
const FRAME = ["id", "label", "tags", "link"]
const PLAIN = ["id", "label", "type", "tags", "link"]
const NODE = ["id", "label", "type", "descr", "sprite", "tags", "link"]
const REL = ["from", "to", "label", "techn", "descr", "sprite", "tags", "link"]
const STYLE = ["id", "bgColor", "fontColor", "borderColor", "shadowing", "shape", "sprite", "techn", "legendText"]
const REL_STYLE = ["from", "to", "textColor", "lineColor", "offsetX", "offsetY"]
const EL_KEPT = ["id", "label", "techn", "descr", "tags", "link"]
const REL_KEPT = ["index", "from", "to", "label", "techn", "descr"]
// dprint-ignore: tables
const BOUNDS: Readonly<Record<string, readonly [Bd["kind"], ReadonlyArray<string>]>> = {
  Enterprise_Boundary: ["enterprise", FRAME], System_Boundary: ["system", FRAME], Container_Boundary: ["container", FRAME],
  Boundary: [undefined, PLAIN], Node: ["node", NODE], Deployment_Node: ["node", NODE], Node_L: ["node-left", NODE],
  Node_R: ["node-right", NODE]
}

/** The id of the innermost open block that has one, or "". */
const parentOf = (cx: Cx): string =>
  Option.getOrElse(Array.findLast(cx.blocks, (b) => Option.liftPredicate(b.state["id"], Predicate.isString)), () => "")
const put = (o: object, key: string, v: string | undefined): void => {
  if (v === "") Reflect.deleteProperty(o, key)
  else if (v !== undefined) Reflect.set(o, key, v)
}
const putAll = (o: object, entries: ReadonlyArray<readonly [string, string | undefined]>) => {
  for (const [k, v] of entries) put(o, k, v)
}

const ARG = /\s*(?:"([^"]*)"\s*|\$(\w+)\s*=\s*"([^"]*)"\s*|([^,]*))(?:,|$)/y
const fields = (cx: Cx, kw: string, raw: string, places: ReadonlyArray<string>, kept: ReadonlyArray<string>) => {
  const f: Record<string, string | undefined> = {}
  ARG.lastIndex = 0
  for (let i = 0; ARG.lastIndex < raw.length; i++) {
    const a = ARG.exec(raw)
    if (!a) return R.expected(cx, "an argument")
    const key = a[2] === undefined || kw === "UpdateLayoutConfig" ? places[i] : a[2]
    const value = R.clean(a[1] ?? a[3] ?? a[4] ?? "")
    if (key !== undefined && kept.includes(key)) f[key] = value
    else if (value !== "") R.lossy(cx, `${kw}'s ${key ?? "extra argument"} "${value}" is not kept`)
  }
  return f
}

const rule = (s: State, cx: Cx, key: string, named: boolean, paint: Fields) => {
  const set: { -readonly [K in "fill" | "color" | "stroke"]?: string } = {}
  for (const k of ["fill", "color", "stroke"] as const) if (paint[k]) set[k] = paint[k]
  if (Struct.keys(set).length === 0) return
  if (named) s.rules.push({ when: { ids: [key] }, set })
  else R.lossy(cx, `the style for ${key}, not yet named, is not kept`)
}

const element = (s: State, cx: Cx, kw: string, raw: string): void => {
  const [, k = "", variant, ext] = /^([A-Za-z]+?)(Db|Queue)?(_Ext)?$/.exec(kw) ?? []
  const kind = KINDS[k] ?? "system"
  const f = fields(cx, kw, raw, kind === "person" || kind === "system" ? PERSON : CONTAINER, EL_KEPT)
  if (!f) return
  const id = f["id"]
  if (!id) return R.expected(cx, "an element's id")
  const e = R.ensure(s.elements, id, () => ({ id, kind }), s.spans, cx.span, `e:${id}`)
  e.kind = kind
  if (ext === undefined) delete e.external
  else e.external = true
  putAll(e, [
    ["variant", variant === "Db" ? "database" : variant === "Queue" ? "queue" : ""],
    ["label", f["label"] ?? ""],
    ["technology", f["techn"]],
    ["description", f["descr"]],
    ["tags", f["tags"]],
    ["link", f["link"]],
    ["boundary", parentOf(cx)]
  ])
}

const relation = (s: State, cx: Cx, kw: string, raw: string): void => {
  const f = fields(cx, kw, raw, kw === "RelIndex" ? ["index", ...REL] : REL, REL_KEPT)
  if (!f) return
  const [from, to, label] = [f["from"], f["to"], f["label"]]
  if (!from || !to || label === undefined) return R.lossy(cx, `a ${kw} without its two ends and words is not kept`)
  const key = `${from}->${to}`
  const r = R.ensure(s.rels, key, () => ({ from, to }), s.spans, cx.span, `r:${key}`)
  putAll(r, [["way", WAYS[kw] ?? ""], ["label", label], ["technology", f["techn"]], ["description", f["descr"]]])
}

const style = (s: State, cx: Cx, kw: string, raw: string): void => {
  if (kw === "UpdateRelStyle") {
    const f = fields(cx, kw, raw, REL_STYLE, ["from", "to", "textColor", "lineColor"])
    if (!f) return
    const key = `${f["from"] ?? ""}->${f["to"] ?? ""}`
    return rule(s, cx, `relations/${key}`, s.rels.has(key), { color: f["textColor"], stroke: f["lineColor"] })
  }
  const f = fields(cx, kw, raw, STYLE, ["id", "bgColor", "fontColor", "borderColor", "techn"])
  if (!f) return
  const id = f["id"] ?? ""
  const [e, b] = [s.elements.get(id), s.bounds.get(id)]
  put(e ?? b ?? {}, "technology", f["techn"])
  const paint = { fill: f["bgColor"], color: f["fontColor"], stroke: f["borderColor"] }
  rule(s, cx, `${e ? "elements" : "boundaries"}/${id}`, (e ?? b) !== undefined, paint)
}

const finish = (s: State, cx: Cx): Model => {
  const [elements, boundaries, relations] = [[...s.elements.values()], [...s.bounds.values()], [...s.rels.values()]]
  R.flushSpans(cx, "elements", elements, (e) => s.spans.get(`e:${e.id}`))
  R.flushSpans(cx, "boundaries", boundaries, (b) => s.spans.get(`b:${b.id}`))
  R.flushSpans(cx, "relations", relations, (r) => s.spans.get(`r:${r.from}->${r.to}`))
  return {
    ...R.plainFront(s),
    ...(s.level ? { level: s.level } : {}),
    ...(s.elementsInRow !== undefined ? { elementsInRow: s.elementsInRow } : {}),
    ...(s.boundariesInRow !== undefined ? { boundariesInRow: s.boundariesInRow } : {}),
    elements,
    ...(boundaries.length === 0 ? {} : { boundaries }),
    relations,
    ...(s.rules.length === 0 ? {} : { look: { rules: s.rules } })
  }
}

const q = (s: string) =>
  `"${String.replace(String.replace(String.replace(s, /#(?=\w+;)/g, "#35;"), /"/g, "#quot;"), /\n/g, "<br>")}"`
const bare = (id: string) => (/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(id) ? id : q(id))
const argsOf = (places: ReadonlyArray<string>, f: Fields): string => {
  const placed = places.slice(
    0,
    Option.match(Array.findLastIndex(places, (k) => f[k] !== undefined), { onNone: () => 0, onSome: (i) => i + 1 })
  )
  const named = Array.filter(Record.keys(f), (k) => f[k] !== undefined && !placed.includes(k))
  const fmt = (k: string) => (k === "id" || k === "from" || k === "to" ? bare(f[k] ?? "") : q(f[k] ?? ""))
  return Array.join([...Array.map(placed, fmt), ...Array.map(named, (k) => `$${k}=${q(f[k] ?? "")}`)], ", ")
}
const plain = (t: string) => t === String.trim(t) && !/[#;{}<\n]|^["`]|["`]$/.test(t)
const KW: Readonly<Record<string, string>> =
  /*#__PURE__*/ (() => Record.fromEntries(Array.map(Record.toEntries(KINDS), ([k, v]) => [v, k])))()
const FRAMES: Readonly<Record<string, string>> = /*#__PURE__*/ (() =>
  Record.fromEntries(
    Array.flatMap(Record.toEntries(BOUNDS), ([k, [kind]]) => (k === "Node" ? [] : [[kind ?? "", k]]))
  ))()

const styleLine = (m: Model) => (r: Look.Rule): string | undefined => {
  const [key = "", more] = r.when.ids ?? []
  const { fill, color, stroke, ...rest } = r.set
  const paints = [fill, color, stroke]
  if (more !== undefined || Struct.keys(r.when).length !== 1 || Struct.keys(rest).length > 0) return undefined
  if (
    Array.every(paints, (p) => p === undefined) || Array.some(paints, (p) => p !== undefined && typeof p !== "string")
  ) return
  const [coll, id = ""] = String.split(key, /\/(.*)/s)
  const rel = coll === "relations"
    ? Array.findFirst(m.relations, (x) => !x.id && `${x.from}->${x.to}` === id)
    : Option.none()
  if (Option.isSome(rel) && fill === undefined) {
    return `UpdateRelStyle(${
      argsOf(["from", "to"], { from: rel.value.from, to: rel.value.to, textColor: color, lineColor: stroke })
    })`
  }
  const own: ReadonlyArray<{ readonly id: string }> | undefined = coll === "elements"
    ? m.elements
    : coll === "boundaries" && !Array.some(m.elements, (e) => e.id === id)
    ? m.boundaries
    : []
  if (own === undefined || !Array.some(own, (p) => p.id === id)) return undefined
  return `UpdateElementStyle(${argsOf(["id"], { id, bgColor: fill, fontColor: color, borderColor: stroke })})`
}

type Item = string | { readonly id: string; readonly open: string; readonly children: Array<Item> }
const flushItems = (items: ReadonlyArray<Item>, w: Grammar.Writer): void => {
  for (const it of items) {
    if (typeof it === "string") w.line(it)
    else {w.block(
        it.open,
        () => (it.children.length === 0 ? w.line(`UpdateElementStyle(${bare(it.id)})`) : flushItems(it.children, w)),
        "}"
      )}
  }
}

/** The title, the description and the row sizes: what comes before the elements. */
const writeHead = (m: Model, w: Grammar.Writer): void => {
  if (m.title !== undefined && plain(m.title)) w.line(`title ${m.title}`)
  R.writeDescr(m, w)
  const [a, b] = [m.elementsInRow, m.boundariesInRow]
  if (a !== undefined || b !== undefined) {
    w.line(
      `UpdateLayoutConfig(${a === undefined ? "\"\"" : `$c4ShapeInRow="${a}"`}${
        b === undefined ? "" : `, $c4BoundaryInRow="${b}"`
      })`
    )
  }
}

/** An element's statement: its keyword, with its variant and `_Ext`, and its fields. */
const elementLine = (e: Model["elements"][number]): string => {
  const v = e.kind === "person" ? "" : e.variant === "database" ? "Db" : e.variant === "queue" ? "Queue" : ""
  const places = e.kind === "person" || e.kind === "system"
    ? ["id", "label", "descr"]
    : ["id", "label", "techn", "descr"]
  const f = {
    id: e.id,
    label: e.label ?? "",
    techn: e.technology,
    descr: e.description,
    tags: e.tags,
    link: e.link
  }
  return `${KW[e.kind] ?? "System"}${v}${e.external ? "_Ext" : ""}(${argsOf(places, f)})`
}

/** The elements and the boundaries as a tree, in order: each boundary opened once, around what is inside it. */
const itemsOf = (m: Model): Array<Item> => {
  const bounds = m.boundaries ?? []
  const byId = new Map(Array.map(bounds, (x) => [x.id, x]))
  const chain = (id: string | undefined): Array<string> => {
    const out: Array<string> = []
    for (let at = id; at !== undefined && byId.has(at) && !out.includes(at); at = byId.get(at)?.boundary) {
      out.unshift(at)
    }
    return out
  }
  const [root, open, declared]: [Array<Item>, Array<readonly [string, Array<Item>]>, Set<string>] = [
    [],
    [],
    new Set()
  ]
  const shared = (c: ReadonlyArray<string>) => {
    let k = 0
    while (k < open.length && k < c.length && open[k]?.[0] === c[k]) k++
    return k
  }
  const go = (c: ReadonlyArray<string>): Array<Item> => {
    open.length = shared(c)
    for (const id of c.slice(open.length)) {
      const bd = byId.get(id)
      const kw = FRAMES[bd?.kind ?? ""] ?? "Boundary"
      const ps = BOUNDS[kw]?.[1]
      const places = ps === FRAME ? ["id", "label"] : ps === NODE ? NODE.slice(0, 4) : PLAIN.slice(0, 3)
      const f = {
        id,
        label: bd?.label ?? "",
        type: places.includes("type") ? bd?.technology : undefined,
        descr: bd?.description,
        tags: bd?.tags,
        link: bd?.link
      }
      const children: Array<Item> = []
      ;(open.at(-1)?.[1] ?? root).push({ id, open: `${kw}(${argsOf(places, f)}) {`, children })
      open.push([id, children])
    }
    return open.at(-1)?.[1] ?? root
  }
  const dist = (c: ReadonlyArray<string>) => open.length + c.length - 2 * shared(c)
  for (let [i, j] = [0, 0]; i < m.elements.length || j < bounds.length;) {
    const [e, bd] = [m.elements[i], bounds[j]]
    const [ce, cb] = [chain(e?.boundary), bd ? [...chain(bd.boundary), bd.id] : []]
    if (e && (!bd || (Array.every(ce, (id) => declared.has(id)) && dist(ce) <= dist(cb)))) {
      go(ce).push(elementLine(e))
      i++
    } else if (bd) {
      go(cb)
      for (const id of cb) declared.add(id)
      j++
    }
  }
  return root
}

/** The relations, each with the keyword of its way. */
const writeRelations = (m: Model, w: Grammar.Writer): void => {
  for (const r of m.relations) {
    const kw = Option.getOrElse(
      Array.findFirst(Record.keys(WAYS), (k) => k !== "RelIndex" && (WAYS[k] || undefined) === r.way),
      () => "Rel"
    )
    const args = argsOf(["from", "to", "label", "techn", "descr"], {
      from: r.from,
      to: r.to,
      label: r.label ?? "",
      techn: r.technology,
      descr: r.description
    })
    w.line(`${kw}(${args})`)
  }
}

const write = (m: Model, w: Grammar.Writer): void =>
  w.block(HEADERS[LEVELS.indexOf(m.level ?? "context")] ?? "C4Context", () => {
    writeHead(m, w)
    flushItems(itemsOf(m), w)
    writeRelations(m, w)
    for (const l of R.carry(m.look, styleLine(m)).lines) w.line(l)
  })

const lines = (text: string): Array<Grammar.Line> => {
  const out: Array<Grammar.Line> = []
  for (const l of R.braced(text)) {
    const last = out.at(-1)
    if (String.trim(l.text) === "{" && last) out[out.length - 1] = { ...last, text: `${last.text} {` }
    else out.push(l)
  }
  return out
}

/** The C4 grammar. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model, State>({
    keyword: "C4Context",
    aliases: HEADERS.slice(1),
    init,
    header: {
      pattern: "{kw}",
      slots: { kw: { _tag: "Word", of: HEADERS } },
      read: (s, v) => {
        const level = LEVELS[HEADERS.indexOf(globalThis.String(v["kw"]))]
        if (level && level !== "context") s.level = level
      }
    },
    patterns: [
      R.title(R.clean),
      R.accTitle(),
      R.accDescr(),
      {
        pattern: "UpdateLayoutConfig({args:Rest})",
        read: (s, v, cx) => {
          const f = fields(cx, "UpdateLayoutConfig", globalThis.String(v["args"]), ["shapes", "boundaries"], [
            "shapes",
            "boundaries"
          ])
          if (!f) return
          const [a, b] = Array.map([f["shapes"], f["boundaries"]], (t) => Math.min(Number.parseInt(t ?? "") || 0, 1000))
          if (a && a > 0) s.elementsInRow = a
          if (b && b > 0) s.boundariesInRow = b
        }
      },
      {
        pattern: "{kw}({args:Rest})",
        slots: {
          kw: { _tag: "Word", of: [...ELEMENTS, ...Record.keys(WAYS), "UpdateElementStyle", "UpdateRelStyle"] }
        },
        read: (s, v, cx) => {
          const [kw, raw] = [globalThis.String(v["kw"]), globalThis.String(v["args"])]
          if (WAYS[kw] !== undefined) relation(s, cx, kw, raw)
          else if (String.startsWith(kw, "Update")) style(s, cx, kw, raw)
          else element(s, cx, kw, raw)
        }
      }
    ],
    blocks: [{
      open: {
        pattern: "{kw}({args:Rest}) {",
        slots: { kw: { _tag: "Word", of: Record.keys(BOUNDS) } },
        read: (s, v, cx) => {
          const kw = globalThis.String(v["kw"])
          const [kind, places] = BOUNDS[kw] ?? [undefined, PLAIN]
          const typed = !kind || String.startsWith(kind, "node") ? ["type"] : []
          const f = fields(cx, kw, globalThis.String(v["args"]), places, [
            "id",
            "label",
            "descr",
            "tags",
            "link",
            ...typed
          ])
          if (!f) return
          const id = f["id"]
          if (!id) return R.expected(cx, "a boundary's id")
          const b = R.ensure(s.bounds, id, () => ({ id }), s.spans, cx.span, `b:${id}`)
          putAll(b, [
            ["kind", kind ?? ""],
            ["label", f["label"] ?? ""],
            ["technology", f["type"]],
            ["description", f["descr"]],
            ["tags", f["tags"]],
            ["link", f["link"]],
            ["boundary", parentOf(cx)]
          ])
          Object.assign(cx.blocks.at(-1)?.state ?? {}, { id })
        }
      },
      close: "}"
    }],
    finish,
    lines,
    writeFront: (m) => ({
      ...(m.title === undefined || plain(m.title) ? {} : { title: m.title }),
      ...(m.description !== undefined && String.includes(m.description, "\n") ? { description: m.description } : {}),
      layout: m.layout,
      look: R.carry(m.look, styleLine(m)).look
    }),
    write
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(C4Diagram, grammar)
