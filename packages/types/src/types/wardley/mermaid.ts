/**
 * Mermaid `wardley-beta`: components and anchors where they are, pipelines, links with their flows, and what goes over
 * the map.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/wardley/parser.ts, builder.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { Wardley } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Wardley)

const strip = (s: string): string => K.unquote(String.trim(s), true)
/** A name, quoted when it is more than words. */
const NAME: F.As = {
  re: "\"[^\"]*\"|[^\"[\\]]+?",
  read: strip,
  write: (s) =>
    /^(?!(?:title|note|pipeline|evolve|size|anchor|component|build|evolution)\b)[A-Za-z][\w()]*(?:[ \t-][\w()]+)*$/
        .test(s)
      ? s
      : `"${s}"`
}
const QUOTED: F.As = /*#__PURE__*/ (() => ({ ...NAME, write: (s) => `"${s}"` }))()
/** The part a name stands for: by its id, its label, or the id its words make. */
const byName = (all: ReadonlyArray<F.Fields>, name: string): F.Fields | undefined =>
  Option.getOrUndefined(Option.firstSomeOf(Array.map(
    [
      (n: F.Fields) => n["id"] === name,
      (n: F.Fields) => n["label"] === name,
      (n: F.Fields) => n["id"] === K.slug(name)
    ],
    (is) => Array.findFirst(all, is)
  )))
const called = (n: F.Fields): string => NAME.write(F.str(n["label"] ?? n["id"]))

const NUMBER = "(-?\\d+(?:\\.\\d+)?)"
const dec = (v: number): string => {
  const t = globalThis.String(globalThis.Number(v.toFixed(8)))
  return String.includes(t, ".") ? t : `${t}.0`
}
/** A share of the map: read from 0 to 1 or as a percentage, written from 0 to 1. */
const share = <const A extends "visibility" | "evolution" | "evolve">(
  field: A
): F.Piece<{ readonly [k in A]: number }> => ({
  re: NUMBER,
  read: (to, [raw], cx) => {
    const v = globalThis.Number(raw)
    const p = Number.round(v <= 1 ? v * 100 : v, 4)
    if (!Number.between(p, { minimum: 0, maximum: 100 })) {
      cx.fail(`${field} must be from 0 to 1, or a percentage to 100, and is ${raw}`)
    }
    to[field] = p
  },
  write: ({ [field]: v }) => dec(globalThis.Number(v) / 100)
})
const evolution = /*#__PURE__*/ share("evolution")
const place = /*#__PURE__*/ (() => F.line`[${share("visibility")}, ${evolution}]`)()

/** The component whose pipeline a node is in. */
const pipeOf = (model: F.Fields, n: F.Fields) =>
  Array.findFirst(F.partsOf(model, "nodes"), (p) => n["pipeline"] !== undefined && p["id"] === n["pipeline"])
/** A node's name and place: a part of a pipeline says its evolution alone, and is as visible as its pipeline. */
const node: F.Piece<{ readonly id: string; readonly label: string }> = /*#__PURE__*/ (() => ({
  re: `(${NAME.re})\\s*\\[\\s*${NUMBER}\\s*(?:,\\s*${NUMBER}\\s*)?\\]`,
  read: (to, [raw = "", a, b], cx) => {
    const name = strip(raw)
    const pipe = cx.inside()
    if (pipe && b !== undefined) return cx.fail(`a part of a pipeline has one value, its evolution: ${name} [e]`)
    if (!pipe && b === undefined) return cx.fail(`${name} needs two values: [visibility, evolution]`)
    const id = K.slug(pipe ? `${F.idOf(pipe)}_${name}` : name)
    Object.assign(to, { id }, name === id ? {} : { label: name })
    if (pipe) Object.assign(to, { pipeline: pipe["id"], visibility: pipe["visibility"] })
    else place.read(to, [a, b], cx)
    evolution.read(to, [b ?? a], cx)
  },
  write: (n, out) =>
    `${called(n)} ${Option.isSome(pipeOf(out.model, n)) ? `[${evolution.write(n, out)}]` : place.write(n, out)}`
}))()
const offset: F.Piece<{ readonly labelOffset: unknown }> = {
  re: "label\\s*\\[\\s*(-?\\d+)\\s*,\\s*(-?\\d+)\\s*\\]",
  optional: true,
  read: (to, [x, y]) => void (to["labelOffset"] = { x: globalThis.Number(x), y: globalThis.Number(y) }),
  write: ({ labelOffset: at }) => Predicate.isObject(at) ? ` label [${F.str(at["x"])}, ${F.str(at["y"])}]` : undefined
}
/** `(build) (inertia)`, in any order. */
const tags: F.Piece<{ readonly sourcing: string; readonly inertia: boolean }> = {
  re: "((?:\\s*\\(?\\s*(?:build|buy|outsource|market|inertia)\\s*\\)?)*)",
  read: (to, [raw = ""]) => {
    const said = String.match(/build|buy|outsource|market/)(raw)
    if (Option.isSome(said)) to["sourcing"] = said.value[0]
    if (String.includes(raw, "inertia")) to["inertia"] = true
  },
  write: ({ inertia, sourcing }) =>
    (sourcing === undefined ? "" : ` (${F.str(sourcing)})`) + (inertia === true ? " (inertia)" : "")
}
const component = /*#__PURE__*/ (() =>
  lines.part(
    "nodes",
    F.line`${
      F.words("kind", [[undefined, "component"], ["component", "component"], ["anchor", "anchor"]])
    } ${node}${offset}${tags}`
  ))()

