/**
 * Sequence, part 4 of 4: the Mermaid grammar and codec, one table that reads and writes `sequenceDiagram` text. Only
 * pages and tools that read or write Mermaid import it.
 *
 * Lines: `participant` and `actor` (a kind by `@{ "type" }`, an alias by `as` or `"alias"`), `create` and
 * `destroy`, `box ... end`, messages with all 26 of Mermaid's arrows, `+` and `-` for activation and `()` for the
 * outside, `activate`, `deactivate`, notes left of, right of and over one or two, `autonumber`, the blocks `loop`,
 * `alt`/`else`, `opt`, `par`/`and`, `par_over`, `critical`/`option`, `break` and `rect`, `links`, `link`,
 * `properties`, `title`, `accTitle` and `accDescr`; front matter and `%%{init}%%` config (wrap, mirrorActors,
 * rightAngles, messageAlign, showSequenceNumbers, hideUnusedParticipants). Mermaid's lexing: keywords in any case,
 * `;` ends a statement, `#` starts a comment, `#name;` and `#9829;` are characters, `<br/>` is a line break.
 *
 * A step inside a block names the innermost in `in`; a branch line splits it. Block and box ids are made from their
 * kind (`loop1`, `box1`). What Mermaid cannot hold (a box that stands in two places, an arrow it has no word for,
 * ids it would make differently) is reported `lossy`.
 *
 * @since 1.0.0
 */
import * as Yaml from "effect/encoding/Yaml"
import * as Result from "effect/Result"
import * as Grammar from "../../Grammar.ts"
import { names } from "../../internal/color.ts"
import { isRec, type Rec } from "../../internal/keys.ts"
import { quote } from "../../internal/lines.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Sequence } from "./index.ts"
import { isBlock } from "./layout.ts"
import { blockKinds, kinds, type Sequence as Model, type Step } from "./model.ts"

type Mut<T> = { -readonly [K in keyof T]: T[K] }
type Participant = Model["participants"][number]
type Message = Extract<Step, { readonly type: "message" }>
type Arrow = Pick<Message, "line" | "head" | "side" | "ends">
type P = Grammar.Pattern<Model>
type Row = Grammar.Row<Model>
type Cx = Grammar.Context<Model>
type Say = (message: string) => void

/** What a read keeps besides the model: its arrays, participants by name, blocks by kind, a create or destroy due. */
interface State {
  readonly participants: Array<Mut<Participant>>
  readonly boxes: Array<NonNullable<Model["boxes"]>[number]>
  readonly steps: Array<Step>
  readonly index: Map<string, number>
  readonly count: Map<string, number>
  readonly destroy: Array<string>
  create: string | undefined
}

const REST = { _tag: "Rest" } as const
const isState = (u: unknown): u is State => typeof u === "object" && u !== null && "index" in u
/** Runs `f` on the read's state; the model carries the state's arrays, so each line's new parts get its span. */
const on = (m: Model, cx: Cx, f?: (s: State) => void): Model => {
  const found = cx.state["s"]
  const s: State = isState(found)
    ? found
    : { participants: [], boxes: [], steps: [], index: new Map(), count: new Map(), destroy: [], create: undefined }
  cx.state["s"] = s
  f?.(s)
  return { ...m, participants: s.participants, boxes: s.boxes, steps: s.steps }
}
const lossy = (cx: { readonly report: Grammar.Report }, message: string) =>
  cx.report({ code: "lossy", severity: "info", at: "", message })

// ---------------------------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------------------------

// dprint-ignore: a table
const NAMED: Readonly<Record<string, string>> = {
  quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'", num: "#", semi: ";", colon: ":", infin: "∞",
  hearts: "♥", copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±", times: "×", divide: "÷", larr: "←", rarr: "→",
  uarr: "↑", darr: "↓", harr: "↔", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…", bull: "•", middot: "·",
  euro: "€", pound: "£", yen: "¥", cent: "¢", check: "✓", star: "☆"
}

/** `#9829;`, `#x2665;` and `#infin;` as characters. */
const entities = (s: string): string =>
  s.replace(/#(x[0-9a-f]+|\d+|[a-z]+);/gi, (all, code: string) =>
    /^\d+$/.test(code)
      ? String.fromCodePoint(Number(code))
      : /^x/i.test(code)
      ? String.fromCodePoint(Number.parseInt(code.slice(1), 16))
      : NAMED[code] ?? all)

