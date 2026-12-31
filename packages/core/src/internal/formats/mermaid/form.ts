/**
 * What Mermaid's diagrams share, as statements of a line form: the title and description, `direction`, `classDef`,
 * `class` and `style` lines, the `:::class` after a name, labels, and the front matter that carries the rest.
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Struct from "effect/Struct"
import { joinLines } from "./scan.ts"
import { carry, cssOf, styleOf } from "./style.ts"
import { brs, clean, dashSlug, defined, escapeQuote, quote, slug, unescape } from "./text.ts"

/** Mermaid's direction words and arrows as layout directions: `TD` is `TB`, and `v`, `^`, `>` and `<` point the way. */
// dprint-ignore: a table
export const DIRECTIONS: Readonly<Record<string, Layout.Direction>> = {
  TB: "TB", TD: "TB", BT: "BT", LR: "LR", RL: "RL", v: "TB", "^": "BT", ">": "LR", "<": "RL"
}
/** A label: quoted, or plain up to what follows it; Mermaid's entities and `<br>` read; written quoted. */
export const LABEL: F.As = { re: "\"[^\"]*\"|.*?", read: clean, write: quote }
/** A text the chart grammars quote, its quotes and backslashes escaped. */
export const QUOTED: F.As = {
  re: "\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'",
  read: (raw) => unescape(String.slice(raw, 1, -1), { n: "\n" }),
  write: escapeQuote
}
/** A text with no quotes: `<br>` read and written, a character of `bad` written as a space. */
export const bare = (bad: RegExp, re = ".*?"): F.As => ({
  re,
  read: brs,
  write: (s) => String.trim(String.replace(Array.join(String.split(s, bad), " "), /\s*\n\s*/g, "<br>"))
})

/** The words that name a line's own part: `field` when its id, made of them, does not say them. */
export const words = <const K extends string>(
  field: K,
  as: F.As
): F.Piece<{ readonly id: string } & { readonly [k in K]: string | undefined }> => ({
  re: `(${as.re})`,
  read: (to, [raw = ""], cx) => {
    const said = as.read(String.trim(raw))
    const id = F.unique(slug(said), (id) => cx.find(cx.coll, id) !== undefined, "_")
    Object.assign(to, { id }, said === id ? {} : { [field]: said })
  },
  write: ({ [field]: said, id }) => as.write(globalThis.String(said ?? id))
})

/** A `section` line, and how its id comes from its name. */
export const SECTION = /*#__PURE__*/ (() => F.line`section ${F.text("name", bare(/:/))}`)()
export const SECTIONED = { id: (s: F.Fields) => dashSlug(F.str(s["name"]), "section"), sep: "-" }

/** The rows of `F.words` for values that are their own words. */
export const same = <const A extends ReadonlyArray<string>>(...of: A): ReadonlyArray<readonly [A[number], string]> =>
  Array.map(of, (w) => [w, w])

/** The `:::a,b` after a name: read into the part's classes, which `styles` writes. */
export const classes: F.Piece<unknown> = {
  re: ":::([\\p{L}\\p{N}_,-]+)",
  read: (to, [names]) => F.classify(to, names),
  write: () => undefined
}

/** The one `:::class` after a name, for a type that takes no more; `written`: those Mermaid reads. */
export const className = (written = /^\w+$/): F.Piece<unknown> => ({
  re: ":::(\\w+)",
  read: (to, [name]) => void (to["class"] = name),
  write: ({ class: name }) => (written.test(F.str(name)) ? `:::${F.str(name)}` : undefined)
})

/**
 * A line that is one text to its end: a title or a description, whose quotes and braces are characters of it. No title is
 * one all in quotes, which may have several lines, nor a line of a graph from a node called `title`.
 */
const TEXT =
  /^\s*(?:acc(?:Title|Descr)\s*:|pie\s+(?:showData\s+)?title\s|title\s(?!\s*"|.*(?:[[({>|:@]|--|==|-\.)\s*["{]))/

