/**
 * Real states, for a law that must hold between any two of them: a seed's random numbers; a model edited at random,
 * an edit moving, taking out or adding a part of one of its lists, a part of its own or one that says what another
 * does, kept only where the type's own check finds no error in it, as a reader's drag or a script's edit would leave
 * it; and the states a page's drags reach, as `Explore` walks them.
 *
 * @since 0.1.0
 */
import { Arbitrary, Effect, Predicate, Schema, type SchemaAST } from "effect"
import { getAt, type Path, setAt } from "../drag/Drag.ts"
import * as Explore from "../drag/Explore.ts"
import type { Any, Module, Type } from "../draw/Type.ts"
import { namesOf, unwrap } from "../model/Draggable.ts"
import { errors } from "../model/Problem.ts"
import { same } from "../picture/Motion.ts"

/**
 * A model with the type it's a state of.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State = Readonly<{ type: Any; model: unknown }>

/**
 * A seeded source of numbers from 0 up to 1, the same numbers in the same order for the same seed.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const random = (seed: number): (() => number) => {
  let state = seed >>> 0 || 1
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

const isChecked = (type: Any, model: unknown): boolean => errors(type.check(model)).length === 0

/** Each list the value holds with a part in it, by its path. */
const listsIn = (value: unknown, path: Path = []): ReadonlyArray<Path> => {
  if (Array.isArray(value)) return [...(value.length > 0 ? [path] : []), ...value.flatMap((part, at) => listsIn(part, [...path, at]))]
  if (!Predicate.isObject(value)) return []
  return Object.entries(value).flatMap(([key, part]) => listsIn(part, [...path, key]))
}

/** The fields that name a part, which a part added beside another must not share with it. */
const NAMING = new Set(["id", "label", "text", "name", "title"])

/**
 * A part like `part` to add beside it: under names of its own, so it names nothing another part does, its id and its
 * words with `n` added, or, as a diagram often holds two parts that say the same, a copy that says what it says
 * under an id of its own where it has one.
 */
const another = (part: unknown, n: number, alike: boolean): unknown => {
  if (typeof part === "string") return alike ? part : `${part} ${n}`
  if (!Predicate.isObject(part)) return part
  const renamed = (key: string, value: string): string => (key === "id" ? `${value}_${n}` : alike ? value : `${value} ${n}`)
  return Object.fromEntries(Object.entries(part).map(([key, value]) => [key, typeof value === "string" && NAMING.has(key) ? renamed(key, value) : value]))
}

/** The list with its part at `from` moved to `to`. */
const moved = (list: ReadonlyArray<unknown>, from: number, to: number): ReadonlyArray<unknown> => {
  const rest = list.filter((_, at) => at !== from)
  return [...rest.slice(0, to), list[from], ...rest.slice(to)]
}

/** A choice: a whole number from 0 to 255, read as a place among however many there are, counting round. */
const Choice = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 }))

/**
 * One random edit as the choices it reads, each a whole number from 0 to 255 counted round the places there are, in
 * order: which of the model's lists, which kind of edit (a move, a taking out, a part added beside another under names
 * of its own, or a copy that says what it says), which part of the list, and where it goes. As data, a property's
 * run holds a list of them, so a broken law shrinks to its fewest edits, each with its choices nearest 0, the first
 * list, a move, the first part and the first place.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Edit = Schema.Struct({ list: Choice, kind: Choice, at: Choice, to: Choice })

/**
 * One random edit's choices.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Edit = typeof Edit.Type

/** An edit of a list of some length: its kind, a move, a taking out, an add or a copy, the part's place and where it goes. */
type Picked = readonly [kind: number, at: number, to: number]

/**
 * The model with one part of the list at `path` moved, taken out or added beside another, as `pick` chooses for the
 * list's length, where that changes the model and the type's check accepts it; none where it doesn't. A part added
 * is named with `n`.
 */
