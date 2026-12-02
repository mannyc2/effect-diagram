/**
 * The Patch Schemas, apart from Patch.ts so Problem.ts can hold a fix without a module cycle, and the plain half of
 * `Patch`: id-pointers resolved against the document as it changes, then Effect's RFC 6902 add, remove and replace,
 * with no check. Forms and drags apply patches this way; `Patch.apply` adds the Schema check.
 */
import * as JsonPatch from "effect/JsonPatch"
import * as Schema from "effect/Schema"
import * as Keys from "./keys.ts"

const description = /*#__PURE__*/ Schema.optionalKey(Schema.String)

/** One operation; `description` says why, in words an agent can relay. */
export const Operation = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.Struct({
    op: /*#__PURE__*/ Schema.Literal("add"),
    path: Schema.String,
    value: Schema.Json,
    description
  }),
  /*#__PURE__*/ Schema.Struct({ op: /*#__PURE__*/ Schema.Literal("remove"), path: Schema.String, description }),
  /*#__PURE__*/ Schema.Struct({
    op: /*#__PURE__*/ Schema.Literal("replace"),
    path: Schema.String,
    value: Schema.Json,
    description
  })
]).annotate({ identifier: "PatchOperation" })

export type Operation = typeof Operation.Type

/** A patch: operations applied in order. Structurally an Effect `JsonPatch.JsonPatch`. */
export const Patch = /*#__PURE__*/ Schema.Array(Operation).annotate({
  identifier: "Patch",
  description: "RFC 6902 JSON Patch (add, remove, replace); paths may use part ids instead of array positions"
})

export type Patch = typeof Patch.Type

/** An operation whose path is an index path, as code computes it. */
export type Indexed =
  | {
    readonly op: "add" | "replace"
    readonly path: Keys.Path
    readonly value: Schema.Json
    readonly description?: string
  }
  | { readonly op: "remove"; readonly path: Keys.Path; readonly description?: string }

/** One operation on a JSON document, its id-pointer resolved first; the message says why it does not apply. */
const step = (colls: ReadonlyArray<Keys.Coll>, doc: Schema.Json, op: Operation): Schema.Json | string => {
  const path = Keys.resolvePath(colls, doc, op.path)
  if (path === undefined) return `${op.path} names no part`
  try {
    return JsonPatch.apply([{ ...op, path }], doc)
  } catch (e) {
    return `${op.op} at ${op.path}: ${e instanceof Error ? e.message : String(e)}`
  }
}

/**
 * Writes a patch over a working copy of `doc`: each operation's path is turned into tokens against the copy as it is
 * when that operation lands, then the operation lands. Diffs, inverses, renames and removes are written this way.
 */
export const writer = (colls: ReadonlyArray<Keys.Coll>, doc: unknown) => {
  // Undefined once the copy cannot follow (no JSON, or an operation that does not apply): tokens then use `doc`.
  let at: Schema.Json | undefined = Keys.isJson(doc) ? doc : undefined
  const out: Array<Operation> = []
  return {
    out,
    doc: (): unknown => at ?? doc,
    /** An index path becomes tokens here; a pointer (a fix found against the copy as it stands) is kept. */
    push: (op: Indexed | Operation): void => {
      const path = typeof op.path === "string" ? op.path : Keys.tokenPath(colls, at ?? doc, op.path, op.op === "add")
      const next = { ...op, path }
      out.push(next)
      if (at === undefined) return
      const r = step(colls, at, next)
      at = typeof r === "string" ? undefined : r
    }
  }
}

/** Where a plain apply stopped: the operation's index and why. */
export interface Failed {
  readonly at: number
  readonly message: string
}

/** Applies a patch with no check, resolving id-pointers against the document as it changes. */
export const apply = (
  colls: ReadonlyArray<Keys.Coll>,
  doc: unknown,
  patch: Patch
): { readonly doc: unknown } | Failed => {
  if (!Keys.isJson(doc)) return { at: 0, message: "the document is not JSON" }
  let at: Schema.Json = doc
  for (const [i, op] of patch.entries()) {
    const r = step(colls, at, op)
    if (typeof r === "string") return { at: i, message: r }
    at = r
  }
  return { doc: at }
}
