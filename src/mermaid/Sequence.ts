/**
 * Mermaid sequence diagram text as a `Sequence`, and a `Sequence` back as text.
 *
 * Reading takes everything Mermaid's sequence grammar takes: participants and actors, with a kind set by
 * `@{ "type": ... }`, an alias by `as` or `"alias"`, and created and destroyed ones; boxes with a colour and
 * a title; every arrow Mermaid has, with `+` and `-` for activation and `()` for a message from or to the
 * outside; activate and deactivate; notes left of, right of or over one or two participants; autonumber; loop,
 * alt and else, opt, par and and, par_over, critical and option, break, and rect; links, properties and
 * details of a participant; `title`, `accTitle` and `accDescr`; entities such as `#35;`; and the config that
 * sets wrapping, mirrored participants, right angles, message alignment, numbering and unused participants.
 * Every failure is a problem with its line and column. Where Mermaid takes a statement and says nothing with it,
 * as `details` does, it's read and left out.
 *
 * Writing keeps what Mermaid can hold of the model: all of it but a participant's properties and a box
 * that stands in two places. A created participant is written where it is created, so its column falls after
 * the ones written at the top.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/sequence/parser.ts, db.ts), Copyright (c) 2026 kepano, MIT
 * License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Data, Predicate, Result, Schema } from "effect"
import { Yaml } from "effect/encoding"
import * as Entities from "../internal/text/Entities.ts"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import type {
  Arrow,
  Box,
  BlockKind,
  Branch,
  Item,
  Kind,
  Message,
  Options,
  Participant,
  Sequence
} from "../types/Sequence.ts"
import { KINDS, type as sequence } from "../types/Sequence.ts"
import { decodeEntities, encodeEntities, guarded, shown, written } from "../internal/mermaid/Codes.ts"
import { type Edit, inputOffset } from "./Edits.ts"
import { isCssColor } from "../internal/mermaid/SequenceColors.ts"
import { T, tokenize } from "../internal/mermaid/SequenceLex.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"
import { messageOf } from "../internal/Thrown.ts"

// ---------------------------------------------------------------------------------------------- entities

const hold = (code: string): string => code.replace(/[#;]/g, (char) => (char === "#" ? "#35;" : "#59;"))

// ---------------------------------------------------------------------------------------------- arrows

const ARROW_WORDS: ReadonlyArray<readonly [text: string, token: number, arrow: Arrow]> = [
  ["->", T.SOLID_OPEN_ARROW, { head: "none" }],
  ["-->", T.DOTTED_OPEN_ARROW, { line: "dotted", head: "none" }],
  ["->>", T.SOLID_ARROW, {}],
  ["-->>", T.DOTTED_ARROW, { line: "dotted" }],
  ["<<->>", T.BIDIRECTIONAL_SOLID_ARROW, { ends: "both" }],
  ["<<-->>", T.BIDIRECTIONAL_DOTTED_ARROW, { line: "dotted", ends: "both" }],
  ["-x", T.SOLID_CROSS, { head: "cross" }],
  ["--x", T.DOTTED_CROSS, { line: "dotted", head: "cross" }],
  ["-)", T.SOLID_POINT, { head: "async" }],
  ["--)", T.DOTTED_POINT, { line: "dotted", head: "async" }],
  ["-|\\", T.SOLID_ARROW_TOP, { head: "half" }],
  ["-|/", T.SOLID_ARROW_BOTTOM, { head: "half", side: "bottom" }],
  ["-\\\\", T.STICK_ARROW_TOP, { head: "stick" }],
  ["-//", T.STICK_ARROW_BOTTOM, { head: "stick", side: "bottom" }],
  ["--|\\", T.SOLID_ARROW_TOP_DOTTED, { line: "dotted", head: "half" }],
  ["--|/", T.SOLID_ARROW_BOTTOM_DOTTED, { line: "dotted", head: "half", side: "bottom" }],
  ["--\\\\", T.STICK_ARROW_TOP_DOTTED, { line: "dotted", head: "stick" }],
  ["--//", T.STICK_ARROW_BOTTOM_DOTTED, { line: "dotted", head: "stick", side: "bottom" }],
  ["/|-", T.SOLID_ARROW_TOP_REVERSE, { head: "half", ends: "sender" }],
  ["\\|-", T.SOLID_ARROW_BOTTOM_REVERSE, { head: "half", side: "bottom", ends: "sender" }],
  ["//-", T.STICK_ARROW_TOP_REVERSE, { head: "stick", ends: "sender" }],
  ["\\\\-", T.STICK_ARROW_BOTTOM_REVERSE, { head: "stick", side: "bottom", ends: "sender" }],
  ["/|--", T.SOLID_ARROW_TOP_REVERSE_DOTTED, { line: "dotted", head: "half", ends: "sender" }],
  ["\\|--", T.SOLID_ARROW_BOTTOM_REVERSE_DOTTED, { line: "dotted", head: "half", side: "bottom", ends: "sender" }],
  ["//--", T.STICK_ARROW_TOP_REVERSE_DOTTED, { line: "dotted", head: "stick", ends: "sender" }],
  ["\\\\--", T.STICK_ARROW_BOTTOM_REVERSE_DOTTED, { line: "dotted", head: "stick", side: "bottom", ends: "sender" }]
]

const ARROW_OF_TOKEN = new Map<number, Arrow>(ARROW_WORDS.map(([, token, arrow]) => [token, arrow]))

/** The words that write an arrow: its line, head and ends. */
export const arrowText = (arrow: Arrow | undefined): string => {
  const line = arrow?.line ?? "solid"
  const head = arrow?.head ?? "arrow"
  const ends = arrow?.ends ?? "receiver"
  const side = arrow?.side ?? "top"
  const found = ARROW_WORDS.find(([, , candidate]) =>
    (candidate.line ?? "solid") === line && (candidate.head ?? "arrow") === head && (candidate.ends ?? "receiver") === ends &&
    (head === "half" || head === "stick" ? (candidate.side ?? "top") === side : true)
  )
  if (found !== undefined) return found[0]
  // An arrow Mermaid has no word for keeps its line and head and loses its ends.
  const plain = ARROW_WORDS.find(([, , candidate]) => (candidate.line ?? "solid") === line && (candidate.head ?? "arrow") === head && (candidate.ends ?? "receiver") === "receiver")
  return plain?.[0] ?? "->>"
}

