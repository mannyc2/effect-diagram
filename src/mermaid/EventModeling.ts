/**
 * Mermaid's `eventmodeling` text as an event model, and a model back as Mermaid. Reading takes `eventmodeling`,
 * frames as `tf 01 cmd AddItem` (or `timeframe`, `rf` or `resetframe`) with `->> 02` sources, a `[[block]]`
 * reference and one-line data, `data name { ... }` blocks, `note 01 { ... }`, `gwt 01 given ... when ... then ...`,
 * `entity` names and a `title` line. A frame number used twice is refused at its line, as Mermaid refuses it.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/eventmodeling/parser.ts, model.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Option, Result } from "effect"
import * as Problem from "../model/Problem.ts"
import * as Reader from "../internal/model/Reader.ts"
import { type Data, type Frame, type Kind, type Model, type Note, type Specification, type Statement, resolve, type as eventmodeling } from "../types/EventModeling.ts"
import * as T from "../internal/mermaid/Tokenizer.ts"
import { detect, frontMatter, read as readSource } from "./Source.ts"
import * as Grammar from "./Grammar.ts"

const EM_ID: T.TokenType = { name: "EM_ID", pattern: /[_a-zA-Z][\w_]*/y }
const word = (text: string): T.TokenType => ({ name: text, pattern: text, longer: [EM_ID] })
const sign = (text: string): T.TokenType => ({ name: text, pattern: text })

const WORDS = ["resetframe", "readmodel", "processor", "timeframe", "command", "entity", "event", "jsobj", "figma", "given", "json", "salt", "html", "text", "data", "note", "when", "then", "rmo", "cmd", "evt", "pcr", "uri"]

