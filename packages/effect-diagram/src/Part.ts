/**
 * Parts are what a model names: nodes, edges, tasks, slices, lanes. A model Schema marks each top-level array of
 * parts with `Part.collection` and each id field that names another part with `Part.ref`. One walk of the Schema
 * AST turns those two annotations into a `Catalog`, and the catalog drives everything generic:
 *
 * - duplicate and dangling id checks, with fixes, and renames that follow every reference;
 * - drag gestures (drop into, reorder, free move), morph matching and mark ids;
 * - the graph view, random valid models, the line form, and the generic `network` drawing;
 * - one selector language (`Select`) shared by layout rules, look rules, highlighting and agents;
 * - id-pointers (`/nodes/review/label`), so an agent never counts array positions.
 *
 * @since 1.0.0
 */
import * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"
import * as SchemaIssue from "effect/SchemaIssue"
import type * as Diagram from "./Diagram.ts"
import * as Keys from "./internal/keys.ts"

declare module "effect/Schema" {
  namespace Annotations {
    interface Augment {
      readonly "diagram/collection"?: CollectionAnnotation | undefined
      readonly "diagram/ref"?: RefAnnotation | undefined
    }
  }
}

/** What the parts of a collection are. It drives the graph view, the line form and the `network` drawing. */
export type Role = "node" | "edge" | "group" | "item" | "note"

/** What `collection` records on an array of parts. */
export interface CollectionAnnotation {
  /**
   * The id field; default `"id"`. A part whose id is optional and missing is keyed `from->to` when both its ends
   * are set, else by its index (`#3`).
   */
  readonly id: string
  readonly role: Role
  /** The field that labels a part in descriptions, the line form and problems. */
  readonly label?: string | undefined
  /** A drag may reorder the elements. */
  readonly order?: boolean | undefined
  /** The number a value drag varies along the type's scale (a bar's `value`, a slice's `share`). */
  readonly value?: string | undefined
}

/** What `ref` records on an id field. */
export interface RefAnnotation {
  readonly to: string | ReadonlyArray<string>
  /** An edge's ends: the graph view and the line form read them. */
  readonly end?: "from" | "to" | undefined
  /** Containment: the part sits inside the one named (nesting, drag into, a group's own layout). */
  readonly parent?: boolean | undefined
}

/** An id: letters, digits, `_`, `-` and `.`, not starting with `-`. The pattern reaches JSON Schema. */
export const Id: Schema.String = /*#__PURE__*/ Schema.String.check(
  /*#__PURE__*/ Schema.isPattern(/^[\p{L}\p{N}_.][\p{L}\p{N}_.-]*$/u, {
    // Effect's generator cannot draw from `\p{...}` classes, so random ids are ASCII, which the pattern accepts.
    arbitraryConstraint: { patterns: [{ source: "^[A-Za-z0-9_.][A-Za-z0-9_.-]{0,7}$", flags: "" }] }
  })
).annotate({ identifier: "Id" })

/** Marks an array of parts. */
export const collection = <S extends Schema.Top>(
  item: S,
  options: {
    readonly role: Role
    readonly id?: string | undefined
    readonly label?: string | undefined
    readonly order?: boolean | undefined
    readonly value?: string | undefined
  }
): Schema.$Array<S> => Schema.Array(item).annotate({ "diagram/collection": { ...options, id: options.id ?? "id" } })

/** An id field that names a part of the collection `to` (or of one of several). */
export const ref = (
  to: string | ReadonlyArray<string>,
  options?: { readonly end?: "from" | "to" | undefined; readonly parent?: boolean | undefined }
): Schema.String => Schema.String.annotate({ "diagram/ref": { ...options, to } })

/**
 * A model check: following `field` within one collection never loops (a group inside itself). A loop is reported
 * once, at the part that closes it, with a fix that clears the field.
 */
export const acyclic = (collection: string, field: string): SchemaAST.Filter<unknown> =>
  Schema.makeFilter((input: unknown) => {
    const next = new Map<string, string>()
    const index = new Map<string, number>()
    Keys.elementsOf(input, collection).forEach((e, i) => {
      if (!Keys.isRec(e) || typeof e["id"] !== "string") return
      index.set(e["id"], i)
      if (typeof e[field] === "string") next.set(e["id"], e[field])
    })
    const issues: Array<Schema.FilterIssue> = []
    const done = new Set<string>()
    for (const start of next.keys()) {
      const path: Array<string> = []
      for (let at: string | undefined = start; at !== undefined && !done.has(at); at = next.get(at)) {
        const loop = path.indexOf(at)
        if (loop < 0) path.push(at)
        else {
          // The part that closes the loop: the last one walked, which `index` holds.
          const closer = path.at(-1) ?? at
          const ring = path.slice(loop)
          const path_ = Keys.pointer([collection, closer, field])
          const fix = [{ op: "remove", path: path_, description: `clears ${field} to break the loop` }]
          issues.push({
            path: [collection, index.get(closer) ?? 0, field],
            issue: new SchemaIssue.InvalidValue({
              message: `${collection} ${[...ring, at].join(" > ")} loops`,
              "diagram/code": "cycle",
              "diagram/related": ring,
              "diagram/fix": fix
            })
          })
          break
        }
      }
      for (const p of path) done.add(p)
    }
    return issues.length === 0 ? undefined : issues
  })

