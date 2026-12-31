/**
 * Mermaid `flowchart`: chains of nodes and links, subgraphs, clicks and `linkStyle`.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { Flowchart } from "./index.ts"
import type { Flowchart as Model } from "./model.ts"

const lines = /*#__PURE__*/ F.of(Flowchart)

const NAME: F.Names = {
  re: "[\\p{L}\\p{N}_.](?:[\\p{L}\\p{N}_.]|-(?=[\\p{L}\\p{N}_]))*",
  read: (id) => ({ id }),
  write: globalThis.String
}

/** Each shape's names in an `@{ shape: … }`, as Mermaid spells them: the first is the one written. */
const SHAPES = [
  ["box", "rect", "proc", "process", "rectangle", "square", "squareRect", "box"],
  ["round", "rounded", "event", "roundedRect", "round"],
  ["stadium", "stadium", "terminal", "pill"],
  ["subroutine", "fr-rect", "subproc", "subprocess", "framed-rectangle", "subroutine"],
  ["cylinder", "cyl", "db", "database", "cylinder"],
  ["datastore", "datastore", "data-store"],
  ["folder", "folder", "directory"],
  ["circle", "circle", "circ"],
  ["diamond", "diam", "decision", "question", "diamond"],
  ["hexagon", "hex", "prepare", "hexagon"],
  ["parallelogram", "lean-r", "lean-right", "in-out", "lean_right", "parallelogram"],
  ["lean-l", "lean-l", "lean-left", "out-in", "lean_left"],
  ["trap-b", "trap-b", "priority", "trapezoid-bottom", "trapezoid"],
  ["trap-t", "trap-t", "manual", "trapezoid-top", "inv-trapezoid", "inv_trapezoid"],
  ["dbl-circ", "dbl-circ", "double-circle", "doublecircle"],
  ["notch-rect", "notch-rect", "card", "notched-rectangle"],
  ["lin-rect", "lin-rect", "lined-rectangle", "lined-process", "lin-proc", "shaded-process"],
  ["sm-circ", "sm-circ", "start", "small-circle", "stateStart"],
  ["fr-circ", "fr-circ", "stop", "framed-circle", "stateEnd"],
  ["fork", "fork", "join", "forkJoin"],
  ["hourglass", "hourglass", "collate"],
  ["brace", "brace", "comment", "brace-l"],
  ["bolt", "bolt", "com-link", "lightning-bolt"],
  ["doc", "doc", "document"],
  ["delay", "delay", "half-rounded-rectangle"],
  ["h-cyl", "h-cyl", "das", "horizontal-cylinder"],
  ["lin-cyl", "lin-cyl", "disk", "lined-cylinder"],
  ["curv-trap", "curv-trap", "curved-trapezoid", "display"],
  ["div-rect", "div-rect", "div-proc", "divided-rectangle", "divided-process"],
  ["tri", "tri", "extract", "triangle"],
  ["win-pane", "win-pane", "internal-storage", "window-pane"],
  ["f-circ", "f-circ", "junction", "filled-circle"],
  ["notch-pent", "notch-pent", "loop-limit", "notched-pentagon"],
  ["flip-tri", "flip-tri", "manual-file", "flipped-triangle"],
  ["sl-rect", "sl-rect", "manual-input", "sloped-rectangle"],
  ["docs", "docs", "documents", "st-doc", "stacked-document"],
  ["st-rect", "st-rect", "procs", "processes", "stacked-rectangle"],
  ["bow-rect", "bow-rect", "stored-data", "bow-tie-rectangle"],
  ["cross-circ", "cross-circ", "summary", "crossed-circle"],
  ["tag-doc", "tag-doc", "tagged-document"],
  ["tag-rect", "tag-rect", "tagged-rectangle", "tag-proc", "tagged-process"],
  ["flag", "flag", "paper-tape"],
  ["odd", "odd", "rect_left_inv_arrow"],
  ["lin-doc", "lin-doc", "lined-document"],
  ["text", "text"],
  ["note", "note"],
  ["bucket", "bucket"],
  ["console", "console"],
  ["browser", "browser"],
  ["person", "person"],
  ["bang", "bang"],
  ["cloud", "cloud"],
  ["brace-r", "brace-r"],
  ["braces", "braces"]
] as const
type Shape = (typeof SHAPES)[number][0]