/** Words as the model keeps them, Mermaid's `wrap:` or `nowrap:` in front read as a flag. */
const words = (raw: string): { readonly text: string; readonly wrap: boolean | undefined } => {
  const m = /^\s*(no)?wrap:/i.exec(raw)
  const body = entities((m === null ? raw : raw.slice(m[0].length)).replace(/<br\s*\/?>/gi, "\n"))
  return { text: body.split("\n").map((l) => l.trim()).join("\n").trim(), wrap: m === null ? undefined : !m[1] }
}

/** Words as Mermaid text: what would end or start something else, written as a code. */
const escape = (s: string): string =>
  s.replace(/[#;]/g, (c) => (c === "#" ? "#35;" : "#59;")).replace(/<(?=br\s*\/?>)/gi, "#lt;").replace(/\n/g, "<br/>")
const prefixed = (wrap: boolean | undefined, s: string) =>
  (wrap === true ? "wrap:" : wrap === false ? "nowrap:" : "") + escape(s)

/** Logical lines: `;` ends a statement, `#` (not a `#code;`) starts a comment, `accDescr { ... }` runs on. */
const lines = (text: string): Array<Grammar.Line> => {
  const out: Array<Grammar.Line> = []
  const raw = text.split(/\r?\n/)
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i] ?? ""
    if (line.trimStart().startsWith("%%")) continue
    if (/^\s*accDescr\s*\{/i.test(line) && !line.includes("}")) {
      let j = i
      while (j + 1 < raw.length && !(raw[j] ?? "").includes("}")) j++
      out.push({ line: i + 1, endLine: j + 1, text: raw.slice(i, j + 1).join("\n") })
      i = j
      continue
    }
    let from = 0
    for (const m of line.matchAll(/#(?:x[0-9a-f]+|\d+|[a-z]+);|#|;/gi)) {
      if (m[0].length > 1) continue
      out.push({ line: i + 1, column: from + 1, endLine: i + 1, text: line.slice(from, m.index) })
      from = m[0] === "#" ? Infinity : m.index + 1
      if (from === Infinity) break
    }
    if (from <= line.length) out.push({ line: i + 1, column: from + 1, endLine: i + 1, text: line.slice(from) })
  }
  return out
}

/** Mermaid's `@{ ... }` and `links` objects: YAML, so JSON too. */
const object = (text: string): Rec => {
  const r = Yaml.parse(text)
  if (Result.isFailure(r) || !isRec(r.success)) throw new Error(`${text.slice(0, 40)} is no object`)
  return r.success
}
const json = (r: Readonly<Record<string, string>>) =>
  `{${Object.entries(r).map(([k, v]) => `${quote(k)}: ${quote(v)}`).join(", ")}}`

// ---------------------------------------------------------------------------------------------------------------
// Participants
// ---------------------------------------------------------------------------------------------------------------

const ID = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u

/** The participant a name means, added in column order on first use; a name that is no id becomes a label. */
const participant = (s: State, name: string): Mut<Participant> => {
  if (name === "") throw new Error("a participant has no name")
  const known = s.participants[s.index.get(name) ?? -1]
  if (known !== undefined) return known
  const id = ID.test(name) ? name : name.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-+/, "") || "_"
  const p: Mut<Participant> = id === name ? { id } : { id, label: name }
  s.index.set(name, s.participants.push(p) - 1)
  return p
}

/** `Alice`, `A as Alice`, `API@{ "type": "boundary", "alias": "Public API" } as Public API`. */
const declare = (s: State, v: Grammar.Values, cx: Cx): Mut<Participant> => {
  const parts = /^(.+?)\s*(@\{[\s\S]*\})?(?:\s+as\s+([\s\S]+))?$/i.exec(String(v["rest"]))
  const p = participant(s, parts?.[1]?.trim() ?? "")
  const config = parts?.[2] === undefined ? {} : object(parts[2].slice(1))
  const kind = kinds.find((k) => k === config["type"]) ?? (v["kw"] === "actor" ? "actor" : "participant")
  if (kind !== "participant") p.kind = kind
  for (const k of Object.keys(config)) if (k !== "type" && k !== "alias") lossy(cx, `${k} on ${p.id} is not kept`)
  const named = parts?.[3] ?? config["alias"]
  const alias = typeof named === "string" ? words(named) : undefined
  if (alias !== undefined && alias.text !== p.id) p.label = alias.text
  if (alias?.wrap !== undefined) p.wrap = alias.wrap
  const box = cx.blocks.map((b) => b.state["box"]).find((b) => typeof b === "string")
  if (typeof box === "string" && p.box !== undefined && p.box !== box) {
    const message = `${p.id} is in a box already and can't be in another; declare each participant inside one box only`
    cx.report({ code: "sequence/participant-in-two-boxes", severity: "error", at: "", message })
  } else if (typeof box === "string") p.box = box
  return p
}

const DECLARE = { kw: { _tag: "Word", of: ["participant", "actor"] }, rest: REST } as const
const participantLine: P = {
  pattern: "{kw} {rest}",
  slots: DECLARE,
  read: (m, v, cx) => on(m, cx, (s) => void declare(s, v, cx))
}
const createLine: P = {
  pattern: "create {kw} {rest}",
  slots: DECLARE,
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      s.create = declare(s, v, cx).id
    })
}
const destroyLine: P = {
  pattern: "destroy {who}",
  slots: { who: REST },
  read: (m, v, cx) => on(m, cx, (s) => void s.destroy.push(participant(s, String(v["who"])).id))
}