/** One collection in a catalog. */
export interface Collection {
  readonly key: string
  readonly id: string
  readonly role: Role
  readonly label: string | undefined
  readonly order: boolean
  readonly value: string | undefined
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

const catalogs = /*#__PURE__*/ new WeakMap<SchemaAST.AST, Catalog>()

const isRefAnnotation = (u: unknown): u is RefAnnotation =>
  Keys.isRec(u) && (typeof u["to"] === "string" || Keys.isStrings(u["to"]))

const isCollectionAnnotation = (u: unknown): u is CollectionAnnotation =>
  Keys.isRec(u) && typeof u["id"] === "string" && ["node", "edge", "group", "item", "note"].includes(String(u["role"]))

/**
 * Walks a Schema's AST (unions and suspended schemas included) once and returns its catalog. A field path has one
 * ref site however many union members name it, optional when any member's field is.
 */
export const catalog = (schema: Schema.Top): Catalog => {
  const known = catalogs.get(schema.ast)
  if (known) return known
  const collections: Array<Collection> = []
  const sites = new Map<string, RefSite>()
  const seen = new Set<SchemaAST.AST>()
  const walk = (ast: SchemaAST.AST, from: string, at: ReadonlyArray<string>, optional: boolean): void => {
    const own = ast.annotations?.["diagram/ref"]
    if (isRefAnnotation(own)) {
      const id = `${from}\u0000${at.join("\u0000")}`
      const to = typeof own.to === "string" ? [own.to] : own.to
      const was = sites.get(id) ?? { from, at, to: [], end: undefined, parent: false, optional: false }
      sites.set(id, {
        from,
        at,
        to: [...new Set([...was.to, ...to])],
        end: was.end ?? own.end,
        parent: was.parent || own.parent === true,
        optional: was.optional || optional
      })
      return
    }
    if (seen.has(ast)) return
    seen.add(ast)
    if (ast._tag === "Suspend") walk(ast.thunk(), from, at, optional)
    else if (ast._tag === "Union") ast.types.forEach((t) => walk(t, from, at, optional))
    else if (ast._tag === "Arrays") [...ast.elements, ...ast.rest].forEach((t) => walk(t, from, [...at, "*"], true))
    else if (ast._tag === "Objects") {
      ast.propertySignatures.forEach((ps) =>
        walk(ps.type, from, [...at, String(ps.name)], ps.type.context?.isOptional === true)
      )
    }
    seen.delete(ast)
  }
  const top = (ast: SchemaAST.AST): void => {
    if (ast._tag === "Suspend") return top(ast.thunk())
    if (ast._tag === "Union") return ast.types.forEach(top)
    if (ast._tag !== "Objects") return
    for (const ps of ast.propertySignatures) {
      const c = ps.type.annotations?.["diagram/collection"]
      const key = String(ps.name)
      if (!isCollectionAnnotation(c) || ps.type._tag !== "Arrays" || collections.some((x) => x.key === key)) continue
      collections.push({ key, id: c.id, role: c.role, label: c.label, order: c.order === true, value: c.value })
      for (const t of ps.type.rest) walk(t, key, [], false)
    }
  }
  top(schema.ast)
  const out: Catalog = { collections, refs: [...sites.values()] }
  catalogs.set(schema.ast, out)
  return out
}

/** One part: a collection key and an id. */
export interface Ref {
  readonly collection: string
  readonly id: string
}

/** A part's key, `collection/id`; also the id of the part's main mark (`nodes/review`, `nodes/review#label`). */
export const key = (ref: Ref): string => `${ref.collection}/${ref.id}`

/** Parses a key or a mark id back into a part. */
export const fromKey = (key: string): Option.Option<Ref> => {
  const slash = key.indexOf("/")
  if (slash <= 0) return Option.none()
  // A mark's suffix is a word (`#label`, `#head`): the trailing ones go, never from the start. A number (`#2`) stays,
  // with all before it: it belongs to a repeated edge's key or an index key.
  const id = key.slice(slash + 1).replace(/(?!^)(?:#(?!\d+(?=#|$))[^#]*)+$/, "")
  return id === "" ? Option.none() : Option.some({ collection: key.slice(0, slash), id })
}

/** The keys of `M` whose values are arrays of records. */
export type Collections<M> =
  & {
    readonly [K in keyof M]-?: NonNullable<M[K]> extends ReadonlyArray<infer A> ? A extends object ? K : never : never
  }[keyof M]
  & string

/** The element type of collection `K`. */
export type ElementOf<M, K extends keyof M> = NonNullable<M[K]> extends ReadonlyArray<infer A> ? A : never

const collsOf = (schema: Schema.Top) => Keys.collsOf(catalog(schema))

/** A typed by-id optic on one part: the edit primitive for code. */
export const at = <M, E, K extends Collections<M>>(
  diagram: Diagram.Diagram<M, E>,
  collection: K,
  id: string
): Optic.Optional<M, ElementOf<M, K>> => {
  const colls = collsOf(diagram)
  const find = (model: M) => {
    const elements: unknown = model[collection]
    const i = Keys.indexOf(colls, model, collection, id)
    return i < 0 || !Array.isArray(elements) ? undefined : { elements, i }
  }
  const missing = () => Result.fail(new SchemaIssue.InvalidValue({ message: `no ${collection}/${id}` }))
  return Optic.makeOptional<M, ElementOf<M, K>>(
    (model: M) => {
      const hit = find(model)
      return hit ? Result.succeed(hit.elements[hit.i]) : missing()
    },
    (element: ElementOf<M, K>, model: M) => {
      const hit = find(model)
      return hit ? Result.succeed({ ...model, [collection]: hit.elements.with(hit.i, element) }) : missing()
    }
  )
}

/**
 * Id-pointers. `toIdPointer` turns `/nodes/3/label` into `/nodes/review/label`; `fromIdPointer` goes back. Every
 * `at` in a problem and every path in a patch may use either form; ids win where a part has one.
 */
export const toIdPointer = <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, pointer: string): string => {
  const [head = "", token = "", ...rest] = Keys.tokens(pointer)
  const coll = collsOf(diagram).find((c) => c.key === head)
  const keys = coll === undefined ? [] : Keys.keysOf(Keys.elementsOf(model, head), coll)
  const k = /^\d+$/.test(token) && !keys.includes(token) ? keys[Number(token)] : undefined
  return k === undefined ? pointer : Keys.pointer([head, k, ...rest])
}

export const fromIdPointer =
  <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, pointer: string): Option.Option<string> =>
    Option.fromUndefinedOr(Keys.resolvePath(collsOf(diagram), model, pointer))

/** The part a pointer (either form) falls inside, if any. */
export const fromPointer =
  <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, pointer: string): Option.Option<Ref> => {
    const [collection = "", id = ""] = Keys.tokens(toIdPointer(diagram)(model, pointer))
    return Keys.indexOf(collsOf(diagram), model, collection, id) < 0 ? Option.none() : Option.some({ collection, id })
  }

