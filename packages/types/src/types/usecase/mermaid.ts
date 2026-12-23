/**
 * Mermaid `usecase-beta`: actors, use cases and the systems round them, JSON data, notes and relations.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { UseCaseDiagram } from "./index.ts"

const lines = /*#__PURE__*/ F.of(UseCaseDiagram)

const KEYWORD = /^(actor|systemBoundary|end|json|note|for|class|classDef|style|direction|accTitle|accDescr)$/
/** A part's name where only words and quoted names may stand. */
const NAME: F.Names = {
  re: "\"[^\"]*\"|[\\w.]+",
  read: (raw) => K.idOf(String.trim(raw), "usecase"),
  write: (id) => (/^\w+$/.test(id) && !KEYWORD.test(id) ? id : `"${id}"`)
}
const DECLARED: F.Names = /*#__PURE__*/ (() => ({ ...NAME, re: "\"[^\"]*\"|(?!end$)[^\\s\"([@:<]+" }))()
const COLLS = ["useCases", "actors", "boundaries", "data", "relationships"] as const
const collOf = (cx: F.Reading, id: string) => Array.findFirst(COLLS, (c) => cx.find(c, id) !== undefined)

/** `(label)`, or `[label]` for a rectangle, which only a use case can be. */
const label = (coll: string): F.Piece<unknown> => ({
  re: "\\(\\s*(\"[^\"]*\"|[^)]*?)\\s*\\)|\\[\\s*(\"[^\"]*\"|[^\\]]*?)\\s*\\]",
  optional: true,
  read: (to, [round, square]) => {
    const said = K.LABEL.read(round ?? square ?? "")
    if (said !== to["id"]) to["label"] = said
    if (square !== undefined && coll === "useCases") to["shape"] = "rect"
  },
  write: ({ id, label, shape }, { report }) => {
    const said = label ?? (shape === "rect" ? id : undefined)
    if (said === undefined) return undefined
    if (String.startsWith(NAME.write(F.str(id)), "\"")) {
      report(K.unread(`label of ${F.str(id)}, a name that needs quotes`))
    }
    return shape === "rect" || coll === "boundaries" ? `[${K.quote(F.str(said))}]` : `(${K.quote(F.str(said))})`
  }
})
/** `@{ type: hollow, business: true }`: the values a part of its kind can have. */
const meta = (...takes: ReadonlyArray<string>): F.Piece<unknown> => ({
  re: "@\\{([^}]*)\\}",
  optional: true,
  read: (to, [raw = ""], cx) => {
    for (const [k, v] of K.metaOf(raw)) {
      if (!takes.includes(k === "type" ? v : k)) cx.report(K.lossy(`${k}: ${v} on ${F.idOf(to)} is not kept`))
      else if (k === "type") to["kind"] = v
      else if (k === "icon") to["icon"] = v
      else if (v === "true") to["business"] = true
    }
  },
  write: ({ business, icon, kind }) => {
    const said = [
      ...(kind === undefined ? [] : [`type: ${F.str(kind)}`]),
      ...(business === true ? ["business: true"] : []),
      ...(icon === undefined ? [] : [`icon: ${K.quote(F.str(icon))}`])
    ]
    return said.length > 0 ? K.formatMeta({}, said) : undefined
  }
})
/** `<<stereotype>>`, before the classes or after them. */
const stereotype: F.Piece<unknown> = {
  re: "<<\\s*([^>]*?)\\s*>>",
  optional: true,
  read: (to, [said]) => {
    if (said) to["stereotype"] = said
  },
  write: ({ stereotype: said }) => (F.str(said) === "" ? undefined : ` <<${F.str(said)}>>`)
}
const declared = (coll: string, ...takes: ReadonlyArray<string>) =>
  F.line`${F.name(DECLARED)}${label(coll)}${meta(...takes)}${stereotype}${F.opt`${K.classes}`}${{
    ...stereotype,
    write: () => undefined
  }}`
const DECLARE = /*#__PURE__*/ (() => ({
  actors: declared("actors", "hollow", "awesome", "business", "icon"),
  useCases: declared("useCases", "business"),
  boundaries: declared("boundaries", "package"),
  data: declared("data"),
  relationships: declared("relationships")
}))()

