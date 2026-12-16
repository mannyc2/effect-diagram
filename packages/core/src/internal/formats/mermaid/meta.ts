/**
 * Shared pattern constructors and declarative front-matter field helpers for Mermaid grammars. A field checks its
 * value through a Schema codec built once, when the field is made.
 */
import type * as Grammar from "@effect-diagram/grammar/Grammar"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as String from "effect/String"
import { defined, lossy, oneLine, warn } from "./text.ts"

/** A model's title and accessible description, which most grammars read and write. */
export type Titled = { readonly title?: string | undefined; readonly description?: string | undefined }
type KeysOf<M, V> = { [K in keyof M]-?: [Exclude<M[K], undefined>] extends [V] ? K : never }[keyof M] & string
type NumOpts = {
  readonly min?: number
  readonly max?: number
  readonly scale?: number
  readonly round?: "floor" | "round"
}

/** Mermaid's direction words and arrows as layout directions: `TD` is `TB`, and `v`, `^`, `>` and `<` point the way. */
// dprint-ignore: a table
export const DIRECTIONS: Readonly<Record<string, Layout.Direction>> = {
  TB: "TB", TD: "TB", BT: "BT", LR: "LR", RL: "RL", v: "TB", "^": "BT", ">": "LR", "<": "RL"
}
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s

/**
 * Reads a `title …`, `accTitle: …`, `accDescr: …` or `accDescr { … }` line into `s`'s title or description; undefined
 * when `t` is none of them.
 */
export const readMeta = <S extends Titled>(s: S, t: string): S | undefined => {
  const meta = META.exec(t)
  if (!meta) return undefined
  const [, title, acc, said, block] = meta
  return title !== undefined || acc !== undefined
    ? { ...s, title: String.trim(title ?? acc ?? "") }
    : { ...s, description: String.replace(String.trim(said ?? block ?? ""), /\n\s+/g, "\n") }
}

/** A line that starts with `word`: `read` gets the rest of it. */
export const rest = <S, B = Grammar.NoScope>(
  word: string,
  read: (s: S, rest: string, cx: Grammar.Context<S, B>) => S | void
): Grammar.Pattern<S, B> => ({
  pattern: `${word} {rest:Rest}`,
  read: (s, v, cx) => read(s, globalThis.String(v["rest"] ?? ""), cx)
})

/** Any line: `read` gets all of it, as a grammar's catch-all. */
export const stmt = <S, B = Grammar.NoScope>(
  read: (s: S, text: string, cx: Grammar.Context<S, B>) => S | void
): Grammar.Pattern<S, B> => ({
  pattern: "{s:Rest}",
  read: (s, v, cx) => read(s, globalThis.String(v["s"] ?? ""), cx)
})

/** The header line: any of `words` alone (a type's keyword and its aliases), read as nothing. */
export const header = <S>(...words: ReadonlyArray<string>): Grammar.Pattern<S> => ({
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: words } },
  read: () => {}
})

/**
 * A header that may carry a direction (`flowchart LR`): `set` gets it, and a word that is no direction fails the line.
 * `onWord` sees which of `words` it was.
 */
export const directedHeader = <S, B = Grammar.NoScope>(
  words: ReadonlyArray<string>,
  set: (s: S, d: Layout.Direction, kw: string, cx: Grammar.Context<S, B>) => void,
  onWord?: (s: S, kw: string, cx: Grammar.Context<S, B>) => void
): Grammar.Pattern<S, B> => ({
  pattern: "{kw}{rest:Rest}",
  slots: { kw: { _tag: "Word", of: words } },
  read: (s, v, cx) => {
    const kw = globalThis.String(v["kw"])
    const d = String.trim(globalThis.String(v["rest"] ?? ""))
    onWord?.(s, kw, cx)
    if (d === "") return
    const dir = DIRECTIONS[d]
    if (dir) set(s, dir, kw, cx)
    else cx.fail(`expected a direction (TB, TD, BT, LR or RL), found "${d}"`)
  }
})

/** A `direction TB` line (or TD, BT, LR, RL): `set` gets the layout direction. */
export const direction = <S, B = Grammar.NoScope>(
  set: (s: S, d: Layout.Direction, cx: Grammar.Context<S, B>) => void
): Grammar.Pattern<S, B> => ({
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (s, v, cx) => set(s, DIRECTIONS[globalThis.String(v["d"])] ?? "TB", cx)
})

