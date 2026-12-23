/**
 * Mermaid `venn-beta`: sets and unions with their sizes, texts under them or naming them, and styles.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { Venn } from "./index.ts"
import { keyOf } from "./layout.ts"

const lines = /*#__PURE__*/ F.of(Venn)

const WORD = "(?!(?:venn-beta|set|union|text|style)(?![\\w-]))[a-zA-Z_][\\w-]*"
const NUMBER = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)"
/** The words of a style's value that need no quotes, each as long as it can be. */
const VALUE =
  `rgba?\\(\\s*[\\d.]+(?:\\s*,\\s*[\\d.]+){2,3}\\s*\\)|${WORD}(?![\\w-])|${NUMBER}(?![\\d.])|#[0-9a-fA-F]{3,8}(?![\\da-fA-F])`
/** A text, quoted unless it is one of `words`. */
const quoted = (words: string, more = words): F.As => {
  const plain = new RegExp(`^(?:${words})$`, "i")
  return {
    re: `"[^"]*"|${more}`,
    read: (raw) => String.trim(String.replace(raw, /^"([^"]*)"$/, "$1")),
    write: (s) => (plain.test(s) && !/^title$/i.test(s) ? s : `"${s}"`)
  }
}
const ID = /*#__PURE__*/ quoted(WORD)
const NAME: F.Names = /*#__PURE__*/ (() => ({ ...ID, read: (raw) => ({ id: ID.read(raw) }) }))()
const label = /*#__PURE__*/ (() => {
  const said = F.text("label", { re: "\"[^\"]*\"|[^\\]\"]+", read: ID.read, write: (s) => `"${s}"` }, "")
  const write: typeof said.write = (part, out) => {
    if (String.includes(F.str(part["label"]), "\n")) {
      out.report(K.unread(`line break in a label: ${F.str(part["label"])}`))
    }
    return said.write(part, out)
  }
  return F.opt`[${{ ...said, write }}]`
})()
const size = /*#__PURE__*/ (() => F.opt`:${F.num("size", "a size")}`)()

const set = /*#__PURE__*/ (() => lines.add("sets", F.line`set ${F.name(NAME)}${label}${size}`))()
const SETS = /*#__PURE__*/ F.list("sets", ",", ID)
const union = /*#__PURE__*/ (() => lines.add("overlaps", F.line`union ${SETS}${label}${size}`))()
const text = /*#__PURE__*/ (() =>
  lines.add(
    "texts",
    F.line`text ${F.opt`${F.list("in", ",", ID)} `}${
      F.text("id", quoted(WORD, `(?<=\\s)(?:${WORD}|${NUMBER})`))
    }${label}`,
    // Mermaid reads the sets a text names only at the start of a line.
    { divides: true }
  ))()

const sorted = (ids: unknown) => (Array.isArray(ids) ? Array.sort(Array.map(ids, F.str), Order.String) : [])
/** Reads a set or a union, which stands in place of one of the same sets before it; the texts under it are in it. */
const region = (s: F.Statement, coll: string, setsOf: (part: F.Fields) => ReadonlyArray<string>): F.Statement => ({
  ...s,
  read: (got, cx) => {
    s.read(got, cx)
    const all = [...cx.parts(coll)]
    const made = all.at(-1) ?? {}
    const key = keyOf(cx.model["region"] = setsOf(made))
    const [first = made] = Array.filter(all, (p) => keyOf(setsOf(p)) === key)
    if (first === made) return
    cx.drop(coll, (p) => p === made)
    for (const k of Record.keys(first)) delete first[k]
    Object.assign(first, made)
  }
})

/** CSS on a set, an overlap's sets or a text: `style A,B fill:#fff, stroke:red`. */
const style: F.Statement = /*#__PURE__*/ (() => {
  const on = F.list("on", ",", ID)
  const value = quoted(VALUE)
  const PAIR = new RegExp(
    `\\s*([a-zA-Z_][\\w-]*)\\s*:\\s*("[^"]*"|(?:${VALUE})(?:\\s*(?:${VALUE}))*)\\s*(?:,|$)`,
    "giy"
  )
  const WORDS = new RegExp(`"[^"]*"|${VALUE}`, "gi")
  return {
    line: { re: `style\\s+${on.re}\\s+(\\S.*)` },
    read: ([ids, raw = ""], cx) => {
      const said: F.Fields = {}
      on.read(said, [ids], cx)
      const pairs = [...String.matchAll(raw, PAIR)]
      const read = Array.join(Array.map(pairs, ([all]) => all), "")
      if (read !== raw) {
        return cx.fail(`expecting a key, a colon and a value, got ${F.brief(String.slice(raw, read.length))}`)
      }
      const css = Record.fromEntries(
        Array.map(
          pairs,
          ([, k = "", v = ""]) => [
            k,
            value.read(Array.join(Array.map([...String.matchAll(v, WORDS)], ([w]) => w), " "))
          ]
        )
      )
      F.merge(cx.model, { styles: [{ on: sorted(said["on"]), style: css }] })
    },
    write: (out) => {
      for (const s of F.partsOf(out.model, "styles")) {
        const css = Predicate.isObject(s["style"]) ? Record.toEntries(s["style"]) : []
        out.line(
          `style ${on.write(s, out)} ${Array.join(Array.map(css, ([k, v]) => `${k}:${value.write(F.str(v))}`), ",")}`
        )
      }
    }
  }
})()

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "venn-beta",
  ignoreCase: true,
  plain: true,
  titled: true,
  expects: "a set such as set A[\"Label\"]:12, a union, a text or a style",
  lines: K.lines,
  statements: [
    K.meta("only", ID.read),
    region(set, "sets", (s) => [F.idOf(s)]),
    region(
      {
        ...union,
        read: (got, cx) => {
          union.read(got, cx)
          const made = [...cx.parts("overlaps")].at(-1) ?? {}
          const sets = made["sets"] = sorted(made["sets"])
          const lost = Array.filter(sets, (s) => cx.find("sets", s) === undefined)
          if (sets.length < 2) cx.fail("a union names two or more sets")
          else if (lost.length > 0) cx.fail(`a union names ${Array.join(lost, ", ")}, which no set is`)
        }
      },
      "overlaps",
      (o) => sorted(o["sets"])
    ),
    {
      ...text,
      read: (got, cx) => {
        text.read(got, cx)
        const made = [...cx.parts("texts")].at(-1) ?? {}
        const under = cx.column() > 1 ? cx.model["region"] : undefined
        if ((made["in"] ?? under) === undefined) return cx.fail("a text names its sets, or is indented under them")
        made["in"] = sorted(made["in"] ?? under)
      },
      done: (cx) => {
        delete cx.model["region"]
      }
    },
    style
  ]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Venn, grammar)
