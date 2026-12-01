/**
 * The drag a type's model gives, from its Schema (REDESIGN.md at f57f40e5a, "Drag and motion for every type"). A mark's `of`
 * names the part of the model it draws, and where the part sits in the Schema says what a reader may do to it:
 *
 * - **reorder**: a part of a list goes before each other part of its list, or last;
 * - **move**: it goes into each other list of the same parts, at each place there, as a kanban card goes into
 *   another column and a mind map's node under another parent;
 * - **reconnect**: a field whose Schema says it names a part's id (`names`) takes each other id the lists it names
 *   hold, and none where the field is optional, as a node leaves its group;
 * - **switch**: a union of literals the Schema marks `draggable` takes each other literal;
 * - **slide**: a number the Schema marks `draggable` slides, as `Drag.vary` solves it, from the least to the most
 *   its annotation gives, as a quadrant point stays on the chart.
 *
 * On every type a drag may change the model's order, what its lists hold and what its references name, and only
 * the numbers and literals its Schema marks (decision 3). A type may give moves of its own besides, as the
 * flowchart keeps a node among its mates in a lane (`Type.Module`'s `moves`). A drag keeps only the states the
 * type's own check accepts: it lists them unchecked, and a drag checks only the one that would win.
 */
import { Option, Predicate, Result, Schema, type SchemaAST } from "effect"
import type * as Board from "../draw/Board.ts"
import type * as Type from "../draw/Type.ts"
import * as Draggable from "../model/Draggable.ts"
import type { Mark, Of, Picture } from "../model/Mark.ts"
import * as Part from "../model/Part.ts"
import { errors, fromIssue, InvalidDiagram } from "../model/Problem.ts"
import * as Selector from "../model/Selector.ts"
import * as Allow from "./Allow.ts"
import * as Drag from "./Drag.ts"
import type * as Explore from "./Explore.ts"
import * as Solve from "../internal/drag/Solve.ts"

export { draggable, names } from "../model/Draggable.ts"
export type { Move, Moved } from "../draw/Type.ts"

/**
 * A number a drag slides: its path, and the least and most it goes to.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Slide = Readonly<{ path: Drag.Path } & Draggable.Range>

/**
 * What one drag of a part can leave: each state it can drop, in the order a reader is offered them, and the numbers it slides.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Moves<S> = Readonly<{ states: ReadonlyArray<Type.Moved<S>>; slides: ReadonlyArray<Slide> }>

/**
 * Which states a reader's drag of a part may reach: the type dragged, whose draw shows a state and whose check
 * keeps one, and what one drag of each part can leave. A drag a page allows.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Rules<S> = Readonly<{
  type: Type.Type<S>
  /** What one drag of the part a mark's `of` names can leave, unchecked. */
  moves: (state: S, part: Of) => Moves<S>
}>

/**
 * What a page lets a reader drag: the parts a selector picks, by the names the type's Schema gives them (`"slice"`,
 * `{ card: "a" }`, `{ node: true, not: { node: "b" } }`), and some kinds of change.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Only = Readonly<{ select?: Selector.Selector | undefined; moves?: ReadonlyArray<Type.Move> | undefined }>

const NONE: Moves<never> = { states: [], slides: [] }

// ---------------------------------------------------------------------------------------------- the Schema

const { memberOf, unwrap } = Draggable

/**
 * The Schema's node for the value at a path, or undefined where the path leaves the Schema. Each union on the way
 * is the member its value takes; the node at the end is left as the Schema says it, so two lists of one union of
 * parts are lists of the same parts.
 */
const astAt = (ast: SchemaAST.AST, value: unknown, path: Drag.Path): SchemaAST.AST | undefined => {
  let here: SchemaAST.AST | undefined = unwrap(ast)
  let held = value
  for (const key of path) {
    if (here === undefined) return undefined
    const member = memberOf(here, held)
    if (member._tag === "Arrays" && typeof key === "number") here = member.rest[0] ?? member.elements[key]
    else if (member._tag === "Objects") {
      const field = member.propertySignatures.find((signature) => signature.name === key)
      here = field?.type ?? member.indexSignatures[0]?.type
    } else return undefined
    here = here === undefined ? undefined : unwrap(here)
    held = Drag.getAt(held, [key])
  }
  return here
}

const reachCache = new WeakMap<SchemaAST.AST, WeakMap<SchemaAST.AST, boolean>>()

