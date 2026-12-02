/**
 * One value for every change. A checker's fix, an editor action, a drop, an undo step, a form's restatement of a
 * model, a board restyle and an agent's edit are all RFC 6902 JSON Patches over the model's encoded JSON. Paths
 * may be id-pointers (`/edges/approved->receipt/to`). `apply` re-checks through the diagram's Schema, so a patch
 * never leaves an invalid model behind. Effect's `JsonPatch` covers add, remove and replace; so does this module.
 *
 * @since 1.0.0
 */
import { dual } from "effect/Function"
import * as Reducer from "effect/Reducer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaIssue from "effect/SchemaIssue"
import * as TextDiff from "effect/TextDiff"
import type * as Diagram from "./Diagram.ts"
import * as Check from "./internal/check.ts"
import * as Keys from "./internal/keys.ts"
import * as Plain from "./internal/patch.ts"
import * as Run from "./internal/run.ts"
import type * as Kernel from "./Kernel.ts"
import * as Part from "./Part.ts"
import type * as Problem from "./Problem.ts"

export { Operation, Patch } from "./internal/patch.ts"

type Patch = Plain.Patch
type Operation = Plain.Operation

export const empty: Patch = []

/** Concatenation. */
export const combine: {
  (that: Patch): (self: Patch) => Patch
  (self: Patch, that: Patch): Patch
} = /*#__PURE__*/ dual(2, (self: Patch, that: Patch): Patch => [...self, ...that])

/** Concatenation as a Reducer: an undo history folds with it. */
export const ReducerConcat: Reducer.Reducer<Patch> = /*#__PURE__*/ Reducer.make<Patch>((a, b) => [...a, ...b], empty)

const format = /*#__PURE__*/ SchemaIssue.makeFormatterDefault()

const encode = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): unknown => {
  const r = Schema.encodeUnknownResult(diagram)(model)
  return Result.isSuccess(r) ? r.success : model
}

const collsOf = <M, E>(diagram: Diagram.Diagram<M, E>) => Keys.collsOf(Part.catalog(diagram))

/** An agent's operations are decoded before any applies: an unknown `op` or a missing `value` changes nothing. */
const decoded = (patch: unknown): Result.Result<Patch, Problem.DiagramError> => {
  const r = Schema.decodeUnknownResult(Plain.Patch, { errors: "all" })(patch)
  return Result.isSuccess(r) ? Result.succeed(r.success) : Result.fail(Check.invalid([{
    code: "wrong-value",
    severity: "error",
    at: "",
    message: `the patch is not a list of RFC 6902 add, remove and replace operations: ${format(r.failure.issue)}`
  }]))
}

/** Applies operations with no check; a failed one is a problem at its path. */
const run = (
  colls: ReadonlyArray<Keys.Coll>,
  doc: unknown,
  patch: Patch
): Result.Result<unknown, Problem.DiagramError> => {
  const r = Plain.apply(colls, doc, patch)
  return "doc" in r
    ? Result.succeed(r.doc)
    : Result.fail(
      Check.invalid([{ code: "wrong-value", severity: "error", at: patch[r.at]?.path ?? "", message: r.message }])
    )
}

/** Applies a patch to the encoded model, then decodes through the diagram, so every check runs. */
export const apply = <M, E>(diagram: Diagram.Diagram<M, E>): {
  (patch: Patch): (model: M) => Result.Result<M, Problem.DiagramError>
  (model: M, patch: Patch): Result.Result<M, Problem.DiagramError>
} =>
  dual(
    2,
    (model: M, patch: Patch): Result.Result<M, Problem.DiagramError> =>
      Result.flatMap(decoded(patch), (ops) =>
        Result.flatMap(run(collsOf(diagram), encode(diagram, model), ops), (doc) => Check.check(diagram, doc)))
  )

/**
 * Applies a patch to input that does not decode yet, then checks it: how a checker's fix reaches a broken model
 * (id-pointers resolve against the raw input). Past `maxParts` it fails `too-large`.
 */
export const applyUnknown = <M, E>(diagram: Diagram.Diagram<M, E>) =>
(
  input: unknown,
  patch: Patch,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): Result.Result<M, Problem.DiagramError> => {
  const max = Run.limits(options?.budget).maxParts
  const n = Check.parts(Part.catalog(diagram), input)
  if (n > max) return Result.fail(Check.tooLarge(max, n))
  return Result.flatMap(
    decoded(patch),
    (ops) => Result.flatMap(run(collsOf(diagram), input, ops), (doc) => Check.check(diagram, doc, options?.budget))
  )
}

type Writer = ReturnType<typeof Plain.writer>

/** A record's own keys with a value: an undefined value is an absent key, as in JSON text. */
const present = (r: Keys.Rec): Array<string> => Object.keys(r).filter((k) => r[k] !== undefined)