/** `box Purple Alice & John`: a CSS colour first when the first word is one, then the label. */
const boxLine: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["box"] } },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const rest = String(v["rest"] ?? "").trim()
      const first = /^(?:(?:rgba?|hsla?)\([^)]*\)|#[0-9a-f]{3,8}\b|[a-z]+)/i.exec(rest)?.[0] ?? ""
      const lower = first.toLowerCase()
      const color = /[(#]/.test(first) || lower === "transparent" || names().includes(lower) ? first : undefined
      const label = words(rest.slice(color?.length ?? 0))
      const id = `box${s.boxes.length + 1}`
      const wrap = label.wrap === undefined ? {} : { wrap: label.wrap }
      s.boxes.push({
        id,
        ...(label.text === "" ? {} : { label: label.text }),
        ...(color === undefined ? {} : { color }),
        ...wrap
      })
      const own = cx.blocks.at(-1)
      if (own !== undefined) own.state["box"] = id
    })
}

/** `links Alice: {...}`, `link Alice: Wiki @ https://...`, `properties Alice: {...}`; `details` are not kept. */
const menuLine: P = {
  pattern: "{kw} {who}: {text}",
  slots: { kw: { _tag: "Word", of: ["links", "link", "properties", "details"] }, who: REST, text: REST },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const p = participant(s, String(v["who"]))
      const text = entities(String(v["text"]))
      const at = text.lastIndexOf("@")
      if (v["kw"] === "details") return lossy(cx, `the details of ${p.id} are Mermaid's own and are not kept`)
      if (v["kw"] === "link" && at < 0) throw new Error("a link is written label @ url")
      const add = v["kw"] === "link"
        ? { [text.slice(0, at).trim()]: text.slice(at + 1).trim() }
        : Object.fromEntries(Object.entries(object(text)).map(([k, x]) => [k, String(x)]))
      if (v["kw"] === "properties") p.properties = { ...p.properties, ...add }
      else p.links = { ...p.links, ...add }
    })
}

// ---------------------------------------------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------------------------------------------

/** The innermost block open around a line (a box holds participants, not steps); `own` skips the line's own. */
const within = (cx: Cx, own = false): string | undefined => {
  const id = (own ? cx.blocks.slice(0, -1) : cx.blocks).map((b) => b.state["step"]).findLast((x) =>
    typeof x === "string"
  )
  return typeof id === "string" ? id : undefined
}
const push = (s: State, cx: Cx, step: Exclude<Step, { readonly type: "else" | "and" | "option" }>, own = false) => {
  const parent = within(cx, own)
  s.steps.push(parent === undefined ? step : { ...step, in: parent })
}