// ---------------------------------------------------------------------------------------------- events

type Text = Readonly<{ text: string; wrap: boolean | undefined }>

type Menu = "links" | "link" | "properties" | "details"

/** What the text says, in order, before the diagram is built out of it. */
type Event =
  | Readonly<{
    t: "participant"
    id: string
    draw: string | undefined
    description: Text | undefined
    config: string | undefined
    mode: "add" | "create" | "destroy"
    at: number
  }>
  | Readonly<{
    t: "message"
    from: string
    to: string
    arrow: Arrow
    msg: Text
    mark: "+" | "-" | "()" | undefined
    centralFrom: boolean
    at: number
  }>
  | Readonly<{ t: "note"; placement: "left" | "right" | "over"; ids: ReadonlyArray<string>; text: Text }>
  | Readonly<{ t: "activate" | "deactivate"; id: string; at: number }>
  | Readonly<{ t: "numbering"; start: number | undefined; step: number | undefined; visible: boolean }>
  | Readonly<{ t: "open"; kind: BlockKind | "rect" | "box"; text: string; over: boolean; at: number }>
  | Readonly<{ t: "divider"; text: string }>
  | Readonly<{ t: "close" }>
  | Readonly<{ t: "menu"; kind: Menu; id: string; text: Text; at: number }>
  | Readonly<{ t: "title" | "accTitle" | "accDescription"; value: string }>

/** A failure with where it is: an offset into the text the lexer read. */
class ReadError extends Data.TaggedError("SequenceReadError")<{
  readonly code: string
  readonly what: string
  readonly offset: number
  readonly fix: string
  readonly why: string | undefined
}> {}

const readError = (code: string, what: string, offset: number, fix: string, why?: string): ReadError =>
  new ReadError({ code, what, offset, fix, why })

const RE_WRAP = /^:?wrap:/
const RE_NOWRAP = /^:?nowrap:/
const RE_WRAP_PREFIX = /^:?(?:no)?wrap:/

const extractWrap = (raw: string): Text => {
  const text = raw.trim()
  const wrap = RE_WRAP.test(text) ? true : RE_NOWRAP.test(text) ? false : undefined
  return { text: (wrap === undefined ? text : text.replace(RE_WRAP_PREFIX, "")).trim(), wrap }
}

const SENTENCE = "Write a participant, a message such as Alice->>Bob: Hello, a note, an activation, or a block that ends with end"

// ---------------------------------------------------------------------------------------------- parse

const SIGNALS = new Set(ARROW_WORDS.map(([, token]) => token))

type Frame = { kind: "top" | "box" | "loop" | "rect" | "opt" | "break" | "alt" | "par" | "critical" }

const BLOCKS = new Map<number, Frame["kind"]>([
  [T.loop, "loop"],
  [T.rect, "rect"],
  [T.opt, "opt"],
  [T.break, "break"],
  [T.alt, "alt"],
  [T.par, "par"],
  [T.par_over, "par"],
  [T.critical, "critical"],
  [T.box, "box"]
])

const DIVIDERS: Readonly<Record<number, Frame["kind"]>> = { [T.else]: "alt", [T.and]: "par", [T.option]: "critical" }

type ActorNode = { id: string; at: number }

class SeqParser {
  i = 0
  failed: ReadError | undefined = undefined
  readonly events: Array<Event> = []

  constructor(
    readonly types: ReadonlyArray<number>,
    readonly texts: ReadonlyArray<string>,
    readonly starts: ReadonlyArray<number>
  ) {}

  ty(k = this.i): number { return this.types[k] ?? T.END }
  tx(k = this.i): string { return this.texts[k] ?? "" }
  st(k = this.i): number { return this.starts[k] ?? 0 }

  found(): string {
    const t = this.ty()
    return t === T.END ? "the end of the text" : t === T.NEWLINE ? "the end of the line" : `"${this.tx().trim().slice(0, 30)}"`
  }

  fail(expected: string): void {
    if (this.failed !== undefined) return
    this.failed = this.ty() === T.ERROR
      ? readError("unreadable-text", "This text can't be read as part of a sequence diagram", this.st(), SENTENCE)
      : readError("unexpected-text", `Expected ${expected} here, found ${this.found()}`, this.st(), SENTENCE)
    this.i = this.types.length
  }

  expect(type: number, expected: string): string {
    if (this.ty() !== type) {
      this.fail(expected)
      return ""
    }
    return this.tx(this.i++)
  }

  actor(): ActorNode {
    const t = this.ty()
    if (t !== T.ACTOR && t !== T.link) {
      this.fail("a participant name")
      return { id: "", at: this.st() }
    }
    const at = this.st()
    return { id: this.tx(this.i++), at }
  }

  text2(): Text {
    return extractWrap(this.expect(T.TXT, "a colon and the text").trim().substring(1))
  }

  add(node: ActorNode): void {
    this.events.push({ t: "participant", id: node.id, draw: undefined, description: undefined, config: undefined, mode: "add", at: node.at })
  }

