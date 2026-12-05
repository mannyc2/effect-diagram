/**
 * Wardley map, part 4 of 4: the Mermaid grammar and codec. `wardley-beta`, then a line each: `title`, `size [w, h]`,
 * `evolution A -> B@0.4 -> C / D`, `anchor Name [visibility, evolution]`, `component Name [v, e]` with `label
 * [x, y]`, `(build)`, `(buy)`, `(outsource)` or `(market)` and `(inertia)`, `pipeline Name {` with a `component
 * Name [e]` line per part and `}`, links (`A -> B`, dashed `A -.-> B`, a flow `A +> B`, `A +< B`, `A +<> B` or
 * `A +'label'> B`, a label after `;`), `evolve Name e`, `note "text" [v, e]`, `annotations [v, e]`, `annotation
 * n,[v, e] "text"`, `accelerator` and `deaccelerator Name [v, e]`. A value up to 1 is a fraction and a larger one a
 * percentage, as Mermaid reads it. Front matter `config.wardley-beta.showGrid` draws the grid.
 *
 * Ids: a name made a part id (characters other than letters, digits, `_`, `.` and `-` become `_`), the name the label
 * when they differ; a name given twice is one node, as Mermaid builds it. A part of a pipeline is `Parent_Part`.
 * Links and `evolve` name nodes by name or id; a link to a name no node has is dropped and said `omitted`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/parser.ts, builder.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import { slug } from "../../internal/treeReader.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Wardley } from "./index.ts"
import { Sourcing, type Wardley as Model } from "./model.ts"

type Mutable<T> = { -readonly [K in keyof T]: T[K] }
type Node = Mutable<Model["nodes"][number]>
type Link = Mutable<Model["links"][number]>
type P = Grammar.Pattern<Model>
type Cx = Grammar.Context<Model>

const PAIR = /\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/
// A name, its place (a pipeline's component gives one value, its evolution), its label's offset and its tags.
const COMPONENT =
  /^("[^"]*"|[^"[\]]+?)\s*\[\s*(-?\d+(?:\.\d+)?)\s*(?:,\s*(-?\d+(?:\.\d+)?)\s*)?\](?:\s*label\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\])?((?:\s*\(?\s*(?:build|buy|outsource|market|inertia)\s*\)?)*)\s*$/
const LINK =
  /^("[^"]*"|.+?)\s*(?:(\+'([^']*)'(<>|<|>)|\+<>|\+<|\+>)\s*(-\.->|-->|->)?|(-\.->|-->|->))\s*("[^"]*"|[^;]+?)\s*(\+<>|\+<|\+>)?\s*(?:;\s*(.*))?$/
const FLOWS: Record<string, Link["flow"]> = { "+>": "forward", "+<": "backward", "+<>": "bidirectional" }
const PORT = { forward: "+>", backward: "+<", bidirectional: "+<>" } as const

const unquote = (s: string): string => s.trim().replace(/^"([\s\S]*)"$/, "$1")
/** A value up to 1 is a fraction, larger a percentage; past 100 is refused, as Mermaid refuses it. */
const percent = (raw: string | undefined, what: string): number => {
  const v = Number(raw)
  const p = Math.round((v <= 1 ? v * 100 : v) * 1e4) / 1e4
  if (!(p >= 0 && p <= 100)) throw new Error(`${what} must be from 0 to 1, or a percentage to 100, and is ${raw}`)
  return p
}

/** A read's nodes by name and id, the open pipeline, and what later lines name. */
interface State {
  readonly ids: Map<string, number>
  pipeline?: string | undefined
  readonly evolves: Array<readonly [string, number]>
}
const states = /*#__PURE__*/ new WeakMap<object, State>()
const stateOf = (cx: Cx): State => {
  let s = states.get(cx.state)
  if (s === undefined) states.set(cx.state, s = { ids: new Map(), evolves: [] })
  return s
}

/** A node read: a new one appended, a name given again updating the first. */
const upsert = (m: Model, cx: Cx, node: Node): Model => {
  const s = stateOf(cx)
  const at = s.ids.get(node.id)
  if (at === undefined) {
    s.ids.set(node.id, m.nodes.length)
    return { ...m, nodes: [...m.nodes, node] }
  }
  return { ...m, nodes: m.nodes.map((n, i) => (i === at ? { ...n, ...node } : n)) }
}

const line = (word: string, read: (m: Model, rest: string, cx: Cx) => Model): P => ({
  pattern: `${word} {rest:Rest}`,
  slots: {},
  read: (m, v, cx) => read(m, String(v["rest"] ?? ""), cx)
})

