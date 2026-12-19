/**
 * Flowchart, the Mermaid writer: the nodes first, each by its shape's brackets or `@{ shape }`, then the subgraphs as a
 * tree, the lines, classes and clicks, and last the look's rules that Mermaid's lines hold (`classDef`, `style`,
 * `linkStyle`), the rest in front matter; what Mermaid cannot hold is said (`lossy`, `unsupported`). How lines are
 * keyed, which the reader turns `linkStyle` numbers into, is here.
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import type * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import type { Flowchart as Model } from "./model.ts"

const { $is: ruleIs } = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>()
const isGroupRule = /*#__PURE__*/ ruleIs("Group")

type End = NonNullable<Model["edges"][number]["head"]>

/** How lines are keyed: a `linkStyle` line names lines by their places in the model, a look rule by these keys. */
export const EDGES: Part.Keying = { key: "edges", ends: ["from", "to"] }

// dprint-ignore: a table
const WRITTEN: Readonly<Record<string, string>> = {
  box: "rect", round: "rounded", subroutine: "fr-rect", cylinder: "cyl", diamond: "diam", hexagon: "hex", parallelogram: "lean-r"
}
const OPENER: Readonly<Record<string, readonly [string, string]>> =
  /*#__PURE__*/ (() => Record.fromEntries(Array.map(R.BRACKETS, ([o, c, sh]) => [sh, [o, c] as const])))()

const ruleLine = (r: Look.Rule, m: Model, keys: ReadonlyArray<string>): string | undefined => {
  const css = R.cssOf(r.set)
  const w = r.when
  if (css === undefined || Struct.keys(w).length !== 1) return undefined
  if (w.collection === "edges") return `linkStyle default ${css}`
  const basic = R.ruleLine(r, "nodes", (id) => Array.some(m.nodes, (n) => n.id === id))
  if (basic !== undefined) return basic
  const [key = "", more] = w.ids ?? []
  if (more !== undefined) return undefined
  // A key without `/` splits as `indexOf`'s -1 split it: the collection all but its last character, the id all of it.
  const [coll, id] = Option.match(String.indexOf(key, "/"), {
    onNone: () => [String.slice(key, 0, -1), key] as const,
    onSome: (at) => [String.slice(key, 0, at), String.slice(key, at + 1)] as const
  })
  if (
    coll === "groups" && !Array.some(m.nodes, (n) => n.id === id) && m.groups !== undefined &&
    Array.some(m.groups, (g) => g.id === id)
  ) {
    return `style ${id} ${css}`
  }
  const k = coll === "edges" ? keys.indexOf(id) : -1
  return k >= 0 ? `linkStyle ${k} ${css}` : undefined
}

const carried = (m: Model) => {
  const keys = Part.keysOf(m.edges, EDGES)
  const { lines, look } = R.carry(m.look, (r) => ruleLine(r, m, keys))
  const dirs = R.groupDirs(m.layout?.rules, m.groups)
  const lr = m.layout?.rules ?? []
  const lcut = lr.length - dirs.length
  const { direction: _, routes, rules: __, ...settings } = m.layout ?? {}
  const front = lcut === 0 ? settings : { ...settings, rules: lr.slice(0, lcut) }
  return {
    lines,
    dirs: Array.filter(dirs, isGroupRule),
    layout: Struct.keys(front).length === 0 ? undefined : front,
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
  const t = end(e.tail ?? "none", "<")
  const h = end(e.head ?? "arrow", ">")
  if (e.line === "invisible") return String.repeat("~", n + 2)
  if (e.line === "dotted") return `${t}-${String.repeat(".", n)}-${h}`
  const c = e.line === "thick" ? "=" : "-"
  return `${t}${String.repeat(c, n + 1)}${h === "" ? c : h}`
}

const nodeText = (n: Model["nodes"][number]): string => {
  const shape = n.shape ?? "box"
  const br = OPENER[shape]
  if (n.label !== undefined && br !== undefined) return `${n.id}${br[0]}${R.quote(n.label)}${br[1]}`
  if (!n.shape && n.label === undefined) return n.id
  return `${n.id}@{ shape: ${WRITTEN[shape] ?? shape}${n.label === undefined ? "" : `, label: ${R.quote(n.label)}`} }`
}

/**
 * The front matter: the title, a description of more than one line, the lines' curve, and the layout and look rules
 * that no line holds.
 */
export const writeFront = (m: Model): Readonly<Record<string, unknown>> => {
  const c = carried(m)
  const curve = c.routes === "straight" ? "linear" : c.routes === "orthogonal" ? "step" : c.routes && "basis"
  return {
    ...(m.title !== undefined && { title: m.title }),
    ...(m.description !== undefined && String.includes(m.description, "\n") && { description: m.description }),
    ...(curve !== undefined && { config: { flowchart: { curve } } }),
    layout: c.layout,
    look: c.look
  }
}

/** The flowchart text, `flowchart` and its direction first; what Mermaid cannot hold is said (`lossy`). */
export const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void => {
  const dir = m.layout?.direction
  w.block(`flowchart${dir === undefined ? "" : ` ${dir}`}`, () => {
    const c = carried(m)
    const groups = m.groups ?? []
    R.writeDescr(m, w)
    for (const n of m.nodes) {
      if (Array.some(groups, (g) => g.id === n.id)) R.unsupported(report, `node ${n.id} shares its id with a group`)
      w.line(nodeText(n))
    }
    const order: Array<string> = []
    const emitTree = (parent: string | undefined): void => {
      for (const g of groups) {
        if (order.includes(g.id)) continue
        if (!(g.parent === parent || (parent === undefined && !Array.some(groups, (p) => p.id === g.parent)))) continue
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
    if (Array.join(order, " ") !== Array.join(Array.map(groups, (g) => g.id), " ")) {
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
      else for (const name of String.split(part.class, " ")) w.line(`class ${part.id} ${name}`)
    }
    for (const n of m.nodes) if (n.link !== undefined) w.line(`click ${n.id} href ${R.quote(n.link)}`)
    for (const l of c.lines) w.line(l)
  })
}