/** Mermaid's 26 arrows, each solid one beside its dotted twin. */
// dprint-ignore: a table
const ARROWS: ReadonlyArray<readonly [string, Arrow]> = [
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

const message: P = {
  pattern: "{from}{central}{arrow}{mark}{to}: {text}",
  slots: {
    from: REST,
    central: { _tag: "Word", of: ["()", ""] },
    arrow: { _tag: "Word", of: /*#__PURE__*/ ARROWS.map(([t]) => t) },
    mark: { _tag: "Word", of: ["()", "+", "-", ""] },
    to: REST,
    text: REST
  },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const [from, to] = [participant(s, String(v["from"])).id, participant(s, String(v["to"])).id]
      const { text, wrap } = words(String(v["text"]))
      const [central, mark, created] = [v["central"] === "()", v["mark"], s.create]
      const connect = central && mark === "()" ? "both" : central ? "sender" : mark === "()" ? "receiver" : undefined
      if (created !== undefined && created !== to) throw new Error(`${created} is created, so a message must go to it`)
      if (s.destroy.some((x) => x !== from && x !== to)) {
        throw new Error(`${s.destroy.join(", ")} is destroyed, so a message must come from or go to it`)
      }
      const [ds, dr] = [s.destroy.includes(from), s.destroy.includes(to)]
      const destroy = ds && dr ? "both" : ds ? "sender" : dr ? "receiver" : undefined
      s.create = undefined
      s.destroy.length = 0
      push(s, cx, {
        type: "message",
        from,
        to,
        ...(text === "" ? {} : { text }),
        ...ARROWS.find(([t]) => t === v["arrow"])?.[1],
        ...(mark === "+" ? { activate: true } : mark === "-" ? { deactivate: true } : {}),
        ...(connect && { connect }),
        ...(created === undefined ? {} : { create: true }),
        ...(destroy && { destroy }),
        ...(wrap === undefined ? {} : { wrap })
      })
    })
}

const noteLine: P = {
  pattern: "Note {side} {who}: {text}",
  slots: { side: { _tag: "Word", of: ["left of", "right of", "over"] }, who: REST, text: REST },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const who = String(v["who"]).split(",").map((w) => w.trim())
      if (who.length > 2) throw new Error("a note is over one or two participants")
      const [at = "", and] = who.map((w) => participant(s, w).id)
      const { text, wrap } = words(String(v["text"]))
      const side = v["side"] === "over" ? "over" : v["side"] === "left of" ? "left" : "right"
      const more = { ...(and === undefined ? {} : { and }), ...(wrap === undefined ? {} : { wrap }) }
      push(s, cx, { type: "note", side, at, text, ...more })
    })
}

const activation: P = {
  pattern: "{kw} {who}",
  slots: { kw: { _tag: "Word", of: ["activate", "deactivate"] }, who: REST },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const type = v["kw"] === "activate" ? "activate" : "deactivate"
      push(s, cx, { type, participant: participant(s, String(v["who"])).id })
    })
}

const autonumber: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["autonumber"] } },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const rest = String(v["rest"] ?? "").trim()
      if (/^off$/i.test(rest)) return push(s, cx, { type: "autonumber", off: true })
      const [start, step, ...more] = rest === "" ? [] : rest.split(/\s+/).map(Number)
      if (more.length > 0 || ![start ?? 0, step ?? 0].every(Number.isFinite)) {
        throw new Error(`autonumber takes a start and a step: ${rest}`)
      }
      push(s, cx, {
        type: "autonumber",
        ...(start === undefined ? {} : { start }),
        ...(step === undefined ? {} : { step })
      })
    })
}

const blockLine: P = {
  pattern: "{kind}{label:Rest}",
  slots: { kind: { _tag: "Word", of: ["loop", "alt", "opt", "par", "par_over", "critical", "break", "rect"] } },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const type = blockKinds.find((k) => k === (v["kind"] === "par_over" ? "par" : v["kind"])) ?? "rect"
      const n = (s.count.get(type) ?? 0) + 1
      const id = `${type}${n}`
      s.count.set(type, n)
      const own = cx.blocks.at(-1)
      if (own !== undefined) own.state["step"] = id
      const label = String(v["label"] ?? "").trim()
      const text = label === "" ? {} : type === "rect" ? { color: label } : { label: words(label).text }
      push(s, cx, { type, id, ...text, ...(v["kind"] === "par_over" ? { over: true } : {}) }, true)
    })
}