const canReachElement = (root: SchemaAST.AST, element: SchemaAST.AST): boolean => {
  let byElem = reachCache.get(root)
  if (byElem === undefined) reachCache.set(root, (byElem = new WeakMap()))
  const cached = byElem.get(element)
  if (cached !== undefined) return cached
  const seen = new Set<SchemaAST.AST>()
  const stack: Array<SchemaAST.AST> = [root]
  let found = false
  for (const raw of stack) {
    const node = unwrap(raw)
    if (seen.has(node)) continue
    seen.add(node)
    if (node._tag === "Arrays") {
      const item = node.rest[0] === undefined ? undefined : unwrap(node.rest[0])
      if (item === element) { found = true; break }
      if (item !== undefined) stack.push(item)
    } else if (node._tag === "Objects") for (const sig of node.propertySignatures) stack.push(sig.type)
    else if (node._tag === "Union") for (const m of node.types) stack.push(m)
  }
  byElem.set(element, found)
  return found
}

/** Each list in the value whose parts are of the given node, by its path: the lists a part of that node can go into. */
const listsOf = (ast: SchemaAST.AST, value: unknown, element: SchemaAST.AST, at: Drag.Path = []): ReadonlyArray<Drag.Path> => {
  if (!canReachElement(ast, element)) return []
  const node = memberOf(ast, value)
  if (node._tag === "Arrays") {
    const item = node.rest[0] === undefined ? undefined : unwrap(node.rest[0])
    const out: Array<Drag.Path> = item === element ? [at] : []
    if (item !== undefined && Array.isArray(value) && canReachElement(item, element)) {
      for (let i = 0; i < value.length; i++) out.push(...listsOf(item, value[i], element, [...at, i]))
    }
    return out
  }
  if (node._tag === "Objects" && Predicate.isObject(value)) {
    const out: Array<Drag.Path> = []
    for (const sig of node.propertySignatures) {
      if (!canReachElement(sig.type, element)) continue
      const key = String(sig.name)
      out.push(...listsOf(sig.type, Reflect.get(value, key), element, [...at, key]))
    }
    return out
  }
  return []
}

/** Whether a field may be left out: an optional key, or a union with undefined. */
const isOptional = (ast: SchemaAST.AST): boolean => ast.context?.isOptional === true || (ast._tag === "Union" && ast.types.some((member) => member._tag === "Undefined"))

// ---------------------------------------------------------------------------------------------- words

/** Words cut to one line of 40 characters at most. */
const short = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length > 40 ? `${line.slice(0, 39)}…` : line
}

/** A part's name in a sentence: its label, name, title, words, id or value, in quotes, or undefined where it has none. */
const nameOf = (value: unknown): string | undefined => {
  if (Predicate.isString(value)) return value.trim() === "" ? undefined : `“${short(value)}”`
  for (const key of ["label", "name", "title", "text", "id", "value"]) {
    const words = Drag.getAt(value, [key])
    if (Predicate.isString(words) && words.trim() !== "") return `“${short(words)}”`
  }
  return undefined
}

/** A field's key as words: `showData` as "show data". */
const wordsOf = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase()

const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/**
 * Where a part goes among the parts of a list, in words: before one of them, or last. A part with no name is said
 * by its place in the list as the reader sees it, `place` counting from 0.
 */
const placeIn = (parts: ReadonlyArray<unknown>, at: number, place: number = at): string =>
  at < parts.length ? `before ${nameOf(parts[at]) ?? `part ${place + 1}`}` : "last"

// ---------------------------------------------------------------------------------------------- the moves

type Group<S> = ReadonlyArray<Type.Moved<S>>

/** The state with the field at a path left out. */
const cleared = <S>(state: S, field: Drag.Path): S => {
  const holder = Drag.getAt(state, field.slice(0, -1))
  if (!Predicate.isObject(holder)) return state
  return Drag.setAt(state, field.slice(0, -1), Object.fromEntries(Object.entries(holder).filter(([key]) => key !== String(field.at(-1)))))
}

const isOtherList = (target: Drag.Path, parent: Drag.Path, path: Drag.Path): boolean =>
  !(target.length === parent.length && target.every((key, at) => key === parent[at]))
  && !(target.length >= path.length && path.every((key, at) => target[at] === key))

