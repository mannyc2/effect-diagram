/**
 * The pieces of a line: each a regex source, what its groups put into a part, and the text a part gives back. `line`
 * joins pieces and the text between them.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"

/** A part, or the model, as its lines read and write it. */
export type Fields = { [field: string]: unknown }
/** A field's text; an unset one has none. */
export const str = (u: unknown): string => (u === undefined ? "" : globalThis.String(u))
/** What a line's groups captured. */
export type Got = ReadonlyArray<string | undefined>
/** A name read: the id it stands for, the label when an id cannot hold its text, and what else is said with it. */
export interface Name extends Fields {
  readonly id: string
}
/** A logical line and where it is. */
export interface Line {
  readonly line: number
  readonly column?: number | undefined
  readonly endLine: number
  readonly text: string
}

/** What a line reads into. */
export interface Reading {
  /** What the text's front matter and directives say. */
  readonly front: Fields
  /** The model's own fields. */
  readonly model: Fields
  /** The collection of the part being read. */
  readonly coll: string
  /** The same reading, of a part of `coll`. */
  readonly of: (coll: string) => Reading
  /** The parts of a collection read so far. */
  readonly parts: (coll: string) => ReadonlyArray<Fields>
  /** A part by its id, or an edge with none by its ends, `from->to`: the first there is. */
  readonly find: (coll: string, id: string) => Fields | undefined
  readonly add: (coll: string, part: Fields) => Fields
  /** The part a name stands for, made when it is new. */
  readonly named: (coll: string, name: Name) => Fields
  /** The part whose lines these are: the innermost open group or body. */
  readonly inside: () => Fields | undefined
  /** Where on its line the text being read starts. */
  readonly column: () => number
  /** Takes the parts of a collection that `is` holds for out of it. */
  readonly drop: (coll: string, is: (part: Fields) => boolean) => void
  /** Closes the open parts that a line of `block` ends: a section's the one before it, a tree's those as deep. */
  readonly until: (block: Block) => void
  /** Opens a part: the lines up to `close` are its own (`body`), or the form's, which it then holds. */
  readonly enter: (part: Fields, block: Block) => void
  /** Runs once every line is read, before the parts are put in order: for a line that names what a later one makes. */
  readonly later: (run: () => void) => void
  /** Says a problem at the line being read, or at the one that made `part`. */
  readonly report: (problem: Problem.Problem, part?: Fields) => void
  readonly fail: (message: string) => undefined
  /** How many lines have failed so far. */
  readonly failed: () => number
}

/** What a line is written from. */
export interface Writing {
  readonly model: Fields
  /** Says what of a line only this reader takes. */
  readonly report: (problem: Problem.Problem) => void
  /** The parts of a collection written so far. */
  readonly parts: (coll: string) => ReadonlyArray<Fields>
  /** The parts of a collection that `group` holds. */
  readonly held: (coll: string, group: Fields) => ReadonlyArray<Fields>
  readonly line: (text: string, out?: number) => void
  readonly block: (head: string, body: () => void, close?: string) => void
  /** Writes every line of what `group` holds. */
  readonly inside: (group: Fields) => void
}

/** A bit of a line that reads into and writes from the fields `P`. */
export interface Piece<in P = never> {
  readonly re: string
  readonly optional?: boolean | undefined
  readonly read: (to: Fields, got: Got, cx: Reading) => void
  /** The piece's text for a part; undefined when the part gives it none. */
  readonly write: (from: Fields, out: Writing) => string | undefined
  readonly of?: ((p: P) => void) | undefined
}

/** The fields a piece reads of what its groups captured. */
export const taken = (piece: Piece, got: Got, cx: Reading): Fields => {
  const said: Fields = {}
  piece.read(said, got, cx)
  return said
}

/** One kind of line inside a part's own block. */
export interface Body<in P = never> {
  readonly line: Piece
  readonly many?: boolean | undefined
  readonly read: (part: Fields, got: Got, cx: Reading) => void
  readonly write: (part: Fields, out: Writing) => ReadonlyArray<string>
  readonly of?: ((p: P) => void) | undefined
  /** A `;` at the line's end is one of its words. */
  readonly whole?: boolean | undefined
}

