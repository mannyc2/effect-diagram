/**
 * Parts as text, each form with one reader and one writer, so every package names parts alike:
 *
 * - a part key, `collection/id` (`nodes/review`): the collection holds no `/`, the id may (`files/a/b`);
 * - a mark id, a part key and the roles of the marks a part draws beside its main one (`nodes/review#label`);
 * - an id-pointer, an RFC 6901 JSON Pointer whose element tokens may be ids (`/nodes/review/label`);
 * - an index token, `0` or digits without a leading zero: the one test every pointer reader shares.
 *
 * And the catalog's types, as `Part.catalog` walks them from a Schema, with its references read by part: those a
 * collection's parts hold (`refsFrom`), those in one field of a part (`fieldRefs`), what holds a part (`parentRef`),
 * and the part a reference's value names (`resolveRef`).
 */
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as String from "effect/String"

/** What the parts of a collection are. It drives the graph view, the line form and the `network` drawing. */
export type Role = "node" | "edge" | "group" | "item" | "note"

/** Numeric field(s) a value drag varies: a field (`"value"`), a `/`-path (`"values/0"`), or a 2D pair (`["x", "y"]`). */
export type ValueField = string | readonly [string, string]

/** One collection in a catalog. */
export interface Collection {
  readonly key: string
  readonly id: string
  readonly role: Role
  readonly label: string | undefined
  readonly order: boolean
  readonly value: ValueField | undefined
}

/**
 * One place where a part names another; `at` is a path inside an element of `from` (`"*"` for every element). A list
 * of ids whose element is a `ref` (`after: ["a", "b"]`) is a site at `[...at, "*"]`, checked entry by entry; its fix
 * never offers the part itself.
 */
export interface RefSite {
  readonly from: string
  readonly at: ReadonlyArray<string>
  readonly to: ReadonlyArray<string>
  readonly end: "from" | "to" | undefined
  readonly parent: boolean
  /** The field may be left out: a deep remove unsets it rather than removing the part that holds it. */
  readonly optional: boolean
}

/** The parts and references a model Schema declares. */
export interface Catalog {
  readonly collections: ReadonlyArray<Collection>
  readonly refs: ReadonlyArray<RefSite>
}

/**
 * A collection as plain code keys its parts, with no Schema: its field, its id field (default `"id"`, as `collection`
 * has it) and an edge's two end fields. A part's key is its id; else `from->to` (`#2` for a repeat); else `#index`.
 */
export interface Keying {
  readonly key: string
  readonly id?: string | undefined
  readonly ends?: readonly [from: string, to: string] | undefined
}

/** One part: a collection key and an id. */
export interface Ref {
  readonly collection: string
  readonly id: string
}

const INDEX = /^(?:0|[1-9]\d*)$/

/** Strict RFC 6901 array index token: `"0"` or positive digits without leading zeros (never `"01"`). */
export const isIndex = (token: string): boolean => INDEX.test(token)

/** Strict RFC 6901 JSON Pointer syntax: `""` or leading `/`, with `~` only as `~0` or `~1`. */
export const isPointer = (s: string): boolean => s === "" || (String.startsWith(s, "/") && !/~(?![01])/.test(s))

/** A token as pointer text: `~` as `~0`, `/` as `~1`. Most tokens hold neither and come back as they are. */
export const escape = (token: string): string => /[~/]/.test(token) ? JsonPointer.escapeToken(token) : token

const unescapeToken = (token: string): string => /~/.test(token) ? JsonPointer.unescapeToken(token) : token

/** Unescapes a strict RFC 6901 JSON Pointer, or `undefined` when malformed. */
export const parsePointer = (pointer: string): Array<string> | undefined => {
  if (!isPointer(pointer)) return undefined
  return pointer === "" ? [] : Array.map(String.split(String.slice(pointer, 1), "/"), unescapeToken)
}