/** A part of a list to each other place in its list, and into each other list of the same parts at each place there. */
const placed = <S>(ast: SchemaAST.AST, state: S, path: Drag.Path): ReadonlyArray<Group<S>> => {
  const index = path.at(-1)
  const parent = path.slice(0, -1)
  const list = astAt(ast, state, parent)
  if (typeof index !== "number" || list === undefined || memberOf(list, Drag.getAt(state, parent))._tag !== "Arrays") return []
  const part = astAt(ast, state, path)
  const items = Drag.getAt(state, parent)
  if (part === undefined || !Array.isArray(items) || index >= items.length) return []
  const item: unknown = items[index]
  const rest = items.filter((_, at) => at !== index)
  const reorders = Array.from({ length: rest.length + 1 }, (_, at) => at)
    .filter((at) => at !== index)
    // Where it comes after the part held, `rest[at]` is one place further on in the list the reader sees.
    .map((at): Type.Moved<S> => ({ move: "reorder", label: capital(placeIn(rest, at, at < index ? at : at + 1)), state: Drag.setAt(state, parent, [...rest.slice(0, at), item, ...rest.slice(at)]) }))
  const without = Drag.setAt(state, parent, rest)
  const moves = listsOf(ast, state, part).flatMap((target): Group<S> => {
    // Not into its own list, nor into a list inside the part itself.
    if (!isOtherList(target, parent, path)) return []
    // Taking the part out moves each later part of its list up one place, and a list inside one of them with it.
    const place = target[parent.length]
    const into = parent.every((key, at) => target[at] === key) && typeof place === "number" && place > index
      ? [...target.slice(0, parent.length), place - 1, ...target.slice(parent.length + 1)]
      : target
    const there = Drag.getAt(without, into)
    const parts: ReadonlyArray<unknown> = Array.isArray(there) ? there : []
    const owner = into.length > 1 ? nameOf(Drag.getAt(without, into.slice(0, -1))) : undefined
    const where = owner ?? wordsOf(String(into.at(-1) ?? ""))
    return Array.from({ length: parts.length + 1 }, (_, at): Type.Moved<S> => ({
      move: "move",
      label: `Into ${where}, ${placeIn(parts, at)}`,
      state: Drag.setAt(without, into, [...parts.slice(0, at), item, ...parts.slice(at)])
    }))
  })
  return [reorders, moves]
}

type Fields<S> = Readonly<{ groups: ReadonlyArray<Group<S>>; slides: ReadonlyArray<Slide> }>

/** A part's own fields: each reference to each other part it may name, or to none, each draggable literal to each other, and each draggable number. */
const fieldsOf = <S>(ast: SchemaAST.AST, state: S, path: Drag.Path): Fields<S> => {
  const node = astAt(ast, state, path)
  const part = node === undefined ? undefined : memberOf(node, Drag.getAt(state, path))
  return part?._tag === "Objects" ? fieldsIn(part, state, path, []) : { groups: [], slides: [] }
}

/**
 * The fields of a record at a path, and those of each record it holds that isn't a part of a list, as an
 * architecture edge's ends are: each named by its keys in words, with an `id` named by the key that holds it, so
 * an end's id reconnects as "From “db”".
 */
const fieldsIn = <S>(record: SchemaAST.Objects, state: S, path: Drag.Path, words: ReadonlyArray<string>): Fields<S> => {
  const groups: Array<Group<S>> = []
  const slides: Array<Slide> = []
  for (const signature of record.propertySignatures) {
    const key = String(signature.name)
    const field = [...path, key]
    const node = unwrap(signature.type)
    const current = Drag.getAt(state, field)
    const named = key === "id" && words.length > 0 ? words : [...words, wordsOf(key)]
    const said = capital(named.join(" "))
    const range = Draggable.rangeOf(signature.type)
    if (range !== undefined) {
      if (node._tag === "Number" && typeof current === "number") slides.push({ path: field, ...range })
      const literals = node._tag === "Literal" ? [node.literal] : node._tag === "Union" ? node.types.flatMap((member) => (member._tag === "Literal" ? [member.literal] : [])) : []
      groups.push(literals.filter((literal) => literal !== current).map((literal) => ({ move: "switch", label: `${said} ${String(literal)}`, state: Drag.setAt(state, field, literal) })))
    }
    const lists = Draggable.namesOf(signature.type)
    if (lists !== undefined && node._tag === "String") {
      const parts = lists.flatMap((list) => {
        const each = Drag.getAt(state, [list])
        return Array.isArray(each) ? each : []
      })
      const reconnects = parts.flatMap((each): Group<S> => {
        const id = Drag.getAt(each, ["id"])
        return Predicate.isString(id) && id !== current ? [{ move: "reconnect", label: `${said} ${nameOf(each) ?? `“${id}”`}`, state: Drag.setAt(state, field, id) }] : []
      })
      const none = isOptional(signature.type) && current !== undefined ? [{ move: "reconnect" as const, label: `No ${named.join(" ")}`, state: cleared(state, field) }] : []
      groups.push([...reconnects, ...none])
    }
    const inner = memberOf(signature.type, current)
    if (inner._tag === "Objects" && Predicate.isObject(current)) {
      const held = fieldsIn(inner, state, field, named)
      groups.push(...held.groups)
      slides.push(...held.slides)
    }
  }
  return { groups, slides }
}

