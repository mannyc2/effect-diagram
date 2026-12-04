/**
 * The plain half of `Part`: element keys, JSON Pointer tokens, the selector test, deep equality and the nearest id,
 * with no Schema and no Effect, so Schema-free drawings, drags and plain patches key parts the way the catalog does.
 */
import type * as Schema from "effect/Schema"
import type * as Part from "../Part.ts"

/** A collection as plain code needs it: its key, its id field, and an edge's two end fields when it has both. */
export interface Coll {
  readonly key: string
  readonly id: string
  readonly ends?: readonly [from: string, to: string] | undefined
}

export type Rec = { readonly [key: string]: unknown }

/** A path inside an element or a document: keys and array indexes. */
export type Path = ReadonlyArray<string | number>

export const isRec = (u: unknown): u is Rec => typeof u === "object" && u !== null && !Array.isArray(u)

export const isStrings = (u: unknown): u is ReadonlyArray<string> =>
  Array.isArray(u) && u.every((x) => typeof x === "string")

/** A JSON value as JsonPatch takes it; an object's undefined values count as absent keys, as they do in JSON text. */
export const isJson = (u: unknown): u is Schema.Json => {
  if (u === null || typeof u === "string" || typeof u === "number" || typeof u === "boolean") return true
  if (Array.isArray(u)) return u.every(isJson)
  return isRec(u) && Object.values(u).every((v) => v === undefined || isJson(v))
}

/** A value for a patch: itself when it is JSON, null for nothing, else its text (a bigint literal). */
export const toJson = (u: unknown): Schema.Json => (isJson(u) ? u : u === undefined ? null : String(u))

const cache = /*#__PURE__*/ new WeakMap<Part.Catalog, ReadonlyArray<Coll>>()

/** A catalog's collections with their end fields: the `end: "from"` and `end: "to"` sites on an element's own fields. */
export const collsOf = (catalog: Part.Catalog): ReadonlyArray<Coll> => {
  const known = cache.get(catalog)
  if (known !== undefined) return known
  const out = catalog.collections.map((c): Coll => {
    const end = (which: "from" | "to") =>
      catalog.refs.find((r) => r.from === c.key && r.end === which && r.at.length === 1)?.at[0]
    const from = end("from")
    const to = end("to")
    return { key: c.key, id: c.id, ends: from !== undefined && to !== undefined ? [from, to] : undefined }
  })
  cache.set(catalog, out)
  return out
}

/** Each element's key: its id; else `from->to` when both ends are set (`#2` for a repeat); else `#index`. */
export const keysOf = (elements: ReadonlyArray<unknown>, coll: Coll): Array<string> => {
  const out = new Array<string>(elements.length)
  const seen = new Map<string, number>()
  for (let i = 0; i < elements.length; i++) {
    const e = elements[i]
    const r: Rec = isRec(e) ? e : {}
    const [from, to] = coll.ends === undefined ? [] : [r[coll.ends[0]], r[coll.ends[1]]]
    const id = r[coll.id]
    if (typeof id === "string") out[i] = id
    else if (typeof from === "string" && typeof to === "string") {
      const base = `${from}->${to}`
      const n = (seen.get(base) ?? 0) + 1
      seen.set(base, n)
      out[i] = n === 1 ? base : `${base}#${n}`
    } else out[i] = `#${i}`
  }
  return out
}