const branchLine: P = {
  pattern: "{kind}{label:Rest}",
  slots: { kind: { _tag: "Word", of: ["else", "and", "option"] } },
  read: (m, v, cx) =>
    on(m, cx, (s) => {
      const label = words(String(v["label"] ?? "")).text
      const type = v["kind"] === "else" ? "else" : v["kind"] === "and" ? "and" : "option"
      s.steps.push({ type, in: within(cx) ?? "", ...(label === "" ? {} : { label }) })
    })
}

// ---------------------------------------------------------------------------------------------------------------
// The rest of the lines
// ---------------------------------------------------------------------------------------------------------------

const header: P = { pattern: "sequenceDiagram", slots: {}, read: (m, _, cx) => on(m, cx) }

const titleLine: P = {
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: ["title", "accTitle"] } },
  read: (m, v, cx) => {
    if (m.title !== undefined && v["kw"] === "accTitle") {
      lossy(cx, "accTitle is kept only when there is no title")
      return m
    }
    return { ...m, title: words(String(v["text"] ?? "").replace(/^\s*:/, "")).text }
  }
}

const accDescr: P = {
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: ["accDescr"] } },
  read: (m, v) => {
    const t = String(v["text"] ?? "").trim()
    const block = /^\{([\s\S]*)\}$/.exec(t)?.[1]
    const text = block === undefined
      ? t.replace(/^:\s*/, "")
      : block.split("\n").map((l) => l.trim()).filter((l) => l !== "").join("\n")
    return { ...m, description: entities(text) }
  }
}

const finish = (m: Model, cx: Cx): Model => {
  const s = cx.state["s"]
  const syntax = (message: string) => cx.report({ code: "syntax", severity: "error", at: "", message })
  if (isState(s) && s.create !== undefined) syntax(`${s.create} is created, and no message goes to it after`)
  if (isState(s) && s.destroy.length > 0) {
    syntax(`${s.destroy.join(", ")} is destroyed, and no message comes from or goes to it after`)
  }
  const { boxes, ...rest } = m
  return boxes === undefined || boxes.length === 0 ? rest : m
}

// ---------------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------------

/** The arrow Mermaid writes for a message's line, head and ends; one it has no word for is written at the receiver. */
const arrowOf = (s: Message, say: Say): string => {
  const [line, head, ends] = [s.line === "solid" ? undefined : s.line, s.head === "arrow" ? undefined : s.head, s.ends]
  const side = (head === "half" || head === "stick") && s.side !== "top" ? s.side : undefined
  const fits = (a: Arrow, at: string | undefined) =>
    a.line === line && a.head === head && a.side === side && a.ends === at
  const exact = ARROWS.find(([, a]) => fits(a, ends === "receiver" ? undefined : ends))
  if (exact !== undefined) return exact[0]
  say(`Mermaid has no arrow for a ${head ?? "arrow"} head at ${ends ?? "receiver"}; written at the receiver`)
  return ARROWS.find(([, a]) => fits(a, undefined))?.[0] ?? "->>"
}

const declaration = (p: Participant, create = false): Row => {
  const kind = p.kind === undefined || p.kind === "actor" || p.kind === "participant" ? "" : `@{ "type": "${p.kind}" }`
  const alias = p.label === undefined && p.wrap === undefined ? "" : ` as ${prefixed(p.wrap, p.label ?? p.id)}`
  const kw = p.kind === "actor" ? "actor" : "participant"
  return { pattern: create ? createLine : participantLine, values: { kw, rest: `${p.id}${kind}${alias}` } }
}
const extras = (p: Participant): Array<Row> =>
  (["links", "properties"] as const).flatMap((kw) => {
    const r = p[kw]
    return r === undefined ? [] : [{ pattern: menuLine, values: { kw, who: p.id, text: escape(json(r)) } }]
  })