/** Each group's first, then each group's second, and on, so a list cut short leaves out no kind of change. */
const turns = <S>(groups: ReadonlyArray<Group<S>>): Group<S> => {
  const most = Math.max(0, ...groups.map((group) => group.length))
  return Array.from({ length: most }, (_, at) => groups.flatMap((group) => group.slice(at, at + 1))).flat()
}

/** A type's own moves, by their kind in the order the type gives them. */
const byKind = <S>(moves: ReadonlyArray<Type.Moved<S>>): ReadonlyArray<Group<S>> => {
  const kinds = new Map<Type.Move, Array<Type.Moved<S>>>()
  for (const moved of moves) kinds.set(moved.move, [...(kinds.get(moved.move) ?? []), moved])
  return [...kinds.values()]
}

/**
 * The test of the part a path names that a page's selector gives: whether the instance it falls in is one the
 * selector picks, found again for each state. Or, where the selector names a part the type lacks or a field a part
 * lacks, its problems, with the names listed.
 */
const picking = <S>(module: Type.Module<S>, select: Selector.Selector): Result.Result<(state: S, part: Of) => boolean, InvalidDiagram> =>
  Result.mapBoth(Schema.decodeResult(Selector.schemaOf(Part.fromSchema(module.Model)))(select, { errors: "all", onExcessProperty: "error" }), {
    onFailure: (error) =>
      InvalidDiagram.make({ problems: fromIssue(error.issue, { why: `A drag of the ${module.type.name} selects its parts by their names`, fix: "Select a part the type's Schema names" }) }),
    onSuccess: (selector) => {
      const picks = Selector.toPredicate(selector)
      let last: Readonly<{ state: S; find: (of: Of) => Part.Instance | undefined }> | undefined
      return (state: S, part: Of): boolean => {
        if (last === undefined || last.state !== state) last = { state, find: Part.find(Part.instances(module.Model, state)) }
        const instance = last.find(part)
        return instance !== undefined && picks(instance)
      }
    }
  })

const every = (): boolean => true

const hashCache = new WeakMap<object, number>()

const hashStr = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h | 0
}

const hashVal = (v: unknown): number => {
  if (v === null) return 1
  if (typeof v !== "object") return typeof v === "number" && !Number.isFinite(v) ? 1 : hashStr(`${typeof v}:${String(v)}`)
  const cached = hashCache.get(v)
  if (cached !== undefined) return cached
  let h = Array.isArray(v) ? 19088743 : 124076833
  if (Array.isArray(v)) for (const elem of v) h = Math.imul(h ^ (elem === undefined ? 1 : hashVal(elem)), 16777619)
  else {
    for (const k in v) {
      const val = Reflect.get(v, k)
      if (val !== undefined) h ^= Math.imul(hashStr(k), 2654435761) ^ Math.imul(hashVal(val), 2246822507)
    }
  }
  hashCache.set(v, h | 0)
  return h | 0
}

const sameJson = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a === "number" && typeof b === "number") return !Number.isFinite(a) && !Number.isFinite(b)
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameJson(a[i] === undefined ? null : a[i], b[i] === undefined ? null : b[i])) return false
    return true
  }
  if (Array.isArray(b)) return false
  let na = 0
  let nb = 0
  for (const k in a) {
    const av = Reflect.get(a, k)
    if (av === undefined) continue
    na++
    const bv = Reflect.get(b, k)
    if (bv === undefined || !sameJson(av, bv)) return false
  }
  for (const k in b) if (Reflect.get(b, k) !== undefined) nb++
  return na === nb
}

