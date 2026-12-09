/**
 * The catalog (catalog.json) and the examples drawn: the gallery's entries, each row drawn where an example has its id
 * and planned where none does yet, then each example no row names. The catalog's order is the author's: it picks a
 * type's one-liner and orders a type's cards.
 */
import * as Array from "effect/Array"
import * as String from "effect/String"
import catalogRows from "../catalog.json" with { type: "json" }
import { altOf } from "../draw.ts"
import type { From } from "../Example.ts"
import type { Entry } from "../search.ts"
import type { Built } from "./examples.ts"

interface Row {
  readonly id: string
  readonly title: string
  readonly types: ReadonlyArray<string>
  readonly features: ReadonlyArray<string>
  readonly level: number
  readonly source: { readonly cite: string; readonly url?: string }
  readonly story: string
  readonly group: string
  readonly needs?: string
}

/** Capabilities a catalog row waits for that the library has now: such a row is planned, not blocked. */
const met: ReadonlySet<string> = new Set(["CSV reader", "a capability not built"])

const fromOf = (cite: string): From =>
  /^own:/i.test(cite)
    ? "own"
    : /\b(RFC|W3C|WHATWG|ECMA|IETF|ISO|IEEE|Unicode|NIST|FIPS|OMG|BPMN)\b/.test(cite)
    ? "spec"
    : /\b(data|dataset|CSV|census|survey|NOAA|USGS|OpenStreetMap|Wikidata)\b/i.test(cite)
    ? "data"
    : "docs"

const planned = (r: Row): Entry => {
  const from = fromOf(r.source.cite)
  return {
    id: r.id,
    title: r.title,
    types: Array.map(r.types, (t) => (t === "git" ? "gitgraph" : t === "quadrantChart" ? "quadrant" : t)),
    features: r.features,
    level: r.level,
    from,
    // Own rows cite paths on main, which the rewrite moved: the source is the library's repository.
    cite: from === "own" ? "The library's own repository" : r.source.cite,
    ...(r.source.url === undefined ? {} : { url: r.source.url }),
    story: r.story,
    drawn: false,
    ...(r.needs === undefined || met.has(r.needs) ? {} : { needs: r.needs })
  }
}

/** The most of a text a card's head shows: its first six lines, cut to this many characters when they run longer. */
const headChars = 300
const headOf = (text: string): string => {
  const six = Array.join(Array.take(String.split(text, "\n"), 6), "\n")
  return six.length <= headChars ? six : `${String.trimEnd(String.slice(six, 0, headChars - 1))}…`
}

const drawnEntry = (b: Built): Entry => {
  const e = b.example
  const scene = b.at[0]!.drawn.scene
  return {
    id: e.id,
    title: e.title,
    types: e.types,
    features: e.features,
    level: e.level,
    from: e.source.from,
    cite: e.source.cite,
    ...(e.source.url === undefined ? {} : { url: e.source.url }),
    story: e.story,
    drawn: true,
    head: headOf(e.text),
    size: [Math.round(scene.width), Math.round(scene.height)],
    alt: altOf(b.prepared)
  }
}

/** The examples drawn and the catalog's rows. */
export interface Catalog {
  /** Every example drawn, in order (examples.ts). */
  readonly built: ReadonlyArray<Built>
  /** Each example drawn, by id. */
  readonly byId: ReadonlyMap<string, Built>
  /** The catalog's rows. */
  readonly rows: ReadonlyArray<Row>
  /** The gallery's entries: every row, drawn or planned, then every example no row names. */
  readonly entries: ReadonlyArray<Entry>
  /** An example's place in the catalog's order; past the last row for an example no row names. */
  readonly place: (b: Built) => number
  /** Each row's group, by id: a type's name, "Custom types", or a feature's. */
  readonly groupOf: ReadonlyMap<string, string>
}

export const catalogOf = (built: ReadonlyArray<Built>): Catalog => {
  const byId = new Map(Array.map(built, (b) => [b.example.id, b] as const))
  // `character-recast` is out (the user: no "save as cast member"): it is not drawn, and not listed as planned either.
  const rows = Array.filter(catalogRows as ReadonlyArray<Row>, (r) => r.id !== "character-recast")
  const named: ReadonlySet<string> = new Set(Array.map(rows, (r) => r.id))
  const index = new Map(Array.map(rows, (r, i) => [r.id, i] as const))
  return {
    built,
    byId,
    rows,
    entries: Array.appendAll(
      Array.map(rows, (r) => {
        const b = byId.get(r.id)
        return b === undefined ? planned(r) : drawnEntry(b)
      }),
      Array.map(Array.filter(built, (b) => !named.has(b.example.id)), drawnEntry)
    ),
    place: (b) => index.get(b.example.id) ?? rows.length,
    groupOf: new Map(Array.map(rows, (r) => [r.id, r.group] as const))
  }
}
