/**
 * Random valid edits of a model (the test kits, U-recommended), for property tests of an app's own edit handling.
 * `edits` exposes `effect/Arbitrary`, which Effect 4 marks unstable.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { connect, encode, type Rec, rec } from "../internal/testing/doc.ts"
import { Pick255 } from "../internal/testing/schemas.ts"
import { arbitrary } from "./models.ts"

/** A random edit: a patch, and the model it leaves. */
export interface Edit<M> {
  readonly patch: Patch.Patch
  readonly model: M
}

const Choice = Pick255
/** One edit's choices, each counted round the places there are (today's TestStates). */
const Choices = /*#__PURE__*/ Schema.Struct({ kind: Choice, part: Choice, given: Choice, to: Choice })

/** `id` if no part holds it, else `id_2`, `id_3` and on; ids keep only the characters `Part.Id` allows. */
const unused = (taken: ReadonlySet<string>, id: string): string => {
  const base = String.replace(String.replace(id, /[^\p{L}\p{N}_.-]/gu, "_"), /^-/, "_")
  let out = base
  for (let n = 2; taken.has(out); n++) out = `${base}_${n}`
  return out
}

/**
 * One edit its choices pick, as a patch that applies and checks, else none: a part of `donor` added under an id of
 * its own, a part removed with what depends on it, moved in its list, renamed with every reference to it, given the
 * fields of a donor's part of its collection, or a field of the model's own set as the donor has it. A pick that
 * fails tries the next part and the next donor's part, eight times.
 */
const edit = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, donor: Rec, c: typeof Choices.Type) => {
  const colls = diagram.collections
  const doc = rec(encode(diagram, model))
  const parts = Array.flatMap(
    colls,
    (coll) => Array.map(Part.keysOf(Part.elementsOf(doc, coll.key), coll), (id, i) => ({ coll, id, i }))
  )
  const taken = new Set(Array.map(parts, (p) => p.id))
  const fields = Array.filter(Record.keys({ ...doc, ...donor }), (k) => !Array.some(colls, (coll) => coll.key === k))
  const after = (next: Rec): Patch.Patch | undefined => {
    const r = Data.check(diagram.schema, connect(diagram, next))
    return Result.isSuccess(r) ? Patch.diff(diagram)(model, r.success) : undefined
  }
  const put = (key: string, change: (list: Array<unknown>) => unknown) => {
    const list = [...Part.elementsOf(doc, key)]
    change(list)
    return after({ ...doc, [key]: list })
  }
  const named = (
    e: Rec,
    coll: Part.Keying & { readonly id: string },
    id: unknown
  ) => (typeof id === "string" ? { ...e, [coll.id]: id } : e)
  const kind = c.kind % 6
  for (let attempt = 0; attempt < 8; attempt++) {
    const p = parts[(c.part + attempt) % parts.length]
    const ref = p && { collection: p.coll.key, id: p.id }
    // A change takes a donor's part of the part's own collection; an add takes any.
    const given = Array.flatMap(
      colls,
      (coll) =>
        kind === 4 && coll !== p?.coll ? [] : Array.map(Part.elementsOf(donor, coll.key), (e) => ({ coll, e: rec(e) }))
    )
    const g = given[(c.given + attempt) % given.length]
    const field = fields[(c.part + attempt) % fields.length]
    const patch = kind === 0
      ? g && put(g.coll.key, (l) => {
        const id = g.e[g.coll.id]
        l.splice(c.to % (l.length + 1), 0, named(g.e, g.coll, typeof id === "string" ? unused(taken, id) : id))
      })
      : kind === 1
      ? ref && Patch.remove(diagram)(model, ref)
      : kind === 2
      ? p && put(p.coll.key, (l) => l.splice(c.to % l.length, 0, ...l.splice(p.i, 1)))
      : kind === 3
      ? ref && Patch.rename(diagram)(model, ref, unused(taken, `${ref.id}_${c.to}`))
      : kind === 4
      ? p && g && put(p.coll.key, (l) => (l[p.i] = named(g.e, p.coll, rec(l[p.i])[p.coll.id])))
      : field &&
        after(
          Record.fromEntries(
            Array.filter(Record.toEntries({ ...doc, [field]: donor[field] }), ([, v]) => v !== undefined)
          )
        )
    if (!patch || patch.length === 0) continue
    const r = Patch.apply(diagram)(model, patch)
    if (Result.isSuccess(r)) return { patch, model: r.success }
  }
  return undefined
}

const ChoicesArbitrary = /*#__PURE__*/ Arbitrary.schema(Choices)

/**
 * Random edits of a model, for property tests of an app's own edit handling (today's TestStates): at most `count`
 * (default 8), each a patch that `Patch.apply` applies to the model the edits before it leave and that checks
 * there, given with that model. What an edit adds or sets comes from a model `arbitrary` draws, so it is the
 * Schema's own, its references connected by the checker's fixes; an edit no part allows is left out. A failing
 * property shrinks to fewer edits, each nearer the first kind (an add) and the first part.
 * @stability unstable
 */
export const edits = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M,
  options?: { readonly count?: number | undefined }
): Arbitrary.Arbitrary<ReadonlyArray<Edit<M>>> =>
  Arbitrary.all([arbitrary(diagram), Arbitrary.array(ChoicesArbitrary, { maxLength: options?.count ?? 8 })])
    .pipe(Arbitrary.map(([donor, choices]) => {
      const out: Array<Edit<M>> = []
      for (const c of choices) {
        const next = edit(diagram, out.at(-1)?.model ?? model, rec(encode(diagram, donor)), c)
        if (next) out.push(next)
      }
      return out
    }))