const hasFieldMove = (record: SchemaAST.Objects, state: unknown, holder: object, allowed: (m: Type.Move) => boolean): boolean => {
  for (const sig of record.propertySignatures) {
    const current = Reflect.get(holder, String(sig.name))
    const node = unwrap(sig.type)
    if (Draggable.rangeOf(sig.type) !== undefined) {
      if (allowed("slide") && node._tag === "Number" && typeof current === "number") return true
      if (allowed("switch") && ((node._tag === "Literal" && node.literal !== current) || (node._tag === "Union" && node.types.some((m) => m._tag === "Literal" && m.literal !== current)))) return true
    }
    const lists = allowed("reconnect") ? Draggable.namesOf(sig.type) : undefined
    if (lists !== undefined && node._tag === "String") {
      if (isOptional(sig.type) && current !== undefined) return true
      for (const name of lists) {
        const each = Predicate.isObject(state) ? Reflect.get(state, name) : undefined
        if (Array.isArray(each) && each.some((it) => { const id = Predicate.isObject(it) ? Reflect.get(it, "id") : undefined; return Predicate.isString(id) && id !== current })) return true
      }
    }
    const inner = memberOf(sig.type, current)
    if (inner._tag === "Objects" && Predicate.isObject(current) && hasFieldMove(inner, state, current, allowed)) return true
  }
  return false
}

const hasAnyMove = <S>(ast: SchemaAST.AST, state: S, part: Of, allowed: (m: Type.Move) => boolean, ownMoves: Type.Module<S>["moves"]): boolean => {
  const index = part.at(-1)
  if ((allowed("reorder") || allowed("move")) && typeof index === "number") {
    const parent = part.slice(0, -1)
    const items = Drag.getAt(state, parent)
    const list = astAt(ast, state, parent)
    if (list !== undefined && memberOf(list, items)._tag === "Arrays" && Array.isArray(items) && index < items.length) {
      if (allowed("reorder") && items.some((it, i) => i !== index && !sameJson(it, items[index]))) return true
      const el = allowed("move") ? astAt(ast, state, part) : undefined
      if (el !== undefined && listsOf(ast, state, el).some((t) => isOtherList(t, parent, part))) return true
    }
  }
  if (allowed("slide") || allowed("switch") || allowed("reconnect")) {
    const node = astAt(ast, state, part)
    const held = Drag.getAt(state, part)
    const obj = node === undefined ? undefined : memberOf(node, held)
    if (obj?._tag === "Objects" && Predicate.isObject(held) && hasFieldMove(obj, state, held, allowed)) return true
  }
  return ownMoves !== undefined && ownMoves(state, part).some((m) => allowed(m.move) && !sameJson(m.state, state))
}

const canMoveByRules = new WeakMap<object, (state: unknown, part: Of) => boolean>()

const made = <S>(module: Type.Module<S>, moves: ReadonlyArray<Type.Move> | undefined, picked: (state: S, part: Of) => boolean): Rules<S> & Board.Allow<S> => {
  const ast = module.Model.ast
  const allowed = (move: Type.Move): boolean => moves === undefined || moves.includes(move)
  const canMove = (state: S, part: Of): boolean => part.length > 0 && picked(state, part) && hasAnyMove(ast, state, part, allowed, module.moves)
  const rules: Rules<S> = {
    type: module.type,
    moves: (state, part) => {
      if (part.length === 0 || !picked(state, part)) return NONE
      const own = byKind(module.moves?.(state, part) ?? [])
      const fields = fieldsOf(ast, state, part)
      const buckets = new Map<number, Array<unknown>>()
      const seen = (candidate: unknown): boolean => {
        const h = hashVal(candidate)
        const list = buckets.get(h)
        if (list === undefined) {
          buckets.set(h, [candidate])
          return false
        }
        for (const item of list) if (sameJson(item, candidate)) return true
        list.push(candidate)
        return false
      }
      seen(state)
      const states: Array<Type.Moved<S>> = []
      for (const moved of turns([...own, ...placed(ast, state, part), ...fields.groups])) {
        if (allowed(moved.move) && !seen(moved.state)) states.push(moved)
      }
      return { states, slides: allowed("slide") ? fields.slides : [] }
    }
  }
  const out = { ...rules, ...Allow.allow(boarded(rules)) }
  const checkAny = (state: unknown, part: Of): boolean => {
    asTyped<S>(state)
    return canMove(state, part)
  }
  canMoveByRules.set(rules, checkAny)
  canMoveByRules.set(out, checkAny)
  return out
}