/** `pipeline Kettle {`: the components up to `}` are in it. It is written where the first of them is. */
const pipeline: F.Statement = /*#__PURE__*/ (() => ({
  line: { re: `pipeline\\s+(${NAME.re})\\s*\\{?` },
  close: "}",
  read: ([raw = ""], cx) => {
    const part = cx.find("nodes", K.slug(strip(raw)))
    if (part) cx.enter(part, { coll: "nodes", close: "}" })
    else cx.fail(`pipeline ${raw} names no component written before it`)
  }
}))()

const SIZE = { minimum: 200, maximum: 10000 }
const size: F.Piece<{ readonly size: unknown }> = {
  re: `\\[\\s*${NUMBER}\\s*,\\s*${NUMBER}\\s*\\]`,
  read: (to, [w, h], cx) => {
    const [width = 0, height = 0] = Array.map([w, h], (v) => Number.clamp(globalThis.Number(v), SIZE))
    if (width !== globalThis.Number(w) || height !== globalThis.Number(h)) {
      cx.report(K.lossy(`size [${w}, ${h}] is kept within 200 to 10000`, "/size"))
    }
    to["size"] = { width, height }
  },
  write: ({ size: said }) =>
    Predicate.isObject(said) ? `[${F.str(said["width"])}, ${F.str(said["height"])}]` : undefined
}
/** `Genesis@0.25 -> Custom / Emerging`: a stage's names, and where it ends. */
const stages: F.Piece<{ readonly stages: unknown }> = {
  re: "(.+)",
  read: (to, [raw = ""], { model }) => {
    // A second line stands in place of the first.
    delete model["stages"]
    to["stages"] = Array.map(String.split(raw, "->"), (said) => {
      const [, name = "", at, second] =
        /^\s*("[^"]*"|[^@/]+?)\s*(?:@\s*([\d.]+))?\s*(?:\/\s*([^@]+?))?\s*$/.exec(said) ?? []
      const full = second === undefined ? strip(name) : `${strip(name)} / ${String.trim(second)}`
      return at === undefined ? { name: full } : { name: full, boundary: Math.min(1, globalThis.Number(at)) }
    })
  },
  write: (m) => {
    const all = Array.map(F.partsOf(m, "stages"), ({ boundary, name }) => {
      const [first, second] = String.split(F.str(name), " / ")
      const at = boundary === undefined ? "" : `@${dec(globalThis.Number(boundary))}`
      return `${
        /^[A-Za-z]\w*(?:[ -]+\w+)*$/.test(first) && !/^(?:title|note)$/.test(first) ? first : `"${first}"`
      }${at}${second === undefined ? "" : ` / ${second}`}`
    })
    return all.length > 0 ? Array.join(all, " -> ") : undefined
  }
}
const listed: F.Piece<{ readonly annotationsAt: unknown }> = /*#__PURE__*/ (() => ({
  re: place.re,
  read: (to, got, cx) => {
    const at = F.taken(place, got, cx)
    to["annotationsAt"] = at
  },
  write: ({ annotationsAt: at }, out) => (Predicate.isObject(at) ? place.write(at, out) : undefined)
}))()

