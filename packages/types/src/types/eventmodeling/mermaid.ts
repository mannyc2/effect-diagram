/**
 * Mermaid `eventmodeling` as a Grammar table: frames (`tf`/`rf`), `data`/`note` blocks, `gwt` specs, `entity` names.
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
import * as Record from "effect/Record"
import * as String from "effect/String"
import { EventModeling as Type } from "./index.ts"
import type { EventModeling, Kind } from "./model.ts"

type Cx = Grammar.Context<EventModeling>
type Statements = ReadonlyArray<{ readonly kind: Kind; readonly name: string }>

const KINDS: Record<string, Kind> = { ui: "ui", pcr: "processor", cmd: "command", rmo: "readmodel", evt: "event" }
const SHORT: Record<Kind, string> = { ui: "ui", processor: "pcr", command: "cmd", readmodel: "rmo", event: "evt" }
const FRAME =
  /^(\S+)\s+(\w+)\s+([\w.]+)((?:\s*->>\s*\S+)*)\s*(?:\[\[\s*([^\]\s]+)\s*\]\])?\s*(?:`(\w+)`)?\s*(\{[\s\S]*\}|"[^"]*"|'[^']*')?$/
const BLOCK = /^(\S+)\s*(?:`(\w+)`)?\s*(\{[\s\S]*\})$/

const kindOf = (w: string, cx: Cx): Kind | undefined => {
  const k = KINDS[w] ?? Option.getOrUndefined(Array.findFirst(Record.keys(SHORT), (l): l is Kind => l === w))
  if (!k) cx.fail(`${w} is no entity type: ui, pcr, cmd, rmo or evt`)
  return k
}
const inner = (raw: string) => {
  // A block or a quoted value, each ending in the brace or quote it starts with.
  const ls = String.split(String.slice(raw, 1, -1), "\n")
  while (String.trim(ls[0] ?? "x") === "") ls.shift()
  while (String.trim(ls.at(-1) ?? "x") === "") ls.pop()
  const indent = Number.ReducerMin.combineAll(
    Array.map(Array.filter(ls, (l) => String.trim(l) !== ""), (l) => l.length - String.trimStart(l).length)
  )
  return Array.join(Array.map(ls, (l) => String.trimEnd(String.slice(l, Math.min(indent, l.length)))), "\n")
}
const typed = (t: string | undefined) => (t === undefined ? {} : { dataType: t })
const statements = (t: string, cx: Cx): Array<{ readonly kind: Kind; readonly name: string }> | undefined => {
  const out: Array<{ readonly kind: Kind; readonly name: string }> = []
  for (const [, k = "", name = ""] of String.matchAll(t, /(\w+)\s+([\w.]+)/g)) {
    const kind = kindOf(k, cx)
    if (!kind) return undefined
    out.push({ kind, name })
  }
  return out
}

const finish = (m: EventModeling, cx: Cx): EventModeling => {
  const [ids, blocks] = [new Set(Array.map(m.frames, (f) => f.id)), new Set(Array.map(m.data ?? [], (d) => d.id))]
  const kept = (ok: boolean, what: string) =>
    ok || (cx.report(Problem.make("eventmodeling/dropped-ref", "", `${what}, so it is dropped`)), false)
  const frames = Array.map(m.frames, ({ sources = [], ref, ...f }) => {
    const s = Array.filter(sources, (id) => kept(ids.has(id), `frame ${f.id} is fed by ${id}, which is no frame`))
    const shows = ref !== undefined && kept(blocks.has(ref), `frame ${f.id} shows ${ref}, which is no data block`)
    return { ...f, ...(s.length > 0 ? { sources: s } : {}), ...(shows ? { ref } : {}) }
  })
  const on = <T extends { readonly frame: string }>(l: ReadonlyArray<T> | undefined) =>
    l === undefined
      ? undefined
      : Array.filter(l, (n) => kept(ids.has(n.frame), `${n.frame} is no frame for a note on it`))
  const [notes, specifications] = [on(m.notes), on(m.specifications)]
  return { ...m, frames, ...(notes ? { notes } : {}), ...(specifications ? { specifications } : {}) }
}

export const grammar: Grammar.Grammar<EventModeling> = /*#__PURE__*/ (() =>
  Grammar.make<EventModeling>({
    keyword: "eventmodeling",
    empty: () => ({ frames: [] }),
    header: R.header("eventmodeling"),
    patterns: [
      { pattern: "//{rest:Rest}", read: () => {} },
      ...R.titles<EventModeling>(),
      {
        pattern: "{kw} {rest:Rest}",
        slots: { kw: { _tag: "Word", of: ["tf", "rf", "timeframe", "resetframe"] } },
        read: (m, v, cx) => {
          const [, id = "", k = "", entity = "", arrows = "", ref, type, data] =
            FRAME.exec(globalThis.String(v["rest"])) ?? []
          if (!id) return cx.fail("write a frame as tf 01 cmd AddItem")
          if (Array.some(m.frames, (f) => f.id === id)) {
            return cx.fail(`frame ${id} is used twice: give the later one a number`)
          }
          const kind = kindOf(k, cx)
          if (!kind) return
          const sources = Array.map([...String.matchAll(arrows, /->>\s*(\S+)/g)], ([, s = ""]) => s)
          const f = {
            id,
            kind,
            entity,
            ...(/^r/.test(globalThis.String(v["kw"])) ? { reset: true } : {}),
            ...(sources.length ? { sources } : {}),
            ...(ref === undefined ? {} : { ref }),
            ...typed(type),
            ...(data === undefined ? {} : { data: inner(data) })
          }
          return { ...m, frames: [...m.frames, f] }
        }
      },
      {
        pattern: "{kw} {rest:Rest}",
        slots: { kw: { _tag: "Word", of: ["data", "note"] } },
        read: (m, v, cx) => {
          const [, id = "", type, body] = BLOCK.exec(globalThis.String(v["rest"])) ?? []
          if (body === undefined) return cx.fail(`write ${Grammar.text(v, "kw")} ${id || "name"} { ... }`)
          return v["kw"] === "data"
            ? { ...m, data: [...(m.data ?? []), { id, ...typed(type), value: inner(body) }] }
            : { ...m, notes: [...(m.notes ?? []), { frame: id, ...typed(type), text: inner(body) }] }
        }
      },
      {
        pattern: "gwt {frame:Id} given {rest:Rest}",
        read: (m, v, cx) => {
          const [, given = "", , when, then] =
            /^([\s\S]*?)(\s+when\s+([\s\S]*?))?\s+then\s+([\s\S]*)$/.exec(` ${Grammar.text(v, "rest")}`) ?? []
          if (then === undefined) return cx.fail("a specification ends with then and what follows")
          const [g, t, w] = [
            statements(given, cx),
            statements(then, cx),
            when === undefined ? undefined : statements(when, cx)
          ]
          if (!g || !t || (when !== undefined && !w)) return
          return {
            ...m,
            specifications: [...(m.specifications ?? []), {
              frame: globalThis.String(v["frame"]),
              given: g,
              then: t,
              ...(w ? { when: w } : {})
            }]
          }
        }
      },
      R.rest("entity", (m, name) => ({ ...m, entities: [...(m.entities ?? []), String.trim(name)] }))
    ],
    finish,
    writeFront: (m) => R.orderFront(m, []),
    write: (m, w, report) => {
      const word = (t: string) => {
        if (!/^[\w.]+$/.test(t)) R.lossy({ report }, `Mermaid holds an entity's name as one word: ${t}`)
        return String.replace(t, /[^\w.]+/g, "_") || "_"
      }
      const typeOf = (t: string | undefined) => (t === undefined ? "" : ` \`${t}\``)
      const braces = (t: string) => `{\n${String.replace(t, /^(?=.)/gm, "  ")}\n}`
      const names = (l: Statements) => Array.join(Array.map(l, (s) => `${SHORT[s.kind]} ${word(s.name)}`), " ")
      w.line("eventmodeling")
      for (const name of m.entities ?? []) w.line(`entity ${name}`)
      for (const f of m.frames) {
        const own = f.data === undefined ? "" : ` ${String.includes(f.data, "\n") ? braces(f.data) : `{ ${f.data} }`}`
        const tail = `${Array.join(Array.map(f.sources ?? [], (s) => ` ->> ${s}`), "")}${
          f.ref === undefined ? "" : ` [[${f.ref}]]`
        }`
        w.line(`${f.reset ? "rf" : "tf"} ${f.id} ${SHORT[f.kind]} ${word(f.entity)}${tail}${typeOf(f.dataType)}${own}`)
      }
      for (const d of m.data ?? []) w.line(`data ${d.id}${typeOf(d.dataType)} ${braces(d.value)}`)
      for (const n of m.notes ?? []) w.line(`note ${n.frame}${typeOf(n.dataType)} ${braces(n.text)}`)
      for (const s of m.specifications ?? []) {
        w.line(`gwt ${s.frame} given ${names(s.given)}${s.when ? ` when ${names(s.when)}` : ""} then ${names(s.then)}`)
      }
    }
  }))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Type, grammar)