/** Field operations from one record to another: nested records recurse, anything else is replaced whole. */
const fields = (base: Keys.Path, a: Keys.Rec, b: Keys.Rec, w: Writer): void => {
  const had = new Set(present(a))
  const has = new Set(present(b))
  for (const k of had) if (!has.has(k)) w.push({ op: "remove", path: [...base, k] })
  for (const k of has) {
    const was = a[k]
    const now = b[k]
    if (!had.has(k)) w.push({ op: "add", path: [...base, k], value: Keys.toJson(now) })
    else if (Keys.isRec(was) && Keys.isRec(now)) fields([...base, k], was, now, w)
    else if (!Keys.same(was, now)) w.push({ op: "replace", path: [...base, k], value: Keys.toJson(now) })
  }
}

/**
 * The patch from `before` to `after`; collection elements are matched by id (`TextDiff` over their keys), so a
 * reorder is a few operations. Each path names its element by key as the document stands when it applies.
 */
export const diff = <M, E>(diagram: Diagram.Diagram<M, E>) => (before: M, after: M): Patch => {
  const a = encode(diagram, before)
  const b = encode(diagram, after)
  if (!Keys.isRec(a) || !Keys.isRec(b)) {
    return Keys.same(a, b)
      ? []
      : [{ op: "replace", path: "", value: Keys.toJson(b) }]
  }
  const colls = collsOf(diagram)
  const w = Plain.writer(colls, a)
  const rest: Record<string, unknown> = { ...b }
  for (const coll of colls) {
    const was = a[coll.key]
    const now = b[coll.key]
    if (!Array.isArray(was) || !Array.isArray(now)) continue
    delete rest[coll.key]
    let at = 0
    let i = 0
    let j = 0
    for (const edit of TextDiff.diff(Keys.keysOf(was, coll), Keys.keysOf(now, coll), { maxEdits: 2_000 })) {
      for (let n = 0; n < edit.items.length; n++) {
        if (edit._tag === "Delete") {
          w.push({ op: "remove", path: [coll.key, at] })
          i++
        } else if (edit._tag === "Insert") {
          w.push({ op: "add", path: [coll.key, at], value: Keys.toJson(now[j++]) })
          at++
        } else {
          const x = was[i++]
          const y = now[j++]
          if (Keys.isRec(x) && Keys.isRec(y)) fields([coll.key, at], x, y, w)
          else if (!Keys.same(x, y)) w.push({ op: "replace", path: [coll.key, at], value: Keys.toJson(y) })
          at++
        }
      }
    }
  }
  fields([], Object.fromEntries(Object.entries(a).filter(([k]) => k in rest || !(k in b))), rest, w)
  return w.out
}

/** A resolved pointer's tokens, with a collection element's index as a number so `tokenPath` can name it. */
const indexed = (colls: ReadonlyArray<Keys.Coll>, path: string): Array<string | number> => {
  const t: Array<string | number> = Keys.tokens(path)
  const [head, index] = t
  if (colls.some((c) => c.key === head) && typeof index === "string" && /^\d+$/.test(index)) t[1] = Number(index)
  return t
}

/** The patch that undoes `patch` when it was applied to `before`. */
export const invert = <M, E>(diagram: Diagram.Diagram<M, E>) => (before: M, patch: Patch): Patch => {
  const colls = collsOf(diagram)
  let doc = encode(diagram, before)
  const out: Array<Operation> = []
  for (const op of patch) {
    const path = Keys.resolvePath(colls, doc, op.path)
    const next = path === undefined ? undefined : Plain.apply(colls, doc, [op])
    if (path === undefined || next === undefined || !("doc" in next)) break
    // Each inverse applies to the document this operation leaves, so its tokens are taken there.
    const there = (p: Keys.Path, add = false) => Keys.tokenPath(colls, next.doc, p, add)
    const t = indexed(colls, path)
    const parent = Keys.valueAt(doc, t.slice(0, -1))
    const last = t.at(-1)
    const old = last === undefined ? doc : Keys.valueAt(parent, [last])
    const had = last === undefined ||
      (Array.isArray(parent)
        ? last !== "-" && Number(last) < parent.length
        : Keys.isRec(parent) && String(last) in parent)
    if (op.op === "add" && Array.isArray(parent)) {
      out.push({ op: "remove", path: there([...t.slice(0, -1), last === "-" ? parent.length : Number(last)]) })
    } else if (op.op === "remove") out.push({ op: "add", path: there(t, true), value: Keys.toJson(old) })
    else out.push(had ? { op: "replace", path: there(t), value: Keys.toJson(old) } : { op: "remove", path: there(t) })
    doc = next.doc
  }
  return out.reverse()
}