/** One field test: equal to a value, one of some values, or within a range. */
export type Test =
  | { readonly is: Schema.Json }
  | { readonly in: ReadonlyArray<Schema.Json> }
  | { readonly from?: number | undefined; readonly to?: number | undefined }

export const Test: Schema.Codec<Test, Test> = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Struct({ is: Schema.Json }),
  /*#__PURE__*/ Schema.Struct({ in: /*#__PURE__*/ Schema.Array(Schema.Json) }),
  /*#__PURE__*/ Schema.Struct({
    from: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    to: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  })
])

/**
 * The one selector language. Layout rules, look rules, highlighting, the board and agents all pick parts and
 * marks with it. Every field narrows. Specificity for looks runs id, class, where, collection, role, type, state.
 *
 * `{ "collection": "nodes", "where": { "status": { "is": "blocked" } } }` picks the blocked nodes.
 */
export interface Select {
  /** A diagram type's name, for looks shared across types. */
  readonly type?: string | undefined
  readonly collection?: string | undefined
  /** A mark role from the scene: node, edge, label, group, lane, axis, series, legend, title... */
  readonly role?: string | undefined
  readonly ids?: ReadonlyArray<string> | undefined
  /** A class the model gives a part (Mermaid `classDef`, or a `class` field). */
  readonly class?: string | undefined
  /** Field tests on the part's model data; all must pass. */
  readonly where?: Readonly<Record<string, Test>> | undefined
  /** A presenter state: selected, hovered, dragging, candidate, provisional, or one the page names. */
  readonly state?: string | undefined
}

export const Select: Schema.Codec<Select, Select> = /*#__PURE__*/ Schema.Struct({
  /** A diagram type's name, for looks shared across types. */
  type: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  collection: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  /** A mark role from the scene: node, edge, label, group, lane, axis, series, legend, title... */
  role: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  ids: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.String)),
  /** A class the model gives a part (Mermaid `classDef`, or a `class` field). */
  class: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  /** Field tests on the part's model data; all must pass. */
  where: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Record(Schema.String, Test)),
  /** A presenter state: selected, hovered, dragging, candidate, provisional, or one the page names. */
  state: /*#__PURE__*/ Schema.optionalKey(Schema.String)
}).annotate({ identifier: "Select" })

/** The parts a selector picks, in model order (`role` and `state` are ignored here; they narrow marks). */
export const select = <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, selector: Select): ReadonlyArray<Ref> =>
  Keys.selectIn(model, collsOf(diagram), selector, diagram.name)