  participant(): Extract<Event, { t: "participant" }> {
    const t = this.ty(this.i++)
    if (t === T.destroy) {
      const node = this.actor()
      this.expect(T.NEWLINE, "the end of the line")
      return { t: "participant", id: node.id, draw: undefined, description: undefined, config: undefined, mode: "destroy", at: node.at }
    }
    const node = this.actor()
    let config: string | undefined
    if (this.ty() === T.CONFIG_START && this.ty(this.i - 1) === T.ACTOR) {
      this.i++
      const content = this.expect(T.CONFIG_CONTENT, "the participant's settings")
      this.expect(T.CONFIG_END, "a closing }")
      config = content.trim()
    }
    const draw = t === T.participant ? "participant" : "actor"
    let description: Text | undefined
    if (this.ty() === T.AS) {
      this.i++
      const alias = this.expect(T.restOfLine, "the participant's label")
      this.expect(T.NEWLINE, "the end of the line")
      description = extractWrap(alias)
    } else if (this.ty() === T.NEWLINE) this.i++
    else this.fail("as, or the end of the line")
    return { t: "participant", id: node.id, draw, description, config, mode: "add", at: node.at }
  }

  signal(from: ActorNode): void {
    let centralFrom = false
    if (this.ty() === T.CENTRAL) {
      centralFrom = true
      this.i++
    }
    const arrow = ARROW_OF_TOKEN.get(this.ty())
    if (arrow === undefined || !SIGNALS.has(this.ty())) {
      this.fail("an arrow such as ->> or -->>")
      return
    }
    const at = this.st()
    this.i++
    const mark = this.ty()
    if (mark === T.CENTRAL || (!centralFrom && (mark === T.PLUS || mark === T.MINUS))) this.i++
    const to = this.actor()
    const msg = this.text2()
    this.add(from)
    this.add(to)
    this.events.push({
      t: "message",
      from: from.id,
      to: to.id,
      arrow,
      msg,
      mark: mark === T.CENTRAL ? "()" : !centralFrom && mark === T.PLUS ? "+" : !centralFrom && mark === T.MINUS ? "-" : undefined,
      centralFrom,
      at
    })
  }

  menu(kind: Menu): void {
    this.i++
    const who = this.actor()
    this.add(who)
    this.events.push({ t: "menu", kind, id: who.id, text: this.text2(), at: who.at })
  }

  note(): void {
    this.i++
    const t = this.ty()
    if (t === T.over) {
      this.i++
      const first = this.actor()
      this.add(first)
      const ids = [first.id]
      if (this.ty() === T.COMMA) {
        this.i++
        const second = this.actor()
        this.add(second)
        ids.push(second.id)
      }
      this.events.push({ t: "note", placement: "over", ids, text: this.text2() })
      return
    }
    if (t !== T.left_of && t !== T.right_of) {
      this.fail("over, left of or right of")
      return
    }
    this.i++
    const who = this.actor()
    this.add(who)
    this.events.push({ t: "note", placement: t === T.left_of ? "left" : "right", ids: [who.id], text: this.text2() })
  }

  autonumber(): void {
    this.i++
    let start: number | undefined
    let step: number | undefined
    let visible = true
    if (this.ty() === T.NUM) {
      start = Number(this.tx(this.i++))
      step = this.ty() === T.NUM ? Number(this.tx(this.i++)) : 1
    } else if (this.ty() === T.off) {
      this.i++
      visible = false
    }
    if (this.ty() !== T.NEWLINE) {
      this.fail("the end of the line, a number, or off")
      return
    }
    this.i++
    this.events.push({ t: "numbering", start, step, visible })
  }
}

const parse = (src: string): Result.Result<ReadonlyArray<Event>, ReadError> => {
  const { types, texts, starts } = tokenize(src)
  const p = new SeqParser(types, texts, starts)
  while (p.ty() === T.NEWLINE) p.i++
  p.expect(T.SD, "sequenceDiagram")
  if (p.failed !== undefined) return Result.fail(p.failed)

  const stack: Array<Frame> = []
  let frame: Frame = { kind: "top" }

  while (true) {
    if (p.failed !== undefined) return Result.fail(p.failed)
    const t = p.ty()
    if (frame.kind === "box") {
      if (t === T.participant || t === T.participant_actor || t === T.destroy) p.events.push(p.participant())
      else if (t === T.NEWLINE) p.i++
      else if (t === T.end) {
        p.i++
        p.events.push({ t: "close" })
        frame = stack.pop() ?? { kind: "top" }
      } else p.fail("end, a new line, or a participant")
      continue
    }
    switch (t) {
      case T.NEWLINE:
      case T.INVALID:
        p.i++
        break
      case T.participant:
      case T.participant_actor:
      case T.destroy:
        p.events.push(p.participant())
        break
      case T.create: {
        p.i++
        const next = p.ty()
        if (next !== T.participant && next !== T.participant_actor && next !== T.destroy) {
          p.fail("participant, actor or destroy")
          break
        }
        p.events.push({ ...p.participant(), mode: "create" })
        break
      }
      case T.ACTOR:
        p.signal(p.actor())
        p.expect(T.NEWLINE, "the end of the line")
        break
      case T.link: {
        const next = p.ty(p.i + 1)
        if (next === T.ACTOR || next === T.link) p.menu("link")
        else p.signal(p.actor())
        p.expect(T.NEWLINE, "the end of the line")
        break
      }
      case T.links:
        p.menu("links")
        p.expect(T.NEWLINE, "the end of the line")
        break
      case T.properties:
        p.menu("properties")
        p.expect(T.NEWLINE, "the end of the line")
        break
      case T.details:
        p.menu("details")
        p.expect(T.NEWLINE, "the end of the line")
        break
      case T.note:
        p.note()
        p.expect(T.NEWLINE, "the end of the line")
        break
      case T.autonumber:
        p.autonumber()
        break
      case T.activate:
      case T.deactivate: {
        p.i++
        const who = p.actor()
        p.expect(T.NEWLINE, "the end of the line")
        p.events.push({ t: t === T.activate ? "activate" : "deactivate", id: who.id, at: who.at })
        break
      }
      case T.title:
      case T.legacy_title:
        p.events.push({ t: "title", value: p.tx(p.i++).substring(t === T.title ? 6 : 7) })
        break
      case T.acc_title:
        p.i++
        p.events.push({ t: "accTitle", value: p.expect(T.acc_title_value, "the title").trim() })
        break
      case T.acc_descr:
        p.i++
        p.events.push({ t: "accDescription", value: p.expect(T.acc_descr_value, "the description").trim() })
        break
      case T.acc_descr_multiline_value:
        p.events.push({ t: "accDescription", value: p.tx(p.i++).trim() })
        break
      case T.loop:
      case T.rect:
      case T.opt:
      case T.break:
      case T.alt:
      case T.par:
      case T.par_over:
      case T.critical:
      case T.box: {
        const at = p.st()
        p.i++
        const text = p.expect(T.restOfLine, "the block's label")
        stack.push(frame)
        frame = { kind: BLOCKS.get(t) ?? "loop" }
        p.events.push({ t: "open", kind: frame.kind === "top" ? "loop" : frame.kind, text, over: t === T.par_over, at })
        break
      }
      case T.else:
      case T.and:
      case T.option: {
        if (frame.kind !== DIVIDERS[t]) {
          p.fail("end")
          break
        }
        p.i++
        p.events.push({ t: "divider", text: p.expect(T.restOfLine, "the label") })
        break
      }
      case T.end:
        if (frame.kind === "top") {
          p.fail("the end of the line, or the end of the text")
          break
        }
        p.i++
        p.events.push({ t: "close" })
        frame = stack.pop() ?? { kind: "top" }
        break
      case T.END:
        if (frame.kind !== "top") {
          p.fail("end")
          break
        }
        return Result.succeed(p.events)
      default:
        p.fail("a participant, a note, a block, or end")
    }
  }
}