const component = (anchor: boolean): P =>
  line(anchor ? "anchor" : "component", (m, rest, cx) => {
    const c = COMPONENT.exec(rest)
    if (c === null) {
      throw new Error(
        `${rest.slice(0, 60)} is not a ${anchor ? "anchor" : "component"}: write Name [visibility, evolution]`
      )
    }
    const [, raw = "", a, b, lx, ly, tags = ""] = c
    const name = unquote(raw)
    const parent = anchor ? undefined : stateOf(cx).pipeline
    const id = slug(parent === undefined ? name : `${parent}_${name}`)
    const n: Node = { id, visibility: 0, evolution: 0 }
    if (name !== id) n.label = name
    if (anchor) n.kind = "anchor"
    if (parent !== undefined) {
      if (b !== undefined) throw new Error(`a part of a pipeline has one value, its evolution: component ${name} [e]`)
      const owner = m.nodes[stateOf(cx).ids.get(parent) ?? -1]
      n.visibility = owner?.visibility ?? 0
      n.evolution = percent(a, `${name}'s evolution`)
      n.pipeline = parent
    } else {
      if (b === undefined) throw new Error(`${name} needs two values: [visibility, evolution]`)
      n.visibility = percent(a, `${name}'s visibility`)
      n.evolution = percent(b, `${name}'s evolution`)
    }
    if (lx !== undefined && ly !== undefined) n.labelOffset = { x: Number(lx), y: Number(ly) }
    const named = /build|buy|outsource|market/.exec(tags)?.[0]
    const sourcing = Sourcing.literals.find((k) => k === named)
    if (sourcing !== undefined) n.sourcing = sourcing
    if (/inertia/.test(tags)) n.inertia = true
    return upsert(m, cx, n)
  })

const placed = (rest: string, what: string): { visibility: number; evolution: number; after: string } => {
  const p = PAIR.exec(rest)
  if (p === null) throw new Error(`${what} needs a place: [visibility, evolution]`)
  return {
    visibility: percent(p[1], `${what}'s visibility`),
    evolution: percent(p[2], `${what}'s evolution`),
    after: rest.slice(p.index + p[0].length).trim()
  }
}

const [anchor, comp] = [/*#__PURE__*/ component(true), /*#__PURE__*/ component(false)]

const header: P = { pattern: "{kw}", slots: { kw: { _tag: "Word", of: ["wardley-beta"] } }, read: (m) => m }
const title: P = { pattern: "title {t:Rest}", slots: {}, read: (m, v) => ({ ...m, title: String(v["t"]).trim() }) }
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
const clamp = (v: number) => Math.min(10000, Math.max(200, v))
const size = /*#__PURE__*/ line("size", (m, rest, cx) => {
  const p = PAIR.exec(rest)
  if (p === null) throw new Error("size needs [width, height]")
  const [w, h] = [Number(p[1]), Number(p[2])]
  const [width, height] = [clamp(w), clamp(h)]
  if (width !== w || height !== h) {
    cx.report({
      code: "lossy",
      severity: "info",
      at: "/size",
      message: `size [${w}, ${h}] is kept within 200 to 10000`
    })
  }
  return { ...m, size: { width, height } }
})
const evolution = /*#__PURE__*/ line("evolution", (m, rest) => ({
  ...m,
  stages: rest.split("->").map((s) => {
    const [, name = "", at, second] = /^\s*("[^"]*"|[^@/]+?)\s*(?:@\s*([\d.]+))?\s*(?:\/\s*([^@]+?))?\s*$/.exec(s) ?? []
    const full = second === undefined ? unquote(name) : `${unquote(name)} / ${second.trim()}`
    return at === undefined ? { name: full } : { name: full, boundary: Math.min(1, Number(at)) }
  })
}))
const pipeline: Grammar.Block<Model> = {
  open: /*#__PURE__*/ line("pipeline", (m, rest, cx) => {
    const name = unquote(rest.replace(/\{\s*$/, ""))
    const id = stateOf(cx).ids.has(slug(name)) ? slug(name) : undefined
    if (id === undefined) throw new Error(`pipeline ${name} names no component written before it`)
    stateOf(cx).pipeline = id
    return m
  }),
  close: "}",
  closed: (m, cx) => {
    stateOf(cx).pipeline = undefined
    return m
  }
}
const evolve = /*#__PURE__*/ line("evolve", (m, rest, cx) => {
  const [, name = "", e] = /^("[^"]*"|.+?)\s+(-?[\d.]+)\s*$/.exec(rest) ?? []
  stateOf(cx).evolves.push([unquote(name), percent(e, `${name}'s evolve`)])
  return m
})
const note = /*#__PURE__*/ line("note", (m, rest) => {
  const t = /^"([^"]*)"/.exec(rest.trim())
  const p = placed(rest, "a note")
  return {
    ...m,
    notes: [...(m.notes ?? []), { text: t?.[1] ?? p.after, visibility: p.visibility, evolution: p.evolution }]
  }
})
const annotations = /*#__PURE__*/ line("annotations", (m, rest) => {
  const p = placed(rest, "annotations")
  return { ...m, annotationsAt: { visibility: p.visibility, evolution: p.evolution } }
})
const annotation = /*#__PURE__*/ line("annotation", (m, rest) => {
  const [, n = "0", after = ""] = /^(\d+)\s*,\s*([\s\S]*)$/.exec(rest) ?? []
  const p = placed(after, `annotation ${n}`)
  const text = unquote(p.after)
  const a = { number: Number(n), visibility: p.visibility, evolution: p.evolution }
  return { ...m, annotations: [...(m.annotations ?? []), text === "" ? a : { ...a, text }] }
})
const force = (slows: boolean): P =>
  line(slows ? "deaccelerator" : "accelerator", (m, rest) => {
    const p = placed(rest, slows ? "a deaccelerator" : "an accelerator")
    const name = unquote(rest.slice(0, rest.indexOf("[")))
    const f = { name, visibility: p.visibility, evolution: p.evolution }
    return { ...m, forces: [...(m.forces ?? []), slows ? { ...f, slows } : f] }
  })