/** Lines that start with `word`, read and dropped: each is reported `lossy`, `msg` saying what of the rest is lost. */
export const skipLine = <S>(word: string, msg?: (rest: string) => string): Grammar.Pattern<S> =>
  rest<S>(word, (_, t, cx) => lossy(cx, msg ? msg(t) : `${word} lines are not kept`))

/** A `title …` line into the title, through `map`. */
export const title = <S extends Titled>(map: (s: string) => string = (s) => s): Grammar.Pattern<S> => ({
  pattern: "title {t:Rest}",
  read: (s, v) => ({ ...s, title: map(globalThis.String(v["t"])) })
})

/** An `accTitle: …` line into the title; with `ifMissing`, only when no title is set, else reported `lossy`. */
export const accTitle = <S extends Titled>(ifMissing = false): Grammar.Pattern<S> => ({
  pattern: "accTitle:{t:Rest}",
  read: (s, v, cx) =>
    ifMissing && s.title !== undefined
      ? lossy(cx, "accTitle is kept only when there is no title")
      : { ...s, title: String.trim(globalThis.String(v["t"])) }
})

/**
 * An `accDescr: …` line or `accDescr { … }` block into the description, through `map`. `stripBlank` trims a block's
 * lines and drops the blank ones.
 */
export const accDescr = <S extends Titled>(
  stripBlank = false,
  map: (s: string) => string = (s) => s
): Grammar.Pattern<S> => ({
  pattern: "accDescr{t:Rest}",
  read: (s, v) => {
    const t = String.trim(globalThis.String(v["t"]))
    if (!stripBlank) return { ...s, description: map(String.trim(String.replace(t, /^:|^\{([\s\S]*)\}$/, "$1"))) }
    const block = /^\{([\s\S]*)\}$/.exec(t)?.[1]
    const lines = (b: string) => Array.filter(Array.map(String.split(b, "\n"), (l) => String.trim(l)), (l) => l !== "")
    return {
      ...s,
      description: map(block === undefined ? String.replace(t, /^:\s*/, "") : Array.join(lines(block), "\n"))
    }
  }
})

/**
 * `title` and `accTitle` lines into the title (an `accTitle` only while no title is set, else reported `lossy`), and
 * `accDescr` (`accDescr(true, mapDescr)`).
 */
export const titles = <S extends Titled>(
  mapTitle: (s: string) => string = (s) => s,
  mapDescr: (s: string) => string = (s) => s
): ReadonlyArray<Grammar.Pattern<S>> => [{
  pattern: "{kw}{text:Rest}",
  slots: { kw: { _tag: "Word", of: ["title", "accTitle"] } },
  read: (s, v, cx) =>
    v["kw"] === "title" || s.title === undefined
      ? { ...s, title: mapTitle(String.replace(String.trim(globalThis.String(v["text"] ?? "")), /^:\s*/, "")) }
      : lossy(cx, "accTitle is kept only when there is no title")
}, accDescr<S>(true, mapDescr)]

/** Front matter to write: the title and description when set, then `extra`. */
export const plainFront = (m: Titled, extra?: Record<string, unknown>): Record<string, unknown> => ({
  ...(m.title === undefined ? {} : { title: m.title }),
  ...(m.description === undefined ? {} : { description: m.description }),
  ...extra
})

/**
 * A chart's front matter: its title and description only when they span lines (`writeChartMeta` writes one-line ones as
 * lines), and `config` under `config.<section>`, its unset keys dropped.
 */
export const chartFront = (m: Titled, section?: string, config?: Readonly<Record<string, unknown>>) => {
  const kept = config && defined({ ...config })
  return {
    ...(m.title !== undefined && !oneLine(m.title) ? { title: m.title } : {}),
    ...(m.description !== undefined && !oneLine(m.description) ? { description: m.description } : {}),
    ...(section && kept ? { config: { [section]: kept } } : {})
  }
}

/**
 * Writes a one-line title (`title …`, through `fmt`) and description (`accDescr: …`) as lines: the ones `chartFront`
 * leaves out.
 */
export const writeChartMeta = (m: Titled, w: Grammar.Writer, fmt: (s: string) => string = (s) => s): void => {
  if (oneLine(m.title)) w.line(`title ${fmt(m.title)}`)
  if (oneLine(m.description)) w.line(`accDescr: ${m.description}`)
}

/** Writes a one-line description as `accDescr: …`. */
export const writeDescr = (m: Titled, w: Grammar.Writer): void => {
  if (m.description !== undefined && !String.includes(m.description, "\n")) w.line(`accDescr: ${m.description}`)
}

