/**
 * Mermaid `eventmodeling`: frames in time order (`tf 01 cmd AddItem`), their data and notes, and `gwt` lines.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import { EventModeling } from "./index.ts"

const lines = /*#__PURE__*/ F.of(EventModeling)

const ID: F.Names = { re: "(?:(?!->>)\\S)+", read: (id) => ({ id }), write: globalThis.String }
const SOURCE: F.As = /*#__PURE__*/ (() => ({ re: ID.re, read: globalThis.String, write: globalThis.String }))()
/** An entity's name, which Mermaid holds as one word. */
const WORD: F.As = {
  re: "[\\w.]+",
  read: globalThis.String,
  write: (s) => String.replace(String.replace(s, /[^\w.]+/g, "_"), /^(?=\d|$)/, "_")
}
const KINDS = [
  ["ui", "ui"],
  ["processor", "pcr", "processor"],
  ["command", "cmd", "command"],
  ["readmodel", "rmo", "readmodel"],
  ["event", "evt", "event"]
] as const
/** What braces or quotes hold, less the indent its lines share. */
const HELD: F.As = {
  re: "\\{.*\\}|\"[^\"]*\"|'[^']*'",
  read: (raw) => {
    const all = String.split(String.replace(String.slice(raw, 1, -1), /^(?:[^\S\n]*\n)+|(?:\n[^\S\n]*)+$/g, ""), "\n")
    const deep = Array.filter(all, String.hasNonWhitespace)
    const indent = Number.ReducerMin.combineAll(Array.map(deep, (l) => l.length - String.trimStart(l).length))
    return Array.join(Array.map(all, (l) => String.trimEnd(String.slice(l, Math.min(indent, l.length)))), "\n")
  },
  write: (s) => (String.includes(s, "\n") ? BLOCK.write(s) : `{ ${s} }`)
}
/** The same, always on lines of its own. */
const BLOCK: F.As = /*#__PURE__*/ (() => ({ ...HELD, write: (s) => `{\n${String.replace(s, /^(?=.)/gm, "  ")}\n}` }))()
const typed =
  /*#__PURE__*/ (() => F.opt` \`${F.text("dataType", { ...WORD, re: "\\w+", write: globalThis.String })}\``)()

const kinds = /*#__PURE__*/ F.words("kind", KINDS)
const kind: F.Piece<{ readonly kind: (typeof KINDS)[number][0] }> = /*#__PURE__*/ (() => ({
  re: "\\b(\\w+)\\b",
  read: (to, [word], cx) => {
    kinds.read(to, [word], cx)
    if (to["kind"] === undefined) cx.fail(`${word} is no entity type: ui, pcr, cmd, rmo or evt`)
  },
  write: kinds.write
}))()
const statement = /*#__PURE__*/ (() => F.line`${kind} ${F.text("name", WORD)}`)()
/** What is given, done or expected: kinds and names in turn. */
const statements = <const K extends "given" | "when" | "then">(field: K): F.Piece<{ readonly [k in K]: unknown }> => ({
  re: "((?:\\w+\\s+[\\w.]+\\s*?)*?)",
  read: (to, [raw = ""], cx) => {
    to[field] = Array.map([...String.matchAll(raw, /(\w+)\s+([\w.]+)/g)], ([, kind, name]) => {
      const said = F.taken(statement, [kind, name], cx)
      return said
    })
  },
  write: ({ [field]: all }, out) =>
    Array.isArray(all)
      ? Array.join(Array.map(Array.filter(all, Predicate.isObject), (s) => statement.write(s, out) ?? ""), " ")
      : undefined
})

const frame = /*#__PURE__*/ (() =>
  lines.add(
    "frames",
    F.line`${F.words("reset", [[undefined, "tf", "timeframe"], [true, "rf", "resetframe"], [false, "tf"]])} ${
      F.name(ID)
    } ${kind} ${F.text("entity", WORD)}${F.opt` ->> ${F.list("sources", "->>", SOURCE)}`}${F.opt` [[${
      F.ref("ref", ID)
    }]]`}${typed}${F.opt` ${F.text("data", HELD)}`}`
  ))()
const entity = /*#__PURE__*/ (() => lines.own(F.line`entity ${F.item("entities", { ...WORD, re: ".+" })}`))()

/** Drops what names a frame or a data block that is not there. */
const settle = ({ model, report }: F.Reading): void => {
  const has = (coll: string, id: unknown) => Array.some(F.partsOf(model, coll), (p) => p["id"] === id)
  const kept = (ok: boolean, what: string) => {
    if (!ok) report(Problem.make("eventmodeling/dropped-ref", "", `${what}, so it is dropped`))
    return ok
  }
  for (const f of F.partsOf(model, "frames")) {
    const { ref, sources } = f
    const id = F.idOf(f)
    const fed = Array.isArray(sources) ? Array.map(sources, F.str) : []
    const from = Array.filter(fed, (s) => kept(has("frames", s), `frame ${id} is fed by ${s}, which is no frame`))
    if (from.length > 0) f["sources"] = from
    else delete f["sources"]
    if (ref !== undefined && !kept(has("data", ref), `frame ${id} shows ${F.str(ref)}, which is no data block`)) {
      delete f["ref"]
    }
  }
  for (const coll of ["notes", "specifications"]) {
    if (model[coll] === undefined) continue
    model[coll] = Array.filter(
      F.partsOf(model, coll),
      ({ frame }) => kept(has("frames", frame), `${F.str(frame)} is no frame for a note on it`)
    )
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "eventmodeling",
  expects: "a frame such as tf 01 cmd AddItem (its type ui, pcr, cmd, rmo or evt), data 01 { … }, note 01 { … }, "
    + "gwt 01 given … then …, or an entity",
  lines: K.lines,
  plain: true,
  takes: { "frames.id": /^\d+$/, "frames.entity": /^(?!title|(?:note|text|ui|rmo|pcr|evt|data)$)/ },
  statements: [
    { line: { re: "//.*" }, read: () => {}, done: settle },
    F.unwritten(K.meta("front")),
    {
      ...entity,
      write: ({ line, model: { entities } }) => {
        if (Array.isArray(entities)) Array.forEach(entities, (name) => line(`entity ${F.str(name)}`))
      }
    },
    {
      ...frame,
      read: (got, cx) =>
        cx.find("frames", F.str(got[1]))
          ? cx.fail(`frame ${got[1]} is used twice: give the later one a number`)
          : frame.read(got, cx)
    },
    lines.add("data", F.line`data ${F.name(ID)}${typed} ${F.text("value", BLOCK)}`),
    lines.add("notes", F.line`note ${F.ref("frame", ID)}${typed} ${F.text("text", BLOCK)}`),
    lines.add(
      "specifications",
      F.line`gwt ${F.ref("frame", ID)} given ${statements("given")}${F.opt` when ${statements("when")}`} then ${
        statements("then")
      }`
    )
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(EventModeling, grammar)