const TOKENS: ReadonlyArray<T.TokenType> = [
  { ...T.keyword("eventmodeling"), longer: [EM_ID] },
  ...WORDS.map(word),
  sign("->>"),
  word("gwt"),
  word("ui"),
  word("md"),
  word("tf"),
  sign("[["),
  sign("]]"),
  word("rf"),
  sign("`"),
  sign("."),
  EM_ID,
  { name: "EM_FID", pattern: /\d{1,3}/y },
  { name: "EM_DATA_INLINE", pattern: /\{(.*)\}|"(.*)"|'(.*)'/y },
  { name: "EM_DATA_BLOCK", pattern: /\{[\t ]*\r?\n(?:[\S\s]*?\r?\n)?\}(?:\r?\n|(?!\S))/y },
  T.accDescr("EM_ACC_DESCR"),
  { ...T.ACC_TITLE, name: "EM_ACC_TITLE" },
  { ...T.titleBefore(String.raw`\w`), name: "EM_TITLE" },
  { name: "EM_WS", pattern: /\s+/y, hidden: true },
  { ...T.YAML, name: "EM_YAML" },
  { ...T.DIRECTIVE, name: "EM_DIRECTIVE" },
  { ...T.SINGLE_LINE_COMMENT, name: "EM_SINGLE_LINE_COMMENT" },
  { name: "EM_ML_COMMENT", pattern: /\/\*[\s\S]*?\*\//y, hidden: true },
  { name: "EM_SL_COMMENT", pattern: /\/\/[^\n\r]*/y, hidden: true }
]

const index = (name: string): number => TOKENS.findIndex((token) => token.name === name)
const kinds = (names: ReadonlyArray<string>): ReadonlySet<number> => new Set(names.map(index))

const K = {
  keyword: 0,
  arrow: index("->>"),
  open: index("[["),
  close: index("]]"),
  tick: index("`"),
  dot: index("."),
  id: index("EM_ID"),
  frameId: index("EM_FID"),
  inline: index("EM_DATA_INLINE"),
  block: index("EM_DATA_BLOCK"),
  accDescr: index("EM_ACC_DESCR"),
  accTitle: index("EM_ACC_TITLE"),
  title: index("EM_TITLE"),
  entity: index("entity"),
  data: index("data"),
  note: index("note"),
  gwt: index("gwt"),
  given: index("given"),
  when: index("when"),
  then: index("then")
}
const TIME_FRAME = kinds(["tf", "timeframe"])
const RESET_FRAME = kinds(["rf", "resetframe"])
const ENTITY_TYPE = kinds(["rmo", "readmodel", "ui", "cmd", "command", "evt", "event", "pcr", "processor"])
const DATA_TYPE = kinds(["json", "jsobj", "figma", "salt", "uri", "md", "html", "text"])

const KIND: Record<string, Kind> = { ui: "ui", pcr: "processor", processor: "processor", rmo: "readmodel", readmodel: "readmodel", cmd: "command", command: "command", evt: "event", event: "event" }

/** The text between the outer braces, without the indentation its lines share. */
const blockText = (raw: string): string => {
  const open = raw.indexOf("{")
  const close = raw.lastIndexOf("}")
  const inner = open !== -1 && close > open ? raw.slice(open + 1, close) : open === -1 && raw.length >= 2 ? raw.slice(1, -1) : ""
  const lines = inner.replace(/\r/g, "").split("\n")
  while (lines.length > 0 && (lines[0] ?? "").trim() === "") lines.shift()
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") lines.pop()
  let indent = Infinity
  for (const line of lines) {
    if (line.trim() === "") continue
    indent = Math.min(indent, line.length - line.trimStart().length)
  }
  return lines.map((line) => line.slice(Math.min(indent, line.length)).trimEnd()).join("\n")
}

/**
 * Mermaid's `eventmodeling`, read into the event model's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: eventmodeling,
  keywords: [["eventmodeling", /^\s*eventmodeling/]],
  decode: (text) => {
    const source = readSource(text)
    if (!Option.exists(detect(text), (found) => found.type === "eventmodeling")) {
      return Reader.fail(Problem.make({
        code: "eventmodeling-syntax",
        what: "The text doesn't start with `eventmodeling`",
        why: Reader.UNREAD,
        fix: "Write `eventmodeling` on the first line, after any front matter",
        at: Problem.atOffset(source.original, 0)
      }))
    }
    const offsets: Array<number> = []
    const parsed = T.stopped(source, "eventmodeling-syntax", "Write each frame as `tf 01 cmd AddItem` on a line of its own, after a line that says `eventmodeling`", (src) => {
      const tokens = T.tokenize(src, TOKENS, T.OUTLINE)
      if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
      const r = new T.Cursor(tokens.success, TOKENS, T.OUTLINE)
      const at = (kind: number): boolean => r.kind === kind
      const one = (set: ReadonlySet<number>, expected: string): string => {
        if (set.has(r.kind)) return r.take()
        r.fail(expected)
        return ""
      }
      const qualifiedName = (): string => {
        let name = r.expect(K.id)
        while (r.accept(K.dot)) name += `.${r.expect(K.id)}`
        return name
      }
      const dataType = (): string | undefined => {
        if (!r.accept(K.tick)) return undefined
        const type = one(DATA_TYPE, "a data type")
        r.expect(K.tick)
        return type
      }
      const statements = (): Array<Statement> => {
        const out: Array<Statement> = []
        do {
          const kind = one(ENTITY_TYPE, "an entity type")
          out.push({ kind: KIND[kind] ?? "event", name: r.expect(K.id) })
        } while (ENTITY_TYPE.has(r.kind))
        return out
      }
      let title = ""
      const entities: Array<string> = []
      const frames: Array<Frame> = []
      const data: Array<Data> = []
      const notes: Array<Note> = []
      const specifications: Array<Specification> = []
      r.expect(K.keyword)
      while (!at(-1)) {
        const kind = r.kind
        if (kind === K.accDescr || kind === K.accTitle) r.take()
        else if (kind === K.title) title = T.titleValue(r.take())
        else if (kind === K.entity) {
          r.i++
          entities.push(qualifiedName())
        } else if (TIME_FRAME.has(kind) || RESET_FRAME.has(kind)) {
          offsets.push(r.start())
          r.i++
          const id = r.expect(K.frameId)
          const entityKind = KIND[one(ENTITY_TYPE, "an entity type")] ?? "event"
          const entity = qualifiedName()
          const sources: Array<string> = []
          while (r.accept(K.arrow)) sources.push(r.expect(K.frameId))
          let ref: string | undefined
          if (r.accept(K.open)) {
            ref = r.expect(K.id)
            r.expect(K.close)
          }
          let type: string | undefined
          let inline: string | undefined
          if (at(K.tick) || at(K.inline)) {
            type = dataType()
            inline = blockText(r.expect(K.inline))
          }
          frames.push({
            id,
            reset: RESET_FRAME.has(kind),
            kind: entityKind,
            entity,
            sources,
            ...(ref === undefined ? {} : { ref }),
            ...(type === undefined ? {} : { dataType: type }),
            ...(inline === undefined ? {} : { data: inline })
          })
        } else if (kind === K.data) {
          r.i++
          const name = r.expect(K.id)
          const type = dataType()
          data.push({ name, ...(type === undefined ? {} : { dataType: type }), value: blockText(r.expect(K.block)) })
        } else if (kind === K.note) {
          r.i++
          const frame = r.expect(K.frameId)
          const type = dataType()
          notes.push({ frame, ...(type === undefined ? {} : { dataType: type }), text: blockText(r.expect(K.block)) })
        } else if (kind === K.gwt) {
          r.i++
          const frame = r.expect(K.frameId)
          r.expect(K.given)
          const given = statements()
          const when = r.accept(K.when) ? statements() : []
          r.expect(K.then)
          specifications.push({ frame, given, when, then: statements() })
        } else r.fail("a frame, an entity, a data block, a note, or a specification")
      }
      if (r.error !== undefined) return Result.fail(r.error)
      return Result.succeed<Model>({ title: title || source.title || "", entities, frames, data, notes, specifications })
    })
    if (Result.isFailure(parsed)) return parsed
    const duplicate = resolve(parsed.success).duplicate
    if (duplicate === undefined) return parsed
    const frame = parsed.success.frames[duplicate]
    return Reader.fail(Problem.make({
      code: "eventmodeling-duplicate-frame",
      what: `The frame number "${frame?.id ?? ""}" is used by two frames`,
      why: "Arrows, notes and specifications name a frame by its number, so each number is one frame",
      fix: "Give the later frame a number of its own",
      at: Problem.atOffset(source.original, offsets[duplicate] ?? 0)
    }))
  },
  encode: Reader.always((model) => {
    const lines = [...frontMatter(model.title), "eventmodeling", ""]
    const type = (value: string | undefined): string => (value === undefined ? "" : ` \`${value}\``)
    const block = (value: string): ReadonlyArray<string> => ["{", ...value.split("\n").map((line) => (line === "" ? "" : `  ${line}`)), "}"]
    for (const name of model.entities) lines.push(`entity ${name}`)
    for (const frame of model.frames) {
      lines.push(`${frame.reset ? "rf" : "tf"} ${frame.id} ${frame.kind} ${frame.entity}${frame.sources.map((source) => ` ->> ${source}`).join("")}${frame.ref === undefined ? "" : ` [[${frame.ref}]]`}${frame.data === undefined ? "" : `${type(frame.dataType)} { ${frame.data} }`}`)
    }
    for (const item of model.data) lines.push("", `data ${item.name}${type(item.dataType)} ${block(item.value).join("\n")}`)
    for (const note of model.notes) lines.push("", `note ${note.frame}${type(note.dataType)} ${block(note.text).join("\n")}`)
    const names = (list: ReadonlyArray<Statement>): string => list.map((s) => `${s.kind} ${s.name}`).join(" ")
    for (const spec of model.specifications) lines.push("", `gwt ${spec.frame} given ${names(spec.given)}${spec.when.length > 0 ? ` when ${names(spec.when)}` : ""} then ${names(spec.then)}`)
    return `${lines.join("\n")}\n`
  })
})