/** A part's block: with no `close` it runs to the next line of its kind or, a tree's, to a line no deeper. */
export interface Block<in P = never> {
  readonly coll: string
  readonly open?: string | undefined
  readonly close?: string | undefined
  readonly tree?: boolean | undefined
  /** The block holds parts of its own, besides the lines of `body`. */
  readonly holds?: boolean | undefined
  /** The block holds the parts that are new in it, not those an earlier line named. */
  readonly fresh?: boolean | undefined
  /** The block is there even when it is empty. */
  readonly always?: boolean | undefined
  readonly body?: ReadonlyArray<Body<P>> | undefined
}

/** One kind of line. */
export interface Statement {
  readonly line: Pick<Piece, "re">
  /** Reads the line; false leaves it to the statements after this one. */
  readonly read: (got: Got, cx: Reading) => void | false
  /** The line takes nearly any text, so it is read when no other statement reads it. */
  readonly last?: boolean | undefined
  /** A `;` at the line's end is one of its words. */
  readonly whole?: boolean | undefined
  /** The collection its parts are in: a part is written by the first of its collection's lines that can. */
  readonly coll?: string | undefined
  /** The line that ends its parts' blocks. */
  readonly close?: string | undefined
  /** The parts are written before the groups, in the model's order, and the block of a part's group only names it so. */
  readonly mention?: ((part: Fields) => string) | undefined
  /** Its parts are groups, and the lines in a group's block are the parts it holds. */
  readonly holds?: boolean | undefined
  /** The groups run to the next one's line, so what no group holds is written before them. */
  readonly sections?: boolean | undefined
  /** The parts keep the order they are read in: a group is written where the first part it holds comes. */
  readonly asRead?: boolean | undefined
  /** Writes a part's line and block; false when the part gives the line nothing to say. */
  readonly part?: ((part: Fields, out: Writing) => boolean) | undefined
  /** Writes lines that are no part's: the model's, or those at the start of a group. */
  readonly write?: ((out: Writing, group: Fields | undefined) => void) | undefined
  /** Runs once every line is read, the parts in order. */
  readonly done?: ((cx: Reading) => void) | undefined
}

/** How many groups a regex source captures. */
const groups = (re: string): number => (new RegExp.RegExp(`${re}|`, "u").exec("")?.length ?? 1) - 1

/** Text between pieces: a run of spaces is needed next to a letter, and free elsewhere. */
const literal = (text: string): Piece<unknown> => {
  const near = String.split(text, /(\s+)/)
  const gap = (i: number) => (/\w$/.test(near[i - 1] ?? "") || /^\w/.test(near[i + 1] ?? "") ? "\\s+" : "\\s*")
  return {
    re: Array.join(Array.map(near, (t, i) => (i % 2 === 0 ? RegExp.escape(t) : gap(i))), ""),
    read: () => {},
    write: () => text
  }
}

/** What a line of several pieces reads and writes: the fields of each. */
type All<T> = [T] extends [Piece<infer P>] ? P : never

/** A line of pieces and the text between them. Spaces may stand between any two; an `opt` may be left out. */
export const line = <T extends ReadonlyArray<Piece>>(
  text: TemplateStringsArray,
  ...pieces: T
): Piece<All<T[number]>> => {
  const all = Array.flatMap(text, (t, i): ReadonlyArray<Piece> => [
    ...(t === "" ? [] : [literal(t)]),
    ...Array.fromNullishOr(pieces[i])
  ])
  let re = ""
  let at = 0
  const placed = Array.map(all, (piece) => {
    const gap = re === "" || /\\s[*+]$/.test(re) || String.startsWith(piece.re, "\\s") ? "" : "\\s*"
    const said = String.includes(piece.re, "|") ? `(?:${piece.re})` : piece.re
    re += piece.optional ? `(${gap}${said})?` : gap + said
    const from = at
    at += groups(piece.re) + (piece.optional ? 1 : 0)
    return { piece, from, to: at }
  })
  return {
    re,
    read: (part, got, cx) => {
      for (const { from, piece, to } of placed) {
        if (!piece.optional) piece.read(part, got.slice(from, to), cx)
        else if (got[from] !== undefined) piece.read(part, got.slice(from + 1, to), cx)
      }
    },
    write: (part, out) => {
      let said = ""
      for (const { piece } of placed) {
        const t = piece.write(part, out)
        if (t === undefined && !piece.optional) return undefined
        said += t ?? ""
      }
      return said
    }
  }
}

/** A line's part that may be left out: written when each of its pieces has something to write. */
export const opt = <T extends ReadonlyArray<Piece>>(
  text: TemplateStringsArray,
  ...pieces: T
): Piece<All<T[number]>> => ({ ...line(text, ...pieces), optional: true })