/** Renames a part and every reference to it, found through the catalog. */
export const rename = <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, part: Part.Ref, id: string): Patch => {
  const cat = Part.catalog(diagram)
  const colls = Keys.collsOf(cat)
  const doc = encode(diagram, model)
  const coll = colls.find((c) => c.key === part.collection)
  const own = Keys.isRec(doc) ? doc[part.collection] : undefined
  if (!Keys.isRec(doc) || coll === undefined || !Array.isArray(own)) return []
  const index = Keys.keysOf(own, coll).indexOf(part.id)
  if (index < 0) return []
  const old = Keys.valueAt(own, [index, coll.id])
  const w = Plain.writer(colls, doc)
  w.push({
    op: old === undefined ? "add" : "replace",
    path: [part.collection, index, coll.id],
    value: id,
    description: `renames ${part.id} to ${id}`
  })
  for (const site of typeof old === "string" ? cat.refs : []) {
    const elements = doc[site.from]
    if (!site.to.includes(part.collection) || !Array.isArray(elements)) continue
    elements.forEach((e, i) => {
      for (const [path, v] of Keys.reach(e, site.at)) {
        if (v === old) w.push({ op: "replace", path: [site.from, i, ...path], value: id })
      }
    })
  }
  return w.out
}

/** Removes a part and what depends on it: parts that must name it go too; optional references to it are unset. */
export const remove = <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, part: Part.Ref): Patch => {
  const cat = Part.catalog(diagram)
  const colls = Keys.collsOf(cat)
  const doc = encode(diagram, model)
  if (!Keys.isRec(doc)) return []
  const gone = new Map<string, Set<number>>()
  const inner: Array<Keys.Path> = []
  const visit = (key: string, index: number): void => {
    const coll = colls.find((c) => c.key === key)
    const set = gone.get(key) ?? new Set<number>()
    if (coll === undefined || index < 0 || set.has(index)) return
    gone.set(key, set.add(index))
    const id = Keys.valueAt(doc, [key, index, coll.id])
    for (const site of typeof id === "string" ? cat.refs : []) {
      const elements = doc[site.from]
      if (!site.to.includes(key) || !Array.isArray(elements)) continue
      elements.forEach((e, i) => {
        for (const [path, v] of Keys.reach(e, site.at)) {
          if (v !== id) continue
          const holder = Check.holder(site, path)
          if (holder.length === 0) visit(site.from, i)
          else inner.push([site.from, i, ...holder])
        }
      })
    }
  }
  const coll = colls.find((c) => c.key === part.collection)
  const own = doc[part.collection]
  if (coll === undefined || !Array.isArray(own)) return []
  visit(part.collection, Keys.keysOf(own, coll).indexOf(part.id))
  // An element its unsets would break (a reference optional in one union member, required in another) goes whole.
  const tests = Check.elementTests(diagram)
  for (let changed = true; changed;) {
    changed = false
    const unsets = new Map<string, { readonly key: string; readonly index: number; readonly paths: Array<Keys.Path> }>()
    for (const [key, index, ...path] of inner) {
      if (typeof key !== "string" || typeof index !== "number" || gone.get(key)?.has(index)) continue
      const entry = unsets.get(`${key}/${index}`) ?? { key, index, paths: [] }
      entry.paths.push(path)
      unsets.set(`${key}/${index}`, entry)
    }
    for (const { index, key, paths } of unsets.values()) {
      if (!Check.breaks(tests, key, Keys.valueAt(doc, [key, index]), paths)) continue
      visit(key, index)
      changed = true
    }
  }
  const w = Plain.writer(colls, doc)
  const stays = inner.filter(([key, i]) => typeof key !== "string" || typeof i !== "number" || !gone.get(key)?.has(i))
  for (const path of stays.sort(Keys.descending)) w.push({ op: "remove", path })
  for (const [key, set] of gone) {
    for (const i of [...set].sort((x, y) => y - x)) w.push({ op: "remove", path: [key, i] })
  }
  return w.out
}

/** Rewrites id-pointer paths to index paths against a model (what `apply` does first). */
export const resolve =
  <M, E>(diagram: Diagram.Diagram<M, E>) => (model: M, patch: Patch): Result.Result<Patch, Problem.DiagramError> => {
    const colls = collsOf(diagram)
    let doc = encode(diagram, model)
    const out: Array<Operation> = []
    for (const op of patch) {
      const path = Keys.resolvePath(colls, doc, op.path)
      if (path === undefined) {
        return Result.fail(
          Check.invalid([{ code: "wrong-value", severity: "error", at: op.path, message: `${op.path} names no part` }])
        )
      }
      const next = run(colls, doc, [op])
      if (Result.isFailure(next)) return Result.fail(next.failure)
      out.push({ ...op, path })
      doc = next.success
    }
    return Result.succeed(out)
  }