/** Participants in column order but the created ones, a run of them in one box as a box block, links after it. */
const heads = (m: Model, created: ReadonlySet<string>, say: Say): Array<Row> => {
  const out: Array<Row> = []
  const order = new Map((m.boxes ?? []).map((b, i) => [b.id, { b, n: i + 1 }]))
  const used = new Set<string>()
  let box: { readonly id: string; readonly children: Array<Row>; readonly after: Array<Row> } | undefined
  for (const p of m.participants) {
    if (created.has(p.id)) continue
    if (box !== undefined && box.id !== p.box) out.push(...box.after)
    if (box !== undefined && box.id !== p.box) box = undefined
    const at = p.box === undefined ? undefined : order.get(p.box)
    if (at !== undefined && box === undefined) {
      const { b, n } = at
      if (used.has(b.id)) say(`box ${b.id} stands in two places; written as two boxes`)
      if (b.id !== `box${n}`) say(`box ids are made from their order; ${b.id} is read back as box${n}`)
      used.add(b.id)
      const rest = [b.color, b.label === undefined ? undefined : prefixed(b.wrap, b.label)].map((x) => x && ` ${x}`)
      box = { id: b.id, children: [], after: [] }
      out.push({ pattern: boxLine, values: { kw: "box", rest: rest.join("") }, children: box.children })
    }
    ;(box?.children ?? out).push(declaration(p))
    ;(box?.after ?? out).push(...extras(p))
  }
  return [...out, ...(box?.after ?? [])]
}

/** A message's lines: a create or destroy line before it, an activation line after when its mark cannot carry it. */
const said = (s: Message, to: Participant | undefined, created: Set<string>, say: Say): Array<Row> => {
  const out: Array<Row> = []
  if (s.create === true && to !== undefined && created.delete(to.id)) out.push(declaration(to, true), ...extras(to))
  if (s.destroy === "sender" || s.destroy === "both") out.push({ pattern: destroyLine, values: { who: s.from } })
  if (s.destroy === "receiver" || s.destroy === "both") out.push({ pattern: destroyLine, values: { who: s.to } })
  const receiver = s.connect === "receiver" || s.connect === "both"
  const mark = receiver ? "()" : s.activate === true ? "+" : s.deactivate === true ? "-" : ""
  const central = s.connect === "sender" || s.connect === "both" ? "()" : ""
  const text = s.text === undefined ? "" : prefixed(s.wrap, s.text)
  out.push({ pattern: message, values: { from: s.from, central, arrow: arrowOf(s, say), mark, to: s.to, text } })
  if (s.activate === true && mark !== "+") {
    say(`the activation ${s.from} starts in its message to ${s.to} is written as an activate line`)
    out.push({ pattern: activation, values: { kw: "activate", who: s.to } })
  }
  if (s.deactivate === true && mark !== "-") {
    say(`the activation ${s.from} ends in its message to ${s.to} is written as a deactivate line`)
    out.push({ pattern: activation, values: { kw: "deactivate", who: s.from } })
  }
  return out
}

/** The steps as rows nested by `in`: a block's body, each branch's part after it. */
const body = (m: Model, created: Set<string>, say: Say): Array<Row> => {
  const top: Array<Row> = []
  const [into, blocks, count] = [
    new Map<string, Array<Row>>(),
    new Map<string, Array<Row>>(),
    new Map<string, number>()
  ]
  const byId = new Map(m.participants.map((p) => [p.id, p]))
  for (const s of m.steps) {
    const at = (s.in === undefined ? undefined : into.get(s.in)) ?? top
    if (s.type === "message") at.push(...said(s, byId.get(s.to), created, say))
    else if (s.type === "note") {
      const who = s.and === undefined ? s.at : `${s.at},${s.and}`
      at.push({
        pattern: noteLine,
        values: { side: s.side === "over" ? "over" : `${s.side} of`, who, text: prefixed(s.wrap, s.text) }
      })
    } else if ("participant" in s) at.push({ pattern: activation, values: { kw: s.type, who: s.participant } })
    else if (s.type === "autonumber") {
      const from = s.start === undefined && s.step === undefined ? "" : ` ${s.start ?? 1}`
      const rest = s.off === true ? " off" : `${from}${s.step === undefined ? "" : ` ${s.step}`}`
      at.push({ pattern: autonumber, values: { kw: "autonumber", rest } })
    } else if (!isBlock(s)) {
      const children: Array<Row> = []
      const label = s.label === undefined ? "" : ` ${escape(s.label)}`
      ;(blocks.get(s.in) ?? top).push({ pattern: branchLine, values: { kind: s.type, label }, children })
      into.set(s.in, children)
    } else {
      const n = (count.get(s.type) ?? 0) + 1
      count.set(s.type, n)
      if (s.id !== `${s.type}${n}`) say(`block ids are made from their kind; ${s.id} is read back as ${s.type}${n}`)
      if (s.type === "rect" && s.label !== undefined) say(`a rect has a colour and no label; ${s.id}'s is not written`)
      const label = s.type === "rect" ? s.color : s.label === undefined ? undefined : escape(s.label)
      const children: Array<Row> = []
      const kind = s.type === "par" && s.over === true ? "par_over" : s.type
      at.push({ pattern: blockLine, values: { kind, label: label === undefined ? "" : ` ${label}` }, children })
      into.set(s.id, children)
      blocks.set(s.id, children)
    }
  }
  return top
}

