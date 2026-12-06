/**
 * Mermaid `eventmodeling` as a Grammar table: frames (`tf`/`rf`), `data`/`note` blocks, `gwt` specs, `entity` names.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/mermaid/index.ts"
import * as Mermaid from "../../Mermaid.ts"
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
  const k = KINDS[w] ?? Object.keys(SHORT).find((l): l is Kind => l === w)
  if (!k) cx.fail(`${w} is no entity type: ui, pcr, cmd, rmo or evt`)
  return k
}
const inner = (raw: string) => {
  const ls = (raw.startsWith("{") ? raw.slice(1, raw.lastIndexOf("}")) : raw.slice(1, -1)).split("\n")
  while ((ls[0] ?? "x").trim() === "") ls.shift()
  while ((ls.at(-1) ?? "x").trim() === "") ls.pop()
  const indent = Math.min(...ls.filter((l) => l.trim() !== "").map((l) => l.length - l.trimStart().length))
  return ls.map((l) => l.slice(Math.min(indent, l.length)).trimEnd()).join("\n")
}
const typed = (t: string | undefined) => (t === undefined ? {} : { dataType: t })
const statements = (t: string, cx: Cx): Array<{ readonly kind: Kind; readonly name: string }> | undefined => {
  const out: Array<{ readonly kind: Kind; readonly name: string }> = []
  for (const [, k = "", name = ""] of t.matchAll(/(\w+)\s+([\w.]+)/g)) {
    const kind = kindOf(k, cx)
    if (!kind) return undefined
    out.push({ kind, name })
  }
  return out
}

const finish = (m: EventModeling, cx: Cx): EventModeling => {
  const [ids, blocks] = [new Set(m.frames.map((f) => f.id)), new Set((m.data ?? []).map((d) => d.id))]
  const kept = (ok: boolean, what: string) =>
    ok ||
    (cx.report({
      code: "eventmodeling/dropped-ref",
      severity: "warning",
      at: "",
      message: `${what}, so it is dropped`
    }),
      false)
  const frames = m.frames.map(({ sources = [], ref, ...f }) => {
    const s = sources.filter((id) => kept(ids.has(id), `frame ${f.id} is fed by ${id}, which is no frame`))
    const shows = ref !== undefined && kept(blocks.has(ref), `frame ${f.id} shows ${ref}, which is no data block`)
    return { ...f, ...(s.length > 0 ? { sources: s } : {}), ...(shows ? { ref } : {}) }
  })
  const on = <T extends { readonly frame: string }>(l: ReadonlyArray<T> | undefined) =>
    l?.filter((n) => kept(ids.has(n.frame), `${n.frame} is no frame for a note on it`))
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
          const [, id = "", k = "", entity = "", arrows = "", ref, type, data] = FRAME.exec(String(v["rest"])) ?? []
          if (!id) return cx.fail("write a frame as tf 01 cmd AddItem")
          if (m.frames.some((f) => f.id === id)) {
            return cx.fail(`frame ${id} is used twice: give the later one a number`)
          }
          const kind = kindOf(k, cx)
          if (!kind) return
          const sources = [...arrows.matchAll(/->>\s*(\S+)/g)].map(([, s = ""]) => s)
          const f = {
            id,
            kind,
            entity,
            ...(/^r/.test(String(v["kw"])) ? { reset: true } : {}),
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
          const [, id = "", type, body] = BLOCK.exec(String(v["rest"])) ?? []
          if (body === undefined) return cx.fail(`write ${v["kw"]} ${id || "name"} { ... }`)
          return v["kw"] === "data"
            ? { ...m, data: [...(m.data ?? []), { id, ...typed(type), value: inner(body) }] }
            : { ...m, notes: [...(m.notes ?? []), { frame: id, ...typed(type), text: inner(body) }] }
        }
      },
      {
        pattern: "gwt {frame:Id} given {rest:Rest}",
        read: (m, v, cx) => {
          const [, given = "", , when, then] =
            /^([\s\S]*?)(\s+when\s+([\s\S]*?))?\s+then\s+([\s\S]*)$/.exec(` ${v["rest"]}`) ?? []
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
              frame: String(v["frame"]),
              given: g,
              then: t,
              ...(w ? { when: w } : {})
            }]
          }
        }
      },
      R.rest("entity", (m, name) => ({ ...m, entities: [...(m.entities ?? []), name.trim()] }))
    ],
    finish,
    writeFront: (m) => R.orderFront(m, []),
    write: (m, w, report) => {
      const word = (t: string) => {
        if (!/^[\w.]+$/.test(t)) R.lossy({ report }, `Mermaid holds an entity's name as one word: ${t}`)
        return t.replace(/[^\w.]+/g, "_") || "_"
      }
      const typeOf = (t: string | undefined) => (t === undefined ? "" : ` \`${t}\``)
      const braces = (t: string) => `{\n${t.replace(/^(?=.)/gm, "  ")}\n}`
      const names = (l: Statements) => l.map((s) => `${SHORT[s.kind]} ${word(s.name)}`).join(" ")
      w.line("eventmodeling")
      for (const name of m.entities ?? []) w.line(`entity ${name}`)
      for (const f of m.frames) {
        const own = f.data === undefined ? "" : ` ${f.data.includes("\n") ? braces(f.data) : `{ ${f.data} }`}`
        const tail = `${(f.sources ?? []).map((s) => ` ->> ${s}`).join("")}${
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
