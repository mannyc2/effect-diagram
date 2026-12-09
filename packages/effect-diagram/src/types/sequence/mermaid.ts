/**
 * Sequence, part 4 of 4: the Mermaid grammar and codec (`sequenceDiagram`).
 *
 * @since 1.0.0
 */
import * as Yaml from "effect/encoding/Yaml"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Color from "../../Color.ts"
import * as Data from "../../Data.ts"
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import * as Mermaid from "../../Mermaid.ts"
import * as Problem from "../../Problem.ts"
import { Sequence } from "./index.ts"
import { isBlock } from "./layout.ts"
import { blockKinds, kinds, type Sequence as Model, type Step } from "./model.ts"

type Participant = Model["participants"][number]
type Message = Extract<Step, { readonly type: "message" }>
type Arrow = Pick<Message, "line" | "head" | "side" | "ends">
type Say = (message: string) => void

const init = () => ({
  ...R.titled(),
  create: R.opt<string>(),
  participants: R.arr<R.Mut<Participant>>(),
  boxes: R.arr<NonNullable<Model["boxes"]>[number]>(),
  steps: R.arr<Step>(),
  index: new Map<string, number>(),
  count: new Map<string, number>(),
  destroy: R.arr<string>()
})
type State = ReturnType<typeof init>
type P = Grammar.Pattern<State>
type Cx = Grammar.Context<State>

// dprint-ignore: a table
const NAMED: Readonly<Record<string, string>> = {
  quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'", num: "#", semi: ";", colon: ":", infin: "∞",
  hearts: "♥", copy: "©", reg: "®", trade: "™", deg: "°", plusmn: "±", times: "×", divide: "÷", larr: "←", rarr: "→",
  uarr: "↑", darr: "↓", harr: "↔", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…", bull: "•", middot: "·",
  euro: "€", pound: "£", yen: "¥", cent: "¢", check: "✓", star: "☆"
}

const entities = (s: string): string =>
  s.replace(/#(x[0-9a-f]+|\d+|[a-z]+);/gi, (all, code: string) =>
    /^\d+$/.test(code)
      ? R.safeCodePoint(Number(code), all)
      : /^x/i.test(code)
      ? R.safeCodePoint(Number.parseInt(code.slice(1), 16), all)
      : Object.hasOwn(NAMED, code)
      ? (NAMED[code] ?? all)
      : all)

const words = (raw: string): { readonly text: string; readonly wrap: boolean | undefined } => {
  const m = /^\s*(no)?wrap:/i.exec(raw)
  const body = entities((m === null ? raw : raw.slice(m[0].length)).replace(/<br\s*\/?>/gi, "\n"))
  return { text: body.split("\n").map((l) => l.trim()).join("\n").trim(), wrap: m === null ? undefined : !m[1] }
}