/** How a text is written in a line: what it may be, how it reads, and how a value is written. */
export interface As {
  readonly re: string
  readonly read: (raw: string) => string
  readonly write: (s: string) => string
}

/** A text field. With `empty`, that stands for no text, and `""` is not written; the field `""` is the part itself, one text of a list. */
export const text = <const K extends string>(
  field: K,
  as: As,
  empty?: string
): Piece<{ readonly [k in K]: string | undefined }> => ({
  re: `(${as.re})`,
  read: (to, [raw = ""]) => {
    const said = as.read(String.trim(raw))
    if (said !== "" || empty === undefined) to[field] = said
  },
  write: (from) => (from[field] === undefined ? empty || undefined : as.write(globalThis.String(from[field])))
})

/** A number written without scientific notation. */
export const written = (v: number): string => {
  const s = globalThis.String(v)
  if (!String.includes(s, "e")) return s
  return Math.abs(v) >= 1e21 ? BigInt(v).toString() : String.replace(v.toFixed(20), /\.?0+$/, "")
}
/** A number field; `what` names it in the problem a word that is no number gets. */
export const num = <const K extends string>(
  field: K,
  what: string
): Piece<{ readonly [k in K]: number | undefined }> => ({
  re: "([^\\s:,;]+)",
  read: (to, [raw = ""], cx) =>
    Option.match(Option.filter(Number.parse(raw), globalThis.Number.isFinite), {
      onNone: () => cx.fail(`${what} is a number: ${raw}`),
      onSome: (n) => void (to[field] = n)
    }),
  write: ({ [field]: v }) => (v === undefined ? undefined : written(globalThis.Number(v)))
})

/** A list of texts with `sep` between them, the empty ones dropped. */
export const list = <const K extends string>(
  field: K,
  sep: string,
  as: As
): Piece<{ readonly [k in K]: ReadonlyArray<string> | undefined }> => {
  const one = new RegExp.RegExp(`${RegExp.escape(sep)}|${as.re}`, "gu")
  return {
    re: `((?:${as.re})(?:\\s*${RegExp.escape(sep)}\\s*(?:${as.re}))*)`,
    read: (to, [raw = ""]) => {
      const all = Array.filter(
        Array.map([...String.matchAll(raw, one)], ([t]) => (t === sep ? "" : as.read(String.trim(t)))),
        (t) => t !== ""
      )
      if (all.length > 0) to[field] = all
    },
    write: (from) => {
      const v = from[field]
      return Array.isArray(v) && v.length > 0
        ? Array.join(Array.map(v, (t) => as.write(globalThis.String(t))), sep === "," ? ", " : ` ${sep} `)
        : undefined
    }
  }
}

export const longestFirst: Order.Order<string> = /*#__PURE__*/ Order.mapInput(
  /*#__PURE__*/ Order.flip(Order.Number),
  (w: string) => w.length
)
/** A word in an alternation: whole when it is letters (`end`, not `endless`). */
const whole = (w: string): string =>
  RegExp.escape(w) + (/^\p{L}(?:.*[\p{L}\p{N}_])?$/u.test(w) ? "(?![\\p{L}\\p{N}_])" : "")

/**
 * A field that is one of a few values, each a row: the value, then its words, all of them read. The word at `at` is
 * written. A value of undefined is what the field left out means.
 */
export const words = <const K extends string, const V>(
  field: K,
  table: ReadonlyArray<readonly [V, ...ReadonlyArray<string>]>,
  at = 0
): Piece<{ readonly [k in K]: V }> => {
  const read = new Map<string, V>()
  for (const [value, ...all] of table) {
    for (const w of all) if (!read.has(String.toLowerCase(w))) read.set(String.toLowerCase(w), value)
  }
  const spelled = Array.sort(Array.flatMap(table, ([, ...all]) => all), longestFirst)
  return {
    re: `(${Array.join(Array.map(spelled, whole), "|")})`,
    read: (to, [raw = ""]) => {
      const v = read.get(String.toLowerCase(raw))
      if (v !== undefined) to[field] = v
    },
    write: (from) => {
      const [, ...all] = Option.getOrElse(Array.findFirst(table, ([value]) => value === from[field]), () => [undefined])
      return all[at] ?? all[0]
    }
  }
}

