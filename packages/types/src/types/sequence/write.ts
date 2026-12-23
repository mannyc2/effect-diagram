/**
 * Sequence, the Mermaid writer: the participants and boxes first, then the steps in order, each block a nest closed
 * by `end`; what Mermaid cannot hold is said (`lossy`). Mermaid's arrows, which the reader reads by, are here.
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import type * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { type Block, isBlock } from "./kinds.ts"
import type { Sequence as Model, Step } from "./model.ts"

type Participant = Model["participants"][number]
type Kinded<T extends string> = Extract<Step, { readonly type: T }>
type Message = Kinded<"message">
type Arrow = Pick<Message, "line" | "head" | "side" | "ends">
type Say = (message: string) => void

const escape = (s: string): string =>
  String.replace(
    String.replace(
      // pattern-exception: PAT-04 — a text's # and ; written as entities (no Effect form: String.replace takes no replacer function)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      s.replace(/[#;]/g, (c) => (c === "#" ? "#35;" : "#59;")),
      /<(?=br\s*\/?>)/gi,
      "#lt;"
    ),
    /\n/g,
    "<br/>"
  )
const prefixed = (wrap: boolean | undefined, s: string) =>
  (wrap === true ? "wrap:" : wrap === false ? "nowrap:" : "") + escape(s)

const json = (r: Readonly<Record<string, string>>) =>
  `{${Array.join(Array.map(Record.toEntries(r), ([k, v]) => `${Data.quote(k)}: ${Data.quote(v)}`), ", ")}}`

// dprint-ignore: Mermaid's 26 arrows
export const ARROWS: ReadonlyArray<readonly [string, Arrow]> = [
  ["->", { head: "none" }], ["-->", { line: "dotted", head: "none" }], ["->>", {}], ["-->>", { line: "dotted" }],
  ["<<->>", { ends: "both" }], ["<<-->>", { line: "dotted", ends: "both" }],
  ["-x", { head: "cross" }], ["--x", { line: "dotted", head: "cross" }],
  ["-)", { head: "async" }], ["--)", { line: "dotted", head: "async" }],
  ["-|\\", { head: "half" }], ["--|\\", { line: "dotted", head: "half" }],
  ["-|/", { head: "half", side: "bottom" }], ["--|/", { line: "dotted", head: "half", side: "bottom" }],
  ["-\\\\", { head: "stick" }], ["--\\\\", { line: "dotted", head: "stick" }],
  ["-//", { head: "stick", side: "bottom" }], ["--//", { line: "dotted", head: "stick", side: "bottom" }],
  ["/|-", { head: "half", ends: "sender" }], ["/|--", { line: "dotted", head: "half", ends: "sender" }],
  ["\\|-", { head: "half", side: "bottom", ends: "sender" }],
  ["\\|--", { line: "dotted", head: "half", side: "bottom", ends: "sender" }],
  ["//-", { head: "stick", ends: "sender" }], ["//--", { line: "dotted", head: "stick", ends: "sender" }],
  ["\\\\-", { head: "stick", side: "bottom", ends: "sender" }],
  ["\\\\--", { line: "dotted", head: "stick", side: "bottom", ends: "sender" }]
]

const arrowOf = (s: Message, say: Say): string => {
  const line = s.line === "solid" ? undefined : s.line
  const head = s.head === "arrow" ? undefined : s.head
  const ends = s.ends
  const side = (head === "half" || head === "stick") && s.side !== "top" ? s.side : undefined
  const fits = (a: Arrow, at: string | undefined) =>
    a.line === line && a.head === head && a.side === side && a.ends === at
  const exact = Array.findFirst(ARROWS, ([, a]) => fits(a, ends === "receiver" ? undefined : ends))
  if (Option.isSome(exact)) return exact.value[0]
  say(`Mermaid has no arrow for a ${head ?? "arrow"} head at ${ends ?? "receiver"}; written at the receiver`)
  return Option.match(Array.findFirst(ARROWS, ([, a]) => fits(a, undefined)), {
    onNone: () => "->>",
    onSome: ([t]) => t
  })
}

const declLine = (p: Participant, create = false): string => {
  const kind = p.kind === undefined || p.kind === "actor" || p.kind === "participant" ? "" : `@{ "type": "${p.kind}" }`
  const alias = p.label === undefined && p.wrap === undefined ? "" : ` as ${prefixed(p.wrap, p.label ?? p.id)}`
  return `${create ? "create " : ""}${p.kind === "actor" ? "actor" : "participant"} ${p.id}${kind}${alias}`
}
const extraLines = (p: Participant): Array<string> =>
  Array.flatMap(["links", "properties"] as const, (
    kw
  ) => (p[kw] === undefined ? [] : [`${kw} ${p.id}: ${escape(json(p[kw]))}`]))

const writeHeads = (m: Model, created: ReadonlySet<string>, w: Grammar.Writer, say: Say): void => {
  const order = new Map(Array.map(m.boxes ?? [], (b, i) => [b.id, { b, n: i + 1 }]))
  const used = new Set<string>()
  let box:
    | { readonly id: string; readonly head: string; readonly inner: Array<string>; readonly after: Array<string> }
    | undefined
  const flushBox = () => {
    if (box === undefined) return
    const cur = box
    w.block(cur.head, () => Array.forEach(cur.inner, (l) => w.line(l)), "end")
    Array.forEach(cur.after, (l) => w.line(l))
    box = undefined
  }
  for (const p of m.participants) {
    if (created.has(p.id)) continue
    if (box !== undefined && box.id !== p.box) flushBox()
    const at = p.box === undefined ? undefined : order.get(p.box)
    if (at !== undefined && box === undefined) {
      const { b, n } = at
      if (used.has(b.id)) say(`box ${b.id} stands in two places; written as two boxes`)
      if (b.id !== `box${n}`) say(`box ids are made from their order; ${b.id} is read back as box${n}`)
      used.add(b.id)
      const rest = Array.join(
        Array.map([b.color, b.label === undefined ? undefined : prefixed(b.wrap, b.label)], (
          x
        ) => (x ? ` ${x}` : "")),
        ""
      )
      box = { id: b.id, head: `box${rest}`, inner: [], after: [] }
    }
    if (box !== undefined) {
      box.inner.push(declLine(p))
      box.after.push(...extraLines(p))
    } else {
      w.line(declLine(p))
      Array.forEach(extraLines(p), (l) => w.line(l))
    }
  }
  flushBox()
}

const messageLines = (s: Message, to: Participant | undefined, created: Set<string>, say: Say): Array<string> => {
  const out: Array<string> = []
  if (s.create === true && to !== undefined && created.delete(to.id)) out.push(declLine(to, true), ...extraLines(to))
  if (s.destroy === "sender" || s.destroy === "both") out.push(`destroy ${s.from}`)
  if (s.destroy === "receiver" || s.destroy === "both") out.push(`destroy ${s.to}`)
  const receiver = s.connect === "receiver" || s.connect === "both"
  const mark = receiver ? "()" : s.activate === true ? "+" : s.deactivate === true ? "-" : ""
  const central = s.connect === "sender" || s.connect === "both" ? "()" : ""
  const text = s.text === undefined ? "" : prefixed(s.wrap, s.text)
  out.push(String.replace(`${s.from}${central}${arrowOf(s, say)}${mark}${s.to}: ${text}`, /\s+$/, ""))
  if (s.activate === true && mark !== "+") {
    say(`the activation ${s.from} starts in its message to ${s.to} is written as an activate line`)
    out.push(`activate ${s.to}`)
  }
  if (s.deactivate === true && mark !== "-") {
    say(`the activation ${s.from} ends in its message to ${s.to} is written as a deactivate line`)
    out.push(`deactivate ${s.from}`)
  }
  return out
}

type Node =
  | { readonly k: "line"; readonly text: string }
  | { readonly k: "div"; readonly text: string }
  | { readonly k: "block"; readonly open: string; readonly items: Array<Node> }

const flushNodes = (nodes: ReadonlyArray<Node>, w: Grammar.Writer): void => {
  for (const n of nodes) {
    if (n.k === "line") w.line(n.text)
    else if (n.k === "div") w.divider(n.text)
    else w.block(n.open, () => flushNodes(n.items, w), "end")
  }
}

/** A note's line: left of, right of, or over one participant or two. */
const noteText = (s: Kinded<"note">) => {
  const who = s.and === undefined ? s.at : `${s.at},${s.and}`
  return String.replace(
    `Note ${s.side === "over" ? "over" : `${s.side} of`} ${who}: ${prefixed(s.wrap, s.text)}`,
    /\s+$/,
    ""
  )
}

