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
    const path = Keys.resolvePath(colls, at, op.path)
    if (path === undefined) return { at: i, message: `${op.path} names no part` }
    try {
      at = JsonPatch.apply([{ ...op, path }], at)
    } catch (e) {
      return { at: i, message: `${op.op} at ${op.path}: ${e instanceof Error ? e.message : String(e)}` }
    }
  }
  return { doc: at }
}