/** A JSON Pointer from its tokens, each escaped: `pointer(["nodes", "a/b", "label"])` is `/nodes/a~1b/label`. */
export const pointer = (tokens: ReadonlyArray<string | number>): string =>
  Array.join(Array.map(tokens, (t) => "/" + escape(globalThis.String(t))), "")

/** A part's key, `collection/id`; also the id of the part's main mark (`nodes/review`, `nodes/review#label`). */
export const key = (ref: Ref): string => `${ref.collection}/${ref.id}`

/** A part key's or mark id's collection: the text before its first `/`, when there is some. */
const slashOf = (text: string): Option.Option<number> =>
  Option.filter(String.indexOf(text, "/"), Number.isGreaterThan(0))

const splitKey = (text: string, slash: number): Ref => ({
  collection: String.slice(text, 0, slash),
  id: String.slice(text, slash + 1)
})

/** A part key read back strictly: the id is all after the first `/`, roles and all. */
const fromKeyStrict = (text: string): Option.Option<Ref> => Option.map(slashOf(text), (slash) => splitKey(text, slash))

/**
 * A part's mark beside its main one: the part and the roles after its key, each after a `#` (`nodes/review#label`,
 * `edges/a->b#head0`, `nodes/n#0.1.2`). A part's main mark has none.
 */
export interface MarkId extends Ref {
  readonly roles: ReadonlyArray<string>
}

/** A role as a mark id writes it: a lowercase word (`label`, `head0`, `bit-1`) or a dotted number path (`0.1.2`). */
const ROLE = /^(?:[a-z][a-z0-9-]*|\d+(?:\.\d+)+)$/

/**
 * The trailing roles of a mark id's part text. Never a bare `#` (`C#`), an edge arrow (`C#->Go`), a leading index key
 * (`#1`) or a repeated edge's number (`a->b#2`): those are part of the key.
 */
