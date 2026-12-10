/**
 * Wardley map, part 4 of 4: the Mermaid grammar and codec (`wardley-beta`).
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/parser.ts, builder.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { Wardley } from "./index.ts"
import { Sourcing, type Wardley as Model } from "./model.ts"

type Node = R.Mut<Model["nodes"][number]>
type Link = R.Mut<Model["links"][number]>
const init = () => ({
  ...R.titled(),
  size: R.opt<Model["size"]>(),
  stages: R.opt<Model["stages"]>(),
  annotationsAt: R.opt<Model["annotationsAt"]>(),
  pipeline: R.opt<string>(),
  nodes: R.arr<Node>(),
  links: R.arr<Link>(),
  notes: R.arr<NonNullable<Model["notes"]>[number]>(),
  annotations: R.arr<NonNullable<Model["annotations"]>[number]>(),
  forces: R.arr<NonNullable<Model["forces"]>[number]>(),
  ids: new Map<string, number>(),
  linkSpans: R.arr<Problem.Span>(),
  evolves: R.arr<readonly [string, number]>()
})
type State = ReturnType<typeof init>
type Cx = Grammar.Context<State>

const PAIR = /\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/
const COMPONENT =
  /^("[^"]*"|[^"[\]]+?)\s*\[\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*(-?\d+(?:\.\d+)?)\s*)?\](?:\s*label\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\])?((?:\s*\(?\s*(?:build|buy|outsource|market|inertia)\s*\)?)*)\s*$/
const LINK =
  /^("[^"]*"|.+?)\s*(?:(\+'([^']*)'(<>|<|>)|\+<>|\+<|\+>)\s*(-\.->|-->|->)?|(-\.->|-->|->))\s*("[^"]*"|[^;]+?)\s*(\+<>|\+<|\+>)?\s*(?:;\s*(.*))?$/
const FLOWS: Record<string, Link["flow"]> = { "+>": "forward", "+<": "backward", "+<>": "bidirectional" }
const PORT = { forward: "+>", backward: "+<", bidirectional: "+<>" } as const

// pattern-exception: PAT-04 — a name's quotes taken off, for every name read (bench: wardley parse 1.036 with this regex replace through effect/String, 1.003 native)
// oxlint-disable-next-line effecttsgo/prefer-effect-string
const strip = (s: string): string => String.trim(s).replace(/^"([\s\S]*)"$/, "$1")
const percent = (raw: string | undefined, what: string, cx: Cx): number | undefined => {
  const v = globalThis.Number(raw)
  const p = Number.round(v <= 1 ? v * 100 : v, 4)
  if (!(Number.between(p, { minimum: 0, maximum: 100 }))) {
    cx.fail(`${what} must be from 0 to 1, or a percentage to 100, and is ${raw}`)
    return undefined
  }
  return p
}
const placed = (rest: string, what: string, cx: Cx) => {
  const p = PAIR.exec(rest)
  if (p === null) {
    cx.fail(`${what} needs a place: [visibility, evolution]`)
    return undefined
  }
  const visibility = percent(p[1], `${what}'s visibility`, cx)
  const evolution = visibility === undefined ? undefined : percent(p[2], `${what}'s evolution`, cx)
  if (visibility === undefined || evolution === undefined) return undefined
  return { visibility, evolution, after: String.trim(String.slice(rest, p.index + p[0].length)) }
}

const upsert = (s: State, node: Node, cx: Cx): void => {
  const at = s.ids.get(node.id)
  if (at === undefined) {
    const idx = s.nodes.push(node) - 1
    s.ids.set(node.id, idx)
    cx.track("nodes", idx)
  } else {
    s.nodes[at] = { ...s.nodes[at], ...node }
  }
}

/**
 * Where a component sits, as [visibility, evolution]. A part of a pipeline gives one value, its evolution, and sits at
 * its pipeline's visibility. Undefined, with the failure reported, when the values don't fit.
 */