/** A text whose quotes and braces are each closed plainly, as most are: `isOpen` need not count them. */
const CLOSED = /^(?:[^"{]|(?<![\p{L}\p{N}])"[^"\\]*"|\{[^{}"%]*\})*$/u

/**
 * Whether a quote or a brace is open in `t`, less what `closed` finds: the texts in quotes, the comments, and the quotes
 * straight after a letter or a digit, which are marks of its text (`5" disc`). Each counts as a letter, for a quote
 * after it.
 */
const isOpen = (t: string, closed: RegExp): boolean => {
  const bare = String.replace(t, closed, "a")
  return /(?<![\p{L}\p{N}])"/u.test(bare) || String.split(bare, "{").length > String.split(bare, "}").length
}

/**
 * Logical lines: one runs on while a quote or a brace is open, at most 50 lines more. A `\"` is a quote inside a text;
 * with `plain` it may end the text as well, one whose last character is a `\`, and a line that is whole so is whole.
 */
export const lines = (text: string, plain = false): ReadonlyArray<F.Line> =>
  joinLines(
    text,
    (t) =>
      /["{]/.test(t) && !CLOSED.test(t) && !TEXT.test(t) && isOpen(t, /[\p{L}\p{N}]"+|"(?:[^"\\]|\\.)*"|%%[^\n]*/gsu) &&
      (!plain || isOpen(t, /[\p{L}\p{N}]"+|"[^"]*"|%%[^\n]*/gu)) && String.split(t, "\n").length <= 50
  )

/** The keyword and, after it, the direction the layout runs. */
export const heading = (...words: Array.NonEmptyReadonlyArray<string>): F.Piece<unknown> => ({
  re: `(${Array.join(words, "|")})(?:\\s+(\\S.*?))?`,
  read: (model, [, d], cx) => {
    if (d === undefined) return
    if (!Record.has(DIRECTIONS, d)) return cx.fail(`${d} is not a direction (TB, TD, BT, LR or RL)`)
    model["layout"] = { ...layoutOf(model), direction: DIRECTIONS[d] }
  },
  write: (model) => Array.join([words[0], ...Array.fromNullishOr(layoutOf(model).direction)], " ")
})

/** The rest of a line, dropped: `what` says what was lost. */
export const dropped = (what: string): F.Piece<unknown> => ({
  re: "(\\S.*)",
  read: (_, [rest], cx) => cx.report(lossy(`${what}: ${rest}`)),
  write: () => undefined
})
/** A line that is read and dropped: what was lost is `what`, then what `re` captured. */
export const skip = (re: string, what: string): F.Statement =>
  own(re, { read: ([rest], cx) => cx.report(lossy(`${what}${rest} is not kept`)) })

const decodeLook = /*#__PURE__*/ Schema.decodeUnknownOption(Look.OverrideSchema)
const decodeLayout = /*#__PURE__*/ Schema.decodeUnknownOption(Layout.Settings)
export const lookOf = (m: F.Fields): Look.Override => Option.getOrElse(decodeLook(m["look"]), () => ({}))
export const layoutOf = (m: F.Fields): Layout.Settings => Option.getOrElse(decodeLayout(m["layout"]), () => ({}))
export const lossy = (message: string, at = "") => Problem.make("lossy", at, message)
/** What Mermaid itself would not read of a text that this reader does. */
export const unread = (message: string) =>
  Problem.make("unsupported", "", `Mermaid reads no ${message}`, { severity: "error" })

/** Adds `more` to the list `key` of the object `field` of `o`, both made when they are missing. */
export const push = (o: F.Fields, field: string, key: string, ...more: ReadonlyArray<unknown>): void => {
  if (more.length === 0) return
  const in_ = Predicate.isObject(o[field]) ? o[field] : {}
  o[field] = { ...in_, [key]: [...(Array.isArray(in_[key]) ? in_[key] : []), ...more] }
}

/** Lines that are read whole: a statement whose groups `read` takes itself. */
const own = (re: string, rest: Omit<F.Statement, "line">): F.Statement => ({ line: { re }, ...rest })

/** The word `title` and what parts it from its text, one of the words a `meta` line starts with. */
const TITLE = "title(?::|\\s+:(?=\\s|$)|\\s|$)|"

/**
 * `accTitle` and `accDescr` lines, and with `title` that line too, written as one (`"line"`; `"only"`: the only one
 * Mermaid has) or as front matter. A colon after `title` is no part of the text where it stands alone
 * (`title : One`) or close to the word (`title: One`); any other is (`title :-)`).
 */
export const meta = (title?: "line" | "only" | "front", as: (s: string) => string = String.trim): F.Statement =>
  own(`(?:(${title ? TITLE : ""}accTitle\\s*:)(.*)|accDescr\\s*(?::(.*)|\\{([^}]*)\\}))`, {
    // Mermaid ends a title at a `;`, and no other text here.
    whole: title === undefined,
    read: ([word, said = "", descr, block], { model, report }) => {
      if (word === "title" && said === "") return
      if (word === undefined) {
        model["description"] = as(String.replace(String.trim(descr ?? block ?? ""), /\n\s+/g, "\n"))
      } else if (model["title"] === undefined || String.startsWith(word, "title")) model["title"] = as(said)
      else report(lossy("accTitle is kept only when there is no title"))
    },
    write: ({ line, model }, group) => {
      if (group !== undefined) return
      if ((title === "line" || title === "only") && isTitle(model["title"])) line(`title ${model["title"]}`)
      if (title !== "only" && isLine(model["description"])) line(`accDescr: ${model["description"]}`)
    }
  })
/** Whether a text stays as it is on a line with no quotes round it. */
const isLine = (u: unknown): u is string =>
  Predicate.isString(u) && u !== "" && u === String.trim(u) && !/[\n#;{}<]|^["`]|["`]$/.test(u)
/** Whether a title does: a colon alone at its start would be read as the one after `title`. */
const isTitle = (u: unknown): u is string => isLine(u) && !/^:(?:\s|$)/.test(u)

/** A layout rule that says a group's direction and nothing else. */
const isWay = (r: Layout.Rule): r is Extract<Layout.Rule, { readonly _tag: "Group" }> =>
  Predicate.isTagged(r, "Group") && "direction" in r && Struct.keys(r).length === 3

/**
 * `direction` lines: the layout's own (with `headed`, the header writes that one), and inside a group of `groups` that
 * group's, as a layout rule.
 */
export const direction = (groups?: string, headed = false): F.Statement =>
  own("direction\\s+(TB|TD|BT|LR|RL)", {
    read: ([d = ""], cx) => {
      const group = groups === undefined ? undefined : cx.inside()
      if (group) group["direction"] = DIRECTIONS[d]
      else cx.model["layout"] = { ...layoutOf(cx.model), direction: DIRECTIONS[d] }
    },
    write: ({ line, model }, group) => {
      const { direction: way, rules = [] } = layoutOf(model)
      const said = group === undefined
        ? (headed ? undefined : way)
        : Array.findLast(Array.filter(rules, isWay), (r) => r.group === group["id"]).pipe(Option.getOrUndefined)
          ?.direction
      if (said !== undefined) line(`direction ${said}`)
    },
    done: (cx) => {
      for (const group of groups === undefined ? [] : cx.parts(groups)) {
        if (group["direction"] === undefined) continue
        push(cx.model, "layout", "rules", { _tag: "Group", group: group["id"], direction: group["direction"] })
        delete group["direction"]
      }
    }
  })

/** The parts that `style` and `class` lines name, and how those lines name them. */
export interface Styled {
  readonly colls: ReadonlyArray<string>
  readonly names: F.Names
  /** The first word of the lines that give classes, `class` when left out; `quoted`: the names after it are quoted. */
  readonly word?: string | undefined
  readonly quoted?: boolean | undefined
  /** A `class` line gives one class; `quoted`, each does. */
  readonly apart?: boolean | undefined
  /** The line for a look rule that `classDef` and `style` have none for. */
  readonly more?: ((r: Look.Rule, model: F.Fields) => string | undefined) | undefined
  /** The type has no `style` lines, and its parts' own lines have their classes: `more` has every line there is. */
  readonly only?: boolean | undefined
}

/** A class's name that a line can say. */
const CLASS = /^[\p{L}\p{N}_-]+$/u
/** A part's name on a line that styles it: none when it needs quotes, which Mermaid takes no such line with. */
const unquoted = (names: F.Names, id: string): string | undefined => {
  const name = names.write(id)
  return String.startsWith(name, "\"") ? undefined : name
}
/** A look rule as the line that says it: a class's or a collection's as `classDef`, one part's as `style`. */
export const ruleLine = (m: F.Fields, styled: Styled) => (r: Look.Rule): string | undefined => {
  const { colls, more, only } = styled
  const own = more?.(r, m)
  if (own !== undefined || only) return own
  const { when: { class: name, collection, ids = [] }, set } = r
  const css = cssOf(set)
  if (css === undefined || Struct.keys(r.when).length !== 1) return undefined
  if (name && CLASS.test(name) && name !== "default") return `classDef ${name} ${css}`
  if (collection !== undefined) return collection === colls[0] ? `classDef default ${css}` : undefined
  const [key = "", ...others] = ids
  const id = String.replace(key, /^[^/]*\//, "")
  const coll = Array.findFirst(colls, (c) => Array.some(F.partsOf(m, c), (p) => p["id"] === id))
  const part = unquoted(styled.names, id)
  return part !== undefined && others.length === 0 && Option.exists(coll, (c) => `${c}/${id}` === key)
    ? `style ${part} ${css}`
    : undefined
}

/** `classDef` and `style` lines as look rules, and `class` lines (`word`) as the classes of the parts they name. */
export const styles = (styled: Styled): F.Statement => {
  const { colls, names, only, quoted = false, apart = quoted, word = "class" } = styled
  return own(`(${only ? "classDef" : `classDef|style|${word}`})\\s+([^\\s,]+(?:\\s*,\\s*[^\\s,]+)*)(?:\\s+(.*?))?`, {
    read: ([kind, ids = "", rest = ""], cx) => {
      const set = kind === word ? undefined : styleOf(rest, cx)
      for (const raw of String.split(clean(ids), ",")) {
        const { id } = names.read(String.trim(raw))
        const rule = (when: unknown) => push(cx.model, "look", "rules", { when, set })
        cx.later(() => {
          const coll = Array.findFirst(colls, (c) => cx.find(c, id) !== undefined)
          if (kind === "classDef") rule(id === "default" ? { collection: colls[0] } : { class: String.trim(raw) })
          else if (Option.isNone(coll)) cx.report(lossy(`the ${kind} of ${id} names no part`))
          else if (kind === "style") rule({ ids: [`${coll.value}/${id}`] })
          else F.classify(cx.find(coll.value, id) ?? {}, rest)
        })
      }
    },
    write: ({ line, model }, group) => {
      if (group !== undefined) return
      for (const { class: said, id } of only ? [] : Array.flatMap(colls, (c) => F.partsOf(model, c))) {
        const name = quoted ? `"${F.str(id)}"` : unquoted(names, F.str(id))
        const all = id === undefined || name === undefined
          ? []
          : Array.filter(String.split(F.str(said), " "), (c) => CLASS.test(c))
        for (const c of apart || all.length === 0 ? all : [Array.join(all, ",")]) line(`${word} ${name} ${c}`)
      }
      Array.forEach(carry(lookOf(model), ruleLine(model, styled)).lines, (l) => line(l))
    }
  })
}

const encodeJson = /*#__PURE__*/ Schema.encodeUnknownOption(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
/** A value as a message shows it. */
const shown = (v: unknown): string => {
  const said = Option.getOrElse(encodeJson(v), () => "nothing")
  return said.length > 60 ? `${String.slice(said, 0, 59)}…` : said
}

/** A name that is none of `words`, nor starts with one and a `-`, and holds nothing that `not` finds. */
export const except = (words: string, not = "--|=="): RegExp => new RegExp(`^(?!(?:${words})(?!\\w))(?!.*(?:${not}))`)

const textsAt = (u: unknown, [key, ...rest]: ReadonlyArray<string>): ReadonlyArray<unknown> =>
  Array.isArray(u)
    ? Array.flatMap(u, (v) => textsAt(v, key === undefined ? [] : [key, ...rest]))
    : key === undefined
    ? [u]
    : textsAt(fieldsIn(u)[key], rest)
/** The texts of a model that Mermaid refuses where a line has them. */
export const refused = ({ takes = {} }: Form, model: F.Fields): ReadonlyArray<Problem.Problem> =>
  Array.flatMap(Record.toEntries(takes), ([path, re]) => {
    const keys = String.split(path, ".")
    const bad = Array.filter(textsAt(model, keys), (v) => Predicate.isString(v) && !re.test(v))
    return Array.map(Array.dedupe(bad), (v) => unread(`${Array.lastNonEmpty(keys)} ${shown(v)} in ${keys[0]}`))
  })

/** What the text a model was written as does not hold: each change from the model to what the text reads back as. */
export const losses = <M, E>(
  diagram: Part.Cataloged<M, E>,
  back: Result.Result<{ readonly model: M }, Problem.DiagramError>,
  model: M
): ReadonlyArray<Problem.Problem> =>
  Result.match(back, {
    onFailure: ({ problems }) =>
      Array.map(Array.filter(problems, Problem.isError), (p) =>
        Problem.make("unsupported", "", `Mermaid would not read this back: ${p.message}`, { severity: "error" })),
    onSuccess: (read) =>
      Array.map(Patch.diff(diagram)(model, read.model), (p) => {
        const at = String.replace(p.path, /\/-$/, "")
        return lossy(
          p.op === "remove"
            ? `${at} is not kept`
            : p.op === "add"
            ? `the text adds ${shown(p.value)} at ${at}`
            : `${at} reads back as ${shown(p.value)}`,
          at
        )
      })
  })

/** A key of `config.<section>`: the model's field, checked by that field's own Schema, or how it is read and written. */
export type Setting = string | Keyed | {
  /** `rest` is the path under the key, for a key that holds a mapping. */
  readonly read: (
    model: F.Fields,
    value: unknown,
    report: F.Reading["report"],
    rest: string
  ) => F.Fields | undefined
  readonly write?: ((model: F.Fields) => unknown) | undefined
}
interface Keyed {
  /** The field, or the path to one inside it (`layout.routes`). */
  readonly field: string
  /** The value that leaves the field out. */
  readonly unless?: unknown
  /** The values it takes, each with the model's; one with none leaves the field out. */
  readonly of?: ReadonlyArray<readonly [said: unknown, value?: unknown]>
  /** How many of the model's units one of Mermaid's is; the model takes whole ones. */
  readonly scale?: number
  /** A line says it too, and says it over this key: it is only read. */
  readonly line?: boolean
}
const keyed = (k: Exclude<Setting, { readonly read: unknown }>): Keyed => (Predicate.isString(k) ? { field: k } : k)
/** The model's value for what a key says: none for the field left out, undefined for what the key does not take. */
const toModel = ({ of, scale, unless }: Keyed, v: unknown): ReadonlyArray<unknown> | undefined => {
  if (of) return Array.map(Array.filter(of, ([said]) => said === v), ([, ...value]) => value)[0]
  if (v === unless) return []
  return [scale !== undefined && Predicate.isNumber(v) ? Math.round(v * scale) : v]
}
const fromModel = ({ field, line, of, scale }: Keyed, m: F.Fields): unknown => {
  const v = line ? undefined : valueAt(m, field)
  if (of) return v === undefined ? undefined : Array.filter(of, ([, value]) => value === v)[0]?.[0]
  return scale !== undefined && Predicate.isNumber(v) ? v / scale : v
}
const fieldsIn = (u: unknown): F.Fields => (Predicate.isObject(u) ? u : {})
const valueAt = (m: F.Fields, path: string): unknown => {
  let v: unknown = m
  for (const key of String.split(path, ".")) v = fieldsIn(v)[key]
  return v
}
const withValue = (m: F.Fields, [key, ...rest]: ReadonlyArray<string>, v: unknown): F.Fields =>
  key === undefined ? m : { ...m, [key]: rest.length === 0 ? v : withValue(fieldsIn(m[key]), rest, v) }

/** What a Mermaid form says besides its lines: what front matter carries because no line does. */
export interface Form extends F.Form {
  /** What Mermaid takes for a text no quotes can help, by the path to it: a name that is a word of the grammar is refused. */
  readonly takes?: Readonly<Record<string, RegExp>> | undefined
  /** The title is written as a line (`meta("line")`), so front matter has it only when it spans lines. */
  readonly titled?: boolean | undefined
  /** The type has no `meta` lines: front matter has the description too. */
  readonly plain?: boolean | undefined
  /** What `styles` is given: front matter has the look rules its lines cannot say. */
  readonly styled?: Styled | undefined
  /** Whether lines say the layout's direction and its groups', or the directions the header can say. */
  readonly directed?: boolean | ReadonlyArray<string> | undefined
  /** Whether a layout rule is said by a line of the type's own. */
  readonly ruled?: ((r: Layout.Rule) => boolean) | undefined
  /** The keys of `config.<section>`, and those beside it (`top`). */
  readonly config?: {
    readonly section: string
    /** Another name the section is read by. */
    readonly also?: string | undefined
    readonly keys: Readonly<Record<string, Setting>>
    readonly top?: Readonly<Record<string, Setting>> | undefined
  } | undefined
}

/** The front matter of a model: what its lines do not say. */
export const front = (form: Form) => (m: F.Fields): Record<string, unknown> => {
  const { direction: way, rules = [], ...layout } = layoutOf(m)
  const { config, directed, ruled } = form
  const kept = Array.filter(rules, (r) => !(directed === true && isWay(r)) && !ruled?.(r))
  const valueOf = (k: Setting) => (typeof k === "object" && "read" in k ? k.write?.(m) : fromModel(keyed(k), m))
  const said = config && defined(Record.map(config.keys, valueOf))
  return {
    title: form.titled && isTitle(m["title"]) ? undefined : m["title"],
    description: !form.plain && isLine(m["description"]) ? undefined : m["description"],
    ...(config?.top && Record.map(config.top, valueOf)),
    layout: defined({
      ...layout,
      direction: directed === true || (Predicate.isIterable(directed) && Array.contains(directed, way))
        ? undefined
        : way,
      rules: kept.length > 0 ? kept : undefined
    }),
    look: form.styled ? carry(lookOf(m), ruleLine(m, form.styled)).look : m["look"],
    config: said && { [config.section]: said }
  }
}

/** Reads one leaf of the front matter's `config` into the model; undefined when the form has no key for it. */
export const setting = (kind: F.Kind, { config }: Form) => {
  /** What a field takes instead of `v`, as its Schema says it; undefined when it takes `v`. */
  const refused = (field: string, v: unknown): string | undefined => {
    const [as] = Array.filter(F.fieldsOf(kind), (p) => p.name === field)
    const read = as && Schema.decodeUnknownResult(Schema.make<Schema.Codec<unknown>>(as.type))(v)
    return read && Result.isFailure(read)
      ? String.replace(String.replace(read.failure.message, /^Expected /, ""), /^boolean/, "true or false")
      : undefined
  }
  /** What the form has for the leaf at `path`, by its section's own keys or by the top ones, and the path past it. */
  const heldAt = (path: string) => {
    const [, section, key = "", ...rest] = String.split(path, ".")
    const own = section !== undefined && (section === config?.section || section === config?.also)
    const as = Record.get((own ? config?.keys : config?.top) ?? {}, own ? key : section ?? path)
    return { as: Option.getOrUndefined(as), rest: Array.join(rest, ".") }
  }
  return (m: F.Fields, path: string, v: unknown, report: F.Reading["report"]): F.Fields | undefined => {
    const { as, rest } = heldAt(path)
    if (as === undefined) return undefined
    if (typeof as === "object" && "read" in as) return as.read(m, v, report, rest)
    const { field, line } = keyed(as)
    const said = toModel(keyed(as), v)
    if (said === undefined || said.length === 0) return said && m
    if (line && valueAt(m, field) !== undefined) return m
    const steps = String.split(field, ".")
    const next = withValue(m, steps, said[0])
    const takes = refused(steps[0], next[steps[0]])
    if (takes === undefined) return next
    report(Problem.make("unsupported", "", `${path} takes ${takes}, not ${shown(v)}: the default is kept`))
    return m
  }
}