const [accelerator, deaccelerator] = [/*#__PURE__*/ force(false), /*#__PURE__*/ force(true)]
const link: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v) => {
    const s = String(v["s"] ?? "")
    const l = LINK.exec(s)
    if (l === null) throw new Error(`${s.slice(0, 60)} is not a statement of a Wardley map`)
    const [, from = "", port, quoted, way, arrow, bare, to = "", after, label] = l
    const flow = FLOWS[port?.startsWith("+'") === true ? `+${way}` : port ?? ""] ?? FLOWS[after ?? ""]
    const out: Link = { from: unquote(from), to: unquote(to) }
    if ((arrow ?? bare) === "-.->") out.dashed = true
    const words = quoted ?? label?.trim()
    if (words !== undefined && words !== "") out.label = words
    if (flow !== undefined) out.flow = flow
    return { ...m, links: [...m.links, out] }
  }
}

/** Names to ids, once every node is read: a link to no node is dropped, an evolve on none too. */
const finish = (m: Model, cx: Cx): Model => {
  const ids = new Map<string, string>()
  for (const n of m.nodes) {
    ids.set(n.id, n.id)
    if (!ids.has(n.label ?? n.id)) ids.set(n.label ?? n.id, n.id)
  }
  const find = (name: string) => ids.get(name) ?? ids.get(slug(name))
  const links = m.links.flatMap((l) => {
    const [from, to] = [find(l.from), find(l.to)]
    if (from !== undefined && to !== undefined) return [{ ...l, from, to }]
    cx.report({
      code: "omitted",
      severity: "warning",
      at: "/links",
      message: `the link ${l.from} -> ${l.to} names no node`
    })
    return []
  })
  const heading = new Map(
    stateOf(cx).evolves.flatMap(([name, e]) => {
      const id = find(name)
      if (id === undefined) {
        cx.report({ code: "omitted", severity: "warning", at: "/nodes", message: `evolve ${name} names no node` })
      }
      return id === undefined ? [] : [[id, e] as const]
    })
  )
  return { ...m, links, nodes: m.nodes.map((n) => (heading.has(n.id) ? { ...n, evolve: heading.get(n.id) ?? 0 } : n)) }
}