const escape = (s: string): string =>
  s.replace(/[#;]/g, (c) => (c === "#" ? "#35;" : "#59;")).replace(/<(?=br\s*\/?>)/gi, "#lt;").replace(/\n/g, "<br/>")
const prefixed = (wrap: boolean | undefined, s: string) =>
  (wrap === true ? "wrap:" : wrap === false ? "nowrap:" : "") + escape(s)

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

/** An object as YAML reads one. */
type Rec = { readonly [key: string]: unknown }

const object = (text: string, cx: Cx): Rec | undefined => {
  const r = Yaml.parse(text)
  if (Result.isFailure(r) || !Predicate.isObject(r.success)) return void cx.fail(`${text.slice(0, 40)} is no object`)
  return r.success
}
const json = (r: Readonly<Record<string, string>>) =>
  `{${Object.entries(r).map(([k, v]) => `${Data.quote(k)}: ${Data.quote(v)}`).join(", ")}}`

const ID = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u
const participant = (s: State, name: string, cx: Cx): R.Mut<Participant> | undefined => {
  if (name === "") return void cx.fail("a participant has no name")
  const known = s.participants[s.index.get(name) ?? -1]
  if (known !== undefined) return known
  const id = ID.test(name) ? name : name.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-+/, "") || "_"
  const p: R.Mut<Participant> = id === name ? { id } : { id, label: name }
  const idx = s.participants.push(p) - 1
  s.index.set(name, idx)
  cx.track("participants", idx)
  return p
}

const declare = (s: State, v: Grammar.Values, cx: Cx): R.Mut<Participant> | undefined => {
  const parts = /^(.+?)\s*(@\{[\s\S]*\})?(?:\s+as\s+([\s\S]+))?$/i.exec(String(v["rest"]))
  const p = participant(s, parts?.[1]?.trim() ?? "", cx)
  if (p === undefined) return undefined
  const config = parts?.[2] === undefined ? {} : object(parts[2].slice(1), cx)
  if (config === undefined) return undefined
  const kind = kinds.find((k) => k === config["type"]) ?? (v["kw"] === "actor" ? "actor" : "participant")
  if (kind !== "participant") p.kind = kind
  for (const k of Object.keys(config)) if (k !== "type" && k !== "alias") R.lossy(cx, `${k} on ${p.id} is not kept`)
  const named = parts?.[3] ?? config["alias"]
  const alias = typeof named === "string" ? words(named) : undefined
  if (alias !== undefined && alias.text !== p.id) p.label = alias.text
  if (alias?.wrap !== undefined) p.wrap = alias.wrap
  const box = cx.blocks.map((b) => b.state["box"]).find((b) => typeof b === "string")
  if (typeof box === "string" && p.box !== undefined && p.box !== box) {
    const message = `${p.id} is in a box already and can't be in another; declare each participant inside one box only`
    cx.report(Problem.make("sequence/participant-in-two-boxes", "", message, { severity: "error" }))
  } else if (typeof box === "string") p.box = box
  return p
}

const DECLARE = { kw: { _tag: "Word", of: ["participant", "actor"] } } as const
const participantLine: P = { pattern: "{kw} {rest:Rest}", slots: DECLARE, read: (s, v, cx) => void declare(s, v, cx) }
const createLine: P = {
  pattern: "create {kw} {rest:Rest}",
  slots: DECLARE,
  read: (s, v, cx) => {
    const p = declare(s, v, cx)
    if (p) s.create = p.id
  }
}
const destroyLine: P = {
  pattern: "destroy {who:Rest}",
  read: (s, v, cx) => {
    const p = participant(s, String(v["who"]), cx)
    if (p) s.destroy.push(p.id)
  }
}

const boxLine: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["box"] } },
  read: (s, v, cx) => {
    const rest = String(v["rest"] ?? "").trim()
    const first = /^(?:(?:rgba?|hsla?)\([^)]*\)|#[0-9a-f]{3,8}\b|[a-z]+)/i.exec(rest)?.[0] ?? ""
    const lower = first.toLowerCase()
    const color = /[(#]/.test(first) || lower === "transparent" || Color.names().includes(lower) ? first : undefined
    const label = words(rest.slice(color?.length ?? 0))
    const id = `box${s.boxes.length + 1}`
    const idx = s.boxes.push({
      id,
      ...(label.text === "" ? {} : { label: label.text }),
      ...(color === undefined ? {} : { color }),
      ...(label.wrap === undefined ? {} : { wrap: label.wrap })
    }) - 1
    cx.track("boxes", idx)
    const own = cx.blocks.at(-1)
    if (own !== undefined) own.state["box"] = id
  }
}

const menuLine: P = {
  pattern: "{kw} {who:Rest}: {text:Rest}",
  slots: { kw: { _tag: "Word", of: ["links", "link", "properties", "details"] } },
  read: (s, v, cx) => {
    const p = participant(s, String(v["who"]), cx)
    if (p === undefined) return
    const text = entities(String(v["text"]))
    const at = text.lastIndexOf("@")
    if (v["kw"] === "details") return R.lossy(cx, `the details of ${p.id} are Mermaid's own and are not kept`)
    if (v["kw"] === "link" && at < 0) return cx.fail("a link is written label @ url")
    const obj = v["kw"] === "link" ? undefined : object(text, cx)
    if (v["kw"] !== "link" && obj === undefined) return
    const add = v["kw"] === "link"
      ? { [text.slice(0, at).trim()]: text.slice(at + 1).trim() }
      : Object.fromEntries(Object.entries(obj ?? {}).map(([k, x]) => [k, String(x)]))
    if (v["kw"] === "properties") p.properties = { ...p.properties, ...add }
    else p.links = { ...p.links, ...add }
  }
}

const within = (cx: Cx, own = false): string | undefined => {
  const id = (own ? cx.blocks.slice(0, -1) : cx.blocks).map((b) => b.state["step"]).findLast((x) =>
    typeof x === "string"
  )
  return typeof id === "string" ? id : undefined
}
const push = (s: State, cx: Cx, step: Exclude<Step, { readonly type: "else" | "and" | "option" }>, own = false) => {
  const parent = within(cx, own)
  cx.track("steps", s.steps.push(parent === undefined ? step : { ...step, in: parent }) - 1)
}

// dprint-ignore: Mermaid's 26 arrows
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
  pattern: "{from:Rest}{central}{arrow}{mark}{to:Rest}: {text:Rest}",
  slots: {
    central: { _tag: "Word", of: ["()", ""] },
    arrow: { _tag: "Word", of: /*#__PURE__*/ ARROWS.map(([t]) => t) },
    mark: { _tag: "Word", of: ["()", "+", "-", ""] }
  },
  read: (s, v, cx) => {
    const a = participant(s, String(v["from"]), cx)
    const b = a === undefined ? undefined : participant(s, String(v["to"]), cx)
    if (a === undefined || b === undefined) return
    const [from, to] = [a.id, b.id]
    const { text, wrap } = words(String(v["text"]))
    const [central, mark, created] = [v["central"] === "()", v["mark"], s.create]
    const connect = central && mark === "()" ? "both" : central ? "sender" : mark === "()" ? "receiver" : undefined
    if (created !== undefined && created !== to) return cx.fail(`${created} is created, so a message must go to it`)
    if (s.destroy.some((x) => x !== from && x !== to)) {
      return cx.fail(`${s.destroy.join(", ")} is destroyed, so a message must come from or go to it`)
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
  }
}

const noteLine: P = {
  pattern: "Note {side} {who:Rest}: {text:Rest}",
  slots: { side: { _tag: "Word", of: ["left of", "right of", "over"] } },
  read: (s, v, cx) => {
    const who = String(v["who"]).split(",").map((w) => w.trim())
    if (who.length > 2) return cx.fail("a note is over one or two participants")
    const ids: Array<string> = []
    for (const w of who) {
      const p = participant(s, w, cx)
      if (p === undefined) return
      ids.push(p.id)
    }
    const { text, wrap } = words(String(v["text"]))
    const side = v["side"] === "over" ? "over" : v["side"] === "left of" ? "left" : "right"
    push(s, cx, {
      type: "note",
      side,
      at: ids[0] ?? "",
      text,
      ...(ids[1] === undefined ? {} : { and: ids[1] }),
      ...(wrap === undefined ? {} : { wrap })
    })
  }
}

const activation: P = {
  pattern: "{kw} {who:Rest}",
  slots: { kw: { _tag: "Word", of: ["activate", "deactivate"] } },
  read: (s, v, cx) => {
    const p = participant(s, String(v["who"]), cx)
    if (p !== undefined) push(s, cx, { type: v["kw"] === "activate" ? "activate" : "deactivate", participant: p.id })
  }
}

const autonumber: P = {
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: ["autonumber"] } },
  read: (s, v, cx) => {
    const rest = String(v["rest"] ?? "").trim()
    if (/^off$/i.test(rest)) return push(s, cx, { type: "autonumber", off: true })
    const [start, step, ...more] = rest === "" ? [] : rest.split(/\s+/).map(Number)
    if (more.length > 0 || ![start ?? 0, step ?? 0].every(Number.isFinite)) {
      return cx.fail(`autonumber takes a start and a step: ${rest}`)
    }
    push(s, cx, {
      type: "autonumber",
      ...(start === undefined ? {} : { start }),
      ...(step === undefined ? {} : { step })
    })
  }
}

