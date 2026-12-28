/**
 * The plain half of `Part`: element keys, JSON Pointer tokens, the selector test, deep equality and the nearest id,
 * with no Schema values and no effects, so Schema-free drawings, drags and plain patches key parts the way the catalog
 * does.
 */
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import type { Catalog, Keying, RefSite } from "./ref.ts"
import * as Ref from "./ref.ts"

export { isIndex, isPointer, parsePointer, pointer } from "./ref.ts"

/** Plain error text from an unknown thrown value. */
export const errorMessage = (u: unknown): string => (u instanceof Error ? u.message : globalThis.String(u))

/** A collection as plain code needs it: its key, its id field, and an edge's two end fields when it has both. */
export interface Coll extends Keying {
  readonly id: string
}

export type Rec = { readonly [key: string]: unknown }
type Colls = ReadonlyArray<Coll>
type PropPath = ReadonlyArray<PropertyKey>

/** A path inside an element or a document: keys and array indexes. */
export type Path = ReadonlyArray<string | number>

/** Plain or null-prototype object (excludes arrays, Map, Set, Date, RegExp and class instances). */
export const isRec = (u: unknown): u is Rec => {
  if (typeof u !== "object" || u === null) return false
  const p: unknown = Object.getPrototypeOf(u)
  return p === Object.prototype || p === null
}

export const isStrings = (u: unknown): u is ReadonlyArray<string> =>
  Array.isArray(u) && Array.every(u, (x) => typeof x === "string")

/** A record with only its keys that hold a value: an undefined value is an absent key, as in JSON text. */
export const present = (r: Rec): Rec => Record.filter(r, (v) => v !== undefined)

const isJsonIn = (u: unknown, inside: ReadonlyArray<unknown>): boolean => {
  if (u === null || typeof u === "string" || typeof u === "boolean") return true
  if (typeof u === "number") return Number.isFinite(u)
  const values = Array.isArray(u) ? u : isRec(u) ? Array.filter(Record.values(u), (v) => v !== undefined) : undefined
  return values !== undefined && !inside.includes(u) && Array.every(values, (v) => isJsonIn(v, [...inside, u]))
}

/** A finite, acyclic JSON value as JsonPatch takes it; an object's undefined values count as absent keys. */
export const isJson = (u: unknown): u is Schema.Json => isJsonIn(u, [])

/** A value for a patch: itself when it is JSON, null for nothing, else its text (a bigint literal). */
export const toJson = (u: unknown): Schema.Json => (isJson(u) ? u : u === undefined ? null : globalThis.String(u))

/** A Schema AST's top-level `diagram/collection` arrays, each with its key. */
export const collectionsIn = (
  ast: SchemaAST.AST,
  seen = new Set<SchemaAST.AST>()
): Array<{ readonly key: string; readonly array: SchemaAST.Arrays }> => {
  const arrayOf = (t: SchemaAST.AST): Option.Option<SchemaAST.Arrays> => {
    if (SchemaAST.isSuspend(t)) return arrayOf(t.thunk())
    if (SchemaAST.isUnion(t)) return Array.findFirst(t.types, arrayOf)
    return SchemaAST.isArrays(t) && t.annotations?.["diagram/collection"] !== undefined ? Option.some(t) : Option.none()
  }
  if (seen.has(ast)) return []
  seen.add(ast)
  if (SchemaAST.isSuspend(ast)) return collectionsIn(ast.thunk(), seen)
  if (SchemaAST.isUnion(ast)) return Array.flatMap(ast.types, (t) => collectionsIn(t, seen))
  return Array.flatMap(
    SchemaAST.isObjects(ast) ? ast.propertySignatures : [],
    ({ name, type }) => Array.map(Option.toArray(arrayOf(type)), (array) => ({ key: globalThis.String(name), array }))
  )
}

/** A catalog's collections with their end fields: the `end: "from"` and `end: "to"` sites on an element's own fields. */
export const collsOf: (catalog: Catalog) => Colls = /*#__PURE__*/ memoize((catalog: Catalog): Colls =>
  Array.map(catalog.collections, ({ id, key }): Coll => {
    const ends = Ref.fieldRefs(catalog, key)
    const end = (which: "from" | "to") => Option.map(Array.findFirst(ends, (r) => r.end === which), (r) => r.field)
    return { key, id, ends: Option.getOrUndefined(Option.all([end("from"), end("to")])) }
  })
)

