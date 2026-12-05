/**
 * Mermaid `eventmodeling` as a Grammar table: frames (`tf 01 cmd AddItem`; `rf` or `resetframe` for a reset;
 * `timeframe`) with their sources (`->> 01`), a data block's name (`[[AddItem01]]`) or data of their own
 * (`` `json` { ... } ``); `data name { ... }` blocks, `note 01 { ... }`, `gwt 01 given ... when ... then ...`,
 * `entity` names and `title`. A frame number used twice is refused at its line, as Mermaid refuses it.
 *
 * @since 1.0.0
 */
import type * as Grammar from "../../Grammar.ts"
import * as G from "../../Grammar.ts"
import * as K from "../../internal/order.ts"
import * as Mermaid from "../../Mermaid.ts"
import { EventModeling as Type } from "./index.ts"
import type { EventModeling, Kind } from "./model.ts"

type P = Grammar.Pattern<EventModeling>
type Statements = ReadonlyArray<{ readonly kind: Kind; readonly name: string }>

const KINDS: Record<string, Kind> = { ui: "ui", pcr: "processor", cmd: "command", rmo: "readmodel", evt: "event" }
const SHORT: Record<Kind, string> = { ui: "ui", processor: "pcr", command: "cmd", readmodel: "rmo", event: "evt" }
const kind = (w: string): Kind => {
  const k = KINDS[w] ?? Object.keys(SHORT).find((l): l is Kind => l === w)
  if (k === undefined) throw new Error(`${w} is no entity type: ui, pcr, cmd, rmo or evt`)
  return k
}
const FRAME =
  /^(\S+)\s+(\w+)\s+([\w.]+)((?:\s*->>\s*\S+)*)\s*(?:\[\[\s*([^\]\s]+)\s*\]\])?\s*(?:`(\w+)`)?\s*(\{[\s\S]*\}|"[^"]*"|'[^']*')?$/
const BLOCK = /^(\S+)\s*(?:`(\w+)`)?\s*(\{[\s\S]*\})$/
/** A block's text: what is between its braces (or quotes), blank ends dropped, dedented. */
const inner = (raw: string) => {
  const lines = (raw.startsWith("{") ? raw.slice(1, raw.lastIndexOf("}")) : raw.slice(1, -1)).split("\n")
  while ((lines[0] ?? "x").trim() === "") lines.shift()
  while ((lines.at(-1) ?? "x").trim() === "") lines.pop()
  const indent = Math.min(...lines.filter((l) => l.trim() !== "").map((l) => l.length - l.trimStart().length))
  return lines.map((l) => l.slice(Math.min(indent, l.length)).trimEnd()).join("\n")
}
const typed = (t: string | undefined) => (t === undefined ? {} : { dataType: t })
const statements = (t: string) =>
  [...t.matchAll(/(\w+)\s+([\w.]+)/g)].map(([, k = "", name = ""]) => ({ kind: kind(k), name }))

const header: P = { pattern: "eventmodeling", slots: {}, read: (m) => m }
const comment: P = { pattern: "//{rest:Rest}", slots: {}, read: (m) => m }

const frame: P = {
  pattern: "{kw} {rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["tf", "rf", "timeframe", "resetframe"] } },
  read: (m, v) => {
    const [, id = "", k = "", entity = "", arrows = "", ref, type, data] = FRAME.exec(String(v["rest"])) ?? []
    if (id === "") throw new Error("write a frame as tf 01 cmd AddItem")
    if (m.frames.some((f) => f.id === id)) throw new Error(`frame ${id} is used twice: give the later one a number`)
    const sources = [...arrows.matchAll(/->>\s*(\S+)/g)].map(([, s = ""]) => s)
    const f = { id, kind: kind(k), entity, ...(/^r/.test(String(v["kw"])) ? { reset: true } : {}) }
    const more = { ...(sources.length > 0 ? { sources } : {}), ...(ref === undefined ? {} : { ref }), ...typed(type) }
    return { ...m, frames: [...m.frames, { ...f, ...more, ...(data === undefined ? {} : { data: inner(data) }) }] }
  }
}

const block: P = {
  pattern: "{kw} {rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["data", "note"] } },
  read: (m, v) => {
    const [, id = "", type, body] = BLOCK.exec(String(v["rest"])) ?? []
    if (body === undefined) throw new Error(`write ${v["kw"]} ${id || "name"} { ... }`)
    if (v["kw"] === "data") return { ...m, data: [...(m.data ?? []), { id, ...typed(type), value: inner(body) }] }
    return { ...m, notes: [...(m.notes ?? []), { frame: id, ...typed(type), text: inner(body) }] }
  }
}