const blockLine: P = {
  pattern: "{kind}{label:Rest}",
  slots: { kind: { _tag: "Word", of: ["loop", "alt", "opt", "par", "par_over", "critical", "break", "rect"] } },
  read: (s, v, cx) => {
    const type = blockKinds.find((k) => k === (v["kind"] === "par_over" ? "par" : v["kind"])) ?? "rect"
    const n = (s.count.get(type) ?? 0) + 1
    const id = `${type}${n}`
    s.count.set(type, n)
    const own = cx.blocks.at(-1)
    if (own !== undefined) own.state["step"] = id
    const label = String(v["label"] ?? "").trim()
    const text = label === "" ? {} : type === "rect" ? { color: label } : { label: words(label).text }
    push(s, cx, { type, id, ...text, ...(v["kind"] === "par_over" ? { over: true } : {}) }, true)
  }
}

const branchLine: P = {
  pattern: "{kind}{label:Rest}",
  slots: { kind: { _tag: "Word", of: ["else", "and", "option"] } },
  read: (s, v, cx) => {
    const label = words(String(v["label"] ?? "")).text
    const type = v["kind"] === "else" ? "else" : v["kind"] === "and" ? "and" : "option"
    cx.track("steps", s.steps.push({ type, in: within(cx) ?? "", ...(label === "" ? {} : { label }) }) - 1)
  }
}