/**
 * Each element's key as its `Keying` gives it: its id; else `from->to` when both ends are set (`from->to#2` for a
 * repeat); else `#index`. A drawing keys its parts with it, as the catalog does.
 */
export const keysOf = (elements: ReadonlyArray<unknown>, coll: Keying): Array<string> => {
  const seen = new Map<string, number>()
  const field = coll.id ?? "id"
  return Array.map(elements, (e, i) => {
    const r = isRec(e) ? e : undefined
    const id = r?.[field]
    if (typeof id === "string") return id
    const from = coll.ends && r?.[coll.ends[0]]
    const to = coll.ends && r?.[coll.ends[1]]
    if (typeof from !== "string" || typeof to !== "string") return `#${i}`
    const base = `${from}->${to}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base}#${n}`
  })
}

/** How `colls` keys collection `key`, when it is one of them. */
export const collOf = <C extends Keying>(colls: ReadonlyArray<C>, key: string): C | undefined =>
  Option.getOrUndefined(Array.findFirst(colls, (c) => c.key === key))

/** A collection's elements in a model, in order; none when the model holds no such list. */
export const elementsOf = (doc: unknown, key: string): ReadonlyArray<unknown> =>
  isRec(doc) && Array.isArray(doc[key]) ? doc[key] : []

/** The index of part `id` in collection `key`, keyed as `colls` key it; -1 when there is none. */
export const indexOf = (colls: ReadonlyArray<Keying>, doc: unknown, key: string, id: string): number => {
  const coll = collOf(colls, key)
  return coll === undefined ? -1 : keysOf(elementsOf(doc, key), coll).indexOf(id)
}

export const tokens = (pointer: string): Array<string> => Ref.parsePointer(pointer) ?? []

/**
 * Each element's token in an id-pointer, from the keys `keysOf` gives: its key where that names it (the first of equal keys), else its index —
 * prefixed with `#` when another part's id is that number, so numeric ids cannot hijack index-fallback pointers.
 */
export const tokensOf = (keys: ReadonlyArray<string>): Array<string | number> => {
  const first = new Map<string, number>()
  Array.forEach(keys, (k, i) => {
    if (!first.has(k)) first.set(k, i)
  })
  return Array.map(keys, (k, i) => {
    if (first.get(k) === i) return k
    let t: string | number = i
    while (first.has(globalThis.String(t))) t = `#${t}`
    return t
  })
}

/**
 * An index path as the pointer that names the same place in `doc`: a collection element's index becomes its token,
 * and an `add` at the end becomes `-`. Patches written this way survive ids that are numbers, and problems point
 * this way. `memo` keeps each collection's tokens across calls on one document.
 */
export const tokenPath = (colls: Colls, doc: unknown, path: PropPath, add = false, memo?: Map<unknown, Path>) => {
  const parts = Array.map(path, (p) => (typeof p === "number" ? p : globalThis.String(p)))
  const [head, index, ...rest] = parts
  const coll = collOf(colls, globalThis.String(head))
  if (coll === undefined || typeof index !== "number") return Ref.pointer(parts)
  const elements = elementsOf(doc, coll.key)
  const keys = () => keysOf(elements, coll)
  // The end is named as one more part keyed `-` would be: `-`, unless a part has that key.
  if (add && rest.length === 0 && index >= elements.length) {
    return Ref.pointer([coll.key, tokensOf([...keys(), "-"])[elements.length] ?? index])
  }
  const tokens = memo?.get(elements) ?? tokensOf(keys())
  memo?.set(elements, tokens)
  return Ref.pointer([coll.key, tokens[index] ?? index, ...rest])
}

/** The value at one key of a record or one index of an array, undefined when it holds none of its own there. */
const child = (at: unknown, k: PropertyKey): unknown => {
  if (typeof k === "symbol") return undefined
  const key = globalThis.String(k)
  if (Array.isArray(at)) return Ref.isIndex(key) ? at[Number(key)] : undefined
  return isRec(at) && Record.has(at, key) ? at[key] : undefined
}

