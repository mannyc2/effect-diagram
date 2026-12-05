/**
 * What the graph family's Mermaid readers share: labels as the model keeps them and as Mermaid writes them, CSS as
 * a look style and back, class lists, look rules as `classDef` and `style` lines (the rest in front matter), and the
 * `accTitle` and `accDescr` lines, names as ids, and groups by a key. Schema-free.
 */
import type * as Grammar from "../Grammar.ts"
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"

type Style = { -readonly [K in keyof Look.Style]: Look.Style[K] }

// dprint-ignore: a table
export const DIRECTIONS: Readonly<Record<string, Layout.Direction>> = {
  TB: "TB", TD: "TB", BT: "BT", LR: "LR", RL: "RL", v: "TB", "^": "BT", ">": "LR", "<": "RL"
}

const ENTITIES: Readonly<Record<string, string>> = { quot: "\"", amp: "&", lt: "<", gt: ">", nbsp: " ", apos: "'" }

/** A label as the model keeps it: quotes and markdown backticks off, `<br>` as a new line, entities decoded. */
export const clean = (raw: string): string => {
  let t = raw.trim()
  if (t.length > 1 && t.startsWith("\"") && t.endsWith("\"")) t = t.slice(1, -1)
  if (t.length > 1 && t.startsWith("`") && t.endsWith("`")) t = t.slice(1, -1)
  return t.replace(/<br\s*\/?>/gi, "\n").replace(
    /#(\w+);/g,
    (all, e: string) => (/^\d+$/.test(e) ? String.fromCodePoint(Number(e)) : ENTITIES[e] ?? all)
  )
}

/** Quotes a string with backslash escapes for `\\`, `"` and newlines. */
export const escapeQuote = (s: string): string =>
  `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`

/** The keys whose values are defined; undefined when none is. */
export const defined = (o: Record<string, unknown>): Record<string, unknown> | undefined => {
  const given = Object.entries(o).filter(([, v]) => v !== undefined)
  return given.length === 0 ? undefined : Object.fromEntries(given)
}