const finish = (s: State, cx: Cx): Model => {
  const syntax = (message: string) => cx.report(Problem.make("syntax", "", message))
  if (s.create !== undefined) syntax(`${s.create} is created, and no message goes to it after`)
  if (s.destroy.length > 0) {
    syntax(`${s.destroy.join(", ")} is destroyed, and no message comes from or goes to it after`)
  }
  return {
    ...R.plainFront(s),
    participants: s.participants,
    ...(s.boxes.length === 0 ? {} : { boxes: s.boxes }),
    steps: s.steps
  }
}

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

const declLine = (p: Participant, create = false): string => {
  const kind = p.kind === undefined || p.kind === "actor" || p.kind === "participant" ? "" : `@{ "type": "${p.kind}" }`
  const alias = p.label === undefined && p.wrap === undefined ? "" : ` as ${prefixed(p.wrap, p.label ?? p.id)}`
  return `${create ? "create " : ""}${p.kind === "actor" ? "actor" : "participant"} ${p.id}${kind}${alias}`
}
const extraLines = (p: Participant): Array<string> =>
  (["links", "properties"] as const).flatMap((
    kw
  ) => (p[kw] === undefined ? [] : [`${kw} ${p.id}: ${escape(json(p[kw]))}`]))

const writeHeads = (m: Model, created: ReadonlySet<string>, w: Grammar.Writer, say: Say): void => {
  const order = new Map((m.boxes ?? []).map((b, i) => [b.id, { b, n: i + 1 }]))
  const used = new Set<string>()
  let box:
    | { readonly id: string; readonly head: string; readonly inner: Array<string>; readonly after: Array<string> }
    | undefined
  const flushBox = () => {
    if (box === undefined) return
    const cur = box
    w.block(cur.head, () => cur.inner.forEach((l) => w.line(l)), "end")
    cur.after.forEach((l) => w.line(l))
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
      const rest = [b.color, b.label === undefined ? undefined : prefixed(b.wrap, b.label)].map((
        x
      ) => (x ? ` ${x}` : "")).join("")
      box = { id: b.id, head: `box${rest}`, inner: [], after: [] }
    }
    if (box !== undefined) {
      box.inner.push(declLine(p))
      box.after.push(...extraLines(p))
    } else {
      w.line(declLine(p))
      extraLines(p).forEach((l) => w.line(l))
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
  out.push(`${s.from}${central}${arrowOf(s, say)}${mark}${s.to}: ${text}`.replace(/\s+$/, ""))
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

const writeBody = (m: Model, created: Set<string>, w: Grammar.Writer, say: Say): void => {
  const top: Array<Node> = []
  const [blocks, count] = [new Map<string, Array<Node>>(), new Map<string, number>()]
  const byId = new Map(m.participants.map((p) => [p.id, p]))
  const add = (at: Array<Node>, text: string) => at.push({ k: "line", text })
  for (const s of m.steps) {
    const at = (s.in === undefined ? undefined : blocks.get(s.in)) ?? top
    if (s.type === "message") messageLines(s, byId.get(s.to), created, say).forEach((l) => add(at, l))
    else if (s.type === "note") {
      const who = s.and === undefined ? s.at : `${s.at},${s.and}`
      add(
        at,
        `Note ${s.side === "over" ? "over" : `${s.side} of`} ${who}: ${prefixed(s.wrap, s.text)}`.replace(/\s+$/, "")
      )
    } else if ("participant" in s) add(at, `${s.type} ${s.participant}`)
    else if (s.type === "autonumber") {
      const from = s.start === undefined && s.step === undefined ? "" : ` ${s.start ?? 1}`
      add(at, `autonumber${s.off === true ? " off" : `${from}${s.step === undefined ? "" : ` ${s.step}`}`}`)
    } else if (!isBlock(s)) {
      at.push({ k: "div", text: `${s.type}${s.label === undefined ? "" : ` ${escape(s.label)}`}` })
    } else {
      const n = (count.get(s.type) ?? 0) + 1
      count.set(s.type, n)
      if (s.id !== `${s.type}${n}`) say(`block ids are made from their kind; ${s.id} is read back as ${s.type}${n}`)
      if (s.type === "rect" && s.label !== undefined) say(`a rect has a colour and no label; ${s.id}'s is not written`)
      const label = s.type === "rect" ? s.color : s.label === undefined ? undefined : escape(s.label)
      const items: Array<Node> = []
      const kind = s.type === "par" && s.over === true ? "par_over" : s.type
      at.push({ k: "block", open: `${kind}${label === undefined ? "" : ` ${label}`}`, items })
      blocks.set(s.id, items)
    }
  }
  flushNodes(top, w)
}

const FLAGS: Readonly<Record<string, "mirror" | "numbered" | "hideUnused">> = {
  mirrorActors: "mirror",
  showSequenceNumbers: "numbered",
  hideUnusedParticipants: "hideUnused"
}

const readFront = (m: Model, path: string, value: unknown): Model | undefined => {
  const key = path === "config.wrap" ? "wrap" : path.startsWith("config.sequence.") ? path.slice(16) : ""
  const flag = FLAGS[key]
  if (typeof value === "boolean" && !value && (flag !== undefined || key === "rightAngles" || key === "wrap")) return m
  if (value === true && flag !== undefined) {
    const options: R.Mut<NonNullable<Model["options"]>> = { ...m.options }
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

const writeFront = (m: Model): Readonly<Record<string, unknown>> => {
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
    ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
    ...(sequence === undefined ? {} : { config: { sequence } }),
    ...(routes === "orthogonal" ? { layout: Object.keys(layout).length === 0 ? undefined : layout } : {})
  }
}

/** The sequence grammar. Writing reports what Mermaid cannot hold (`lossy`). */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ (() =>
  Grammar.make<Model, State>({
    keyword: "sequenceDiagram",
    init,
    ignoreCase: true,
    lines,
    header: R.header("sequenceDiagram"),
    patterns: [
      ...R.titles<State>((t) => words(t).text, entities),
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
    write: (m, w, report) => {
      const say: Say = (msg) => R.lossy({ report }, msg)
      const created = new Set(m.steps.flatMap((s) => (s.type === "message" && s.create === true ? [s.to] : [])))
      w.block("sequenceDiagram", () => {
        writeHeads(m, created, w, say)
        writeBody(m, created, w, say)
        if (m.description !== undefined && !m.description.includes("\n")) w.line(`accDescr: ${escape(m.description)}`)
      })
    }
  }))()

/** `sequenceDiagram` text in and out. */
export const mermaid = /*#__PURE__*/ Mermaid.make(Sequence, grammar)