/** Logical lines: a `%%` comment after a statement is cut, and `accDescr {` runs on to its `}`. */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    if (/^\s*accDescr\s*\{/.test(t)) { while (!t.includes("}") && i + 1 < raw.length) t += "\n" + raw[++i] }
    else if (!t.trimStart().startsWith("%%")) t = t.replace(/\s+%%.*$/, "")
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

/** A number as Mermaid's map reads one: always with a decimal point. */
const dec = (v: number): string => {
  const t = String(Number(v.toFixed(8)))
  return t.includes(".") ? t : `${t}.0`
}
const pct = (v: number): string => dec(v / 100)
const name = (s: string): string => (/^[A-Za-z][\w&()]*(?:[ \t-][\w&()]+)*$/.test(s) && !/->/.test(s) ? s : `"${s}"`)
const where = (p: { readonly visibility: number; readonly evolution: number }) =>
  `[${pct(p.visibility)}, ${pct(p.evolution)}]`

/** The Wardley grammar: its statements a line each, a pipeline a block, the grid in front matter. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "wardley-beta",
  empty: () => ({ nodes: [], links: [] }),
  patterns: [
    header,
    title,
    accTitle,
    accDescr,
    size,
    evolution,
    anchor,
    comp,
    evolve,
    note,
    annotations,
    annotation,
    accelerator,
    deaccelerator,
    link
  ],
  blocks: [pipeline],
  lines,
  finish,
  readFront: (m, path, value) =>
    /^config\.wardley(-beta)?\.showGrid$/.test(path) && typeof value === "boolean"
      ? { ...m, showGrid: value }
      : undefined,
  writeFront: (m) => ({
    ...(m.title !== undefined && m.title.includes("\n") ? { title: m.title } : {}),
    ...(m.showGrid === undefined ? {} : { config: { "wardley-beta": { showGrid: m.showGrid } } })
  }),
  rows: (m, report) => {
    const row = (pattern: P, rest: string): Grammar.Row<Model> => ({ pattern, values: { rest } })
    const byId = new Map(m.nodes.map((n) => [n.id, n]))
    const label = (n: Model["nodes"][number]) =>
      n.labelOffset === undefined ? "" : ` label [${n.labelOffset.x}, ${n.labelOffset.y}]`
    const text = (n: Model["nodes"][number], own: string) => {
      if (slug(own) !== n.id && slug(`${n.pipeline}_${own}`) !== n.id) {
        report({
          code: "lossy",
          severity: "info",
          at: `/nodes/${n.id}/id`,
          message: `${n.id}'s id is not written: Mermaid names it ${own}`
        })
      }
      return name(own)
    }
    const body: Array<Grammar.Row<Model>> = []
    if (m.title !== undefined && !m.title.includes("\n")) body.push({ pattern: title, values: { t: m.title } })
    if (m.description !== undefined) {
      body.push({
        pattern: accDescr,
        values: { t: m.description.includes("\n") ? `{\n${m.description}\n}` : `: ${m.description}` }
      })
    }
    if (m.size !== undefined) body.push(row(size, `[${m.size.width}, ${m.size.height}]`))
    if (m.stages !== undefined && m.stages.length > 0) {
      body.push(row(
        evolution,
        m.stages.map((s) => {
          const [first = "", second] = s.name.split(" / ")
          const at = s.boundary === undefined ? "" : `@${dec(s.boundary)}`
          return `${/->|@|\//.test(first) ? `"${first}"` : first}${at}${second === undefined ? "" : ` / ${second}`}`
        }).join(" -> ")
      ))
    }
    const emitNodes = () => {
      const done = new Set<string>()
      for (const n of m.nodes) {
        if (n.pipeline !== undefined && byId.has(n.pipeline)) {
          if (done.has(n.pipeline)) continue
          done.add(n.pipeline)
          const parent = byId.get(n.pipeline)
          const parts = m.nodes.filter((p) => p.pipeline === n.pipeline).map((p) => {
            if (p.visibility !== parent?.visibility) {
              report({
                code: "lossy",
                severity: "info",
                at: `/nodes/${p.id}/visibility`,
                message: `${p.id} is drawn at its pipeline's visibility`
              })
            }
            return row(comp, `${text(p, p.label ?? p.id)} [${pct(p.evolution)}]${label(p)}`)
          })
          body.push({
            pattern: pipeline.open,
            values: { rest: `${name(parent?.label ?? n.pipeline)} {` },
            children: parts
          })
          continue
        }
        const tags = `${n.sourcing === undefined ? "" : ` (${n.sourcing})`}${n.inertia === true ? " (inertia)" : ""}`
        body.push(row(n.kind === "anchor" ? anchor : comp, `${text(n, n.label ?? n.id)} ${where(n)}${label(n)}${tags}`))
      }
    }
    emitNodes()
    for (const l of m.links) {
      const [a, b] = [byId.get(l.from), byId.get(l.to)]
      const flow = l.flow === undefined ? "" : ` ${PORT[l.flow]}`
      const arrow = l.dashed === true ? " -.->" : flow === "" ? " ->" : ""
      body.push({
        pattern: link,
        values: {
          s: `${name(a?.label ?? l.from)}${flow}${arrow} ${name(b?.label ?? l.to)}${
            l.label === undefined ? "" : ` ; ${l.label}`
          }`
        }
      })
    }
    for (const n of m.nodes) {
      if (n.evolve !== undefined) body.push(row(evolve, `${name(n.label ?? n.id)} ${pct(n.evolve)}`))
    }
    for (const n of m.notes ?? []) body.push(row(note, `"${n.text}" ${where(n)}`))
    if (m.annotationsAt !== undefined) body.push(row(annotations, where(m.annotationsAt)))
    for (const a of m.annotations ?? []) body.push(row(annotation, `${a.number},${where(a)} "${a.text ?? ""}"`))
    for (const f of m.forces ?? []) {
      body.push(row(f.slows === true ? deaccelerator : accelerator, `${name(f.name)} ${where(f)}`))
    }
    return [{ pattern: header, values: { kw: "wardley-beta" }, children: body }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Wardley, grammar)
