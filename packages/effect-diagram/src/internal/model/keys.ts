/**
 * The plain half of `Part`: element keys, JSON Pointer tokens, the selector test, deep equality and the nearest id,
 * with no Schema and no Effect, so Schema-free drawings, drags and plain patches key parts the way the catalog does.
 */
import type * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import type * as Part from "./partTypes.ts"

/** Mark roles shared by `Scene.Role` and `Part.Select.role` without pulling `Scene` into `./Part`. */
// dprint-ignore: the declared grouping
export const ROLES = [
  "node", "edge", "label", "group", "lane", "axis", "grid", "series", "legend", "title", "note", "decoration", "handle"
] as const

/** Plain error text from an unknown thrown value. */
export const errorMessage = (u: unknown): string => (u instanceof Error ? u.message : String(u))

/** A collection as plain code needs it: its key, its id field, and an edge's two end fields when it has both. */
export interface Coll {
  readonly key: string
  readonly id: string
  readonly ends?: readonly [from: string, to: string] | undefined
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
  Array.isArray(u) && u.every((x) => typeof x === "string")

const isJsonAt = (u: unknown, seen?: WeakSet<object>): boolean => {
  if (u === null || typeof u === "string" || typeof u === "boolean") return true
  if (typeof u === "number") return Number.isFinite(u)
  if (typeof u !== "object" || (!Array.isArray(u) && !isRec(u)) || seen?.has(u)) return false
  const next = seen ?? new WeakSet<object>()
  next.add(u)
  const ok = Array.isArray(u)
    ? u.every((x) => isJsonAt(x, next))
    : Object.values(u).every((v) => v === undefined || isJsonAt(v, next))
  next.delete(u)
  return ok
}

/** A finite, acyclic JSON value as JsonPatch takes it; an object's undefined values count as absent keys. */
export const isJson = (u: unknown): u is Schema.Json => isJsonAt(u)

/** A value for a patch: itself when it is JSON, null for nothing, else its text (a bigint literal). */
export const toJson = (u: unknown): Schema.Json => (isJson(u) ? u : u === undefined ? null : String(u))

/** Walks a Schema AST's top-level `diagram/collection` arrays (through `Suspend` and `Union`, incl. `Schema.optional`). */
export const eachCollection = (
  ast: SchemaAST.AST,
  visit: (key: string, array: SchemaAST.Arrays, ann: unknown) => void
): void => {
  const unwrap = (t: SchemaAST.AST): SchemaAST.Arrays | undefined => {
    if (t._tag === "Suspend") return unwrap(t.thunk())
    if (t._tag === "Union") {
      for (const m of t.types) {
        const hit = unwrap(m)
        if (hit !== undefined) return hit
      }
      return undefined
    }
    return t._tag === "Arrays" && t.annotations?.["diagram/collection"] !== undefined ? t : undefined
  }
  const seen = new Set<SchemaAST.AST>()
  const top = (node: SchemaAST.AST): void => {
    if (seen.has(node)) return
    seen.add(node)
    if (node._tag === "Suspend") top(node.thunk())
    else if (node._tag === "Union") node.types.forEach(top)
    else if (node._tag === "Objects") {
      for (const ps of node.propertySignatures) {
        const arr = unwrap(ps.type)
        if (arr !== undefined) visit(String(ps.name), arr, arr.annotations?.["diagram/collection"])
      }
    }
  }
  top(ast)
}

const cache = /*#__PURE__*/ new WeakMap<Part.Catalog, ReadonlyArray<Coll>>()

/** A catalog's collections with their end fields: the `end: "from"` and `end: "to"` sites on an element's own fields. */
export const collsOf = (catalog: Part.Catalog): Colls => {
  const known = cache.get(catalog)
  if (known) return known
  const end = (key: string, which: "from" | "to") =>
    catalog.refs.find((r) => r.from === key && r.end === which && r.at.length === 1)?.at[0]
  const out = catalog.collections.map((c): Coll => {
    const from = end(c.key, "from")
    const to = end(c.key, "to")
    return { key: c.key, id: c.id, ends: from !== undefined && to !== undefined ? [from, to] : undefined }
  })
  cache.set(catalog, out)
  return out
}

/** A list as `Part.collection` keys it by default: by `id`, else by its `from` and `to`. */
export const list = (key: string): Coll => ({ key, id: "id", ends: ["from", "to"] })

/** A model's lists as `Part.collection` keys them by default, for a page with no catalog. */
export const listsOf = (model: unknown): Colls =>
  isRec(model) ? Object.keys(model).flatMap((key) => (Array.isArray(model[key]) ? [list(key)] : [])) : []

/** Each element's key: its id; else `from->to` when both ends are set (`#2` for a repeat); else `#index`. */
export const keysOf = (elements: ReadonlyArray<unknown>, coll: Coll): Array<string> => {
  const seen = new Map<string, number>()
  return elements.map((e, i) => {
    const r = isRec(e) ? e : undefined
    const id = r?.[coll.id]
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

/** Strict RFC 6901 JSON Pointer syntax: `""` or leading `/`, with `~` only as `~0` or `~1`. */
export const isPointer = (s: string): boolean => s === "" || (s.startsWith("/") && !/~(?![01])/.test(s))
/** Strict RFC 6901 array index token: `"0"` or positive digits without leading zeros. */
export const isIndex = (t: string): boolean => /^(?:0|[1-9]\d*)$/.test(t)
export const escape = (token: string): string => token.replace(/~/g, "~0").replace(/\//g, "~1")
/** Unescapes a strict RFC 6901 JSON Pointer, or `undefined` when malformed. */
export const parsePointer = (pointer: string): Array<string> | undefined =>
  !isPointer(pointer)
    ? undefined
    : pointer === ""
    ? []
    : pointer.slice(1).split("/").map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"))

export const tokens = (pointer: string): Array<string> => parsePointer(pointer) ?? []

export const pointer = (parts: ReadonlyArray<string | number>): string =>
  parts.map((p) => "/" + escape(String(p))).join("")

/**
 * Every element's token in a pointer: its key where that names it (the first of equal keys), else its index —
 * prefixed with `#` when another part's id is that number, so numeric ids cannot hijack index-fallback pointers.
 */
export const tokensOf = (keys: ReadonlyArray<string>): Array<string | number> => {
  const first = new Map<string, number>()
  keys.forEach((k, i) => first.has(k) || first.set(k, i))
  return keys.map((k, i) => {
    if (first.get(k) === i) return k
    let t: string | number = i
    while (first.has(String(t))) t = `#${t}`
    return t
  })
}

/**
 * An index path as the pointer that names the same place in `doc`: a collection element's index becomes its token,
 * and an `add` at the end becomes `-`. Patches written this way survive ids that are numbers, and problems point
 * this way. `memo` keeps each collection's tokens across calls on one document.
 */
export const tokenPath = (colls: Colls, doc: unknown, path: PropPath, add = false, memo?: Map<unknown, Path>) => {
  const parts = path.map((p) => (typeof p === "number" ? p : String(p)))
  const [head, index, ...rest] = parts
  const coll = colls.find((c) => c.key === head)
  const elements = isRec(doc) ? doc[String(head)] : undefined
  if (!coll || typeof index !== "number" || !Array.isArray(elements)) return pointer(parts)
  if (add && rest.length === 0 && index >= elements.length) {
    const keys = keysOf(elements, coll)
    let t: string | number = keys.includes("-") ? elements.length : "-"
    while (t !== "-" && keys.includes(String(t))) t = `#${t}`
    return pointer([coll.key, t])
  }
  const tokens = memo?.get(elements) ?? tokensOf(keysOf(elements, coll))
  memo?.set(elements, tokens)
  return pointer([coll.key, tokens[index] ?? index, ...rest])
}

const badArrayIndex = (doc: unknown, parts: ReadonlyArray<string>): boolean => {
  let at = doc
  for (const t of parts) {
    if (Array.isArray(at)) {
      if (t !== "-" && !isIndex(t)) return true
      at = t === "-" ? undefined : at[Number(t)]
    } else at = isRec(at) && Object.hasOwn(at, t) ? at[t] : undefined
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
  if (token === undefined || !colls.some((c) => c.key === head)) return badArrayIndex(doc, parts) ? undefined : path
  const elements = elementsOf(doc, head)
  const i = indexOf(colls, doc, head, token)
  if (i >= 0) return badArrayIndex(elements[i], rest) ? undefined : pointer([head, i, ...rest])
  if (token === "-" || isIndex(token)) {
    return token === "-" || !badArrayIndex(elements[Number(token)], rest) ? path : undefined
  }
  if (/^#+(?:0|[1-9]\d*)$/.test(token)) {
    const idx = Number(token.replace(/^#+/, ""))
    return idx <= elements.length && !badArrayIndex(elements[idx], rest) ? pointer([head, idx, ...rest]) : undefined
  }
  return undefined
}

/** The value at a path, undefined when the path leaves the document. */
export const valueAt = (doc: unknown, path: PropPath): unknown =>
  path.reduce<unknown>(
    (at, k) => ((isRec(at) || Array.isArray(at)) && Object.hasOwn(at, k) ? Reflect.get(at, k) : undefined),
    doc
  )

/** Every value a ref site's path reaches in one element, with its concrete path (`"*"` expands over arrays and records). */
const reach = (value: unknown, at: ReadonlyArray<string>, path: Path = []): Array<readonly [Path, unknown]> => {
  const [head, ...rest] = at
  if (head === undefined) return [[path, value]]
  if (head === "*") {
    if (Array.isArray(value)) return value.flatMap((v, i) => reach(v, rest, [...path, i]))
    if (isRec(value)) return Object.entries(value).flatMap(([k, v]) => reach(v, rest, [...path, k]))
    return []
  }
  return isRec(value) && Object.hasOwn(value, head) ? reach(value[head], rest, [...path, head]) : []
}

/** A collection's elements in a document, or none. */
export const elementsOf = (doc: unknown, key: string): ReadonlyArray<unknown> =>
  isRec(doc) && Array.isArray(doc[key]) ? doc[key] : []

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
    const [x, y] = [a[i], b[i]]
    if (x === undefined || y === undefined || x === y) continue
    if (typeof x === "number") return typeof y === "number" ? y - x : -1
    if (typeof y === "number") return 1
    return x < y ? 1 : -1
  }
  return b.length - a.length
}

const eqObj = (a: object, b: object, map: WeakMap<object, WeakSet<object>>): boolean => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => eq(x, b[i], map))
  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && [...a].every(([k, v]) => b.has(k) && eq(v, b.get(k), map))
  }
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((v) => b.has(v))
  if (!isRec(a) || !isRec(b)) return false
  const keys = Object.keys(a).filter((k) => a[k] !== undefined)
  return keys.length === Object.keys(b).filter((k) => b[k] !== undefined).length &&
    keys.every((k) => Object.hasOwn(b, k) && eq(a[k], b[k], map))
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
  if (Object.hasOwn(test, "is")) return "is" in test && same(value, test.is)
  if (Object.hasOwn(test, "in")) return "in" in test && test.in.some((v) => same(value, v))
  if ("is" in test || "in" in test) return false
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
  const own = Object.hasOwn(element, "class") ? element["class"] : undefined
  if (
    selector.class !== undefined &&
    (typeof own !== "string" || !own.split(/\s+/).some((t) => t !== "" && t === selector.class))
  ) {
    return false
  }
  for (const [field, test] of Object.entries(selector.where ?? {})) {
    if (!passes(Object.hasOwn(element, field) ? element[field] : undefined, test)) return false
  }
  return true
}

/** A part as a layout rule names it: its collection, its key, its element, and its name in the drawing (`tasks/a`). */
export type Named = readonly [collection: string, key: string, element: unknown, name: string]

const names = (id: string, [c, k, , n]: Named) => id === n || id === k || id === `${c}/${k}`

/**
 * What an id names: the parts it names in the first collection where it names one, by key, `collection/key` or name
 * (a section drawn in runs is each run), else itself, a name the drawing may have of its own (`plot`).
 */
export const named = (id: string, parts: ReadonlyArray<Named>): Array<string> => {
  const first = parts.find((p) => names(id, p))
  return first === undefined ? [id] : parts.flatMap((p) => (p[0] === first[0] && names(id, p) ? [p[3]] : []))
}

const isIds = (u: ReadonlyArray<string> | Selector): u is ReadonlyArray<string> => Array.isArray(u)

/** A layout rule's targets as names in the drawing, once each: what each id names, or each part a selector picks. */
export const targetsOf = (
  targets: ReadonlyArray<string> | Selector,
  parts: ReadonlyArray<Named>,
  type: string
): Array<string> => [
  ...new Set(
    isIds(targets)
      ? targets.flatMap((id) => named(id, parts))
      : parts.flatMap(([c, k, e, n]) => (picks(targets, type, c, k, e) ? [n] : []))
  )
]

/** The parts a selector picks in a model, in model order. */
export const selectIn = (model: unknown, colls: ReadonlyArray<Coll>, selector: Selector, type: string) =>
  colls.flatMap((coll) => {
    const elements = elementsOf(model, coll.key)
    return keysOf(elements, coll).flatMap((id, i) =>
      picks(selector, type, coll.key, id, elements[i]) ? [{ collection: coll.key, id }] : []
    )
  })

/**
 * Edit distance, for "the nearest id" in fixes: insertions, deletions, substitutions and swaps of two neighbours, one
 * edit each (optimal string alignment, as rustc's suggestions count). Exits early past `cap`.
 */
export const distance = (a: string, b: string, cap = Infinity): number => {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let [last, row] = [new Array<number>(), Array.from({ length: b.length + 1 }, (_, i) => i)]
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
 * `near` when it is within `most` edits of `name`, by default a third of the name's length and at least one (the
 * reach of rustc's suggestions), else undefined: a far name is a guess, not a fix.
 */
export const inReach = (name: string, near: string | undefined, most = Math.max(1, Math.floor(name.length / 3))) =>
  near !== undefined && distance(name, near, most) <= most ? near : undefined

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