/** A field that is one of `values`, in any case; another word is said to be none of them, `what` naming the field. */
export const choice = <const K extends string, const V extends string>(
  field: K,
  what: string,
  values: ReadonlyArray<V>
): Piece<{ readonly [k in K]: V | undefined }> => ({
  re: "(\\S.*)",
  read: (to, [raw = ""], cx) =>
    Option.match(Array.findFirst(values, (v) => v === String.toLowerCase(raw)), {
      onNone: () => cx.fail(`${what} is ${Array.join(values, ", ")}: ${raw}`),
      onSome: (v) => void (to[field] = v)
    }),
  write: (from) => (from[field] === undefined ? undefined : globalThis.String(from[field]))
})

/** `words` for a line that says only some of a field's values: other lines of the collection say the rest. */
export const some = <const K extends string>(
  { re, read, write }: Piece<{ readonly [k in K]: never }>
): Piece<{ readonly [k in K]: unknown }> => ({ re, read, write })

/** Fields that a line gives by being the kind of line it is: only a part that has them is written so. */
export const is = <K extends string>(fields: Readonly<Record<K, unknown>>): Piece<{ readonly [k in K]: unknown }> => ({
  re: "",
  read: (to) => void Object.assign(to, fields),
  write: (from) => (Array.every(Record.toEntries(fields), ([k, v]) => from[k] === v) ? "" : undefined)
})

/** How a part is named in a line. */
export interface Names {
  readonly re: string
  readonly read: (raw: string) => Name
  readonly write: (id: string) => string
}

/** The name of the line's own part; `labelled`: written as its label when that reads back as the same id. */
export const name = (as: Names, labelled = false): Piece<{ readonly id: string }> => ({
  re: `(${as.re})`,
  read: (to, [raw = ""], cx) => {
    const { label, ...said } = as.read(raw)
    Object.assign(to, said, label === undefined || cx.find(cx.coll, said.id) ? {} : { label })
  },
  write: ({ id, label }) => {
    const said = `"${globalThis.String(label)}"`
    return labelled && label !== undefined && as.read(said).id === id ? said : as.write(globalThis.String(id))
  }
})

/** The name of another part: with `colls`, made in the first when no line named it in one of them before. */
export const ref = <const K extends string>(
  field: K,
  as: Names,
  ...colls: ReadonlyArray<string>
): Piece<{ readonly [k in K]: string | undefined }> => ({
  re: `(${as.re})`,
  read: (to, [raw = ""], cx) => {
    const said = as.read(raw)
    to[field] = said.id
    const coll = Array.findFirst(colls, (c) => cx.find(c, said.id) !== undefined)
    if (colls.length > 0) cx.named(Option.getOrElse(coll, () => colls[0] ?? ""), said)
  },
  write: (from) => (from[field] === undefined ? undefined : as.write(globalThis.String(from[field])))
})

/** Adds each of `names` to a part's space-separated `class`, once. */
export const classify = (part: Fields, names: unknown): void => {
  if (!Predicate.isString(names) || names === "") return
  const was = Predicate.isString(part["class"]) ? String.split(part["class"], " ") : []
  part["class"] = Array.join(Array.dedupe([...was, ...String.split(names, /[\s,]+/)]), " ")
}

/** A part's id as text. */
export const idOf = (part: Fields): string => globalThis.String(part["id"])

/** The fields a line read, into the part they are of: a list's items after those it has. */
export const merge = (part: Fields, said: Fields): Fields => {
  for (const k of Record.keys(said)) {
    const v = said[k]
    const was = part[k]
    if (k === "class") classify(part, v)
    else if (Predicate.isObject(was) && Predicate.isObject(v)) part[k] = { ...was, ...v }
    else if (v !== undefined) part[k] = Array.isArray(was) && Array.isArray(v) ? [...was, ...v] : v
  }
  return part
}

/** `raw`, numbered past the ids `taken` has. */
export const unique = (raw: string, taken: (id: string) => boolean, sep: string): string => {
  let id = raw
  for (let n = 2; taken(id); n++) id = `${raw}${sep}${n}`
  return id
}

/** An item of the list `field`, on a line of its own that is only read: the part's block writes it (`each`). */
export const item = <const K extends string>(
  field: K,
  as: As
): Piece<{ readonly [k in K]: ReadonlyArray<string> | undefined }> => ({
  re: `(${as.re})`,
  read: (to, [raw = ""]) => void (to[field] = [as.read(raw)]),
  write: () => undefined
})
