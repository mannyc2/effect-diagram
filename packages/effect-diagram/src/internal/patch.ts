/**
 * The Patch Schemas, apart from Patch.ts so Problem.ts can hold a fix without a module cycle, and the plain half of
 * `Patch`: id-pointers resolved against the document as it changes, then Effect's RFC 6902 add, remove and replace,
 * with no check. Forms and drags apply patches this way; `Patch.apply` adds the Schema check.
 */
import * as JsonPatch from "effect/JsonPatch"
import * as Result from "effect/Result"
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
type Indexed =
  & { readonly path: Keys.Path; readonly description?: string }
  & (
    | { readonly op: "add" | "replace"; readonly value: Schema.Json }
    | { readonly op: "remove" }
  )

/** Applies one operation whose path is already an RFC 6901 index pointer (boundary adapter around throwing `JsonPatch.apply`). */
export const stepAt = (doc: Schema.Json, op: Operation, path: string): Result.Result<Schema.Json, string> => {
  try {
    return Result.succeed(JsonPatch.apply([{ ...op, path }], doc))
  } catch (e) {
    return Result.fail(`${op.op} at ${op.path}: ${Keys.errorMessage(e)}`)
  }
}

/** One operation on a JSON document, its id-pointer resolved first; `Result` keeps valid string roots distinct from errors. */
const step = (colls: ReadonlyArray<Keys.Coll>, doc: Schema.Json, op: Operation): Result.Result<Schema.Json, string> => {
  const path = Keys.resolvePath(colls, doc, op.path)
  return path === undefined ? Result.fail(`${op.path} names no part`) : stepAt(doc, op, path)
}

/**
 * Writes a patch over a working copy of `doc`: each operation's path is turned into tokens against the copy as it is
 * when that operation lands, then the operation lands. A failed operation leaves the working copy intact (never
 * reverting earlier changes) and returns `false`.
 */
export const writer = (colls: ReadonlyArray<Keys.Coll>, doc: unknown) => {
  let at: Schema.Json | undefined = Keys.isJson(doc) ? doc : undefined
  const out: Array<Operation> = []
  return {
    out,
    doc: (): unknown => at ?? doc,
    /** An index path becomes tokens here; a pointer (a fix found against the copy as it stands) is kept. */
    push: (op: Indexed | Operation): boolean => {
      const path = typeof op.path === "string" ? op.path : Keys.tokenPath(colls, at ?? doc, op.path, op.op === "add")
      const next = { ...op, path }
      if (at === undefined) {
        out.push(next)
        return false
      }
      const r = step(colls, at, next)
      if (Result.isFailure(r)) return false
      at = r.success
      out.push(next)
      return true
    }
  }
}

/** Applies a patch with no check, resolving id-pointers against the document as it changes. */
export const apply = (colls: ReadonlyArray<Keys.Coll>, doc: unknown, patch: Patch) => {
  if (!Keys.isJson(doc)) return { at: 0, message: "the document is not JSON" }
  let at: Schema.Json = doc
  for (const [i, op] of patch.entries()) {
    const r = step(colls, at, op)
    if (Result.isFailure(r)) return { at: i, message: r.failure }
    at = r.success
  }
  return { doc: at }
}