/** The value at a path of keys and indexes; undefined where the path leaves the model. */
export const valueAt = (doc: unknown, path: PropPath): unknown => Array.reduce(path, doc, child)

/**
 * A model without the keys at these paths; an item of a list stays. Each list and record on the way is copied once,
 * however many paths go through it, and what none goes through is kept as it is.
 */
export const unset = (doc: unknown, paths: ReadonlyArray<PropPath>): unknown => {
  const under = Array.groupBy(paths, ([head]) => globalThis.String(head))
  const at = (key: string | number) => Option.getOrElse(Record.get(under, `${key}`), () => [])
  const inner = (v: unknown, key: string | number): unknown => {
    const rest = Array.filter(Array.map(at(key), (path) => Array.drop(path, 1)), (path) => path.length > 0)
    return rest.length === 0 ? v : unset(v, rest)
  }
  if (Array.isArray(doc)) return Array.map(doc, inner)
  if (!isRec(doc)) return doc
  return Record.map(Record.filter(doc, (_, key) => !Array.some(at(key), (path) => path.length === 1)), inner)
}

/** Whether every token that meets an array is a place in one: an index, or `-` for the end. */
const placed = (doc: unknown, parts: ReadonlyArray<string>): boolean =>
  Array.every(parts, (t, i) => t === "-" || Ref.isIndex(t) || !Array.isArray(valueAt(doc, Array.take(parts, i))))

/**
 * The index path of an id-pointer against `doc`. Ids win: a token that is a part's key is that part, a strict RFC 6901
 * index, `#index` (collision-safe fallback), or `-` that is no key is an index. Invalid pointers or missing parts give
 * `undefined`.
 */