/** The model as rows: participants (boxed), then the steps, a created participant where it is created. */
const rows = (m: Model, report: Grammar.Report): ReadonlyArray<Row> => {
  const say: Say = (message) => report({ code: "lossy", severity: "info", at: "", message })
  const created = new Set(m.steps.flatMap((s) => (s.type === "message" && s.create === true ? [s.to] : [])))
  const top = [...heads(m, created, say), ...body(m, created, say)]
  const d = m.description
  if (d !== undefined && !d.includes("\n")) {
    top.push({ pattern: accDescr, values: { kw: "accDescr", text: `: ${escape(d)}` } })
  }
  return [{ pattern: header, values: {}, children: top }]
}

// ---------------------------------------------------------------------------------------------------------------
// Front matter
// ---------------------------------------------------------------------------------------------------------------

const FLAGS: Readonly<Record<string, "mirror" | "numbered" | "hideUnused">> = {
  mirrorActors: "mirror",
  showSequenceNumbers: "numbered",
  hideUnusedParticipants: "hideUnused"
}

/** Mermaid's sequence config the model keeps; a flag that is off unless set reads as nothing when false. */
const readFront = (m: Model, path: string, value: unknown): Model | undefined => {
  const key = path === "config.wrap" ? "wrap" : path.startsWith("config.sequence.") ? path.slice(16) : ""
  const flag = FLAGS[key]
  if (typeof value === "boolean" && !value && (flag !== undefined || key === "rightAngles" || key === "wrap")) return m
  if (value === true && flag !== undefined) {
    const options: Mut<NonNullable<Model["options"]>> = { ...m.options }
    options[flag] = true
    return { ...m, options }
  }
  if (key === "rightAngles" && value === true) return { ...m, layout: { ...m.layout, routes: "orthogonal" } }
  if (key === "messageAlign" && (value === "left" || value === "center" || value === "right")) {
    return { ...m, options: { ...m.options, align: value } }
  }
  if (key !== "wrap" || value !== true) return undefined
  const wrap = (
    s: Step
  ): Step => ((s.type === "message" || s.type === "note") && s.wrap === undefined ? { ...s, wrap: true } : s)
  return { ...m, steps: m.steps.map(wrap) }
}

/** Config Mermaid reads (`rightAngles` is `layout.routes: orthogonal`), the title, a description of several lines. */
const writeFront = (m: Model): Readonly<Record<string, unknown>> => {
  const o = m.options
  const sequence = {
    ...(o?.mirror === true ? { mirrorActors: true } : {}),
    ...(m.layout?.routes === "orthogonal" ? { rightAngles: true } : {}),
    ...(o?.align === undefined ? {} : { messageAlign: o.align }),
    ...(o?.numbered === true ? { showSequenceNumbers: true } : {}),
    ...(o?.hideUnused === true ? { hideUnusedParticipants: true } : {})
  }
  const { routes, ...layout } = m.layout ?? {}
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
    ...(Object.keys(sequence).length === 0 ? {} : { config: { sequence } }),
    ...(routes === "orthogonal" ? { layout: Object.keys(layout).length === 0 ? undefined : layout } : {})
  }
}

/** The sequence grammar. Writing reports what Mermaid cannot hold (`lossy`). */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "sequenceDiagram",
  empty: () => ({ participants: [], steps: [] }),
  ignoreCase: true,
  lines,
  patterns: [
    header,
    titleLine,
    accDescr,
    createLine,
    participantLine,
    destroyLine,
    activation,
    autonumber,
    noteLine,
    menuLine,
    message
  ],
  blocks: [{ open: boxLine, close: "end" }, { open: blockLine, close: "end", dividers: [branchLine] }],
  finish,
  readFront,
  writeFront,
  rows
})

/** `sequenceDiagram` text in and out. */
export const mermaid = /*#__PURE__*/ Mermaid.make(Sequence, grammar)