export const escape = (token: string): string => token.replace(/~/g, "~0").replace(/\//g, "~1")

export const tokens = (pointer: string): Array<string> =>
  pointer === "" ? [] : pointer.slice(1).split("/").map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"))

export const pointer = (parts: ReadonlyArray<string | number>): string =>
  parts.map((p) => "/" + escape(String(p))).join("")

/**
 * Every element's token in a pointer: its key where that names it (the first of equal keys), else its index. Ids win
 * when a pointer resolves, so a written index could name a part whose id is that number; a key cannot.
 */
export const tokensOf = (keys: ReadonlyArray<string>): Array<string | number> => {
  const first = new Map<string, number>()
  keys.forEach((k, i) => first.has(k) || first.set(k, i))
  return keys.map((k, i) => (first.get(k) === i ? k : i))
}

/**
 * An index path as the pointer that names the same place in `doc`: a collection element's index becomes its token,
 * and an `add` at the end becomes `-`. Patches written this way survive ids that are numbers, and problems point
 * this way. `memo` keeps each collection's tokens across calls on one document.
 */
export const tokenPath = (
  colls: ReadonlyArray<Coll>,
  doc: unknown,
  path: ReadonlyArray<PropertyKey>,
  add = false,
  memo?: Map<unknown, Path>
): string => {
  const parts = path.map((p) => (typeof p === "number" ? p : String(p)))
  const [head, index, ...rest] = parts
  const coll = colls.find((c) => c.key === head)
  const elements = isRec(doc) ? doc[String(head)] : undefined
  if (coll === undefined || typeof index !== "number" || !Array.isArray(elements)) return pointer(parts)
  if (add && rest.length === 0 && index >= elements.length) return pointer([coll.key, "-"])
  const tokens = memo?.get(elements) ?? tokensOf(keysOf(elements, coll))
  memo?.set(elements, tokens)
  return pointer([coll.key, tokens[index] ?? index, ...rest])
}

/**
 * The index path of an id-pointer against `doc`. Ids win: a token that is a part's key is that part, a number or `-`
 * that is no key is an index. A path outside the collections is returned as it is; undefined when a part is missing.
 */
export const resolvePath = (colls: ReadonlyArray<Coll>, doc: unknown, path: string): string | undefined => {
  const [head = "", token, ...rest] = tokens(path)
  if (token === undefined || !colls.some((c) => c.key === head)) return path
  const i = indexOf(colls, doc, head, token)
  if (i >= 0) return pointer([head, i, ...rest])
  return token === "-" || /^\d+$/.test(token) ? path : undefined
}

/** The value at a path, undefined when the path leaves the document. */
export const valueAt = (doc: unknown, path: ReadonlyArray<PropertyKey>): unknown =>
  path.reduce<unknown>(
    (at, k) => ((isRec(at) || Array.isArray(at)) && Object.hasOwn(at, k) ? Reflect.get(at, k) : undefined),
    doc
  )

/** Every value a ref site's path reaches in one element, with its concrete path (`"*"` expands over an array). */
export const reach = (value: unknown, at: ReadonlyArray<string>, path: Path = []): Array<readonly [Path, unknown]> => {
  const [head, ...rest] = at
  if (head === undefined) return [[path, value]]
  if (head === "*") return Array.isArray(value) ? value.flatMap((v, i) => reach(v, rest, [...path, i])) : []
  return isRec(value) && Object.hasOwn(value, head) ? reach(value[head], rest, [...path, head]) : []
}

/** A collection's elements in a document, or none. */
export const elementsOf = (doc: unknown, key: string): ReadonlyArray<unknown> => {
  const elements = isRec(doc) ? doc[key] : undefined
  return Array.isArray(elements) ? elements : []
}

/**
 * A count and the word for what it counts, the one for 1 and the other for any other number, both given as ICU plural
 * messages give them, so no plural is made from its singular: `counted(1, "section", "sections")` is "1 section",
 * `counted(0, "category", "categories")` "0 categories". Each type's `describe` counts with it, as the catalog's
 * words do.
 */
export const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** The index of part `id` in collection `key`, -1 when there is none. */
export const indexOf = (colls: ReadonlyArray<Coll>, doc: unknown, key: string, id: string): number => {
  const coll = colls.find((c) => c.key === key)
  return coll === undefined ? -1 : keysOf(elementsOf(doc, key), coll).indexOf(id)
}

/** Every value at the catalog's reference sites: the site, the element and its index, the path in it, the value. */
export const references = (refs: ReadonlyArray<Part.RefSite>, doc: unknown) =>
  refs.flatMap((site) =>
    elementsOf(doc, site.from).flatMap((e, i) => reach(e, site.at).map(([path, v]) => ({ site, e, i, path, v })))
  )

/**
 * Orders index paths so that removing them in turn never moves one still to come: later and deeper first. It is a
 * total order (keys compare as text), so a sort over several collections stays correct.
 */
export const descending = (a: Path, b: Path): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i]
    const y = b[i]
    if (x !== y) return typeof x === "number" && typeof y === "number" ? y - x : String(x) < String(y) ? 1 : -1
  }
  return b.length - a.length
}

