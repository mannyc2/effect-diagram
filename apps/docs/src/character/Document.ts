/**
 * Editing the reader's copy of a page (r10 §8, R-CHAR-29, R-CHAR-47): checked JSON Patch on the page document. The
 * policy: add, remove and replace only, every path under `/blocks`, at most 20 operations; all or nothing, so the
 * patched page must decode and every diagram on it must have passed the library's checks. A block that shows one of
 * the catalog's examples is drawn by the build alone, so an edit may not add one the page did not show. The build
 * checks each tour's edits (reading, salvaging and checking every diagram they add) and ships the diagram sources it
 * checked; a page in the browser accepts a patched diagram only if it is one of those. Undo plays the inverse patch.
 */
import * as Array from "effect/Array"
import * as JsonPatch from "effect/JsonPatch"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Page from "../Page.ts"

const Path = Schema.String.check(Schema.isPattern(/^\/blocks\/(-|\d+)(\/[A-Za-z0-9_-]+)*$/))
export const Op = Schema.Union([
  Schema.Struct({ op: Schema.Literal("add"), path: Path, value: Schema.Json }),
  Schema.Struct({ op: Schema.Literal("remove"), path: Path }),
  Schema.Struct({ op: Schema.Literal("replace"), path: Path, value: Schema.Json })
])
export const Edit = Schema.Struct({
  /** What changed, in words, for the live region. */
  words: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  ops: Schema.Array(Op).check(Schema.isMinLength(1), Schema.isMaxLength(20))
})
export type Edit = typeof Edit.Type

/** A diagram source as one string: what the build checked, and what a patched page may hold. */
export const sourceKey = (s: Page.Page["blocks"][number]): string | undefined =>
  s._tag === "diagram" || s._tag === "example"
    ? `${s.diagram.format}\n${s.diagram.type ?? ""}\n${s.diagram.text}`
    : undefined

const decodePage = Schema.decodeUnknownResult(Page.Page)
const decodeEdit = Schema.decodeUnknownResult(Edit)

/** An edit under the policy, patched onto a page: the patch applies and the page decodes. The page, or why not. */
export const patch = (doc: Page.Page, edit: Edit): Result.Result<Page.Page, string> => {
  const patched = Result.try({
    try: () => JsonPatch.apply(edit.ops as JsonPatch.JsonPatch, doc as unknown as Schema.Json),
    catch: (e) => `the patch does not apply: ${e instanceof Error ? e.message : globalThis.String(e)}`
  })
  if (Result.isFailure(patched)) return Result.fail(patched.failure)
  const page = decodePage(patched.success)
  return Result.isFailure(page)
    ? Result.fail(`the page no longer decodes: ${globalThis.String(page.failure)}`)
    : Result.succeed(page.success)
}

/**
 * A patched page accepted, or why not: it shows no example `doc` did not show, and every diagram on it is one
 * `checked` holds.
 */
export const accept = (
  doc: Page.Page,
  page: Page.Page,
  checked: ReadonlySet<string>
): Result.Result<Page.Page, string> => {
  const shown = new Map(Array.flatMap(doc.blocks, (b) => (b._tag === "shows" ? [[b.id, b.example] as const] : [])))
  for (const b of page.blocks) {
    if (b._tag === "shows" && shown.get(b.id) !== b.example) {
      return Result.fail(`block ${b.id}: an example the page did not show, which only the build draws`)
    }
  }
  for (const b of page.blocks) {
    const key = sourceKey(b)
    if (key !== undefined && !checked.has(key)) return Result.fail(`block ${b.id}: a diagram the library did not check`)
  }
  return Result.succeed(page)
}

/**
 * Applies an edit to a page, all or nothing: the edit decodes under the policy, the patch applies, the page
 * decodes, and every diagram on it is one `checked` holds. The page, or why not.
 */
export const apply = (
  doc: Page.Page,
  input: unknown,
  checked: ReadonlySet<string>
): Result.Result<Page.Page, string> => {
  const edit = decodeEdit(input)
  if (Result.isFailure(edit)) return Result.fail(`the edit breaks the policy: ${globalThis.String(edit.failure)}`)
  return Result.flatMap(patch(doc, edit.success), (page) => accept(doc, page, checked))
}

/** The path of what an op's path is in: up to its last `/`, the policy's paths all having one (none: the root). */
const parentOf = (path: string): string =>
  Option.match(String.lastIndexOf(path, "/"), { onNone: () => "", onSome: (i) => String.slice(path, 0, i) })

const valueAt = (doc: unknown, path: string): unknown =>
  Array.reduce(String.split(path, "/").slice(1), doc, (v: unknown, k) => {
    if (Array.isArray(v)) return v[Number(k)]
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>)[k] : undefined
  })

/**
 * The patch that takes the edited page back to `before`: each op's inverse, read from the page as it stood when the
 * op ran, in reverse order. So undo is as small as the edit, and passes the same policy.
 */
export const inverse = (before: Page.Page, edit: Edit): Edit => {
  let doc = before as unknown as Schema.Json
  const back: Array<typeof Op.Type> = []
  for (const op of edit.ops) {
    const parent = parentOf(op.path)
    const list = valueAt(doc, parent)
    const path = String.endsWith(op.path, "/-") && Array.isArray(list) ? `${parent}/${list.length}` : op.path
    const was = valueAt(doc, path) as Schema.Json | undefined
    if (op.op === "add") {
      back.unshift(
        Array.isArray(list) || was === undefined ? { op: "remove", path } : { op: "replace", path, value: was }
      )
    } else if (op.op === "remove") back.unshift({ op: "add", path, value: was ?? null })
    else back.unshift({ op: "replace", path, value: was ?? null })
    doc = JsonPatch.apply([op] as JsonPatch.JsonPatch, doc)
  }
  return { words: "Undone.", ops: back }
}

/** The diagram blocks an edit added: what `show: "draw"` builds. */
export const added = (before: Page.Page, after: Page.Page): ReadonlyArray<string> => {
  const had = new Set(Array.map(before.blocks, (b) => b.id))
  return Array.map(
    Array.filter(after.blocks, (b) => !had.has(b.id) && (b._tag === "diagram" || b._tag === "example")),
    (b) => b.id
  )
}

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  const ka = Record.keys(ra)
  const kb = Record.keys(rb)
  return ka.length === kb.length && Array.every(ka, (k) => same(ra[k], rb[k]))
}

/** The blocks of `after` that are new or changed against `before`: the ones whose markup must be put in. */
export const changed = (before: Page.Page, after: Page.Page): ReadonlyArray<string> => {
  const was = new Map(Array.map(before.blocks, (b) => [b.id, b] as const))
  return Array.map(Array.filter(after.blocks, (b) => !same(was.get(b.id), b)), (b) => b.id)
}