export const resolvePath = (colls: Colls, doc: unknown, path: string): string | undefined => {
  const parts = Ref.parsePointer(path)
  if (parts === undefined) return undefined
  const [head = "", token, ...rest] = parts
  if (token === undefined || collOf(colls, head) === undefined) return placed(doc, parts) ? path : undefined
  const elements = elementsOf(doc, head)
  const found = indexOf(colls, doc, head, token)
  const bare = String.replace(token, /^#+(?=\d)/, "")
  if (found < 0 && bare !== token && Number(bare) > elements.length) return undefined
  const at = [found < 0 ? bare : `${found}`, ...rest]
  return placed(elements, at) ? Ref.pointer([head, ...at]) : undefined
}

/** Every value a ref site's path reaches in one element, with its concrete path (`"*"` expands over arrays and records). */
const reach = (value: unknown, at: ReadonlyArray<string>, path: Path = []): Array<readonly [Path, unknown]> => {
  const [head, ...rest] = at
  if (head === undefined) return [[path, value]]
  if (head === "*") {
    if (Array.isArray(value)) return Array.flatMap(value, (v, i) => reach(v, rest, [...path, i]))
    if (isRec(value)) return Array.flatMap(Record.toEntries(value), ([k, v]) => reach(v, rest, [...path, k]))
    return []
  }
  return isRec(value) && Record.has(value, head) ? reach(value[head], rest, [...path, head]) : []
}

/** Every value at the catalog's reference sites: the site, the element and its index, the path in it, the value. */
export const references = (refs: ReadonlyArray<RefSite>, doc: unknown) =>
  Array.flatMap(refs, (site) =>
    Array.flatMap(
      elementsOf(doc, site.from),
      (e, i) => Array.map(reach(e, site.at), ([path, v]) => ({ site, e, i, path, v }))
    ))

/** One step of a path: indices by number, keys as text, every key before every index. */
const byStep: Order.Order<string | number> = (x, y) =>
  typeof x === "number"
    ? (typeof y === "number" ? Order.Number(x, y) : 1)
    : (typeof y === "number" ? -1 : Order.String(x, y))

/**
 * Orders index paths so that removing them in turn never moves one still to come: later and deeper first. It is a
 * total order (keys compare as text), so a sort over several collections stays correct.
 */
export const descending: Order.Order<Path> = /*#__PURE__*/ Order.flip(/*#__PURE__*/ Order.Array(byStep))

/** `same`, with each pair being compared kept in `open`: a pair met again inside itself is taken as the same. */
const eq = (a: unknown, b: unknown, open: ReadonlyArray<readonly [unknown, unknown]>): boolean => {
  if (Object.is(a, b) || a === b) return true
  if (a instanceof Date) return b instanceof Date && Object.is(a.getTime(), b.getTime())
  if (a instanceof RegExp) return b instanceof RegExp && `${a}` === `${b}`
  if (Array.some(open, ([x, y]) => x === a && y === b)) return true
  const inner = (x: unknown, y: unknown) => eq(x, y, [...open, [a, b]])
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && Array.every(a, (x, i) => inner(x, b[i]))
  if (a instanceof Map) {
    return b instanceof Map && a.size === b.size && Array.every([...a], ([k, v]) => b.has(k) && inner(v, b.get(k)))
  }
  if (a instanceof Set) return b instanceof Set && a.size === b.size && Array.every([...a], (v) => b.has(v))
  if (!isRec(a) || !isRec(b)) return false
  const mine = present(a)
  const theirs = present(b)
  return Record.size(mine) === Record.size(theirs) &&
    Record.every(mine, (v, k) => Record.has(theirs, k) && inner(v, theirs[k]))
}

/** Deep equality over plain records, arrays, Map, Set, Date and RegExp; guards cycles and treats undefined as absent. */
export const same = (a: unknown, b: unknown): boolean => eq(a, b, [])

/** The selector shape `Part.Select` decodes to, as plain data. */
export interface Selector {
  readonly type?: string | undefined
  readonly collection?: string | undefined
  readonly role?: string | undefined
  readonly ids?: ReadonlyArray<string> | undefined
  readonly class?: string | undefined
  readonly where?: { readonly [field: string]: Test } | undefined
}

type Test =
  | { readonly is: unknown }
  | { readonly in: ReadonlyArray<unknown> }
  | { readonly from?: number | undefined; readonly to?: number | undefined }

/** A key the test only inherits (a polluted prototype) makes it fail, never pass. */
const passes = (value: unknown, test: Test): boolean => {
  if ("is" in test) return Record.has(test, "is") && same(value, test.is)
  if ("in" in test) return Record.has(test, "in") && Array.some(test.in, (v) => same(value, v))
  const { from = -Infinity, to = Infinity } = test
  return (test.from !== undefined || test.to !== undefined) && typeof value === "number" && Number.isFinite(value) &&
    from <= value && value <= to
}

/** Whether a selector picks one element (`role` narrows marks, not parts, so it is ignored here). */
export const picks = (selector: Selector, type: string, collection: string, key: string, element: unknown): boolean => {
  const { class: name, ids, where } = selector
  const own = child(element, "class")
  return (selector.type === undefined || selector.type === type) &&
    (selector.collection === undefined || selector.collection === collection) &&
    (ids === undefined || ids.includes(key) || ids.includes(Ref.key({ collection, id: key }))) &&
    (name === undefined || (name !== "" && typeof own === "string" && String.split(own, /\s+/).includes(name))) &&
    (where === undefined ||
      (isRec(element) && Array.every(Record.toEntries(where), ([field, test]) => passes(child(element, field), test))))
}

/** The parts a selector picks in a model, in model order. */
export const selectIn = (model: unknown, colls: ReadonlyArray<Coll>, selector: Selector, type: string) =>
  Array.flatMap(colls, (coll) => {
    const elements = elementsOf(model, coll.key)
    return Array.flatMap(
      keysOf(elements, coll),
      (id, i) => picks(selector, type, coll.key, id, elements[i]) ? [{ collection: coll.key, id }] : []
    )
  })

/**
 * Two texts, the shorter first, without what both begin with and both end with, which costs no edit: ids are often
 * paths.
 */
const apart = (one: string, other: string): readonly [string, string] => {
  const [a, b] = one.length < other.length ? [one, other] : [other, one]
  let from = 0
  while (from < a.length && a[from] === b[from]) from++
  let to = 0
  while (to < a.length - from && a[a.length - 1 - to] === b[b.length - 1 - to]) to++
  return [String.slice(a, from, a.length - to), String.slice(b, from, b.length - to)]
}

/** The edits between two texts no further than `cap` apart in length; past `cap`, one more than it. */
const edits = (a: string, b: string, cap: number): number => {
  let last: Array<number> = []
  let row: Array<number> = Array.makeBy(b.length + 1, (i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    let low = i
    for (let j = 1; j <= b.length; j++) {
      const sub = (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)
      const swap = a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? (last[j - 2] ?? 0) + 1 : sub
      const v = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, sub, swap)
      next.push(v)
      if (v < low) low = v
    }
    if (low > cap) return cap + 1
    last = row
    row = next
  }
  return row[b.length] ?? 0
}

/**
 * Edit distance, for "the nearest id" in fixes: insertions, deletions, substitutions and swaps of two neighbours, one
 * edit each (optimal string alignment, as rustc's suggestions count). Exits early past `cap`.
 */
export const distance = (a: string, b: string, cap = Infinity): number =>
  Math.abs(a.length - b.length) > cap ? cap + 1 : edits(...apart(a, b), cap)

/** How many letters of a text are among some letters. */
const lettersIn = (letters: ReadonlySet<string>, text: string): number => {
  let n = 0
  for (let i = 0; i < text.length; i++) if (letters.has(text[i] ?? "")) n++
  return n
}

/**
 * A finder of near names with an end to its work: for each name the `most` candidates fewest edits from it, the nearest
 * first and ties in turn, or all of them as they come when there are no more. In all it reads `reads` letters of
 * candidates, to pass over the far ones, and compares `pairs` pairs of letters of the others: it has none for a name
 * that would take more of either.
 */
export const finder = (most: number, pairs: number, reads: number) => {
  let left = pairs
  let unread = reads
  return (name: string, candidates: ReadonlyArray<string>): Option.Option<ReadonlyArray<string>> => {
    const best: Array<{ readonly id: string; readonly far: number }> = []
    const letters = new Set(String.split(name, ""))
    for (const id of candidates) {
      const cap = (best[most - 1]?.far ?? Infinity) - 1
      // Two texts are at least as far as their lengths, which takes no reading.
      if (Math.abs(name.length - id.length) > cap) continue
      if (id.length > unread) return Option.none()
      unread -= id.length
      // Each letter of the longer text that has none like it in the other costs an edit: most ids are that far.
      if (Math.max(name.length, id.length) - Math.min(name.length, lettersIn(letters, id)) > cap) continue
      const [a, b] = apart(name, id)
      if (a.length * b.length > left) return Option.none()
      left -= a.length * b.length
      const far = edits(a, b, cap)
      if (far > cap) continue
      const at = Array.findFirstIndex(best, (b) => b.far > far)
      best.splice(Option.getOrElse(at, () => best.length), 0, { id, far })
      if (best.length > most) best.pop()
    }
    return Option.some(candidates.length > most ? Array.map(best, ({ id }) => id) : candidates)
  }
}

/**
 * The candidate nearest `name` within `most` edits, by default its reach: a third of its length, at least one (the
 * reach of rustc's), and fewer edits than it has letters. One edit rewrites a one-letter name whole, so every other
 * short id is as near as the next and none is a misspelling: such a name has no reach, and a far name is a guess, not
 * a fix. Ties go to the first candidate, and `avoid` loses them.
 */
export const suggest = (
  name: string,
  candidates: Iterable<string>,
  options?: { readonly avoid?: string | undefined; readonly most?: number | undefined }
): Option.Option<string> => {
  const most = options?.most ?? (name.length < 2 ? 0 : Math.max(1, Math.floor(name.length / 3)))
  let best = Option.none<string>()
  let least = Infinity
  for (const c of candidates) {
    // Half an edit more: enough to lose a tie, never to a farther name.
    const extra = c === options?.avoid ? 0.5 : 0
    const cap = Math.min(most, least - extra)
    const d = distance(name, c, cap)
    if (d <= cap && d + extra < least) {
      best = Option.some(c)
      least = d + extra
    }
  }
  return best
}