/** A text in quotes: a `\"` is a quote inside it or, where what follows does not read so, a `\` and its end. */
const QUOTE = "(?:\"(?:[^\"\\\\]|\\\\.)*\"|\"[^\"]*\")"
/** A node's brackets and the label in them, which runs to the first bracket that can close it. */
const BRACKETED = /*#__PURE__*/ (() =>
  Array.join(
    Array.map(K.BRACKETS, ([open, close]) => {
      const closes = Array.flatMap(K.BRACKETS, ([o, c]) => (o === open ? [RegExp.escape(c)] : []))
      const plain = `(?!")(?:(?!${Array.join(closes, "|")}).)*`
      return `${RegExp.escape(open)}\\s*(?:${QUOTE}\\s*|${plain})${RegExp.escape(close)}`
    }),
    "|"
  ))()
/** The pairs of an `@{ … }`. */
const PAIR = /([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]*)/g

/** A node's shape and label: its brackets, or an `@{ shape, label }`. */
const shape: F.Piece<{ readonly label?: string | undefined; readonly shape?: Shape | undefined }> = {
  re: `(${BRACKETED})?(?:@\\{([^}]*)\\})?`,
  read: (to, [bracket = "", props = ""], cx) => {
    const has = ([open, close]: readonly [string, string, string]) =>
      String.startsWith(bracket, open) && String.endsWith(bracket, close)
    for (const [open, close, name] of bracket === "" ? [] : Array.take(Array.filter(K.BRACKETS, has), 1)) {
      to["label"] = K.clean(String.slice(bracket, open.length, -close.length))
      to["shape"] = name
    }
    for (const [, key = "", raw = ""] of props === "" ? [] : String.matchAll(props, PAIR)) {
      const said = String.trim(raw)
      const [known] = Array.filter(SHAPES, ([, ...names]) => Array.contains(names, said))
      if (key === "label") to["label"] = K.clean(raw)
      else if (key !== "shape") cx.report(K.lossy(`node ${F.str(to["id"])}'s ${key} is not kept`))
      else if (known) to["shape"] = known[0]
      else cx.report(Problem.make("unsupported", "", `node ${F.str(to["id"])}'s shape ${said} is drawn as a box`))
    }
  },
  write: ({ label, shape = "box" }) => {
    const text = label === undefined ? undefined : K.quote(globalThis.String(label))
    const [bracket] = Array.filter(K.BRACKETS, ([, , name]) => name === shape)
    if (text !== undefined && bracket) return bracket[0] + text + bracket[1]
    if (shape === "box") return ""
    const [names] = Array.filter(SHAPES, ([name]) => name === shape)
    return `@{ shape: ${names?.[1]}${text === undefined ? "" : `, label: ${text}`} }`
  }
}
const node = /*#__PURE__*/ (() => F.line`${F.name(NAME)}${shape}${F.opt`${K.classes}`}`)()

// dprint-ignore: an end, as it is read and written at `to` and at `from`
const ENDS = [["none", ""], ["arrow", ">", "<"], ["circle", "o"], ["cross", "x"]] as const
const endOf = (mark = "") => Array.filter(ENDS, ([, ...marks]) => Array.contains(marks, mark))[0]?.[0] ?? "none"
const markOf = (end: unknown, at: 0 | 1) => {
  const [, head = "", tail = head] = Array.filter(ENDS, ([name]) => name === end)[0] ?? []
  return at === 0 ? head : tail
}
/** A line: an end, the dashes, equals signs, dots or tildes, an end, and a label amid them or in bars after them. */
const link: F.Piece<Omit<Model["edges"][number], "from" | "to">> = {
  re: `(?:([\\p{L}\\p{N}_][\\p{L}\\p{N}_.-]*)@(?=[-=~.<ox]))?([<ox]?)(?:(--+(?=[->ox])|==+(?=[=>ox])|-?\\.+-|~~~+)|`
    + `--(.*?)\\s*(--+)(?=[->ox])|==(.*?)\\s*(==+)(?=[=>ox])|-\\.(.*?)\\s*(\\.+-))([->=ox]?)`
    + `(?:\\s*\\|\\s*(${QUOTE}|[^|]*)\\s*\\|)?`,
  read: (to, [id, tail, whole, a, solid, b, thick, c, dotted, head, label = a ?? b ?? c]) => {
    const run = whole ?? solid ?? thick ?? dotted ?? ""
    const dots = String.replace(run, /-/g, "").length
    const line = run[0] === "~" ? "invisible" : dots === 0 ? "solid" : run[0] === "=" ? "thick" : "dotted"
    const length = line === "invisible" ? dots - 2 : line === "dotted" ? dots : run.length - 1
    const first = endOf(tail)
    const last = endOf(head)
    Object.assign(to, {
      id,
      label: label === undefined ? undefined : K.clean(label),
      line: line === "solid" ? undefined : line,
      head: line === "invisible" ? "none" : last === "arrow" ? undefined : last,
      tail: first === "none" ? undefined : first,
      length: length > 1 ? length : undefined
    })
  },
  write: ({ head = "arrow", id, label, length, line, tail = "none" }) => {
    const n = Math.max(1, globalThis.Number(length ?? 1))
    const h = markOf(head, 0)
    const t = markOf(tail, 1)
    const c = line === "thick" ? "=" : "-"
    const run = line === "invisible"
      ? String.repeat("~", n + 2)
      : line === "dotted"
      ? `${t}-${String.repeat(".", n)}-${h}`
      : t + String.repeat(c, n + 1) + (h || c)
    return `${id === undefined ? "" : `${F.str(id)}@`}${run}${
      label === undefined ? "" : `|${K.quote(globalThis.String(label))}|`
    }`
  }
}

