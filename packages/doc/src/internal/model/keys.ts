/**
 * The plain half of `Part`: element keys, JSON Pointer tokens, the selector test, deep equality and the nearest id,
 * with no Schema and no effects, so Schema-free drawings, drags and plain patches key parts the way the catalog does.
 */
import * as Array from "effect/Array"
import { memoize, pipe } from "effect/Function"
import * as JsonPointer from "effect/JsonPointer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import type * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import * as String from "effect/String"
import type * as Part from "./partTypes.ts"

/** Plain error text from an unknown thrown value. */
export const errorMessage = (u: unknown): string => (u instanceof Error ? u.message : globalThis.String(u))

/** A collection as plain code needs it: its key, its id field, and an edge's two end fields when it has both. */
export interface Coll extends Part.Keying {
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

const isJsonAt = (u: unknown, seen?: WeakSet<object>): boolean => {
  if (u === null || typeof u === "string" || typeof u === "boolean") return true
  if (typeof u === "number") return Number.isFinite(u)
  if ((!Array.isArray(u) && !isRec(u)) || seen?.has(u)) return false
  const next = seen ?? new WeakSet<object>()
  next.add(u)
  const ok = Array.isArray(u)
    ? Array.every(u, (x) => isJsonAt(x, next))
    : Array.every(Record.values(u), (v) => v === undefined || isJsonAt(v, next))
  next.delete(u)
  return ok
}

/** A finite, acyclic JSON value as JsonPatch takes it; an object's undefined values count as absent keys. */
export const isJson = (u: unknown): u is Schema.Json => isJsonAt(u)

/** A value for a patch: itself when it is JSON, null for nothing, else its text (a bigint literal). */
export const toJson = (u: unknown): Schema.Json => (isJson(u) ? u : u === undefined ? null : globalThis.String(u))

/** Walks a Schema AST's top-level `diagram/collection` arrays (through `Suspend` and `Union`, incl. `Schema.optional`). */
export const eachCollection = (
  ast: SchemaAST.AST,
  visit: (key: string, array: SchemaAST.Arrays, ann: unknown) => void
): void => {
  const unwrap = (t: SchemaAST.AST): Option.Option<SchemaAST.Arrays> => {
    if (t._tag === "Suspend") return unwrap(t.thunk())
    if (t._tag === "Union") return Array.findFirst(t.types, unwrap)
    return t._tag === "Arrays" && t.annotations?.["diagram/collection"] !== undefined ? Option.some(t) : Option.none()
  }
  const seen = new Set<SchemaAST.AST>()
  const top = (node: SchemaAST.AST): void => {
    if (seen.has(node)) return
    seen.add(node)
    if (node._tag === "Suspend") top(node.thunk())
    else if (node._tag === "Union") Array.forEach(node.types, top)
    else if (node._tag === "Objects") {
      for (const ps of node.propertySignatures) {
        const arr = unwrap(ps.type)
        if (Option.isSome(arr)) {
          visit(globalThis.String(ps.name), arr.value, arr.value.annotations?.["diagram/collection"])
        }
      }
    }
  }
  top(ast)
}

/** A catalog's collections with their end fields: the `end: "from"` and `end: "to"` sites on an element's own fields. */
export const collsOf: (catalog: Part.Catalog) => Colls = /*#__PURE__*/ memoize((catalog: Part.Catalog): Colls => {
  const end = (key: string, which: "from" | "to") =>
    pipe(
      Array.findFirst(catalog.refs, (r) => r.from === key && r.end === which && r.at.length === 1),
      Option.flatMap((r) => Array.head(r.at))
    )
  return Array.map(catalog.collections, (c): Coll => ({
    key: c.key,
    id: c.id,
    ends: Option.getOrUndefined(Option.all([end(c.key, "from"), end(c.key, "to")]))
  }))
})

/** Each element's key: its id; else `from->to` when both ends are set (`#2` for a repeat); else `#index`. */
export const keysOf = (elements: ReadonlyArray<unknown>, coll: Part.Keying): Array<string> => {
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

/** The id field of collection `key`, when the model has that collection. */
export const idField = (colls: ReadonlyArray<Coll>, key: string): Option.Option<string> =>
  Option.map(Array.findFirst(colls, (c) => c.key === key), (c) => c.id)

/** Strict RFC 6901 JSON Pointer syntax: `""` or leading `/`, with `~` only as `~0` or `~1`. */
export const isPointer = (s: string): boolean => s === "" || (String.startsWith(s, "/") && !/~(?![01])/.test(s))
/** Strict RFC 6901 array index token: `"0"` or positive digits without leading zeros. */
export const isIndex = (t: string): boolean => /^(?:0|[1-9]\d*)$/.test(t)
/** A token as pointer text: `~` as `~0`, `/` as `~1`. Most tokens hold neither and come back as they are. */
export const escape = (token: string): string => /[~/]/.test(token) ? JsonPointer.escapeToken(token) : token
const unescapeToken = (token: string): string => /~/.test(token) ? JsonPointer.unescapeToken(token) : token
/** Unescapes a strict RFC 6901 JSON Pointer, or `undefined` when malformed. */
export const parsePointer = (pointer: string): Array<string> | undefined =>
  !isPointer(pointer)
    ? undefined
    : pointer === ""
    ? []
    : Array.map(String.split(String.slice(pointer, 1), "/"), unescapeToken)

export const tokens = (pointer: string): Array<string> => parsePointer(pointer) ?? []

export const pointer = (parts: ReadonlyArray<string | number>): string =>
  Array.join(Array.map(parts, (p) => "/" + escape(globalThis.String(p))), "")

/**
 * Every element's token in a pointer: its key where that names it (the first of equal keys), else its index —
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
  const coll = Array.findFirst(colls, (c) => c.key === head)
  const elements = isRec(doc) ? doc[globalThis.String(head)] : undefined
  if (Option.isNone(coll) || typeof index !== "number" || !Array.isArray(elements)) return pointer(parts)
  if (add && rest.length === 0 && index >= elements.length) {
    const keys = keysOf(elements, coll.value)
    let t: string | number = keys.includes("-") ? elements.length : "-"
    while (t !== "-" && keys.includes(globalThis.String(t))) t = `#${t}`
    return pointer([coll.value.key, t])
  }
  const tokens = memo?.get(elements) ?? tokensOf(keysOf(elements, coll.value))
  memo?.set(elements, tokens)
  return pointer([coll.value.key, tokens[index] ?? index, ...rest])
}

/** The value at one key of a record or one index of an array, undefined when it holds none of its own there. */
const child = (at: unknown, k: PropertyKey): unknown => {
  if (typeof k === "symbol") return undefined
  const key = globalThis.String(k)
  if (Array.isArray(at)) return isIndex(key) ? at[Number(key)] : undefined
  return isRec(at) && Record.has(at, key) ? at[key] : undefined
}

const badArrayIndex = (doc: unknown, parts: ReadonlyArray<string>): boolean => {
  let at = doc
  for (const t of parts) {
    if (Array.isArray(at)) {
      if (t !== "-" && !isIndex(t)) return true
      at = t === "-" ? undefined : at[Number(t)]
    } else at = child(at, t)
  }
  return false
}

/**
 * The index path of an id-pointer against `doc`. Ids win: a token that is a part's key is that part, a strict RFC 6901
 * index, `#index` (collision-safe fallback), or `-` that is no key is an index. Invalid pointers or missing parts give
 * `undefined`.
 */
export const resolvePath = (colls: Colls, doc: unknown, path: string): string | undefined => {
  const parts = parsePointer(path)
  if (parts === undefined) return undefined
  const [head = "", token, ...rest] = parts
  if (token === undefined || !Array.some(colls, (c) => c.key === head)) {
    return badArrayIndex(doc, parts) ? undefined : path
  }
  const elements = elementsOf(doc, head)
  const i = indexOf(colls, doc, head, token)
  if (i >= 0) return badArrayIndex(elements[i], rest) ? undefined : pointer([head, i, ...rest])
  if (token === "-" || isIndex(token)) {
    return token === "-" || !badArrayIndex(elements[Number(token)], rest) ? path : undefined
  }
  if (/^#+(?:0|[1-9]\d*)$/.test(token)) {
    const idx = Number(String.replace(token, /^#+/, ""))
    return idx <= elements.length && !badArrayIndex(elements[idx], rest) ? pointer([head, idx, ...rest]) : undefined
  }
  return undefined
}

/** The value at a path, undefined when the path leaves the document. */
export const valueAt = (doc: unknown, path: PropPath): unknown => Array.reduce(path, doc, child)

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

/** A collection's elements in a document, or none. */
export const elementsOf = (doc: unknown, key: string): ReadonlyArray<unknown> =>
  isRec(doc) && Array.isArray(doc[key]) ? doc[key] : []

/** The index of part `id` in collection `key`, -1 when there is none. */
export const indexOf = (colls: ReadonlyArray<Part.Keying>, doc: unknown, key: string, id: string): number =>
  Option.match(Array.findFirst(colls, (c) => c.key === key), {
    onNone: () => -1,
    onSome: (coll) => keysOf(elementsOf(doc, key), coll).indexOf(id)
  })

/** Every value at the catalog's reference sites: the site, the element and its index, the path in it, the value. */
export const references = (refs: ReadonlyArray<Part.RefSite>, doc: unknown) =>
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

/** A record's own keys with a value: an undefined value is an absent key. */
const definedKeys = (r: Rec): Array<string> => Array.filter(Record.keys(r), (k) => r[k] !== undefined)

const eqObj = (a: object, b: object, map: WeakMap<object, WeakSet<object>>): boolean => {
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && Array.every(a, (x, i) => eq(x, b[i], map))
  }
  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && Array.every([...a], ([k, v]) => b.has(k) && eq(v, b.get(k), map))
  }
  if (a instanceof Set && b instanceof Set) return a.size === b.size && Array.every([...a], (v) => b.has(v))
  if (!isRec(a) || !isRec(b)) return false
  const keys = definedKeys(a)
  return keys.length === definedKeys(b).length && Array.every(keys, (k) => Record.has(b, k) && eq(a[k], b[k], map))
}

const eq = (a: unknown, b: unknown, seen?: WeakMap<object, WeakSet<object>>): boolean => {
  if (Object.is(a, b) || a === b) return true
  if (typeof a !== "object" || !a || typeof b !== "object" || !b) return false
  if (a instanceof Date) return b instanceof Date && Object.is(a.getTime(), b.getTime())
  if (a instanceof RegExp) return b instanceof RegExp && a.source === b.source && a.flags === b.flags
  const map = seen ?? new WeakMap<object, WeakSet<object>>()
  let set = map.get(a)
  if (set?.has(b)) return true
  if (!set) map.set(a, set = new WeakSet())
  set.add(b)
  return eqObj(a, b, map)
}

/** Deep equality over plain records, arrays, Map, Set, Date and RegExp; guards cycles and treats undefined as absent. */
export const same = (a: unknown, b: unknown): boolean => eq(a, b)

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

const passes = (value: unknown, test: Test): boolean => {
  // A key the test only inherits (a polluted prototype) makes it fail, never pass.
  const rec: unknown = test
  const own = (key: string) => isRec(rec) && Record.has(rec, key)
  if ("is" in test) return own("is") && same(value, test.is)
  if ("in" in test) return own("in") && Array.some(test.in, (v) => same(value, v))
  const { from, to } = test
  if ((from === undefined && to === undefined) || (from !== undefined && to !== undefined && from > to)) return false
  return typeof value === "number" && Number.isFinite(value) &&
    (from === undefined || value >= from) && (to === undefined || value <= to)
}

/** Whether a selector picks one element (`role` narrows marks, not parts, so it is ignored here). */
export const picks = (selector: Selector, type: string, collection: string, key: string, element: unknown): boolean => {
  if (
    (selector.type !== undefined && selector.type !== type) ||
    (selector.collection !== undefined && selector.collection !== collection) ||
    (selector.ids && !selector.ids.includes(key) && !selector.ids.includes(`${collection}/${key}`))
  ) return false
  if (!isRec(element)) return selector.class === undefined && !selector.where
  const own = child(element, "class")
  if (
    selector.class !== undefined &&
    (typeof own !== "string" || !Array.some(String.split(own, /\s+/), (t) => t !== "" && t === selector.class))
  ) {
    return false
  }
  return Array.every(Record.toEntries(selector.where ?? {}), ([field, test]) => passes(child(element, field), test))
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
 * Edit distance, for "the nearest id" in fixes: insertions, deletions, substitutions and swaps of two neighbours, one
 * edit each (optimal string alignment, as rustc's suggestions count). Exits early past `cap`.
 */
export const distance = (a: string, b: string, cap = Infinity): number => {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let [last, row]: [Array<number>, Array<number>] = [[], Array.makeBy(b.length + 1, (i) => i)]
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
    ;[last, row] = [row, next]
  }
  return row[b.length] ?? 0
}

/**
 * How far a suggestion for `name` may be: a third of its length, at least one edit (the reach of rustc's), and fewer
 * edits than it has letters. One edit rewrites a one-letter name whole, so every other short id is as near as the
 * next and none is a misspelling: such a name has no reach.
 */
const reachOf = (name: string): number => (name.length < 2 ? 0 : Math.max(1, Math.floor(name.length / 3)))

/** The nearest candidate by edit distance, ties to the first; `avoid` loses ties; undefined when none within `cap`. */
export const nearest = (
  to: string,
  candidates: Iterable<string>,
  avoid?: string,
  cap = Infinity
): string | undefined => {
  let best: string | undefined
  let score = Infinity
  for (const c of candidates) {
    const bias = c === avoid ? 0.5 : 0
    const limit = Math.min(cap, Number.isFinite(score) ? Math.ceil(score - bias) - 1 : cap)
    if (limit < 0) continue
    const d = distance(to, c, limit)
    if (d <= limit && d + bias < score) [best, score] = [c, d + bias]
  }
  return best
}

/**
 * The candidate nearest `name` within `most` edits, by default its reach (a third of its length, at least one, and
 * fewer than its letters, so none for a one-letter name): a far name is a guess, not a fix. Ties go to the first
 * candidate, and `avoid` loses them.
 */
export const suggest = (
  name: string,
  candidates: Iterable<string>,
  options?: { readonly avoid?: string | undefined; readonly most?: number | undefined }
): Option.Option<string> =>
  Option.fromUndefinedOr(nearest(name, candidates, options?.avoid, options?.most ?? reachOf(name)))