function asTyped<S>(_value: unknown): asserts _value is S {}

/**
 * The drag a type's module gives: its own moves where it has any, then the moves its Schema gives, taking turns
 * by kind, each state once. Where the page names kinds of change, only those, and where it selects parts, only those,
 * as a Result: a selector that names a part the type lacks, or a field a part lacks, fails with the names listed.
 * It's a kind a board allows too (`Board.Allow`), so a page names it in `allow`, and each part it moves is a control
 * the pointer and the keys drag. Make it once, outside the view, so each state's drag is worked out once.
 *
 *   const DRAG = Drag.of(Kanban)
 *   const CARDS = Drag.of(Kanban, { select: "card", moves: ["move"] }) // a Result
 *   Board.view({ ..., type: Kanban.type, state, allow: [Board.pin, DRAG] })
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export function of<S>(module: Type.Module<S>, only: Only & Readonly<{ select: Selector.Selector }>): Result.Result<Rules<S> & Board.Allow<S>, InvalidDiagram>
export function of<S>(module: Type.Module<S>, only?: Only & Readonly<{ select?: undefined }>): Rules<S> & Board.Allow<S>
export function of<S>(module: Type.Module<S>, only: Only = {}): Result.Result<Rules<S> & Board.Allow<S>, InvalidDiagram> | (Rules<S> & Board.Allow<S>) {
  return only.select === undefined ? made(module, only.moves, every) : Result.map(picking(module, only.select), (picked) => made(module, only.moves, picked))
}

/**
 * The drag a type's Schema gives, and nothing of its own.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const derive = <S>(module: Type.Module<S>): Rules<S> & Board.Allow<S> => of({ Model: module.Model, type: module.type })

/** The numbers slid, each kept from its least to its most: `Drag.vary`'s constraint, or none where no number has a bound. */
const bounds = <S>(slides: ReadonlyArray<Slide>): ((state: S) => ReadonlyArray<number>) | undefined =>
  slides.every((slide) => slide.least === undefined && slide.most === undefined)
    ? undefined
    : (state) => slides.flatMap((slide) => {
      const value = Drag.getAt(state, slide.path)
      if (typeof value !== "number") return []
      return [...(slide.least === undefined ? [] : Drag.moreThan(value, slide.least)), ...(slide.most === undefined ? [] : Drag.lessThan(value, slide.most))]
    })

/**
 * A number the solver left past its bound by no more than it counts a constraint as kept, set at the bound: a
 * type's check refuses the hair past, as a Wardley map's refuses a component's evolution of 100.0000000000005.
 * A number further past is left, so the solver's slopes there still lead it back.
 */
const within = (slide: Slide, value: number): number => {
  if (slide.most !== undefined && value > slide.most && value - slide.most <= Solve.FEASIBLE) return slide.most
  if (slide.least !== undefined && value < slide.least && slide.least - value <= Solve.FEASIBLE) return slide.least
  return value
}

/** The numbers slid, as `Drag.vary` slides them, each kept in its range. */
const slid = <S>(state: S, slides: ReadonlyArray<Slide>): Drag.Spec<S> => {
  const start = slides.map((slide) => {
    const value = Drag.getAt(state, slide.path)
    return typeof value === "number" ? value : 0
  })
  const make = (values: ReadonlyArray<number>): S => slides.reduce((current, slide, index) => Drag.setAt(current, slide.path, within(slide, values[index] ?? 0)), state)
  return Drag.varyWith(start, make, { constraint: bounds(slides) })
}

/**
 * The drag a press on a mark starts, or none where its part can't move: each state the part can leave, the one
 * nearest the pointer winning, and the numbers it slides, each kept in its range. The state at the press is one of
 * them, so a press alone moves nothing.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const spec = <S>(rules: Rules<S>, state: S, part: Mark): Option.Option<Drag.Spec<S>> => {
  if (part.of.length === 0) return Option.none()
  const { states, slides } = rules.moves(state, part.of)
  if (states.length === 0 && slides.length === 0) return Option.none()
  return Option.some(Drag.closest([Drag.fixed(state), ...states.map((moved) => Drag.fixed(moved.state)), ...(slides.length === 0 ? [] : [slid(state, slides)])]))
}

/** Whether a mark is a part's own, not one of its parts: no other mark's id followed by a colon starts its id. */
const isMain = (id: string, ids: ReadonlySet<string>): boolean => {
  for (let at = id.lastIndexOf(":"); at > 0; at = id.lastIndexOf(":", at - 1)) if (ids.has(id.slice(0, at))) return false
  return true
}