const editAt = (state: State, path: Path, pick: (length: number) => Picked, n: number): unknown => {
  const found = getAt(state.model, path)
  const list: ReadonlyArray<unknown> = Array.isArray(found) ? found : []
  const [kind, at, to] = pick(list.length)
  const changed = kind === 0 ? moved(list, at, to) : kind === 1 ? list.filter((_, index) => index !== at) : [...list.slice(0, to), another(list[at], n + 2, kind === 3), ...list.slice(to)]
  const model = setAt(state.model, path, changed)
  return !same(model, state.model) && isChecked(state.type, model) ? model : undefined
}

/**
 * The state with one part of one of its lists moved, taken out or added beside another, where its type's check
 * accepts the result: the first of `tries` random edits that changes the model and that the check accepts, or the
 * state as it was where none does.
 */
const editedOnce = (state: State, next: () => number, tries = 8): State => {
  const lists = listsIn(state.model)
  const pick = (length: number): Picked => {
    const kind = Math.floor(next() * 4)
    return [kind, Math.floor(next() * length), Math.floor(next() * (kind >= 2 ? length + 1 : length))]
  }
  for (let attempt = 0; attempt < tries && lists.length > 0; attempt++) {
    const model = editAt(state, lists[Math.floor(next() * lists.length)] ?? [], pick, attempt)
    if (model !== undefined) return { ...state, model }
  }
  return state
}

/**
 * The state after one edit by its choices, where its type's check accepts the result: in the list it chooses, else in
 * the next of the model's lists in turn, the first of eight the edit changes and the check accepts; or the state as it
 * was where none is.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const edit = (state: State, choice: Edit): State => {
  const lists = listsIn(state.model)
  const kind = choice.kind % 4
  const pick = (length: number): Picked => [kind, choice.at % Math.max(1, length), choice.to % Math.max(1, kind >= 2 ? length + 1 : length)]
  for (let attempt = 0; attempt < Math.min(8, lists.length); attempt++) {
    const model = editAt(state, lists[(choice.list + attempt) % lists.length] ?? [], pick, attempt)
    if (model !== undefined) return { ...state, model }
  }
  return state
}

/**
 * The state after each edit in turn, as `edit` makes each.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const edits = (state: State, choices: ReadonlyArray<Edit>): State => choices.reduce((at, choice) => edit(at, choice), state)

/**
 * The state after `count` random edits, each drawing on `next`: each moves, takes out or adds a part of one of the
 * model's lists, the first of eight tries that changes the model and that its type's check accepts, and leaves the
 * state as it was where none does.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const edited = (state: State, next: () => number, count: number): State => {
  let at = state
  for (let edit = 0; edit < count; edit++) at = editedOnce(at, next)
  return at
}

/**
 * The states a page's drags reach: its first state, and each state that a drag `Explore.walk` tries drops and the
 * subject's check passes, walked as far as the options say.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const dragged = <S>(subject: Explore.Subject<S>, options: Explore.Options = {}): ReadonlyArray<S> => {
  const states: Array<S> = [subject.initial]
  const check = (state: S): boolean => {
    const passes = subject.check?.(state) ?? true
    if (passes) states.push(state)
    return passes
  }
  Explore.walk({ ...subject, check }, options)
  return states
}

/** The ids of the parts of each list at the top of a model that a field names, by the lists' names. */
const idsIn = (model: unknown, lists: ReadonlyArray<string>): ReadonlyArray<string> =>
  Predicate.isObject(model)
    ? lists.flatMap((list) => {
      const found = model[list]
      return Array.isArray(found) ? found.flatMap((part) => (Predicate.hasProperty(part, "id") && typeof part.id === "string" ? [part.id] : [])) : []
    })
    : []

/** Whether a value is one of a union's records or lists: a record whose literal fields it has. */
const fits = (node: SchemaAST.AST, value: unknown): boolean => {
  if (node._tag === "Arrays") return Array.isArray(value)
  if (node._tag !== "Objects" || !Predicate.isObject(value) || Array.isArray(value)) return false
  return node.propertySignatures.every((signature) => {
    const field = unwrap(signature.type)
    return field._tag !== "Literal" || value[String(signature.name)] === field.literal
  })
}

