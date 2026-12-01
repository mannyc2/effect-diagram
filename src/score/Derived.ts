/**
 * Default scores, derived from a model as a drag's rules are from its Schema: its parts brought in one by one, a walk
 * through its steps, and one version of it played to another. Each passes its checks, for an agent to edit rather
 * than write from nothing.
 *
 * @since 0.1.0
 */
import { JsonPatch, JsonPointer, Predicate, Result, Schema } from "effect"
import * as Type from "../draw/Type.ts"
import { json } from "../internal/score/Anchors.ts"
import * as Mark from "../model/Mark.ts"
import type { Picture } from "../model/Mark.ts"
import * as Part from "../model/Part.ts"
import * as Problem from "../model/Problem.ts"
import type * as Cue from "./Cue.ts"
import * as Score from "./Score.ts"

/**
 * The order a model's parts come in: as a reader reads the drawing, top to bottom and then left to right; by the
 * type's steps; or as the model writes them.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Order = "reading" | "steps" | "written"

/**
 * How a model's parts come in: their order, reading where none is given, each change's length, and whether its lines
 * are drawn on.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reveal = Readonly<{ order?: Order | undefined; duration?: number | undefined; trace?: boolean | undefined }>

/**
 * How a walk through the steps goes: how long each step stays lit after its light has come, in milliseconds, and how
 * long the light takes to come.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Walk = Readonly<{ hold?: number | undefined; duration?: number | undefined }>

/**
 * How long a step stays lit in a walk where none is given, in milliseconds.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const HOLD = 1200

/** A path in a model as a JSON pointer. */
const pointer = (path: Part.Path): string => path.map((key) => `/${JsonPointer.escapeToken(String(key))}`).join("")

/** Whether a path is in the part at another, or is it. */
const startsWith = (of: Part.Path, path: Part.Path): boolean => path.length <= of.length && path.every((key, at) => of[at] === key)

const isList = (value: Schema.Json | undefined): value is ReadonlyArray<Schema.Json> => Array.isArray(value)

const isRecord = (value: Schema.Json | undefined): value is Readonly<{ [key: string]: Schema.Json }> => Predicate.isObject(value)

/** What a model holds at a path, none where it holds nothing there. */
const valueAt = (value: Schema.Json, path: Part.Path): Schema.Json | undefined => {
  let at: Schema.Json | undefined = value
  for (const key of path) at = isList(at) ? (typeof key === "number" ? at[key] : undefined) : isRecord(at) && typeof key === "string" ? at[key] : undefined
  return at
}

/** The parts in the order given: by the top and then the left of their marks, by the first step about them, or as written. */
const ordered = (parts: ReadonlyArray<Part.Instance>, order: Order, picture: Picture, steps: ReadonlyArray<Type.Step>): ReadonlyArray<Part.Instance> => {
  if (order === "written") return parts
  const keyOf = (part: Part.Instance): ReadonlyArray<number> => {
    if (order === "steps") {
      const at = steps.findIndex((step) => step.some((path) => startsWith(part.of, path) || startsWith(path, part.of)))
      return [at < 0 ? Infinity : at]
    }
    const boxes = picture.marks.filter((mark) => startsWith(mark.of, part.of)).map(Mark.bounds)
    return boxes.length === 0 ? [Infinity, Infinity] : [Math.min(...boxes.map((box) => box.y)), Math.min(...boxes.map((box) => box.x))]
  }
  const keys = new Map(parts.map((part) => [part, keyOf(part)]))
  const compare = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number => a.reduce((was, value, at) => was || (value === b[at] ? 0 : value < (b[at] ?? 0) ? -1 : 1), 0)
  return [...parts].sort((a, b) => compare(keys.get(a) ?? [], keys.get(b) ?? []))
}