const placeOf = (
  s: State,
  parent: string | undefined,
  name: string,
  [a, b]: readonly [string | undefined, string | undefined],
  cx: Cx
): readonly [number, number] | undefined => {
  if (parent !== undefined) {
    if (b !== undefined) {
      cx.fail(`a part of a pipeline has one value, its evolution: component ${name} [e]`)
      return undefined
    }
    const ev = percent(a, `${name}'s evolution`, cx)
    return ev === undefined ? undefined : [s.nodes[s.ids.get(parent) ?? -1]?.visibility ?? 0, ev]
  }
  if (b === undefined) {
    cx.fail(`${name} needs two values: [visibility, evolution]`)
    return undefined
  }
  const vis = percent(a, `${name}'s visibility`, cx)
  const ev = vis === undefined ? undefined : percent(b, `${name}'s evolution`, cx)
  return vis === undefined || ev === undefined ? undefined : [vis, ev]
}

const component = (anchor: boolean) =>
  R.rest<State>(anchor ? "anchor" : "component", (s, rest, cx) => {
    const c = COMPONENT.exec(rest)
    if (c === null) {
      return cx.fail(
        `${String.slice(rest, 0, 60)} is not a ${anchor ? "anchor" : "component"}: write Name [visibility, evolution]`
      )
    }
    const [, raw = "", a, b, lx, ly, tags = ""] = c
    const name = strip(raw)
    const parent = anchor ? undefined : s.pipeline
    const place = placeOf(s, parent, name, [a, b], cx)
    if (place === undefined) return
    const id = R.slug(parent === undefined ? name : `${parent}_${name}`)
    const n: Node = { id, visibility: place[0], evolution: place[1] }
    if (name !== id) n.label = name
    if (anchor) n.kind = "anchor"
    if (parent !== undefined) n.pipeline = parent
    if (lx !== undefined && ly !== undefined) n.labelOffset = { x: globalThis.Number(lx), y: globalThis.Number(ly) }
    const named = /build|buy|outsource|market/.exec(tags)?.[0]
    const sourcing = Array.findFirst(Sourcing.literals, (k) => k === named)
    if (Option.isSome(sourcing)) n.sourcing = sourcing.value
    if (/inertia/.test(tags)) n.inertia = true
    upsert(s, n, cx)
  })