/** A subgraph's id and title: `id [title]`, `"title"`, or words that are both. */
const subgraph: F.Piece<{ readonly id: string; readonly label?: string | undefined }> = {
  re: "(?:\"([^\"]*)\"|([^\\s[]+))\\s*(?:\\[\\s*(\"[^\"]*\"|[^\\]]*)\\s*\\])?|(.*)",
  read: (to, [quoted, id, said, words], cx) => {
    const title = quoted ?? said ?? words
    const plain = String.replace(K.clean(title ?? ""), /[*_`]/g, "")
    to["id"] = id ?? K.dashSlug(plain, `group-${cx.parts("groups").length + 1}`)
    if (title !== undefined) to["label"] = K.clean(title)
  },
  write: ({ id, label }) => `${F.str(id)}${label === undefined ? "" : ` [${K.quote(globalThis.String(label))}]`}`
}

/** Lines by their place among the model's, as `linkStyle` names them, and as look rules do. */
const keysOf = (model: F.Fields) => Part.keysOf(F.partsOf(model, "edges"), { key: "edges", ends: ["from", "to"] })
const STYLED: K.Styled = {
  colls: ["nodes", "edges", "groups"],
  names: NAME,
  more: ({ set, when }, model) => {
    const css = K.cssOf(set)
    if (css === undefined || Struct.keys(when).length !== 1) return undefined
    if (when.collection === "edges") return `linkStyle default ${css}`
    const [key = "", more] = when.ids ?? []
    const at = keysOf(model).indexOf(String.replace(key, /^edges\//, ""))
    return at >= 0 && more === undefined && String.startsWith(key, "edges/") ? `linkStyle ${at} ${css}` : undefined
  }
}
// dprint-ignore: a table
const CURVES: Readonly<Record<string, NonNullable<Layout.Settings["routes"]>>> = {
  linear: "straight", step: "orthogonal", stepBefore: "orthogonal", stepAfter: "orthogonal"
}
/** The routes a curve's name stands for: any that is none of the table's is drawn curved. */
const routesOf = (curve: string) => Option.getOrElse(Record.get(CURVES, curve), () => "curved" as const)
const linkStyle: F.Statement = {
  line: { re: "linkStyle\\s+(\\S+)\\s+(?:interpolate\\s+(\\S+)\\s*)?(.*)" },
  read: ([names = "", curve, css = ""], cx) => {
    const set = K.styleOf(css, cx)
    if (names === "default" && curve !== undefined) {
      cx.model["layout"] = { ...K.layoutOf(cx.model), routes: routesOf(curve) }
    } else if (curve !== undefined) cx.report(K.lossy(`the curve ${curve} of line ${names} is not kept`))
    for (const n of Struct.keys(set).length === 0 ? [] : String.split(names, ",")) {
      if (n !== "default" && cx.parts("edges")[globalThis.Number(n)] === undefined) {
        return cx.fail(`linkStyle ${n} names no line`)
      }
      cx.later(() => {
        const keys = keysOf({ edges: cx.parts("edges") })
        const when = n === "default" ? { collection: "edges" } : { ids: [`edges/${keys[globalThis.Number(n)]}`] }
        K.push(cx.model, "look", "rules", { when, set })
      })
    }
  }
}

const click: F.Statement = {
  line: { re: `click\\s+(\\S+)\\s+(?:href\\s+)?(?:(${QUOTE})(?:\\s+(.+))?|.*)` },
  read: ([ids = "", target, rest], cx) => {
    if (target === undefined) return cx.report(K.lossy(`the click on ${ids} calls a function, which is not kept`))
    const link = K.clean(target)
    for (const id of String.split(ids, ",")) {
      const node = cx.find("nodes", id)
      if (node === undefined) return cx.fail(`click names no node ${id}`)
      node["link"] = link
    }
    if (/^[a-z][\w+.-]*:/i.test(link) && !/^(https?|mailto|tel):/i.test(link)) {
      cx.report(Problem.make("unsupported", "", `a drawing does not open ${link}`))
    }
    if (rest !== undefined) cx.report(K.lossy(`the click's ${rest} (tooltip or target) is not kept`))
  },
  write: ({ line, model }, group) => {
    for (const { id, link } of group ? [] : F.partsOf(model, "nodes")) {
      if (link !== undefined) line(`click ${F.str(id)} href ${K.quote(F.str(link))}`)
    }
  },
  // A box is what no shape means.
  done: (cx) => {
    for (const n of cx.parts("nodes")) if (n["shape"] === "box") delete n["shape"]
  }
}
/** An `@{ … }` on a line or a subgraph: none of it is kept. */
const props: F.Statement = /*#__PURE__*/ (() => ({
  line: { re: `(${NAME.re})@\\{([^}]*)\\}` },
  read: ([id = "", said = ""], cx) => {
    const what = cx.find("edges", id) ? "line" : cx.find("groups", id) ? "group" : undefined
    if (what === undefined) return false
    for (const [, key] of String.matchAll(said, PAIR)) cx.report(K.lossy(`${what} ${id}'s ${key} is not kept`))
  }
}))()

/** Lines, the first of them ended by a `;` as by a break: `graph TD; a --> b`. */
const split = (text: string): ReadonlyArray<F.Line> => {
  let headed = false
  return Array.flatMap(K.lines(text, true), (l) => {
    const at = headed ? undefined : Option.getOrUndefined(String.indexOf(l.text, ";"))
    headed ||= /^\s*(?!%%)\S/.test(l.text)
    return at === undefined || !headed ? [l] : [
      { ...l, text: String.slice(l.text, 0, at) },
      { ...l, text: String.slice(l.text, at + 1), column: (l.column ?? 1) + at + 1 }
    ]
  })
}

const heading = /*#__PURE__*/ K.heading("flowchart", "graph", "flowchart-elk")
const header: F.Piece<unknown> = /*#__PURE__*/ (() => ({
  ...heading,
  read: (model, got, cx) => {
    if (got[0] === "flowchart-elk") cx.report(K.lossy("flowchart-elk is drawn with the layered engine"))
    heading.read(model, got, cx)
  }
}))()

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "flowchart",
  aliases: ["graph", "flowchart-elk"],
  header,
  expects: "a node, a link such as a --> b, or a subgraph",
  lines: split,
  directed: true,
  styled: STYLED,
  takes: {
    "nodes.id": K.except("end|class|style|graph|subgraph|classDef|linkStyle|flowchart|href|call|interpolate"),
    "groups.id": K.except("default|href|call|interpolate")
  },
  statements: [
    K.meta(),
    K.direction("groups", true),
    props,
    // A node's own line is read as a chain of one.
    F.unread(lines.part("nodes", node, { mention: F.idOf })),
    lines.group("groups", F.line`subgraph ${subgraph}`, { close: "end" }),
    lines.chain("edges", { nodes: "nodes", node, link, ends: ["from", "to"] }),
    click,
    linkStyle,
    K.styles(STYLED)
  ],
  config: {
    section: "flowchart",
    keys: {
      curve: {
        read: (m, v, report) => {
          if (typeof v !== "string") return undefined
          if (!Record.has(CURVES, v)) report(K.lossy(`the curve ${v} is drawn curved`))
          return { ...m, layout: { ...K.layoutOf(m), routes: routesOf(v) } }
        },
        write: (m) => {
          const { routes } = K.layoutOf(m)
          return routes === "straight" ? "linear" : routes === "orthogonal" ? "step" : routes && "basis"
        }
      }
    }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Flowchart, grammar)