/**
 * A score that brings a model's parts in one by one: it starts from the model with each item of its lists taken out,
 * as far as its type's Schema and check allow, the last in the order first, and brings each back by its own Edit,
 * after the one before, the first at the start. What a part joins comes in before it, since an item that can't be
 * taken out yet is tried again after the next is; one that never can stays in the start. Each cue is named by its
 * part's mark's id, so another cue's `after` or `Pin` can name it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const reveal = <Model>(module: Type.Module<Model>, model: Model, options: Reveal = {}): Score.Score<Model> => {
  const picture = Type.still(module.type, model)
  const items = Part.instances(module.Model, model).filter((part) => typeof part.of[part.of.length - 1] === "number")
  const pending = [...ordered(items, options.order ?? "reading", picture, Score.steps(module, model))]
  const fits = Schema.is(module.Model)
  const taken: Array<Readonly<{ part: Part.Instance; path: Part.Path; value: Schema.Json }>> = []
  // Where a part is now: each place in a list less the items taken out before it from that list.
  const now = (of: Part.Path): Part.Path =>
    of.map((key, at) => (typeof key !== "number" ? key : key - taken.filter(({ part }) => part.of.length === at + 1 && startsWith(of, part.of.slice(0, at)) && Number(part.of[at]) < key).length))
  const gone = (of: Part.Path): boolean => taken.some(({ part }) => part.of.length < of.length && startsWith(of, part.of))
  let state = json(model)
  let start: Model = model
  for (let found = true; found; ) {
    found = false
    for (let at = pending.length - 1; at >= 0 && !found; at--) {
      const part = pending[at]
      if (part === undefined) continue
      if (gone(part.of)) {
        pending.splice(at, 1)
        continue
      }
      const path = now(part.of)
      const out = Result.try(() => JsonPatch.apply([{ op: "remove", path: pointer(path) }], state))
      const value = valueAt(state, path)
      const next = Result.isSuccess(out) ? out.success : undefined
      if (value !== undefined && next !== undefined && fits(next) && Problem.errors(module.type.check(next)).length === 0) {
        taken.push({ part, path, value })
        state = next
        start = next
        pending.splice(at, 1)
        found = true
      }
    }
  }
  const named = new Map<string, number>()
  const idOf = (part: Part.Instance): string => {
    const id = picture.marks.find((mark) => mark.of.length === part.of.length && startsWith(mark.of, part.of))?.id ?? `${part.part}:${part.key}`
    const times = (named.get(id) ?? 0) + 1
    named.set(id, times)
    return times === 1 ? id : `${id}#${times}`
  }
  const cues: Array<Cue.Cue> = []
  for (const { part, path, value } of [...taken].reverse()) {
    const before = cues[cues.length - 1]?.id
    cues.push({
      _tag: "Edit",
      id: idOf(part),
      at: before === undefined ? { ms: 0 } : { after: before },
      patch: [{ op: "add", path: pointer(path), value }],
      ...(options.duration === undefined ? {} : { duration: options.duration }),
      ...(options.trace === undefined ? {} : { trace: options.trace })
    })
  }
  return Score.make(module.type.name, start, cues)
}

/**
 * A score that walks a model's steps: each lit after the one before has stayed lit for `hold`, the first at the start,
 * and the light put out after the last. No cue where the model has no steps.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const walk = <Model>(module: Type.Module<Model>, model: Model, options: Walk = {}): Score.Score<Model> => {
  const count = Score.steps(module, model).length
  const lit = (index: number, step: number | null): Cue.Cue => ({
    _tag: "Step",
    id: step === null ? "unlit" : `step-${step}`,
    at: index === 0 ? { ms: 0 } : { after: `step-${index - 1}`, delay: options.hold ?? HOLD },
    step,
    ...(options.duration === undefined ? {} : { duration: options.duration })
  })
  return Score.make(module.type.name, model, count === 0 ? [] : [...Array.from({ length: count }, (_, at) => lit(at, at)), lit(count, null)])
}

/**
 * A score that plays one version of a model to another: one Edit at the start, the JSON Patch from the first to the
 * second, staged or in the order given. No cue where they are the same.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const between = <Model>(
  module: Type.Module<Model>,
  before: Model,
  after: Model,
  options: Readonly<{ order?: Cue.Order | undefined; duration?: number | undefined; trace?: boolean | undefined }> = {}
): Score.Score<Model> => {
  const patch = JsonPatch.get(json(before), json(after))
  const change: Cue.Cue = {
    _tag: "Edit",
    id: "change",
    at: { ms: 0 },
    patch,
    ...(options.order === undefined ? {} : { order: options.order }),
    ...(options.duration === undefined ? {} : { duration: options.duration }),
    ...(options.trace === undefined ? {} : { trace: options.trace })
  }
  return Score.make(module.type.name, before, patch.length === 0 ? [] : [change])
}