/**
 * A model with each field that names a part by its id, as its Schema's names annotation says, naming one the model
 * holds: the id at the place the field's own value's length picks, so a shorter value, as a shrink makes, picks an
 * earlier one. A field whose lists hold none is as it was.
 */
const joined = (schema: SchemaAST.AST, model: unknown): unknown => {
  const walk = (ast: SchemaAST.AST, value: unknown): unknown => {
    const lists = namesOf(ast)
    if (lists !== undefined && typeof value === "string") {
      const ids = idsIn(model, lists)
      return ids[value.length % Math.max(1, ids.length)] ?? value
    }
    const node = unwrap(ast)
    if (node._tag === "Union") {
      const member = node.types.map(unwrap).find((each) => fits(each, value))
      return member === undefined ? value : walk(member, value)
    }
    if (node._tag === "Arrays" && Array.isArray(value)) {
      return value.map((item, at) => {
        const of = node.elements[at] ?? node.rest[0]
        return of === undefined ? item : walk(of, item)
      })
    }
    if (node._tag !== "Objects" || !Predicate.isObject(value) || Array.isArray(value)) return value
    const out: Record<string, unknown> = { ...value }
    for (const signature of node.propertySignatures) {
      const key = String(signature.name)
      if (key in value) out[key] = walk(signature.type, value[key])
    }
    return out
  }
  return walk(schema, model)
}

/**
 * How far from the page's corner a drawing's numbers are held, in pixels: past a billion no page reaches, and a
 * double's rounding there is still far under the half pixel the laws hold, where at 1e307 it is wider than the room.
 */
const REACH = 1e9

/** Whether every number a value holds is finite and within the reach. */
const held = (value: unknown): boolean =>
  typeof value === "number" ? Number.isFinite(value) && Math.abs(value) <= REACH : Array.isArray(value) ? value.every(held) : Predicate.isObject(value) ? Object.values(value).every(held) : true

/** Whether a type's check accepts a model and the type draws it, each of the drawing's numbers finite and within the reach. */
const draws = <Model>(type: Type<Model>, model: Model): boolean => {
  try {
    return errors(type.check(model)).length === 0 && held(type.draw(model))
  } catch {
    return false
  }
}

/**
 * Random models of a type, drawn from its Schema's Arbitrary, each field that names a part by its id naming one the
 * model holds, and kept where the model is the Schema's, the type's check accepts it and the type draws it, every
 * number of the drawing finite and within a billion pixels. As an
 * Arbitrary, a broken law shrinks a model to its smallest, its joins kept.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const arbitrary = <Model>(module: Module<Model>): Arbitrary.Arbitrary<Model> =>
  Arbitrary.schema(module.Model).pipe(
    Arbitrary.map((model) => joined(module.Model.ast, model)),
    Arbitrary.filter(Schema.is(module.Model)),
    Arbitrary.filter((model) => draws(module.type, model))
  )

/**
 * How many random models are drawn, how big each may be, 8 where none is given, and from what seed.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Models = Readonly<{ count: number; size?: number | undefined; seed?: string | number | undefined }>

/**
 * Of `count` random models of a type, drawn from its Schema's Arbitrary with each field that names a part naming one
 * the model holds, those that are the Schema's, that the type's check accepts and that it draws with every number
 * finite and within a billion pixels, in the order drawn:
 * the same for the same seed.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const models = <Model>(module: Module<Model>, options: Models): Effect.Effect<ReadonlyArray<Model>, Arbitrary.SampleError> =>
  Effect.map(
    Arbitrary.sampleEffect(Arbitrary.map(Arbitrary.schema(module.Model), (model) => joined(module.Model.ast, model)), { count: options.count, size: options.size ?? 8, seed: options.seed }),
    (sampled) => sampled.filter(Schema.is(module.Model)).filter((model) => draws(module.type, model))
  )