const clamp = (v: number) => Number.clamp(v, { minimum: 200, maximum: 10000 })
const size = /*#__PURE__*/ R.rest<State>("size", (s, rest, cx) => {
  const p = PAIR.exec(rest)
  if (p === null) return cx.fail("size needs [width, height]")
  const [w, h] = [globalThis.Number(p[1]), globalThis.Number(p[2])]
  const [width, height] = [clamp(w), clamp(h)]
  if (width !== w || height !== h) R.lossy(cx, `size [${w}, ${h}] is kept within 200 to 10000`, "/size")
  s.size = { width, height }
})
const evolution = /*#__PURE__*/ R.rest<State>("evolution", (s, rest) => {
  s.stages = Array.map(String.split(rest, "->"), (seg) => {
    const [, name = "", at, second] = /^\s*("[^"]*"|[^@/]+?)\s*(?:@\s*([\d.]+))?\s*(?:\/\s*([^@]+?))?\s*$/.exec(seg) ??
      []
    const full = second === undefined ? strip(name) : `${strip(name)} / ${String.trim(second)}`
    return at === undefined ? { name: full } : { name: full, boundary: Math.min(1, globalThis.Number(at)) }
  })
})
const pipeline: Grammar.Block<State> = {
  open: /*#__PURE__*/ R.rest<State>("pipeline", (s, rest, cx) => {
    const name = strip(String.replace(rest, /\{\s*$/, ""))
    const id = R.slug(name)
    if (!s.ids.has(id)) return cx.fail(`pipeline ${name} names no component written before it`)
    s.pipeline = id
  }),
  close: "}",
  closed: (s) => void (s.pipeline = undefined)
}
const evolve = /*#__PURE__*/ R.rest<State>("evolve", (s, rest, cx) => {
  const [, name = "", e] = /^("[^"]*"|.+?)\s+(-?[\d.]+)\s*$/.exec(rest) ?? []
  const p = percent(e, `${name}'s evolve`, cx)
  if (p !== undefined) s.evolves.push([strip(name), p])
})
const note = /*#__PURE__*/ R.rest<State>("note", (s, rest, cx) => {
  const t = /^"([^"]*)"/.exec(String.trim(rest))
  const p = placed(rest, "a note", cx)
  if (p !== undefined) {
    cx.track("notes", s.notes.push({ text: t?.[1] ?? p.after, visibility: p.visibility, evolution: p.evolution }) - 1)
  }
})
const annotations = /*#__PURE__*/ R.rest<State>("annotations", (s, rest, cx) => {
  const p = placed(rest, "annotations", cx)
  if (p !== undefined) s.annotationsAt = { visibility: p.visibility, evolution: p.evolution }
})
const annotation = /*#__PURE__*/ R.rest<State>("annotation", (s, rest, cx) => {
  const [, n = "0", after = ""] = /^(\d+)\s*,\s*([\s\S]*)$/.exec(rest) ?? []
  const p = placed(after, `annotation ${n}`, cx)
  if (p === undefined) return
  const text = strip(p.after)
  const a = {
    number: globalThis.Number(n),
    visibility: p.visibility,
    evolution: p.evolution,
    ...(text === "" ? {} : { text })
  }
  cx.track("annotations", s.annotations.push(a) - 1)
})
const force = (slows: boolean) =>
  R.rest<State>(slows ? "deaccelerator" : "accelerator", (s, rest, cx) => {
    const p = placed(rest, slows ? "a deaccelerator" : "an accelerator", cx)
    if (p === undefined) return
    const f = {
      name: strip(String.split(rest, "[")[0]),
      visibility: p.visibility,
      evolution: p.evolution
    }
    cx.track("forces", s.forces.push(slows ? { ...f, slows } : f) - 1)
  })
const link = /*#__PURE__*/ R.stmt<State>((s, raw, cx) => {
  const l = LINK.exec(raw)
  if (l === null) return cx.fail(`${String.slice(raw, 0, 60)} is not a statement of a Wardley map`)
  const [, from = "", port, quoted, way, arrow, bare, to = "", after, label] = l
  const flow = FLOWS[port !== undefined && String.startsWith(port, "+'") ? `+${way}` : port ?? ""] ?? FLOWS[after ?? ""]
  const out: Link = { from: strip(from), to: strip(to) }
  if ((arrow ?? bare) === "-.->") out.dashed = true
  const words = quoted ?? (label === undefined ? undefined : String.trim(label))
  if (words !== undefined && words !== "") out.label = words
  if (flow !== undefined) out.flow = flow
  s.links.push(out)
  s.linkSpans.push(cx.span)
})

const finish = (s: State, cx: Cx): Model => {
  const ids = new Map<string, string>()
  for (const n of s.nodes) {
    ids.set(n.id, n.id)
    if (!ids.has(n.label ?? n.id)) ids.set(n.label ?? n.id, n.id)
  }
  const find = (name: string) => ids.get(name) ?? ids.get(R.slug(name))
  const links: Array<Link> = []
  const spans: Array<Problem.Span | undefined> = []
  Array.forEach(s.links, (l, i) => {
    const [from, to] = [find(l.from), find(l.to)]
    if (from !== undefined && to !== undefined) {
      links.push({ ...l, from, to })
      spans.push(s.linkSpans[i])
    } else {
      cx.report(Problem.make("omitted", "/links", `the link ${l.from} -> ${l.to} names no node`))
    }
  })
  R.flushSpans(cx, "links", links, (_, i) => spans[i])
  const heading = new Map<string, number>()
  for (const [name, e] of s.evolves) {
    const id = find(name)
    if (id === undefined) {
      cx.report(Problem.make("omitted", "/nodes", `evolve ${name} names no node`))
    } else heading.set(id, e)
  }
  return {
    ...R.plainFront(s),
    ...(s.size === undefined ? {} : { size: s.size }),
    ...(s.stages === undefined ? {} : { stages: s.stages }),
    ...(s.annotationsAt === undefined ? {} : { annotationsAt: s.annotationsAt }),
    nodes: Array.map(s.nodes, (n) => (heading.has(n.id) ? { ...n, evolve: heading.get(n.id) ?? 0 } : n)),
    links,
    ...(s.notes.length === 0 ? {} : { notes: s.notes }),
    ...(s.annotations.length === 0 ? {} : { annotations: s.annotations }),
    ...(s.forces.length === 0 ? {} : { forces: s.forces })
  }
}

