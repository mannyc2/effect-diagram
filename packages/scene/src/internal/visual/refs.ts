/**
 * Refs, anchors and relations: the names a visual's nodes are bound to, the points on them connectors and places
 * reach, and the Bluefish relations between them. A ref compares by its name (and its `select`), a relation by its
 * fields; both are inspectable.
 *
 * Names: which laid-out node a ref names, as seen from somewhere in the tree. A name bound under `qualify(p)` is
 * `p.name`; from inside the same prefix it is found by its short name too (the innermost prefix first). A `localize`d
 * subtree's names are seen only from inside it.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Inspectable from "effect/Inspectable"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"
import type * as Scene from "../scene/sceneTypes.ts"
import { fail, nameOf } from "./arrange.ts"
import { holds, type Laid, qualified } from "./laid.ts"
import { fieldsHash, sameFields } from "./node.ts"
import {
  type AlignAxis,
  type AlignOptions,
  type AnchorExpr,
  type BoxAnchor,
  type Claim,
  type Dimension,
  type DistributeOptions,
  type PreparedVisual,
  type Ref,
  RefTypeId,
  type Relation,
  RelationTypeId,
  type SurroundOptions
} from "./visualTypes.ts"

const RefProto = {
  toJSON(this: Ref) {
    return { _id: "VisualRef", id: this.id }
  },
  toString(this: Ref) {
    return `Ref(${this.id})`
  },
  [Inspectable.NodeInspectSymbol](this: Ref) {
    return this.toJSON()
  },
  [Equal.symbol](this: Ref, that: Equal.Equal): boolean {
    return isRef(that) && that.id === this.id && that.select === this.select
  },
  [Hash.symbol](this: Ref): number {
    return Hash.string(this.id)
  }
}

/** Whether a value is a ref. */
export const isRef = (u: unknown): u is Ref => Predicate.hasProperty(u, RefTypeId) && u[RefTypeId] === RefTypeId

const SPOTS: ReadonlyArray<BoxAnchor> = [
  "top",
  "right",
  "bottom",
  "left",
  "center",
  "topLeft",
  "topRight",
  "bottomLeft",
  "bottomRight"
]

/** A ref binding `name`, with an optional box of the prepared visual to use for it. */
export const ref = (
  name: string,
  options?: { readonly select?: ((prepared: PreparedVisual) => Scene.Box) | undefined }
): Ref => {
  const out: { -readonly [K in keyof Ref]: Ref[K] } = Object.assign(Object.create(RefProto), {
    [RefTypeId]: RefTypeId,
    id: name,
    ...(options?.select === undefined ? {} : { select: options.select })
  })
  for (const spot of SPOTS) out[spot] = { _tag: "AnchorRef", ref: out, spot }
  out.angle = (deg: number): AnchorExpr => ({ _tag: "Angle", ref: out, deg })
  return out
}

/** The point between two anchors at `t` (0 at `a`, 1 at `b`). */
export const lerp = (a: AnchorExpr, b: AnchorExpr, t: number): AnchorExpr => ({ _tag: "Lerp", a, b, t })

/** TikZ's `-|`: across from `a` to `b`'s x, keeping `a`'s y. */
export const hv = (a: AnchorExpr, b: AnchorExpr): AnchorExpr => ({ _tag: "Hv", a, b })

/** TikZ's `|-`: keeping `a`'s x, at `b`'s y. */
export const vh = (a: AnchorExpr, b: AnchorExpr): AnchorExpr => ({ _tag: "Vh", a, b })

/** An anchor moved by `dx`, `dy`. */
export const offset = (base: AnchorExpr, dx: number, dy: number): AnchorExpr => ({ _tag: "Offset", base, dx, dy })

const RelationProto = {
  toJSON(this: Relation) {
    return { _id: "VisualRelation", _tag: this._tag, id: this.id, claims: this.claims }
  },
  toString(this: Relation) {
    return Inspectable.toStringUnknown(this.toJSON())
  },
  [Inspectable.NodeInspectSymbol](this: Relation) {
    return this.toJSON()
  },
  [Equal.symbol](this: Relation, that: Equal.Equal): boolean {
    return isRelation(that) && sameFields(this, that)
  },
  [Hash.symbol](this: Relation): number {
    return fieldsHash(this)
  }
}

/** Whether a value is a relation. */
export const isRelation = (u: unknown): u is Relation =>
  Predicate.hasProperty(u, RelationTypeId) && u[RelationTypeId] === RelationTypeId

/** An align relation's data. */
export interface Align extends Relation {
  readonly _tag: "Align"
  readonly axis: AlignAxis
  readonly refs: ReadonlyArray<Ref>
  readonly guide: "first" | "min" | "max" | "mean"
}

/** A distribute relation's data. */
export interface Distribute extends Relation {
  readonly _tag: "Distribute"
  readonly axis: "horizontal" | "vertical"
  readonly refs: ReadonlyArray<Ref>
  readonly spacing: number | "even"
}

/** A surround relation's data. */
export interface Surround extends Relation {
  readonly _tag: "Surround"
  readonly refs: ReadonlyArray<Ref>
  readonly options: SurroundOptions
}

/** Any relation this package makes. */
type AnyRelation = Align | Distribute | Surround