/** A value as a problem shows it: a string quoted (cut at 40 characters), a list or a mapping named, else as written. */
const shown = (v: unknown): string =>
  Predicate.isString(v)
    ? `"${v.length > 40 ? `${String.slice(v, 0, 39)}…` : v}"`
    : Array.isArray(v)
    ? "a list"
    : Predicate.isObject(v)
    ? "a mapping"
    : globalThis.String(v)

/**
 * Says that the value at `path` is not what its field `takes` (a warning, `unsupported` as `warn` reports what the
 * reader drops), and gives the model as it is, so the model keeps its default and the value is not also `lossy`.
 */
const mistyped = <M>(m: M, report: Grammar.Report, path: string, takes: string, v: unknown): M => {
  warn({ report }, `${path} takes ${takes}, not ${shown(v)}: the default is kept`)
  return m
}

/** A field's read: what `decode` gives, set at `key`, else `mistyped`. */
const decoded = <M>(
  key: string,
  decode: (v: unknown) => Option.Option<unknown>,
  takes: string
): Grammar.FrontField<M>["read"] =>
(m, v, report, path) =>
  Option.match(decode(v), { onNone: () => mistyped(m, report, path, takes, v), onSome: (x) => ({ ...m, [key]: x }) })

/**
 * A numeric front-matter field for `key`: read when finite and at least `min`, capped at `max`, times `scale`, rounded
 * as `round` says; written divided by `scale`. Any other value is a warning that says what the field takes, and the
 * model keeps its default.
 */
export const num = <M, K extends KeysOf<M, number>>(key: K, o?: NumOpts): Grammar.FrontField<M> => {
  const unscaled = (s: number) => (o?.scale === undefined ? s : s / o.scale)
  const scaled = (v: number) => {
    const s = (o?.max === undefined ? v : Math.min(v, o.max)) * (o?.scale ?? 1)
    return o?.round === "floor" ? Math.floor(s) : o?.round === "round" ? Math.round(s) : s
  }
  const from = o?.min === undefined ? Schema.Finite : Schema.Finite.check(Schema.isGreaterThanOrEqualTo(o.min))
  const codec = from.pipe(
    Schema.decodeTo(Schema.Finite, { decode: SchemaGetter.transform(scaled), encode: SchemaGetter.transform(unscaled) })
  )
  return {
    read: decoded(
      key,
      Schema.decodeUnknownOption(codec),
      o?.min === undefined ? "a number" : `a number of at least ${o.min}`
    ),
    write: (m) => {
      const v = m[key]
      return typeof v !== "number" ? undefined : unscaled(v)
    }
  }
}

const decodeBoolean = /*#__PURE__*/ Schema.decodeUnknownOption(Schema.Boolean)
const decodeString = /*#__PURE__*/ Schema.decodeUnknownOption(Schema.String)

/**
 * A boolean front-matter field for `key`; read as `omitWhen`, it leaves the model as it is. Any other value than true
 * or false is a warning, and the model keeps its default.
 */
export const bool = <M, K extends KeysOf<M, boolean>>(key: K, omitWhen?: boolean): Grammar.FrontField<M> => {
  const read = decoded<M>(key, decodeBoolean, "true or false")
  return {
    read: (m, v, report, path) => (omitWhen !== undefined && v === omitWhen ? m : read(m, v, report, path)),
    write: (m) => m[key]
  }
}

/** A string front-matter field for `key`. Any other value is a warning, and the model keeps its default. */
export const str = <M, K extends KeysOf<M, string>>(key: K): Grammar.FrontField<M> => ({
  read: decoded(key, decodeString, "a string"),
  write: (m) => m[key]
})

/**
 * A front-matter field for `key` that takes one of `values`; `def`, the default, leaves the model as it is, and any
 * other value is a warning that names the values, the model keeping its default.
 */
export const oneOf = <
  M,
  A extends string,
  K extends { [P in keyof M]-?: [A] extends [Exclude<M[P], undefined>] ? P : never }[keyof M] & string
>(
  key: K,
  values: ReadonlyArray<A>,
  def?: string
): Grammar.FrontField<M> => {
  const decode = Schema.decodeUnknownOption(Schema.Literals(values))
  const takes = `one of ${Array.join(Array.dedupe(def === undefined ? values : [...values, def]), ", ")}`
  return {
    read: (m, v, report, path) =>
      Option.match(decode(v), {
        onNone: () => (def !== undefined && v === def ? m : mistyped(m, report, path, takes, v)),
        onSome: (hit) => ({ ...m, [key]: hit })
      }),
    write: (m) => m[key]
  }
}