const lines = (text: string): Array<Grammar.Line> =>
  Array.map(
    R.joinLines(text, (t) => /^\s*accDescr\s*\{/.test(t) && !String.includes(t, "}")),
    (l) => /^\s*(?:accDescr\s*\{|%%)/.test(l.text) ? l : { ...l, text: String.replace(l.text, /\s+%%.*$/, "") }
  )

const dec = (v: number): string => {
  const t = globalThis.String(globalThis.Number(v.toFixed(8)))
  return String.includes(t, ".") ? t : `${t}.0`
}
const pct = (v: number): string => dec(v / 100)
const nameOf = (s: string): string => (/^[A-Za-z][\w&()]*(?:[ \t-][\w&()]+)*$/.test(s) && !/->/.test(s) ? s : `"${s}"`)
const where = (p: { readonly visibility: number; readonly evolution: number }) =>
  `[${pct(p.visibility)}, ${pct(p.evolution)}]`
const offsetOf = (n: Model["nodes"][number]) =>
  n.labelOffset === undefined ? "" : ` label [${n.labelOffset.x}, ${n.labelOffset.y}]`

const nodeName = (n: Model["nodes"][number], report: Grammar.Report): string => {
  const own = n.label ?? n.id
  if (R.slug(own) !== n.id && R.slug(`${n.pipeline}_${own}`) !== n.id) {
    R.lossy({ report }, `${n.id}'s id is not written: Mermaid names it ${own}`, `/nodes/${n.id}/id`)
  }
  return nameOf(own)
}

const writePipeline = (
  m: Model,
  parentId: string,
  parent: Model["nodes"][number] | undefined,
  w: Grammar.Writer,
  report: Grammar.Report
): void =>
  w.block(`pipeline ${nameOf(parent?.label ?? parentId)} {`, () => {
    for (const p of m.nodes) {
      if (p.pipeline !== parentId) continue
      if (p.visibility !== parent?.visibility) {
        R.lossy({ report }, `${p.id} is drawn at its pipeline's visibility`, `/nodes/${p.id}/visibility`)
      }
      w.line(`component ${nodeName(p, report)} [${pct(p.evolution)}]${offsetOf(p)}`)
    }
  }, "}")

type ById = ReadonlyMap<string, Model["nodes"][number]>

/** The title, the description, the size and the stages: what comes before the map's parts. */
const writeHead = (m: Model, w: Grammar.Writer): void => {
  if (m.title !== undefined && !String.includes(m.title, "\n")) w.line(`title ${m.title}`)
  if (m.description !== undefined) {
    w.line(`accDescr${String.includes(m.description, "\n") ? `{\n${m.description}\n}` : `: ${m.description}`}`)
  }
  if (m.size !== undefined) w.line(`size [${m.size.width}, ${m.size.height}]`)
  if (m.stages !== undefined && m.stages.length > 0) {
    const stages = Array.join(
      Array.map(m.stages, (s) => {
        const [first, second] = String.split(s.name, " / ")
        const at = s.boundary === undefined ? "" : `@${dec(s.boundary)}`
        return `${/->|@|\//.test(first) ? `"${first}"` : first}${at}${second === undefined ? "" : ` / ${second}`}`
      }),
      " -> "
    )
    w.line(`evolution ${stages}`)
  }
}

/** The components and anchors in order, a pipeline written whole where its first part is. */
const writeNodes = (m: Model, byId: ById, w: Grammar.Writer, report: Grammar.Report): void => {
  const done = new Set<string>()
  for (const n of m.nodes) {
    if (n.pipeline !== undefined && byId.has(n.pipeline)) {
      if (done.has(n.pipeline)) continue
      done.add(n.pipeline)
      writePipeline(m, n.pipeline, byId.get(n.pipeline), w, report)
      continue
    }
    const tags = `${n.sourcing === undefined ? "" : ` (${n.sourcing})`}${n.inertia === true ? " (inertia)" : ""}`
    w.line(`${n.kind === "anchor" ? "anchor" : "component"} ${nodeName(n, report)} ${where(n)}${offsetOf(n)}${tags}`)
  }
}

/** The links, each between its ends' names, with its flow, its dashes and its label. */
const writeLinks = (m: Model, byId: ById, w: Grammar.Writer): void => {
  for (const l of m.links) {
    const [a, b] = [byId.get(l.from), byId.get(l.to)]
    const flow = l.flow === undefined ? "" : ` ${PORT[l.flow]}`
    const arrow = l.dashed === true ? " -.->" : flow === "" ? " ->" : ""
    w.line(
      `${nameOf(a?.label ?? l.from)}${flow}${arrow} ${nameOf(b?.label ?? l.to)}${
        l.label === undefined ? "" : ` ; ${l.label}`
      }`
    )
  }
}

/** What is written over the map: evolutions, notes, annotations and forces. */
const writeOver = (m: Model, w: Grammar.Writer): void => {
  for (const n of m.nodes) if (n.evolve !== undefined) w.line(`evolve ${nameOf(n.label ?? n.id)} ${pct(n.evolve)}`)
  for (const n of m.notes ?? []) w.line(`note "${n.text}" ${where(n)}`)
  if (m.annotationsAt !== undefined) w.line(`annotations ${where(m.annotationsAt)}`)
  for (const a of m.annotations ?? []) w.line(`annotation ${a.number},${where(a)} "${a.text ?? ""}"`)
  for (const f of m.forces ?? []) {
    w.line(`${f.slows === true ? "deaccelerator" : "accelerator"} ${nameOf(f.name)} ${where(f)}`)
  }
}

const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void =>
  w.block("wardley-beta", () => {
    const byId: ById = new Map(Array.map(m.nodes, (n) => [n.id, n]))
    writeHead(m, w)
    writeNodes(m, byId, w, report)
    writeLinks(m, byId, w)
    writeOver(m, w)
  })

/** The Wardley grammar: its statements a line each, a pipeline a block, the grid in front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model, State>({
  keyword: "wardley-beta",
  init,
  header: /*#__PURE__*/ R.header("wardley-beta"),
  patterns: [
    /*#__PURE__*/ R.title((t) => String.trim(t)),
    /*#__PURE__*/ R.accTitle(),
    /*#__PURE__*/ R.accDescr(),
    size,
    evolution,
    /*#__PURE__*/ component(true),
    /*#__PURE__*/ component(false),
    evolve,
    note,
    annotations,
    annotation,
    /*#__PURE__*/ force(false),
    /*#__PURE__*/ force(true),
    link
  ],
  blocks: [pipeline],
  lines,
  finish,
  front: {
    section: ["wardley-beta", "wardley"],
    fields: { showGrid: /*#__PURE__*/ R.bool("showGrid") },
    write: (m) => (m.title !== undefined && String.includes(m.title, "\n") ? { title: m.title } : {})
  },
  write
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Wardley, grammar)