/** An autonumber step's line: off, or where it starts and its step, where either is set. */
const autonumberText = (s: Kinded<"autonumber">) => {
  const from = s.start === undefined && s.step === undefined ? "" : ` ${s.start ?? 1}`
  return `autonumber${s.off === true ? " off" : `${from}${s.step === undefined ? "" : ` ${s.step}`}`}`
}

/** A block's opening line: its kind and label (a rect's colour). Its id reads back as its kind and count, said. */
const opener = (s: Block, n: number, say: Say): string => {
  if (s.id !== `${s.type}${n}`) say(`block ids are made from their kind; ${s.id} is read back as ${s.type}${n}`)
  if (s.type === "rect" && s.label !== undefined) say(`a rect has a colour and no label; ${s.id}'s is not written`)
  const label = s.type === "rect" ? s.color : s.label === undefined ? undefined : escape(s.label)
  const kind = s.type === "par" && s.over === true ? "par_over" : s.type
  return `${kind}${label === undefined ? "" : ` ${label}`}`
}

const writeBody = (m: Model, created: Set<string>, w: Grammar.Writer, say: Say): void => {
  const top: Array<Node> = []
  const blocks = new Map<string, Array<Node>>()
  const count = new Map<string, number>()
  const byId = new Map(Array.map(m.participants, (p) => [p.id, p]))
  const add = (at: Array<Node>, text: string) => at.push({ k: "line", text })
  for (const s of m.steps) {
    const at = (s.in === undefined ? undefined : blocks.get(s.in)) ?? top
    if (s.type === "message") Array.forEach(messageLines(s, byId.get(s.to), created, say), (l) => add(at, l))
    else if (s.type === "note") add(at, noteText(s))
    else if ("participant" in s) add(at, `${s.type} ${s.participant}`)
    else if (s.type === "autonumber") add(at, autonumberText(s))
    else if (!isBlock(s)) {
      at.push({ k: "div", text: `${s.type}${s.label === undefined ? "" : ` ${escape(s.label)}`}` })
    } else {
      const n = (count.get(s.type) ?? 0) + 1
      count.set(s.type, n)
      const items: Array<Node> = []
      at.push({ k: "block", open: opener(s, n, say), items })
      blocks.set(s.id, items)
    }
  }
  flushNodes(top, w)
}

