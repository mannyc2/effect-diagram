/**
 * The gallery's search, shared by the server render and the island that hydrates it: one field of free words plus
 * `type:` `from:` `feature:` `level:` `is:`, facets whose counts are the query without that facet, and the order
 * results come in. Plain functions over plain entries.
 */
import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Struct from "effect/Struct"

/** A gallery entry: a drawn example, or a catalog row not drawn yet. */
export const Entry = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** Type keys (`gitgraph`), or the catalog's words for many types (`all 33`, `any`). */
  types: Schema.Array(Schema.String),
  features: Schema.Array(Schema.String),
  level: Schema.Finite,
  from: Schema.String,
  cite: Schema.String,
  url: Schema.optionalKey(Schema.String),
  story: Schema.String,
  drawn: Schema.Boolean,
  /** What a planned entry waits for, when it needs a capability the library lacks. */
  needs: Schema.optionalKey(Schema.String),
  /** A drawn entry's first lines of text, for the view that shows text beside the drawing. */
  head: Schema.optionalKey(Schema.String),
  /** The thumbnail's size: the drawing at 390 px. */
  size: Schema.optionalKey(Schema.Tuple([Schema.Finite, Schema.Finite])),
  /**
   * The thumbnail's alt text: the first sentence of the drawing's `Diagram.describe`, at most 125 characters, from
   * the build (draw.ts `altOf`). The example's page keeps the whole description.
   */
  alt: Schema.optionalKey(Schema.String)
})
export type Entry = typeof Entry.Type

export const facets = ["type", "from", "feature", "level", "is"] as const
export type Facet = (typeof facets)[number]

export interface Query {
  readonly words: ReadonlyArray<string>
  readonly picked: Readonly<Partial<Record<Facet, string>>>
}

/** Free words and `facet:value` tokens; a facet named twice keeps the last. */
export const parse = (q: string): Query => {
  const words: Array<string> = []
  const picked: Partial<Record<Facet, string>> = {}
  for (const token of Array.filter(String.split(String.toLowerCase(q), /\s+/), (t) => t !== "")) {
    const m = /^(type|from|feature|level|is):(.+)$/.exec(token)
    if (m !== null) picked[m[1] as Facet] = m[2]!
    else words.push(String.replace(token, /["'“”]/g, ""))
  }
  return { words, picked }
}

/** The query's facets with the field's own over the facet buttons', so typing `type:pie` wins. */
export const merge = (q: string, buttons: Readonly<Partial<Record<Facet, string | undefined>>>): Query => {
  const parsed = parse(q)
  const picked: Partial<Record<Facet, string>> = {}
  for (const f of facets) {
    const v = parsed.picked[f] ?? buttons[f]
    if (v !== undefined && v !== "") picked[f] = v
  }
  return { words: parsed.words, picked }
}

const hay = (e: Entry) =>
  String.toLowerCase(`${e.title} ${Array.join(e.types, " ")} ${Array.join(e.features, " ")} ${e.story} ${e.cite}`)

const facetOf = (e: Entry, f: Facet): ReadonlyArray<string> =>
  f === "type"
    ? e.types
    : f === "from"
    ? [e.from]
    : f === "feature"
    ? e.features
    : f === "level"
    ? [globalThis.String(e.level)]
    : [e.drawn ? "drawn" : "planned"]

/** How well an entry answers the words (higher is better), or -1 when a word is missing. */
const score = (e: Entry, words: ReadonlyArray<string>): number => {
  let s = 0
  const all = hay(e)
  const title = String.toLowerCase(e.title)
  for (const w of words) {
    if (!String.includes(all, w)) return -1
    s += (String.includes(title, w) ? 6 : 0) + (e.types.includes(w) ? 5 : 0) + 1
  }
  return s + (e.drawn ? 2 : 0)
}

/** The entries a query keeps, best first; `skip` leaves one facet out, for that facet's counts. */
export const results = (entries: ReadonlyArray<Entry>, query: Query, skip?: Facet): ReadonlyArray<Entry> => {
  const kept: Array<{ e: Entry; s: number; i: number }> = []
  Array.forEach(entries, (e, i) => {
    for (const f of facets) {
      const v = query.picked[f]
      if (f !== skip && v !== undefined && !facetOf(e, f).includes(v)) return
    }
    const s = score(e, query.words)
    if (s >= 0) kept.push({ e, s, i })
  })
  kept.sort((a, b) => b.s - a.s || Number(b.e.drawn) - Number(a.e.drawn) || a.i - b.i)
  return Array.map(kept, (k) => k.e)
}

/** Each value of a facet with how many entries the query would keep with it picked. */
export const counts = (entries: ReadonlyArray<Entry>, query: Query, f: Facet): ReadonlyMap<string, number> => {
  const out = new Map<string, number>()
  for (const e of results(entries, query, f)) for (const v of facetOf(e, f)) out.set(v, (out.get(v) ?? 0) + 1)
  return out
}

export const isFiltered = (query: Query): boolean => query.words.length > 0 || Struct.keys(query.picked).length > 0