// ---------------------------------------------------------------------------------------------- build

const RE_BOX_FUNCTION = /^(?:rgba?|hsla?)\s*\(/
const RE_LINE_TERMINATOR = /[\r\u2028\u2029]/
const RE_WORD = /^\w*/

/** A box line as a colour and the rest, as Mermaid's `^((?:rgba?|hsla?)\s*\(.*\)|\w*)(.*)$` splits it. */
const splitBox = (str: string): readonly [string, string] | undefined => {
  const fn = RE_BOX_FUNCTION.exec(str)
  if (fn !== null) {
    const close = str.lastIndexOf(")")
    if (close >= fn[0].length) {
      if (RE_LINE_TERMINATOR.test(str.slice(fn[0].length))) return undefined
      return [str.slice(0, close + 1), str.slice(close + 1)]
    }
  }
  if (RE_LINE_TERMINATOR.test(str)) return undefined
  const word = RE_WORD.exec(str)?.[0] ?? ""
  return [word, str.slice(word.length)]
}

const boxData = (str: string): Readonly<{ text: string | undefined; color: string; wrap: boolean | undefined }> => {
  const match = splitBox(str)
  let color = match !== undefined && match[0] !== "" ? match[0].trim() : "transparent"
  let title = match !== undefined && match[1] !== "" ? match[1].trim() : undefined
  if (!isCssColor(color)) {
    color = "transparent"
    title = str.trim()
  }
  if (title === undefined) return { text: undefined, color, wrap: undefined }
  const { text, wrap } = extractWrap(title)
  return { text: text === "" ? undefined : text, color, wrap }
}

const entries = (value: unknown): ReadonlyArray<readonly [string, unknown]> => {
  if (typeof value === "string") return [...value].map((ch, index) => [String(index), ch] as const)
  return Predicate.isObjectOrArray(value) ? Object.entries(value) : []
}

const asText = (value: unknown): string => (typeof value === "string" ? value : Predicate.isObjectOrArray(value) ? JSON.stringify(value) : String(value))

type Actor = {
  id: string
  description: string
  wrap: boolean
  box: number | undefined
  type: string
  links: Map<string, string>
  properties: Map<string, string>
}

type Part = { label: string | undefined; items: Array<Item> }

type Open = {
  kind: BlockKind | "rect" | "box"
  over: boolean
  color: string | undefined
  parts: Array<Part>
}


type BoxDraft = Readonly<{ name: string | undefined; wrap: boolean; fill: string }>

const addActorTo = (
  actors: Map<string, Actor>,
  currentBox: number | undefined,
  wrapAll: boolean,
  id: string,
  description: Text | undefined,
  drawn: string | undefined,
  metadata: string | undefined,
  at: number
): ReadError | undefined => {
  let kind = drawn
  let described = description
  let assignedBox = currentBox
  let doc: Record<string, unknown> | undefined
  if (metadata !== undefined) {
    const parsed = Result.try((): unknown => Yaml.parse(metadata.includes("\n") ? `${metadata}\n` : `{\n${metadata}\n}`))
    if (Result.isFailure(parsed)) {
      return readError("bad-participant-settings", `The settings of participant "${shown(id)}" are not valid`, at, 'Write them as JSON or YAML, such as @{ "type": "database" }', messageOf(parsed.failure))
    }
    if (Predicate.isObject(parsed.success)) doc = parsed.success
  }
  const docType = doc !== undefined && Object.prototype.hasOwnProperty.call(doc, "type") ? doc["type"] : undefined
  const docAlias = doc !== undefined && Object.prototype.hasOwnProperty.call(doc, "alias") ? doc["alias"] : undefined
  if (docType !== undefined && docType !== null) kind = String(docType)
  if (Boolean(docAlias) && (described === undefined || described.text === id)) described = { text: String(docAlias), wrap: described?.wrap }
  const old = actors.get(id)
  if (old !== undefined) {
    if (currentBox !== undefined && old.box !== undefined && currentBox !== old.box) {
      return readError(
        "participant-in-two-boxes",
        `"${shown(id)}" is in a box already and can't be in another`,
        at,
        "Declare each participant inside one box only",
        "A column stands in one place, so it can be inside one box only"
      )
    }
    assignedBox = old.box !== undefined ? old.box : currentBox
    old.box = assignedBox
    if (described === undefined) return undefined
  }
  // A participant that is only mentioned in a message has no kind and takes its name as its label.
  let label = described
  if (label === undefined || kind === undefined) label = { text: id, wrap: undefined }
  actors.set(id, {
    id,
    description: label.text,
    wrap: label.wrap ?? wrapAll,
    box: assignedBox,
    type: kind ?? "participant",
    links: old?.links ?? new Map(),
    properties: old?.properties ?? new Map()
  })
  return undefined
}

const finalizeSequence = (
  actors: Map<string, Actor>,
  boxes: ReadonlyArray<BoxDraft>,
  top: Open,
  title: string | undefined,
  accTitle: string | undefined,
  accDescription: string | undefined
): Sequence => {
  const known = new Set<string>()
  for (const id of actors.keys()) known.add(shown(id))
  // An activate or deactivate of a participant that never appears says nothing a column can show.
  const prune = (items: ReadonlyArray<Item>): ReadonlyArray<Item> =>
    items.flatMap((item): ReadonlyArray<Item> => {
      if ((item.type === "activate" || item.type === "deactivate") && !known.has(item.participant)) return []
      if (item.type === "highlight") return [{ ...item, items: prune(item.items) }]
      if (item.type === "block") {
        return [{ ...item, items: prune(item.items), ...(item.branches === undefined ? {} : { branches: item.branches.map((branch) => ({ ...branch, items: prune(branch.items) })) }) }]
      }
      return [item]
    })

  const participants: Array<Participant> = [...actors.values()].map((actor) => {
    const id = shown(actor.id)
    const label = shown(actor.description)
    const kind: Kind = KINDS.find((candidate) => candidate === actor.type) ?? "participant"
    return {
      id,
      ...(label === id ? {} : { label }),
      ...(kind === "participant" ? {} : { kind }),
      ...(actor.wrap ? { wrap: true } : {}),
      ...(actor.links.size === 0 ? {} : { links: Object.fromEntries(actor.links) }),
      ...(actor.properties.size === 0 ? {} : { properties: Object.fromEntries(actor.properties) })
    }
  })
  const sets: Array<Box> = boxes.map((box, index) => ({
    ...(box.name === undefined ? {} : { label: shown(box.name) }),
    ...(box.fill === "transparent" ? {} : { color: box.fill }),
    ...(box.wrap ? { wrap: true } : {}),
    members: [...actors.values()].filter((actor) => actor.box === index).map((actor) => shown(actor.id))
  }))
  return {
    ...(title === undefined ? {} : { title }),
    ...(accTitle === undefined ? {} : { accTitle }),
    ...(accDescription === undefined ? {} : { accDescription }),
    participants,
    ...(sets.length === 0 ? {} : { boxes: sets }),
    items: prune(top.parts[0]?.items ?? [])
  }
}

const applyMenuEvent = (actors: Map<string, Actor>, event: Extract<Event, { t: "menu" }>): void => {
  const target = actors.get(event.id)
  if (target === undefined) return
  if (event.kind === "link") {
    const sep = event.text.text.indexOf("@")
    target.links.set(decodeEntities(event.text.text.slice(0, sep - 1).trim()), decodeEntities(event.text.text.slice(sep + 1).trim()))
  } else if (event.kind === "links" || event.kind === "properties") {
    let parsed: unknown
    try {
      parsed = JSON.parse(event.text.text)
    } catch {
      return
    }
    const into = event.kind === "links" ? target.links : target.properties
    for (const [key, value] of entries(parsed)) into.set(decodeEntities(key), decodeEntities(asText(value)))
  }
}

const closeOpenBlock = (open: Open, target: Array<Item>): void => {
  const first = open.parts[0] ?? { label: undefined, items: [] }
  const label = (part: Part): { label?: string } => (part.label === undefined || part.label === "" ? {} : { label: part.label })
  const branches: Array<Branch> = open.parts.slice(1).map((part) => ({ ...label(part), items: part.items }))
  if (open.kind === "rect") target.push({ type: "highlight", color: open.color ?? "", items: first.items })
  else if (open.kind !== "box") {
    target.push({
      type: "block",
      kind: open.kind,
      ...label(first),
      ...(open.over ? { over: true } : {}),
      items: first.items,
      ...(branches.length > 0 ? { branches } : {})
    })
  }
}

const build = (events: ReadonlyArray<Event>, wrapAll: boolean, sourceTitle: string | undefined): Result.Result<Sequence, ReadError> => {
  const actors = new Map<string, Actor>()
  const boxes: Array<BoxDraft> = []
  let currentBox: number | undefined
  // Front matter hides no code. Its title is read here as a statement's is, since it is written back as one.
  let title = sourceTitle === undefined ? undefined : Entities.fit(sourceTitle, "")
  let accTitle: string | undefined
  let accDescription: string | undefined
  const active = new Map<string, number>()
  let lastCreated: string | undefined
  let lastDestroyed: string | undefined
  // The ids made or ended since the last message, which the next message takes.
  let creating = new Set<string>()
  let destroying = new Set<string>()
  const top: Open = { kind: "loop", over: false, color: undefined, parts: [{ label: undefined, items: [] }] }
  const stack: Array<Open> = [top]
  const here = (): Array<Item> => {
    const open = stack[stack.length - 1] ?? top
    return (open.parts[open.parts.length - 1] ?? { items: [] }).items
  }
  const text = (raw: string): string => shown(raw)

  for (const event of events) {
    switch (event.t) {
      case "participant": {
        if (event.mode === "destroy") {
          lastDestroyed = event.id
          destroying.add(event.id)
          break
        }
        if (event.mode === "create") {
          if (actors.has(event.id)) {
            return Result.fail(readError(
              "created-twice",
              `"${text(event.id)}" can't be created here, since it is already a participant`,
              event.at,
              "Leave out create, or give the new participant an id of its own and a label with as",
              "A participant that is created has no column before the message that creates it, and ids stay taken even after a participant is destroyed"
            ))
          }
          lastCreated = event.id
          creating.add(event.id)
        }
        const err = addActorTo(actors, currentBox, wrapAll, event.id, event.description, event.draw, event.config, event.at)
        if (err !== undefined) return Result.fail(err)
        break
      }
      case "message": {
        if (lastCreated !== undefined) {
          if (event.to !== lastCreated) {
            return Result.fail(readError(
              "create-without-message",
              `"${text(lastCreated)}" is created, but the next message goes to "${text(event.to)}"`,
              event.at,
              `Send the next message to "${text(lastCreated)}"`,
              "A created participant's column starts at the message that creates it"
            ))
          }
        } else if (lastDestroyed !== undefined) {
          if (event.to !== lastDestroyed && event.from !== lastDestroyed) {
            return Result.fail(readError(
              "destroy-without-message",
              `"${text(lastDestroyed)}" is destroyed, but the next message is between "${text(event.from)}" and "${text(event.to)}"`,
              event.at,
              `Make the next message one that "${text(lastDestroyed)}" sends or receives`,
              "A destroyed participant's column ends at a message that names it"
            ))
          }
        }
        const creates = creating.has(event.to)
        const destroys: Message["destroys"] =
          destroying.has(event.from) && destroying.has(event.to) && event.from !== event.to ? "both" : destroying.has(event.to) ? "receiver" : destroying.has(event.from) ? "sender" : undefined
        creating = new Set()
        destroying = new Set()
        if (lastCreated !== undefined) lastCreated = undefined
        else lastDestroyed = undefined
        const wrap = event.msg.wrap ?? wrapAll
        const arrow = normalArrow(event.arrow)
        const connect: Message["connect"] = event.centralFrom ? (event.mark === "()" ? "both" : "sender") : event.mark === "()" ? "receiver" : undefined
        const item: Message = {
          type: "message",
          from: text(event.from),
          to: text(event.to),
          ...(event.msg.text === "" ? {} : { text: text(event.msg.text) }),
          ...(wrap ? { wrap: true } : {}),
          ...(arrow === undefined ? {} : { arrow }),
          ...(event.mark === "+" ? { activates: true } : {}),
          ...(event.mark === "-" ? { deactivates: true } : {}),
          ...(connect === undefined ? {} : { connect }),
          ...(creates ? { creates: true } : {}),
          ...(destroys === undefined ? {} : { destroys })
        }
        here().push(item)
        if (event.mark === "+") active.set(event.to, (active.get(event.to) ?? 0) + 1)
        if (event.mark === "-") {
          const count = active.get(event.from) ?? 0
          if (count < 1) {
            return Result.fail(readError("inactive-participant", `"${text(event.from)}" ends an activation, and has none`, event.at, "Start one first, with + on an earlier message to it, or with activate", "There is no bar to end"))
          }
          active.set(event.from, count - 1)
        }
        break
      }
      case "note": {
        const wrap = event.text.wrap ?? wrapAll
        here().push({
          type: "note",
          side: event.placement,
          at: event.ids.map(text),
          text: text(event.text.text),
          ...(wrap ? { wrap: true } : {})
        })
        break
      }
      case "activate":
        here().push({ type: "activate", participant: text(event.id) })
        active.set(event.id, (active.get(event.id) ?? 0) + 1)
        break
      case "deactivate": {
        const count = active.get(event.id) ?? 0
        if (count < 1) {
          return Result.fail(readError("inactive-participant", `"${text(event.id)}" is deactivated, and has no activation to end`, event.at, "Activate it first, with activate or with + on a message to it", "There is no bar to end"))
        }
        active.set(event.id, count - 1)
        here().push({ type: "deactivate", participant: text(event.id) })
        break
      }
      case "numbering":
        here().push({
          type: "numbering",
          ...(event.start === undefined ? {} : { start: event.start }),
          ...(event.step === undefined ? {} : { step: event.step }),
          ...(event.visible ? {} : { off: true })
        })
        break
      case "open": {
        if (event.kind === "box") {
          const data = boxData(event.text)
          boxes.push({ name: data.text, wrap: data.wrap ?? wrapAll, fill: data.color })
          currentBox = boxes.length - 1
          stack.push({ kind: "box", over: false, color: undefined, parts: [{ label: undefined, items: [] }] })
        } else {
          const label = extractWrap(event.text).text
          stack.push({
            kind: event.kind,
            over: event.over,
            color: event.kind === "rect" ? label : undefined,
            parts: [{ label: event.kind === "rect" ? undefined : text(label), items: [] }]
          })
        }
        break
      }
      case "divider": {
        const open = stack[stack.length - 1]
        open?.parts.push({ label: text(extractWrap(event.text).text), items: [] })
        break
      }
      case "close": {
        const open = stack.pop()
        if (open === undefined) break
        if (open.kind === "box") currentBox = undefined
        else closeOpenBlock(open, here())
        break
      }
      case "menu":
        applyMenuEvent(actors, event)
        break
      case "title":
        title = text(event.value)
        break
      case "accTitle":
        accTitle = text(event.value.replace(/^\s+/g, ""))
        break
      case "accDescription":
        accDescription = text(event.value.replace(/\n\s+/g, "\n"))
        break
    }
  }
  return Result.succeed(finalizeSequence(actors, boxes, top, title, accTitle, accDescription))
}

/** An arrow with only what differs from a solid line with an arrow head. */
const normalArrow = (arrow: Arrow): Arrow | undefined => {
  const out: { line?: "dotted"; head?: Arrow["head"]; side?: "bottom"; ends?: Arrow["ends"] } = {}
  if (arrow.line === "dotted") out.line = "dotted"
  if (arrow.head !== undefined && arrow.head !== "arrow") out.head = arrow.head
  if (arrow.side === "bottom") out.side = "bottom"
  if (arrow.ends !== undefined && arrow.ends !== "receiver") out.ends = arrow.ends
  return Object.keys(out).length === 0 ? undefined : out
}

// ---------------------------------------------------------------------------------------------- decode

/** The diagram's section of the config. */
const SEQUENCE = /* @__PURE__ */ ConfigSection.make("sequence", {
  mirrorActors: Schema.Boolean,
  rightAngles: Schema.Boolean,
  messageAlign: Schema.Literals(["left", "right"]),
  showSequenceNumbers: Schema.Boolean,
  hideUnusedParticipants: Schema.Boolean,
  wrap: Schema.Boolean
})

/** The config's top level, whose `wrap`, which `%%{wrap}%%` gives, is over the diagram's own. */
const TOP = /* @__PURE__ */ ConfigSection.make("", { wrap: Schema.Boolean })

const optionsOf = (section: ReturnType<typeof SEQUENCE>): Options | undefined => {
  const out: { mirror?: boolean; rightAngles?: boolean; align?: "left" | "right"; numbered?: boolean; hideUnused?: boolean } = {}
  if (section.mirrorActors === false) out.mirror = false
  if (section.rightAngles === true) out.rightAngles = true
  if (section.messageAlign !== undefined) out.align = section.messageAlign
  if (section.showSequenceNumbers === true) out.numbered = true
  if (section.hideUnusedParticipants === true) out.hideUnused = true
  return Object.keys(out).length === 0 ? undefined : out
}

const problemOf = (error: ReadError, source: Source.Source): Problem.Problem =>
  Problem.make({
    code: error.code,
    what: error.what,
    why: error.why ?? Reader.UNREAD,
    fix: error.fix,
    at: Problem.atOffset(source.original, error.offset)
  })

/** The text of a sequence diagram as a model, or the problem with the line it's on. */
export const decode = (text: string): Result.Result<Sequence, Problem.InvalidDiagram> => {
  const source = Source.read(text)
  const passes: Array<Array<Edit>> = []
  const hidden = encodeEntities(`${source.text}\n`, passes)
  const section = SEQUENCE(source.config)
  const wrapAll = TOP(source.config).wrap ?? (section.wrap === true)
  const options = optionsOf(section)
  return Result.match(
    Result.flatMap(parse(hidden), (events) => build(events, wrapAll, source.title)),
    {
      onSuccess: (model) => Result.succeed(written({ ...model, ...(options === undefined ? {} : { options }) })),
      onFailure: (error) => Reader.fail(problemOf(readError(error.code, error.what, inputOffset(passes, error.offset), error.fix, error.why), source))
    }
  )
}

// ---------------------------------------------------------------------------------------------- encode

const line = (text: string | undefined): string => hold(Entities.decode(text ?? "").replace(/\r?\n/g, "<br/>"))

/**
 * An id as every place for a name reads it. A `participant` line ends a name at each of `<>:,;@` and at a line's
 * end, and a message ends one at `+` too. `#` starts a comment or a code. So each is written as its code.
 */
const name = (id: string | undefined): string => Entities.fit(id ?? "", "#;:<>,@+\n")

const wrapped = (wrap: boolean | undefined, text: string): string => (wrap === true ? `wrap:${text}` : text)

/** The model as Mermaid text. */
export const encode = (model: Sequence): string => {
  const title = Source.titled(model.title, /^\s+$/)
  const out: Array<string> = [...title.front]
  const config: Record<string, unknown> = {}
  const o = model.options
  if (o?.mirror === false) config["mirrorActors"] = false
  if (o?.rightAngles === true) config["rightAngles"] = true
  if (o?.align === "left" || o?.align === "right") config["messageAlign"] = o.align
  if (o?.numbered === true) config["showSequenceNumbers"] = true
  if (o?.hideUnused === true) config["hideUnusedParticipants"] = true
  if (Object.keys(config).length > 0) out.push(`%%{init: ${JSON.stringify({ sequence: config })}}%%`)
  out.push("sequenceDiagram")
  if (title.line !== undefined) out.push(`  title ${line(title.line)}`)
  if (model.accTitle !== undefined) out.push(`  accTitle: ${line(model.accTitle)}`)
  if (model.accDescription !== undefined) out.push(`  accDescr: ${line(model.accDescription)}`)
  const byId = new Map(model.participants.map((participant) => [participant.id, participant]))
  const created = new Set<string>()
  const creating = (items: ReadonlyArray<Item>): void => {
    for (const item of items) {
      if (item.type === "message" && item.creates === true) created.add(item.to)
      if (item.type === "block") {
        creating(item.items)
        item.branches?.forEach((branch) => creating(branch.items))
      }
      if (item.type === "highlight") creating(item.items)
    }
  }
  creating(model.items)
  const boxOf = new Map<string, number>()
  model.boxes?.forEach((box, index) => box.members.forEach((member) => boxOf.set(member, index)))

  const declare = (participant: Participant, prefix: string): string => {
    const kind = participant.kind ?? "participant"
    const word = kind === "actor" ? "actor" : "participant"
    const settings = kind === "participant" || kind === "actor" ? "" : `@{ "type": "${kind}" }`
    const label = participant.label === undefined || participant.label === participant.id ? "" : ` as ${wrapped(participant.wrap, line(participant.label))}`
    return `${prefix}${word} ${name(participant.id)}${settings}${label}`
  }

  const extras = (participant: Participant, indent: string): void => {
    if (participant.links !== undefined) out.push(`${indent}links ${name(participant.id)}: ${hold(JSON.stringify(participant.links))}`)
    if (participant.properties !== undefined) out.push(`${indent}properties ${name(participant.id)}: ${hold(JSON.stringify(participant.properties))}`)
  }

  let next = 0
  const declared = new Set<string>()
  const flush = (indent: string): void => {
    let openBox: number | undefined
    // A box holds participants and nothing else, so what else they say follows its end.
    const boxed: Array<Participant> = []
    const closeBox = (): void => {
      if (openBox !== undefined) out.push(`${indent}end`)
      openBox = undefined
      for (const participant of boxed.splice(0)) extras(participant, indent)
    }
    while (next < model.participants.length) {
      const participant = model.participants[next]
      if (participant === undefined || created.has(participant.id)) break
      next++
      if (declared.has(participant.id)) continue
      declared.add(participant.id)
      const box = boxOf.get(participant.id)
      if (box !== openBox) {
        closeBox()
        if (box !== undefined) {
          const source = model.boxes?.[box]
          out.push(`${indent}box ${[source?.color, source?.label === undefined ? undefined : wrapped(source.wrap, line(source.label))].filter((part) => part !== undefined && part !== "").join(" ")}`.trimEnd())
          openBox = box
        }
      }
      out.push(declare(participant, openBox === undefined ? indent : `${indent}  `))
      if (openBox === undefined) extras(participant, indent)
      else boxed.push(participant)
    }
    closeBox()
  }
  flush("  ")

  const message = (item: Message, indent: string): void => {
    const to = byId.get(item.to)
    if (item.creates === true && to !== undefined && !declared.has(to.id)) {
      declared.add(to.id)
      const at = model.participants.indexOf(to)
      if (at >= next) next = at + 1
      out.push(declare(to, `${indent}create `))
      extras(to, indent)
    }
    if (item.destroys === "sender" || item.destroys === "both") out.push(`${indent}destroy ${name(item.from)}`)
    if (item.destroys === "receiver" || item.destroys === "both") out.push(`${indent}destroy ${name(item.to)}`)
    const connect = item.connect
    const central = connect === "sender" || connect === "both" ? "()" : ""
    // + and - can't be written beside (), nor both on one message, so what is left is written as statements.
    const sugar = connect !== undefined ? "" : item.activates === true ? "+" : item.deactivates === true ? "-" : ""
    const mark = connect === "receiver" || connect === "both" ? "()" : sugar
    const text = item.text === undefined ? "" : ` ${wrapped(item.wrap, line(item.text))}`
    out.push(`${indent}${name(item.from)}${central}${arrowText(item.arrow)}${mark}${name(item.to)}:${text}`)
    if (item.activates === true && sugar !== "+") out.push(`${indent}activate ${name(item.to)}`)
    if (item.deactivates === true && sugar !== "-") out.push(`${indent}deactivate ${name(item.from)}`)
  }

  const items = (list: ReadonlyArray<Item>, indent: string): void => {
    for (const item of list) {
      switch (item.type) {
        case "message":
          message(item, indent)
          flush(indent)
          break
        case "note": {
          const where = item.side === "over" ? `over ${item.at.map(name).join(",")}` : `${item.side} of ${name(item.at[0])}`
          out.push(`${indent}Note ${where}: ${wrapped(item.wrap, line(item.text))}`)
          break
        }
        case "activate":
          out.push(`${indent}activate ${name(item.participant)}`)
          break
        case "deactivate":
          out.push(`${indent}deactivate ${name(item.participant)}`)
          break
        case "numbering":
          out.push(`${indent}autonumber${item.off === true ? " off" : item.start === undefined ? "" : ` ${item.start}${item.step === undefined ? "" : ` ${item.step}`}`}`)
          break
        case "highlight":
          // A colour is kept as its author wrote it, so a code in it stays, and only a `#` or `;` outside a code is written as one.
          out.push(`${indent}rect ${item.color.replace(/(#\w+;)|[#;]/g, (part, code?: string) => code ?? hold(part))}`)
          items(item.items, `${indent}  `)
          out.push(`${indent}end`)
          break
        case "block": {
          const word = item.kind === "par" && item.over === true ? "par_over" : item.kind
          out.push(`${indent}${word}${item.label === undefined || item.label === "" ? "" : ` ${line(item.label)}`}`)
          items(item.items, `${indent}  `)
          const divider = item.kind === "alt" ? "else" : item.kind === "par" ? "and" : item.kind === "critical" ? "option" : undefined
          for (const branch of item.branches ?? []) {
            out.push(`${indent}${divider ?? "else"}${branch.label === undefined || branch.label === "" ? "" : ` ${line(branch.label)}`}`)
            items(branch.items, `${indent}  `)
          }
          out.push(`${indent}end`)
          break
        }
      }
    }
  }
  items(model.items, "  ")
  // Participants that the items never reached, such as created ones nothing creates.
  while (next < model.participants.length) {
    const participant = model.participants[next++]
    if (participant !== undefined && !declared.has(participant.id)) {
      declared.add(participant.id)
      out.push(declare(participant, "  "))
      extras(participant, "  ")
    }
  }
  // The front matter is read apart, and hides no code.
  return `${out.map((each, at) => (at < title.front.length ? each : guarded(each))).join("\n")}\n`
}

/**
 * Mermaid's `sequenceDiagram`, read into the sequence diagram's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Sequence> = Grammar.make({ type: sequence, keywords: [["sequence", /^\s*sequenceDiagram/]], decode, encode: Reader.always(encode) })