export const writeFront = (m: Model): Readonly<Record<string, unknown>> => {
  const o = m.options
  const sequence = R.defined({
    mirrorActors: o?.mirror === true ? true : undefined,
    rightAngles: m.layout?.routes === "orthogonal" ? true : undefined,
    messageAlign: o?.align,
    showSequenceNumbers: o?.numbered === true ? true : undefined,
    hideUnusedParticipants: o?.hideUnused === true ? true : undefined
  })
  const { routes, ...layout } = m.layout ?? {}
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description !== undefined && String.includes(m.description, "\n") ? { description: m.description } : {}),
    ...(sequence === undefined ? {} : { config: { sequence } }),
    ...(routes === "orthogonal" ? { layout: Struct.keys(layout).length === 0 ? undefined : layout } : {})
  }
}

/** The sequence text, `sequenceDiagram` first; what Mermaid cannot hold is said (`lossy`). */
export const write = (m: Model, w: Grammar.Writer, report: Grammar.Report): void => {
  const say: Say = (msg) => R.lossy({ report }, msg)
  const created = new Set(Array.flatMap(m.steps, (s) => (s.type === "message" && s.create === true ? [s.to] : [])))
  w.block("sequenceDiagram", () => {
    writeHeads(m, created, w, say)
    writeBody(m, created, w, say)
    if (m.description !== undefined && !String.includes(m.description, "\n")) {
      w.line(`accDescr: ${escape(m.description)}`)
    }
  })
}