const PORTS = /*#__PURE__*/ F.words("flow", [["bidirectional", "+<>"], ["backward", "+<"], ["forward", "+>"]])
/** A link's end, by the name its node has, which a later line may give it. */
const end = <const A extends "from" | "to">(field: A, re: string): F.Piece<{ readonly [k in A]: string }> => ({
  re: `("[^"]*"|${re})`,
  read: (to, [raw = ""]) => void (to[field] = strip(raw)),
  write: ({ [field]: id }, { model }) =>
    called(Option.getOrElse(Array.findFirst(F.partsOf(model, "nodes"), (n) => n["id"] === id), () => ({ id })))
})
/** `->`, `-.->`, or the way what it carries flows, `+>`, whose label may stand in it: `+'heat'<>`. */
const arrow: F.Piece<{ readonly dashed: boolean; readonly flow: string; readonly label: string }> = {
  re: "(?:(?:\\+'([^']*)'(<>|<|>)|(\\+<>|\\+<|\\+>))\\s*(-\\.->|-->|->)?|(-\\.->|-->|->))",
  read: (to, [label, way, port, after, bare], cx) => {
    if (label) to["label"] = label
    if ((after ?? bare) === "-.->") to["dashed"] = true
    PORTS.read(to, [port ?? `+${way ?? ""}`], cx)
  },
  write: ({ dashed, flow }, out) => {
    const port = flow === undefined ? "" : F.str(PORTS.write({ flow }, out))
    return port + (dashed === true ? `${port && " "}-.->` : port === "" ? "->" : "")
  }
}
const ANY: F.As = { re: ".*", read: String.trim, write: globalThis.String }
const link = /*#__PURE__*/ (() =>
  lines.add(
    "links",
    F.line`${end("from", ".+?")} ${arrow} ${end("to", "[^;]+?")}${{ ...F.opt`${PORTS}`, write: () => undefined }}${F
      .opt` ; ${F.text("label", ANY, "")}`}`
  ))()

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "wardley-beta",
  expects:
    "a component or an anchor such as Tea [0.79, 0.61], a link such as Tea -> Kettle, a pipeline, evolve, a note, "
    + "an annotation or an accelerator at its [visibility, evolution], the size or the evolution",
  titled: true,
  lines: K.descrLines,
  comments: true,
  whole: /^/,
  statements: [
    K.meta("line"),
    lines.own(F.line`size ${size}`),
    lines.own(F.line`evolution ${stages}`),
    pipeline,
    {
      ...component,
      part: (n, out) => {
        const { model } = out
        const pipe = pipeOf(model, n)
        if (Option.isNone(pipe)) return component.part?.(n, out) === true
        const all = Array.filter(F.partsOf(model, "nodes"), (p) => p["pipeline"] === n["pipeline"])
        if (all[0] === n) {
          out.block(`pipeline ${called(pipe.value)} {`, () => Array.forEach(all, (p) => component.part?.(p, out)), "}")
        }
        return true
      }
    },
    {
      ...link,
      last: true,
      done: ({ model, report }) => {
        const nodes = F.partsOf(model, "nodes")
        model["links"] = Array.filter(F.partsOf(model, "links"), (l) => {
          const [from, to] = Array.map([l["from"], l["to"]], (name) => byName(nodes, F.str(name))?.["id"])
          if (from === undefined || to === undefined) {
            report(Problem.make("omitted", "/links", `the link ${F.str(l["from"])} -> ${F.str(l["to"])} names no node`))
            return false
          }
          Object.assign(l, { from, to })
          return true
        })
      }
    },
    {
      line: { re: `evolve\\s+(${NAME.re})\\s+${NUMBER}` },
      read: ([name = "", ...got], cx) =>
        cx.later(() => {
          const part = byName(cx.parts("nodes"), strip(name))
          if (part) share("evolve").read(part, got, cx)
          else cx.report(Problem.make("omitted", "/nodes", `evolve ${name} names no node`))
        }),
      write: (out) => {
        for (const n of F.partsOf(out.model, "nodes")) {
          if (n["evolve"] !== undefined) out.line(`evolve ${called(n)} ${share("evolve").write(n, out)}`)
        }
      }
    },
    lines.add("notes", F.line`note ${F.text("text", QUOTED)} ${place}`),
    F.unwritten(lines.add("notes", F.line`note ${place} ${F.text("text", QUOTED)}`)),
    lines.own(F.line`annotations ${listed}`),
    lines.add(
      "annotations",
      F.line`annotation ${F.num("number", "an annotation")},${place}${F.opt` ${F.text("text", QUOTED, "\"\"")}`}`
    ),
    lines.add("forces", F.line`deaccelerator${F.is({ slows: true })} ${F.text("name", NAME)} ${place}`),
    lines.add("forces", F.line`accelerator ${F.text("name", NAME)} ${place}`)
  ],
  config: { section: "wardley-beta", also: "wardley", keys: { showGrid: "showGrid" } }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Wardley, grammar)