/** Deep equality over JSON values; key order does not matter, and an undefined value is an absent key. */
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (!isRec(a) || !isRec(b)) return false
  const keys = Object.keys(a).filter((k) => a[k] !== undefined)
  return keys.length === Object.keys(b).filter((k) => b[k] !== undefined).length && keys.every((k) => same(a[k], b[k]))
}

/** The selector shape `Part.Select` decodes to, as plain data. */
export interface Selector {
  readonly type?: string | undefined
  readonly collection?: string | undefined
  readonly role?: string | undefined
  readonly ids?: ReadonlyArray<string> | undefined
  readonly class?: string | undefined
  readonly where?: { readonly [field: string]: Test } | undefined
  readonly state?: string | undefined
}

export type Test =
  | { readonly is: unknown }
  | { readonly in: ReadonlyArray<unknown> }
  | { readonly from?: number | undefined; readonly to?: number | undefined }

const passes = (value: unknown, test: Test): boolean => {
  if ("is" in test) return same(value, test.is)
  if ("in" in test) return test.in.some((v) => same(value, v))
  return typeof value === "number" && (test.from === undefined || value >= test.from) &&
    (test.to === undefined || value <= test.to)
}

/** Whether a selector picks one element (`role` and `state` narrow marks, not parts, so they are ignored here). */
export const picks = (selector: Selector, type: string, collection: string, key: string, element: unknown): boolean => {
  if (selector.type !== undefined && selector.type !== type) return false
  if (selector.collection !== undefined && selector.collection !== collection) return false
  if (selector.ids !== undefined && !selector.ids.includes(key) && !selector.ids.includes(`${collection}/${key}`)) {
    return false
  }
  if (!isRec(element)) return selector.class === undefined && selector.where === undefined
  const own = element["class"]
  if (selector.class !== undefined && (typeof own !== "string" || !own.split(/\s+/).includes(selector.class))) {
    return false
  }
  for (const [field, test] of Object.entries(selector.where ?? {})) if (!passes(element[field], test)) return false
  return true
}

/** The parts a selector picks in a model, in model order. */
export const selectIn = (model: unknown, colls: ReadonlyArray<Coll>, selector: Selector, type: string) => {
  const out: Array<{ readonly collection: string; readonly id: string }> = []
  for (const coll of colls) {
    const elements = elementsOf(model, coll.key)
    keysOf(elements, coll).forEach((key, i) =>
      picks(selector, type, coll.key, key, elements[i]) && out.push({ collection: coll.key, id: key })
    )
  }
  return out
}

/**
 * Edit distance, for "the nearest id" in fixes: insertions, deletions, substitutions and swaps of two neighbours, one
 * edit each (the optimal string alignment distance, as rustc's suggestions count), so `lasw` is one edit from `laws`.
 */
export const distance = (a: string, b: string): number => {
  let [last, row] = [new Array<number>(), Array.from({ length: b.length + 1 }, (_, i) => i)]
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      const sub = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
      const swap = a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? (last[j - 2] ?? 0) + 1 : sub
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, sub, swap))
    }
    ;[last, row] = [row, next]
  }
  return row[b.length] ?? 0
}

/**
 * `near` when it is within `most` edits of `name`, by default a third of the name's length and at least one (the
 * reach of rustc's suggestions), else undefined: a far name is a guess, not a fix.
 */
export const inReach = (name: string, near: string | undefined, most = Math.max(1, Math.floor(name.length / 3))) =>
  near !== undefined && distance(name, near) <= most ? near : undefined

/** The nearest candidate by edit distance, ties to the first; `avoid` loses ties; undefined when there are none. */
export const nearest = (to: string, candidates: Iterable<string>, avoid?: string): string | undefined => {
  let best: string | undefined
  let score = Infinity
  for (const c of candidates) {
    const d = distance(to, c) + (c === avoid ? 0.5 : 0)
    if (d < score) [best, score] = [c, d]
  }
  return best
}