/**
 * The parts of a drawing a drag can move, by their marks' ids in the drawing's order: each mark of a part, not of
 * one of its parts, whose part one drag of it moves. What `subject` makes pressable, and what `choices` takes.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const parts = <S>(rules: Rules<S>, state: S, picture: Picture): ReadonlyArray<string> => {
  const ids = new Set(picture.marks.map((m) => m.id))
  const fast = canMoveByRules.get(rules)
  const movable = new Map<string, boolean>()
  const out: Array<string> = []
  for (const mark of picture.marks) {
    if (mark.of.length === 0 || !isMain(mark.id, ids)) continue
    const key = mark.of.join("\0")
    let found = movable.get(key)
    if (found === undefined) {
      found = fast !== undefined ? fast(state, mark.of) : (() => { const m = rules.moves(state, mark.of); return m.states.length > 0 || m.slides.length > 0 })()
      movable.set(key, found)
    }
    if (found) out.push(mark.id)
  }
  return out
}

/**
 * A page a drag can walk, as Explore takes it: the first state, each state drawn with each part that can move made
 * pressable (REDESIGN.md at f57f40e5a, rule 2), whether or not the type made it so, the drag a press on a mark starts, the
 * type's check, and, where the type places without paint (`Type.place`), each state's placement to probe with.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const subject = <S>(rules: Rules<S>, initial: S): Explore.Subject<S> => {
  const drawings = new WeakMap<object, Picture>()
  const draw = (state: S): Picture => {
    const known = Predicate.isObject(state) ? drawings.get(state) : undefined
    if (known !== undefined) return known
    const picture = rules.type.draw(state)
    const pressed = new Set(parts(rules, state, picture))
    const drawn = picture.marks.some((m) => m.press !== true && pressed.has(m.id))
      ? { ...picture, marks: picture.marks.map((mark) => (mark.press !== true && pressed.has(mark.id) ? { ...mark, press: true } : mark)) }
      : picture
    if (Predicate.isObject(state)) drawings.set(state, drawn)
    return drawn
  }
  const drag = (state: S, part: string): Drag.Spec<S> | undefined => {
    const mark = draw(state).marks.find((each) => each.id === part)
    return mark === undefined ? undefined : Option.getOrUndefined(spec(rules, state, mark))
  }
  return { initial, draw, drag, check: (state) => errors(rules.type.check(state)).length === 0, place: probe(rules.type) }
}

/** Where a type's placement of a state puts a part, each state placed once; none where the type doesn't place. */
const probe = <S>(type: Type.Type<S>): Drag.Context<S>["place"] => {
  const place = type.place
  if (place === undefined) return undefined
  const placements = new WeakMap<object, Picture>()
  return (state, part) => {
    const known = Predicate.isObject(state) ? placements.get(state) : undefined
    const placed = known ?? place(state)
    if (known === undefined && Predicate.isObject(state)) placements.set(state, placed)
    return placed.marks.find((mark) => mark.id === part)
  }
}

/**
 * The drag a board runs for these rules: a press on a mark starts `spec`, on the parts `parts` names in the board's
 * own drawing, and keeps the states the type's check passes. The board's drawing of a state is the one its press
 * finds the mark in, so a state the board drew is never drawn again here; a state only the drag reaches, as a
 * chain's, is drawn as its type draws it.
 */
const boarded = <S>(rules: Rules<S>): Allow.Subject<S> => {
  // NOTE: each state's drawing, the board's or else the type's own, kept to find the mark a press names. No caller can tell.
  const drawings = new WeakMap<object, Picture>()
  const drawingOf = (state: S): Picture => {
    const known = Predicate.isObject(state) ? drawings.get(state) : undefined
    if (known !== undefined) return known
    const picture = rules.type.draw(state)
    if (Predicate.isObject(state)) drawings.set(state, picture)
    return picture
  }
  return {
    drag: (state, part) => {
      const mark = drawingOf(state).marks.find((each) => each.id === part)
      return mark === undefined ? undefined : Option.getOrUndefined(spec(rules, state, mark))
    },
    parts: (state, picture) => {
      if (Predicate.isObject(state)) drawings.set(state, picture)
      return parts(rules, state, picture)
    },
    check: (state) => errors(rules.type.check(state)).length === 0
  }
}