/** An actor's line, or any other part's by its name alone: a use case unless an earlier line made it something else. */
const declare = (own: "actors" | "useCases"): F.Statement => ({
  line: { re: (own === "actors" ? "actor\\s+" : "") + DECLARE[own].re },
  last: own === "useCases",
  coll: own,
  read: (got, cx) => {
    const { id } = DECLARED.read(got[0] ?? "")
    const known = Option.getOrElse(collOf(cx, id), () => own)
    const coll = own === "actors" ? own : known
    const said = F.taken(DECLARE[coll], got, cx.of(coll))
    if (coll !== known && known === "useCases") {
      const { shape: _, ...was } = cx.find(known, id) ?? {}
      cx.drop(known, (p) => p["id"] === id)
      cx.add(coll, was)
    }
    const at = coll === own ? cx.inside()?.["id"] : undefined
    F.merge(cx.named(coll, { id }), { ...said, boundary: at })
  },
  part: (part, out) => {
    const said = DECLARE[own].write(part, out)
    if (said !== undefined) out.line(own === "actors" ? `actor ${said}` : said)
    return said !== undefined
  }
})

const decodeJson = /*#__PURE__*/ Schema.decodeResult(
  /*#__PURE__*/ Schema.fromJsonString(/*#__PURE__*/ Schema.Record(Schema.String, Schema.Json))
)
const encodeJson = /*#__PURE__*/ Schema.encodeUnknownOption(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const json: F.Piece<{ readonly json: unknown }> = {
  re: "(\\{.*\\})",
  read: (to, [raw = ""], cx) =>
    Result.match(decodeJson(raw), {
      onFailure: () => cx.fail(`expected a JSON object after ${F.idOf(to)}@`),
      onSuccess: (read) => void (to["json"] = read)
    }),
  write: ({ json }) => Option.getOrUndefined(encodeJson(json))
}
const data = /*#__PURE__*/ (() => lines.part("data", F.line`json ${F.name(NAME)}@${json}${F.opt`${K.classes}`}`))()

const ENDS: Readonly<Record<string, string>> = { ">": "arrow", "<": "arrow", o: "circle", x: "cross" }
const MARKS: Readonly<Record<string, string>> = { arrow: ">", circle: "o", cross: "x" }
/** `id@o-- "label" ---> `, `..> : include` or `--|>`; a third dash and each more is a rank it spans. */
const link: F.Piece<unknown> = {
  re: "(?:(\\w+)@)?([<ox])?(-{2,}|\\.{2,})(?:\\s*(\"[^\"]*\"|[^\"\\s-][^\"]*?)\\s*(-{2,}))?(\\|>|[>ox])?\\s*"
    + "(?::\\s*(include|extend)\\s+)?",
  read: (to, [id, tail, line = "", label, after = line, head = "", type]) => {
    const said = {
      id,
      type: head === "|>" ? "generalization" : type,
      head: head === ">" || head === "|>" || (head === "" && type !== undefined) ? undefined : ENDS[head] ?? "none",
      tail: tail && ENDS[tail],
      label: label === undefined ? undefined : K.LABEL.read(label),
      length: after.length > 2 ? after.length - 1 : undefined
    }
    F.merge(to, said)
  },
  write: ({ head = "arrow", id, label, length = 1, tail, type }) => {
    const at = id === undefined ? "" : `${F.str(id)}@`
    if (type === "include" || type === "extend") return `${at}..> : ${type}`
    const dashes = String.repeat("-", 1 + globalThis.Number(length))
    const line = label === undefined ? dashes : `-- ${K.quote(F.str(label))} ${dashes}`
    const from = tail === "arrow" ? "<" : MARKS[F.str(tail)] ?? ""
    return `${at}${from}${line}${type === "generalization" ? "|>" : MARKS[F.str(head)] ?? ""}`
  }
}
const end = <const A extends "from" | "to">(field: A) => F.ref(field, NAME, "useCases", "actors", "boundaries", "data")

const STYLED: K.Styled = { colls: COLLS, names: NAME }

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "usecase-beta",
  expects: "an actor, a use case such as Buy(\"Buy a ticket\"), a relation such as Customer --> Buy, a systemBoundary, "
    + "json or note for",
  lines: K.lines,
  directed: true,
  styled: STYLED,
  statements: [
    K.meta(),
    K.direction(),
    declare("actors"),
    declare("useCases"),
    lines.group("boundaries", F.line`systemBoundary ${DECLARE.boundaries}`, { close: "end" }),
    {
      ...data,
      read: (got, cx) => {
        // A relation before this line took the name for a use case's.
        cx.drop("useCases", (p) => p["id"] === NAME.read(got[0] ?? "").id)
        return data.read(got, cx)
      }
    },
    {
      ...lines.add("notes", F.line`note for ${F.ref("for", NAME)} ${F.text("text", K.LABEL)}`, {
        id: (_, n) => `note${n}`
      }),
      done: (cx) => {
        for (const n of cx.parts("notes")) if (Option.isNone(collOf(cx, F.str(n["for"])))) delete n["for"]
      }
    },
    lines.add("relationships", F.line`${end("from")} ${link} ${end("to")}`),
    K.styles(STYLED)
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(UseCaseDiagram, grammar)