const { $is: relationIs } = /*#__PURE__*/ Data.taggedEnum<AnyRelation>()

/** An align relation. */
export const isAlign = /*#__PURE__*/ relationIs("Align")
/** A distribute relation. */
export const isDistribute = /*#__PURE__*/ relationIs("Distribute")

/** Whether a relation is one of the kinds this module makes. */
export const isAnyRelation = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(isAlign, isDistribute),
  /*#__PURE__*/ relationIs("Surround")
)

const relation = <R extends AnyRelation>(
  fields: Omit<R, typeof RelationTypeId | "toJSON" | "toString" | typeof Inspectable.NodeInspectSymbol>
): R => Object.assign(Object.create(RelationProto), { [RelationTypeId]: RelationTypeId, ...fields })

const names = (refs: ReadonlyArray<Ref>): string => Array.join(Array.map(refs, (r) => r.id), ",")

const claimsOf = (id: string, refs: ReadonlyArray<Ref>, dimension: Dimension): ReadonlyArray<Claim> =>
  Array.map(refs, (node) => ({ relation: id, node, dimension }))

/**
 * Refs aligned on an axis: to the first (each other ref's axis is claimed), or to the least, greatest or mean value
 * among them (every ref's is claimed).
 */
export const align = (axis: AlignAxis, refs: ReadonlyArray<Ref>, options?: AlignOptions): Relation => {
  const guide = options?.guide ?? "first"
  const id = options?.id ?? `align.${axis}(${names(refs)})`
  const moved = guide === "first" ? Array.drop(refs, 1) : refs
  return relation<Align>({ _tag: "Align", id, axis, refs, guide, claims: claimsOf(id, moved, axis) })
}

/**
 * Refs spaced along an axis in the order given: the first stays and each next one starts `spacing` after the one
 * before; with `"even"` the first and last stay and those between get equal gaps.
 */
export const distribute = (
  axis: "horizontal" | "vertical",
  refs: ReadonlyArray<Ref>,
  options: DistributeOptions
): Relation => {
  const id = options.id ?? `distribute.${axis}(${names(refs)})`
  const moved = options.spacing === "even" ? Array.drop(Array.dropRight(refs, 1), 1) : Array.drop(refs, 1)
  return relation<Distribute>({
    _tag: "Distribute",
    id,
    axis,
    refs,
    spacing: options.spacing,
    claims: claimsOf(id, moved, axis === "horizontal" ? "left" : "top")
  })
}

/** A frame drawn around refs, with padding and a label: it moves none of them, so it claims nothing of theirs. */
export const surround = (refs: ReadonlyArray<Ref>, options?: SurroundOptions): Relation =>
  relation<Surround>({
    _tag: "Surround",
    id: options?.id ?? `surround(${names(refs)})`,
    refs,
    options: options ?? {},
    claims: []
  })

/** The nodes of a subtree by name, as seen from `from`: sealed subtrees that do not hold it are closed. */
export type Index = ReadonlyMap<string, ReadonlyArray<Laid>>

/**
 * Indexes a subtree's names (its root's own left out when `withRoot` is false), as seen from `from` (from outside the
 * subtree when none). A sealed node shows its own names and closes over the rest unless it holds `from`: the subtree's
 * root too, so a localized visual prepared on its own shows nothing inside it.
 */
export const index = (root: Laid, from: Laid | undefined, withRoot: boolean): Index => {
  const out = new Map<string, Array<Laid>>()
  const add = (key: string, l: Laid) => {
    const list = out.get(key)
    if (list === undefined) out.set(key, [l])
    else if (!list.includes(l)) list.push(l)
  }
  const visit = (l: Laid, top: boolean) => {
    if (!top || withRoot) {
      for (const n of l.names) add(n, l)
      if (l.ownId !== undefined && !l.names.includes(l.ownId)) add(`#${l.ownId}`, l)
    }
    if (l.sealed && (from === undefined || !holds(l, from))) return
    for (const c of l.children) visit(c, false)
  }
  visit(root, true)
  return out
}

/** The names a short name may be from inside a prefix: the innermost first. */
const candidates = (prefix: string, name: string): ReadonlyArray<string> => {
  const parts = prefix === "" ? [] : String.split(prefix, ".")
  return [
    ...Array.makeBy(parts.length, (i) => qualified(Array.join(Array.take(parts, parts.length - i), "."), name)),
    name
  ]
}

/** The node a name names from inside a prefix, if exactly one. */
export const find = (idx: Index, prefix: string, name: string): Laid | "ambiguous" | undefined => {
  for (const key of candidates(prefix, name)) {
    const found = idx.get(key)
    if (found !== undefined && found.length > 0) return found.length === 1 ? found[0] : "ambiguous"
  }
  return undefined
}

/** The node a ref names, or `Unresolved`. */
export const resolve = (idx: Index, prefix: string, name: string, owner: string): Laid => {
  const found = find(idx, prefix, name)
  if (found === "ambiguous") return fail("Unresolved", name, [], [owner], `"${name}" names more than one node`)
  if (found === undefined) return fail("Unresolved", name, [], [owner], `no node is bound to "${name}" here`)
  return found
}

/** What to call a node in a diagnostic. */
export const call = nameOf