const gwt: P = {
  pattern: "gwt {frame:Id} given {rest:Rest}",
  slots: {},
  read: (m, v) => {
    const [, given = "", , when, then] = /^([\s\S]*?)(\s+when\s+([\s\S]*?))?\s+then\s+([\s\S]*)$/.exec(
      ` ${String(v["rest"])}`
    ) ?? []
    if (then === undefined) throw new Error("a specification ends with then and what follows")
    const s = { frame: String(v["frame"]), given: statements(given), then: statements(then) }
    return {
      ...m,
      specifications: [...(m.specifications ?? []), when === undefined ? s : { ...s, when: statements(when) }]
    }
  }
}

const entity: P = {
  pattern: "entity {name:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, entities: [...(m.entities ?? []), String(v["name"]).trim()] })
}

/** Sources, blocks and notes naming nothing are dropped, each reported: Mermaid draws without them. */
const finish = (m: EventModeling, cx: Grammar.Context<EventModeling>): EventModeling => {
  const [ids, blocks] = [new Set(m.frames.map((f) => f.id)), new Set((m.data ?? []).map((d) => d.id))]
  const kept = (ok: boolean, what: string) =>
    ok || (cx.report(K.problem("eventmodeling/dropped-ref", "warning", "", `${what}, so it is dropped`)), false)
  const frames = m.frames.map(({ sources = [], ref, ...f }) => {
    const s = sources.filter((id) => kept(ids.has(id), `frame ${f.id} is fed by ${id}, which is no frame`))
    const shows = ref !== undefined && kept(blocks.has(ref), `frame ${f.id} shows ${ref}, which is no data block`)
    return { ...f, ...(s.length > 0 ? { sources: s } : {}), ...(shows ? { ref } : {}) }
  })
  const on = <T extends { readonly frame: string }>(l: ReadonlyArray<T> | undefined) =>
    l === undefined ? {} : l.filter((n) => kept(ids.has(n.frame), `${n.frame} is no frame for a note on it`))
  const [notes, specifications] = [on(m.notes), on(m.specifications)]
  return {
    ...m,
    frames,
    ...(Array.isArray(notes) ? { notes } : {}),
    ...(Array.isArray(specifications) ? { specifications } : {})
  }
}

const rows = (m: EventModeling, report: Grammar.Report): ReadonlyArray<Grammar.Row<EventModeling>> => {
  const word = (t: string) => {
    if (!/^[\w.]+$/.test(t)) report(K.problem("lossy", "info", "", `Mermaid holds an entity's name as one word: ${t}`))
    return t.replace(/[^\w.]+/g, "_") || "_"
  }
  const typeOf = (t: string | undefined) => (t === undefined ? "" : ` \`${t}\``)
  const braces = (t: string) => `{\n${t.replace(/^(?=.)/gm, "  ")}\n}`
  const names = (l: Statements) => l.map((s) => `${SHORT[s.kind]} ${word(s.name)}`).join(" ")
  return [
    { pattern: header, values: {} },
    ...(m.entities ?? []).map((name) => ({ pattern: entity, values: { name } })),
    ...m.frames.map((f) => {
      const own = f.data === undefined ? "" : ` ${f.data.includes("\n") ? braces(f.data) : `{ ${f.data} }`}`
      const tail = `${(f.sources ?? []).map((s) => ` ->> ${s}`).join("")}${f.ref === undefined ? "" : ` [[${f.ref}]]`}`
      const rest = `${f.id} ${SHORT[f.kind]} ${word(f.entity)}${tail}${typeOf(f.dataType)}${own}`
      return { pattern: frame, values: { kw: f.reset === true ? "rf" : "tf", rest } }
    }),
    ...(m.data ?? []).map((d) => ({
      pattern: block,
      values: { kw: "data", rest: `${d.id}${typeOf(d.dataType)} ${braces(d.value)}` }
    })),
    ...(m.notes ?? []).map((n) => ({
      pattern: block,
      values: { kw: "note", rest: `${n.frame}${typeOf(n.dataType)} ${braces(n.text)}` }
    })),
    ...(m.specifications ?? []).map((s) => {
      const when = s.when === undefined ? "" : ` when ${names(s.when)}`
      return { pattern: gwt, values: { frame: s.frame, rest: `${names(s.given)}${when} then ${names(s.then)}` } }
    })
  ]
}

export const grammar = /*#__PURE__*/ (() =>
  G.make<EventModeling>({
    keyword: "eventmodeling",
    empty: () => ({ frames: [] }),
    patterns: [header, comment, ...K.titles<EventModeling>(), frame, block, gwt, entity],
    finish,
    writeFront: (m) => K.front(m, []),
    rows
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