const ROLES = /(?!^)(?:#(?:[a-z][a-z0-9-]*|\d+(?:\.\d+)+))+$/

/** A mark id: the part's key, then each role after a `#`. */
export const markId = (ref: Ref, ...roles: ReadonlyArray<string>): string =>
  key(ref) + Array.join(Array.map(roles, (role) => `#${role}`), "")

/** A part key or mark id read back: its part and its roles; none without a collection before a `/`. */
export const parseMarkId = (text: string): Option.Option<MarkId> =>
  Option.map(slashOf(text), (slash) => {
    const part = splitKey(text, slash)
    const suffix = Option.getOrElse(Option.map(String.match(part.id, ROLES), (m) => m[0]), () => "")
    return {
      collection: part.collection,
      id: String.slice(part.id, 0, part.id.length - suffix.length),
      roles: suffix === "" ? [] : String.split(String.slice(suffix, 1), "#")
    }
  })

/** Parses a key or a mark id back into a part, dropping the mark's roles. */
export const fromKey = (text: string): Option.Option<Ref> =>
  Option.map(parseMarkId(text), (m) => ({ collection: m.collection, id: m.id }))

const isCollection = (s: string): boolean => s !== "" && !String.includes("/")(s)

const RefSchema = /*#__PURE__*/ Schema.Struct({ collection: Schema.String, id: Schema.String }).check(
  /*#__PURE__*/ Schema.makeFilter((r) => isCollection(r.collection) ? undefined : "expected a collection with no /")
)

const KeyText = /*#__PURE__*/ Schema.String.check(
  /*#__PURE__*/ Schema.makeFilter((s) => Option.isSome(slashOf(s)) ? undefined : "expected collection/id")
)

/** `collection/id` as its part; a part as its key. The id is all after the first `/`. */
export const PartKeyFromString: Schema.Codec<Ref, string> = /*#__PURE__*/ KeyText.pipe(
  /*#__PURE__*/ Schema.decodeTo(RefSchema, {
    decode: /*#__PURE__*/ SchemaGetter.transform((s: string) =>
      Option.getOrElse(fromKeyStrict(s), () => ({ collection: "", id: s }))
    ),
    encode: /*#__PURE__*/ SchemaGetter.transform(key)
  })
)

const MarkIdSchema = /*#__PURE__*/ Schema.Struct({
  collection: Schema.String,
  id: Schema.String,
  roles: /*#__PURE__*/ Schema.Array(Schema.String)
}).check(
  /*#__PURE__*/ Schema.makeFilter((m) =>
    !isCollection(m.collection)
      ? "expected a collection with no /"
      : !Array.every(m.roles, (r) => ROLE.test(r))
      ? "expected roles of lowercase words or dotted numbers"
      : ROLES.test(m.id)
      ? "expected an id that ends in no role"
      : undefined
  )
)

/** A mark id as its part and roles (`nodes/review#label`); a part and roles as their mark id. */
export const MarkIdFromString: Schema.Codec<MarkId, string> = /*#__PURE__*/ KeyText.pipe(
  /*#__PURE__*/ Schema.decodeTo(MarkIdSchema, {
    decode: /*#__PURE__*/ SchemaGetter.transform((s: string) =>
      Option.getOrElse(parseMarkId(s), () => ({ collection: "", id: s, roles: [] }))
    ),
    encode: /*#__PURE__*/ SchemaGetter.transform((m: MarkId) => markId(m, ...m.roles))
  })
)

/** An id-pointer as its unescaped tokens (`/nodes/a~1b/label` is `nodes`, `a/b`, `label`); tokens as their pointer. */
export const IdPointerFromString: Schema.Codec<ReadonlyArray<string>, string> = /*#__PURE__*/ Schema.String.check(
  /*#__PURE__*/ Schema.makeFilter((s) => isPointer(s) ? undefined : "expected an RFC 6901 JSON Pointer")
).pipe(
  /*#__PURE__*/ Schema.decodeTo(/*#__PURE__*/ Schema.Array(Schema.String), {
    decode: /*#__PURE__*/ SchemaGetter.transform((s: string): ReadonlyArray<string> => parsePointer(s) ?? []),
    encode: /*#__PURE__*/ SchemaGetter.transform((tokens: ReadonlyArray<string>) => pointer(tokens))
  })
)

/** A reference a part holds in one field of its own (`at` one long), with that field. */
export interface FieldRef extends RefSite {
  readonly field: string
}

/** The references the parts of `collection` hold, in catalog order. */
export const refsFrom = (catalog: Catalog, collection: string): ReadonlyArray<RefSite> =>
  Array.filter(catalog.refs, (r) => r.from === collection)

/** The references the parts of `collection` hold in one field of their own, each with its field, in catalog order. */
export const fieldRefs = (catalog: Catalog, collection: string): ReadonlyArray<FieldRef> =>
  Array.flatMap(refsFrom(catalog, collection), (r) => {
    const field = r.at[0]
    return r.at.length === 1 && field !== undefined ? [{ ...r, field }] : []
  })

/** The containment references (`Part.ref(to, { parent: true })`) the parts of `collection` hold in a field. */
export const parentRefs = (catalog: Catalog, collection: string): ReadonlyArray<FieldRef> =>
  Array.filter(fieldRefs(catalog, collection), (r) => r.parent)

/**
 * What says which part holds a part of `collection`: its first containment reference in a field, or with `within`,
 * the first that may name a part of `within` (a sequence's step held by a block among its own steps).
 */
export const parentRef = (catalog: Catalog, collection: string, within?: string): Option.Option<FieldRef> =>
  Array.findFirst(parentRefs(catalog, collection), (r) => within === undefined || Array.contains(r.to, within))

/** The part a reference's value names: the id in the first collection the reference may name that `holds` it. */
export const resolveRef = (site: RefSite, id: string, holds: (part: Ref) => boolean): Option.Option<Ref> =>
  pipe(site.to, Array.map((collection): Ref => ({ collection, id })), Array.findFirst(holds))