const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s
/** Reads a `title`, `accTitle:` or `accDescr:`/`accDescr { ... }` line into `m`, or returns undefined. */
export const readMeta = <M extends Titled>(m: M, t: string): M | undefined => {
  const meta = META.exec(t)
  if (meta === null) return undefined
  const [, title, acc, said, block] = meta
  return title !== undefined || acc !== undefined
    ? { ...m, title: (title ?? acc ?? "").trim() }
    : { ...m, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
}

/** A label as Mermaid text: quoted, a markdown string when it holds emphasis, quotes and `#` as entities. */
export const quote = (s: string): string => {
  const t = s.replace(/#(?=\w+;)/g, "#35;").replace(/"/g, "#quot;")
  return /\*\*|(^|\s)_\S/.test(s) ? `"\`${t}\`"` : `"${t.replace(/\n/g, "<br>")}"`
}

export const lossy = (cx: { readonly report: Grammar.Report }, message: string): void =>
  cx.report({ code: "lossy", severity: "info", at: "", message })

const PLAIN = /^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u
/** A name as an id: its quotes off, and what an id cannot hold dropped, the text kept as the label. */
export const idOf = (raw: string, fallback: string): { readonly id: string; readonly label?: string } => {
  const text = raw.startsWith("\"") ? raw.slice(1, -1) : raw
  if (PLAIN.test(text)) return { id: text }
  return { id: text.replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^[_.-]+|_+$/g, "") || fallback, label: text }
}

/** `key: value` pairs inside `@{ ... }`, quotes stripped. */
export const metaOf = (t: string): Map<string, string> =>
  new Map([...t.matchAll(/(\w+)\s*:\s*("[^"]*"|[^,]*?)\s*(?:,|$)/g)].map(([, k = "", v = ""]) => [k, clean(v)]))

/** A list in groups by a key, each group in the list's order. */
export const groupBy = <A>(list: ReadonlyArray<A>, key: (a: A) => string): Map<string, Array<A>> =>
  list.reduce((out, a) => (out.get(key(a))?.push(a) ?? out.set(key(a), [a]), out), new Map<string, Array<A>>())

/** Adds a class name to a part's `class` list. */
export const classify = (part: { class?: string | undefined }, name: string): void => {
  const list = part.class?.split(" ") ?? []
  if (!list.includes(name)) part.class = [...list, name].join(" ")
}

/** Mermaid's CSS as a look style: fills, strokes, widths, dashes, colours, opacity and weight; the rest is lossy. */
export const styleOf = (css: string, cx?: { readonly report: Grammar.Report }): Style => {
  const out: Style = {}
  const left: Array<string> = []
  for (const raw of css.split(/(?<!\\),(?![^(]*\))/)) {
    const part = raw.replace(/\\,/g, ",").trim()
    if (part === "") continue
    const at = part.indexOf(":")
    const [k, v] = [part.slice(0, at).trim(), part.slice(at + 1).trim()]
    const n = Number.parseFloat(v)
    if (k === "fill" || k === "stroke" || k === "color") out[k] = v
    else if (k === "stroke-width" && Number.isFinite(n)) out.strokeWidth = n
    else if (k === "stroke-dasharray") out.dash = v.split(/[\s,]+/).map(Number).filter(Number.isFinite)
    else if (k === "opacity" && Number.isFinite(n)) out.opacity = n
    else if (k === "font-weight") out.weight = v === "bold" || n >= 550 ? 700 : 400
    else left.push(part)
  }
  if (left.length > 0 && cx !== undefined) lossy(cx, `the style ${left.map((p) => `"${p}"`).join(", ")} is not kept`)
  return out
}

// dprint-ignore: a table
const CSS: Readonly<Record<string, string>> = {
  fill: "fill", stroke: "stroke", strokeWidth: "stroke-width", color: "color",
  dash: "stroke-dasharray", opacity: "opacity", weight: "font-weight"
}

/** A look style as Mermaid's CSS, or undefined when Mermaid's lines cannot hold it. */
export const cssOf = (set: Look.Style, escapeComma = false): string | undefined => {
  if (typeof set.strokeWidth === "string") return undefined
  const out: Array<string> = []
  for (const [k, v] of Object.entries(set)) {
    if (v === undefined) continue
    const name = CSS[k]
    if (name === undefined) return undefined
    const s = `${name}:${Array.isArray(v) ? v.join(" ") : k === "strokeWidth" ? `${v}px` : v}`
    out.push(escapeComma ? s.replace(/,/g, "\\,") : s)
  }
  return out.length === 0 ? undefined : out.join(",")
}

/** The longest run at the end of a list that the text holds; the rest goes to front matter. */
export const tail = <A>(list: ReadonlyArray<A>, held: (a: A) => boolean): number => {
  let cut = list.length
  for (let a = list[cut - 1]; cut > 0 && a !== undefined && held(a); a = list[cut - 1]) cut--
  return cut
}

/** `classDef a,b css` as look rules: by class, or every part of `coll` for `default`. */
export const classDefs = (rest: string, coll: string, cx: { readonly report: Grammar.Report }): Array<Look.Rule> => {
  const [names = "", ...css] = rest.trim().split(/\s+/)
  const set = styleOf(css.join(" "), cx)
  return names.split(",").map((name) => ({ when: name === "default" ? { collection: coll } : { class: name }, set }))
}

/** The `classDef` or `style` line a look rule is, for a type whose styled parts are `coll`; `has` knows the ids. */
export const ruleLine = (r: Look.Rule, coll: string, has: (id: string) => boolean): string | undefined => {
  const css = cssOf(r.set)
  const w = r.when
  if (css === undefined || Object.keys(w).length !== 1) return undefined
  if (w.class !== undefined && /^[\p{L}\p{N}_-]+$/u.test(w.class) && w.class !== "default") {
    return `classDef ${w.class} ${css}`
  }
  if (w.collection === coll) return `classDef default ${css}`
  const [key = "", more] = w.ids ?? []
  const id = key.slice(coll.length + 1)
  return more === undefined && key.startsWith(`${coll}/`) && has(id) ? `style ${id} ${css}` : undefined
}

/** Look rules as lines where a tail of them can be, and the rest of `look:` for front matter. */
export const carry = (look: Look.Override | undefined, line: (r: Look.Rule) => string | undefined) => {
  const rules = look?.rules ?? []
  const cut = tail(rules, (r) => line(r) !== undefined)
  const { rules: _, ...rest } = look ?? {}
  const front = cut === 0 ? rest : { ...rest, rules: rules.slice(0, cut) }
  return {
    lines: rules.slice(cut).flatMap((r) => line(r) ?? []),
    look: Object.keys(front).length === 0 ? undefined : front
  }
}

/** Per-read mutable state held in a WeakMap keyed by `cx.state`. */
export const state = <S>(init: () => S): (cx: { readonly state: object }) => S => {
  const map = new WeakMap<object, S>()
  return (cx) => {
    let s = map.get(cx.state)
    if (s === undefined) map.set(cx.state, s = init())
    return s
  }
}

/** A catch-all statement line `{s:Rest}` handled by `read`. */
export const stmt = <M>(read: (text: string, cx: Grammar.Context<M>) => unknown): Grammar.Pattern<M> => ({
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v, cx) => (read(String(v["s"]), cx), m)
})

/** A `class ids names` line applying each comma-separated class name to each id. */
export const classLine = <M>(apply: (cx: Grammar.Context<M>, id: string, name: string) => unknown) =>
  rest<M>("class", (m, t, cx) => {
    const [ids = "", names = ""] = t.trim().split(/\s+/)
    for (const id of ids.split(",")) for (const name of names.split(",")) apply(cx, id.trim(), name)
    return m
  })

/** A `style ids css` line whose targets are resolved at `finish` time via `applyStyles`. */
export const deferStyle = <M>(styled: (cx: Grammar.Context<M>) => Array<readonly [string, Look.Style]>) =>
  rest<M>("style", (m, t, cx) => {
    const [ids = "", ...css] = t.trim().split(/\s+/)
    const set = styleOf(css.join(" "), cx)
    for (const id of ids.split(",")) styled(cx).push([id, set])
    return m
  })

/** Resolves deferred `style` entries against `keyOf`, reporting missing targets as lossy. */
export const applyStyles = (
  cx: { readonly report: Grammar.Report },
  styled: ReadonlyArray<readonly [string, Look.Style]>,
  rules: Array<Look.Rule>,
  keyOf: (id: string) => string | undefined
): void => {
  for (const [id, set] of styled) {
    const key = keyOf(id)
    if (key === undefined) lossy(cx, `the style of ${id} names no part`)
    else rules.push({ when: { ids: [key] }, set })
  }
}

/** A line kind read by hand from its rest: `classDef a fill:#f96`. */
export const rest = <M>(word: string, read: (model: M, rest: string, cx: Grammar.Context<M>) => M) => ({
  pattern: `${word} {rest:Rest}`,
  slots: {},
  read: (m: M, v: Grammar.Values, cx: Grammar.Context<M>) => read(m, String(v["rest"] ?? ""), cx)
})

/** A line a reader cannot take: the read fails with the line's place. */
export const fail = (what: string): never => {
  throw new Error(`expected ${what}`)
}

/** The header line, one of `words`: `classDiagram` or `classDiagram-v2`. */
export const header = <M>(...words: ReadonlyArray<string>): Grammar.Pattern<M> => ({
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: words } },
  read: (m) => m
})

/** `direction LR`, handed to `set` as the layout's direction. */
export const direction = <M>(set: (cx: Grammar.Context<M>, d: Layout.Direction) => unknown): Grammar.Pattern<M> => ({
  pattern: "direction {d:Word}",
  slots: { d: { _tag: "Word", of: ["TB", "TD", "BT", "LR", "RL"] } },
  read: (m, v, cx) => (set(cx, DIRECTIONS[String(v["d"])] ?? "TB"), m)
})

/** `classDef a,b css` and `style a,b css` as look rules on the parts of `coll`, put in `rules`. */
export const looks = <M>(
  coll: string,
  rules: (cx: Grammar.Context<M>) => Array<Look.Rule>,
  idOf: (id: string) => string = String
) => ({
  classDef: rest<M>("classDef", (m, t, cx) => (rules(cx).push(...classDefs(t, coll, cx)), m)),
  style: rest<M>("style", (m, t, cx) => {
    const [ids = "", ...css] = t.trim().split(/\s+/)
    const set = styleOf(css.join(" "), cx)
    for (const id of ids.split(",")) rules(cx).push({ when: { ids: [`${coll}/${idOf(id.trim())}`] }, set })
    return m
  })
})

type Fronted = Titled & { readonly layout?: Layout.Settings | undefined; readonly look?: Look.Override | undefined }
/**
 * Front matter for what a graph's lines don't carry: the title, a description of more than one line, the layout
 * but its direction and the rules `drop` says its lines write, and the look but the rules `classDef` and `style`
 * lines write for `coll`, whose ids `has` knows.
 */
export const front = (m: Fronted, coll: string, has: (id: string) => boolean, drop = (_: Layout.Rule) => false) => {
  const { direction: _, rules = [], ...layout } = m.layout ?? {}
  const kept = rules.filter((r) => !drop(r))
  const rest = kept.length === 0 ? layout : { ...layout, rules: kept }
  return {
    ...(m.title === undefined ? {} : { title: m.title }),
    ...(m.description?.includes("\n") === true ? { description: m.description } : {}),
    layout: Object.keys(rest).length === 0 ? undefined : rest,
    look: carry(m.look, (r) => ruleLine(r, coll, has)).look
  }
}

type Titled = { readonly title?: string | undefined; readonly description?: string | undefined }
/** `accTitle: ...`, the model's title. */
export const accTitle = <M extends Titled>(): Grammar.Pattern<M> => ({
  pattern: "accTitle:{t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, title: String(v["t"]).trim() })
})
/** `accDescr: ...` or `accDescr { ... }`, the model's description. */
export const accDescr = <M extends Titled>(): Grammar.Pattern<M> => ({
  pattern: "accDescr{t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, description: String(v["t"]).trim().replace(/^:|^\{([\s\S]*)\}$/, "$1").trim() })
})

/**
 * Lines as written, for a grammar whose blocks open with `{`: a `{` ends its piece and a `}` is a piece of its own
 * (`class A {+x}` is three), outside quotes; an `accDescr {` runs on to its `}`.
 */
export const braced = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    let t = raw[i] ?? ""
    const line = i + 1
    if (/^\s*accDescr\s*\{/.test(t)) {
      while (!t.includes("}") && i + 1 < raw.length) t += "\n" + raw[++i]
      out.push({ line, endLine: i + 1, text: t })
      continue
    }
    let [start, quoted] = [0, false]
    const push = (end: number) => {
      if (t.slice(start, end).trim() !== "") {
        out.push({ line, column: start + 1, endLine: line, text: t.slice(start, end) })
      }
      start = end
    }
    const split = (t.includes("{") || t.includes("}")) && !t.trimStart().startsWith("%%")
    for (let j = 0; split && j < t.length; j++) {
      const c = t.charAt(j)
      if (c === "\"") quoted = !quoted
      else if (!quoted && c === "{") push(j + 1)
      else if (!quoted && c === "}") {
        push(j)
        push(j + 1)
      }
    }
    push(t.length)
  }
  return out
}
