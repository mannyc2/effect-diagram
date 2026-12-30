/**
 * One scene placed inside another as a group of its own: a character drawn into a film's frame, a prop at its
 * holder's hand. The guest's marks and groups take its id as a prefix, its outermost groups and loose marks hang from
 * one root group with the guest's map, and its named points come along, mapped into the host. So do its gradients,
 * patterns and effects, one the host has another of by its name under that prefix too.
 */
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import { apply } from "../geometry/affine.ts"
import * as Ids from "./ids.ts"
import { matrixOf } from "./outline.ts"
import type { Defs, Group, Matrix, Paint, Placement, Point, Scene } from "./sceneTypes.ts"
import { chainOf } from "./space.ts"

/** Where a guest goes in its host: the map from its space into the host's, and how opaque it is drawn. */
export interface PlaceOptions {
  /** The guest's id in the host: its marks' group, and what a later place under it replaces. */
  readonly id: string
  /** The map from the guest's space into the host's (none unless given). */
  readonly transform?: Matrix | undefined
  /** How much of the guest shows, 0 to 1 (1 unless given), composited once for all of it. */
  readonly opacity?: number | undefined
}

/**
 * Two sets of defs as one: each family (`fills`, `effects`) merged by name, the second's def of a name replacing
 * the first's, and a family neither has left out. Associative, and `{}` changes nothing on either side.
 */
export const combineDefs = (first: Defs, second: Defs): Defs => ({
  ...((first.fills !== undefined || second.fills !== undefined) && { fills: { ...first.fills, ...second.fills } }),
  ...((first.effects !== undefined || second.effects !== undefined) &&
    { effects: { ...first.effects, ...second.effects } })
})

/** Definitions of one family, by name. */
type Named<D> = Readonly<Record<string, D>>

/** What a scene draws. */
type Drawn = Pick<Scene, "marks" | "groups">

/** The names that marks and groups give for what they are painted with. */
const namesOf = ({ groups = [], marks }: Drawn) => {
  const paints = Array.map(marks, (m) => m.paint)
  return {
    fills: new Set(Array.flatMap(paints, (p) => [p?.fill, p?.stroke])),
    effects: new Set(Array.flatMap([...paints, ...groups], (p) => Array.ensure(p?.effect ?? [])))
  }
}

/** The names of a guest's definitions that are another's in the host: another definition's, or one of its `tokens`. */
const clashes = <D>(there: Named<D> = {}, own: Named<D> = {}, tokens: Named<unknown> = {}): ReadonlyArray<string> =>
  Array.filter(
    Record.keys(own),
    (name) => Record.has(there, name) ? !Equal.equals(there[name], own[name]) : Record.has(tokens, name)
  )

/** Each of `names` with a name under `root` that neither the host nor the guest has. */
const renamed = (root: string, names: ReadonlyArray<string>, ...held: ReadonlyArray<Named<unknown> | undefined>) => {
  const taken = new Set(Array.flatMap(held, (defs) => Record.keys(defs ?? {})))
  return new Map(Array.map(names, (name) => {
    const own = Ids.apart(taken, Ids.under(root, name))
    taken.add(own)
    return [name, own] as const
  }))
}

/**
 * What a guest draws and defines, to go beside what its host defines: a gradient, a pattern or an effect the guest names
 * that is another's there takes a name under `root`, in the marks and groups that name it too, and one it doesn't name
 * stays behind. A gradient named as a token of the host's is such a one: the host's marks would be painted with it. The
 * guest as it is when none is, which is the frame a film draws most.
 */
const defsApart = (there: Defs, tokens: Scene["palette"], guest: Scene, root: string): Drawn & Pick<Scene, "defs"> => {
  const { defs = {}, groups, marks } = guest
  const lost = { fills: clashes(there.fills, defs.fills, tokens), effects: clashes(there.effects, defs.effects) }
  if (lost.fills.length + lost.effects.length === 0) return guest
  const named = namesOf(guest)
  const fills = renamed(root, Array.filter(lost.fills, (n) => named.fills.has(n)), there.fills, defs.fills, tokens)
  const effects = renamed(root, Array.filter(lost.effects, (n) => named.effects.has(n)), there.effects, defs.effects)
  const fill = (name: string) => fills.get(name) ?? name
  const effect = (name: string) => effects.get(name) ?? name
  const stays = (name: string) => fills.has(name) || !Array.contains(lost.fills, name)
  const painted = <P extends Pick<Paint, "effect" | "fill" | "stroke">>(paint: P): P => ({
    ...paint,
    ...(paint.fill !== undefined && { fill: fill(paint.fill) }),
    ...(paint.stroke !== undefined && { stroke: fill(paint.stroke) }),
    ...(paint.effect !== undefined && {
      effect: Predicate.isString(paint.effect) ? effect(paint.effect) : Array.map(paint.effect, effect)
    })
  })
  return {
    marks: Array.map(marks, (m) => (m.paint === undefined ? m : { ...m, paint: painted(m.paint) })),
    groups: groups && Array.map(groups, painted),
    defs: {
      ...(defs.fills && { fills: Record.mapKeys(Record.filter(defs.fills, (_, name) => stays(name)), fill) }),
      ...(defs.effects && { effects: Record.mapKeys(defs.effects, effect) })
    }
  }
}

/** A host's definitions without those that took a name under `root` for a guest replaced, but any that `left` names. */
const withoutOwn = (defs: Defs, left: Drawn, root: string): Defs => {
  const own = (name: string) => Ids.isUnder(root, name)
  if (!Array.some([...Record.keys(defs.fills ?? {}), ...Record.keys(defs.effects ?? {})], own)) return defs
  const named = namesOf(left)
  return {
    ...(defs.fills && { fills: Record.filter(defs.fills, (_, name) => !own(name) || named.fills.has(name)) }),
    ...(defs.effects && { effects: Record.filter(defs.effects, (_, name) => !own(name) || named.effects.has(name)) })
  }
}

/** The host with the guest placed in it; a guest placed before under the same id is replaced. */
export const place = (host: Scene, guest: Scene, placement: PlaceOptions): Scene => {
  const root = placement.id
  const prefix = (id: string) => Ids.under(root, id)
  const hostGroups = host.groups ?? []
  // The groups of a guest placed before under the same id: those that hang from its root.
  const owned = new Set(
    Array.map(Array.filter(hostGroups, (g) => Array.some(chainOf(host, g.id), (o) => o.id === root)), (g) => g.id)
  )
  const siblingRoots = owned.size === 0
    ? []
    : Array.filter(hostGroups, (g) => !owned.has(g.id) && Ids.isUnder(root, g.id))
  const ownedPoint = (key: string): boolean =>
    owned.size > 0 && Ids.isUnder(root, key) && !Array.some(siblingRoots, (g) => Ids.isUnder(g.id, key))
  const left = {
    groups: Array.filter(hostGroups, (g) => !owned.has(g.id)),
    marks: Array.filter(host.marks, (m) => m.group === undefined || !owned.has(m.group))
  }
  const there = owned.size === 0 ? host.defs ?? {} : withoutOwn(host.defs ?? {}, left, root)
  const own = defsApart(there, host.palette, guest, root)
  const rootGroup: Group = {
    id: root,
    ...(placement.transform !== undefined && { transform: placement.transform }),
    ...(placement.opacity !== undefined && { opacity: placement.opacity })
  }
  const groups: ReadonlyArray<Group> = [
    ...left.groups,
    rootGroup,
    ...Array.map(
      own.groups ?? [],
      (g) => ({ ...g, id: prefix(g.id), parent: g.parent === undefined ? root : prefix(g.parent) })
    )
  ]
  const marks = [
    ...left.marks,
    ...Array.map(
      own.marks,
      (m) => ({ ...m, id: prefix(m.id), group: m.group === undefined ? root : prefix(m.group) })
    )
  ]
  const points = {
    ...Record.filter(host.points, (_, key) => !ownedPoint(key)),
    ...Record.mapEntries(guest.points, (p, key) => [prefix(key), apply(placement.transform, p)])
  }
  return {
    ...host,
    marks,
    groups,
    points,
    palette: { ...guest.palette, ...host.palette },
    ...((host.defs ?? guest.defs) !== undefined && { defs: combineDefs(own.defs ?? {}, there) })
  }
}

/** Where a guest goes: its point `by` (its origin unless named, or one it lacks) at `at`, turned and scaled about it. */
export interface PlacementOptions {
  readonly at: Placement
  readonly by?: string | undefined
}

/**
 * Where a drawing's origin goes so that its point `by` lands at `at`, turned `at.rotate` degrees and scaled `at.scale`
 * about that point: the placement `toSpace` and `fromSpace` read, and `matrixOf` makes a map of.
 */
export const placementOf = (drawing: Scene, options: PlacementOptions): Placement => {
  const { at } = options
  const by = options.by === undefined ? undefined : drawing.points[options.by]
  const { x, y } = apply(matrixOf({ ...at, x: 0, y: 0 }), by ?? { x: 0, y: 0 })
  return { x: at.x - x, y: at.y - y, scale: at.scale, rotate: at.rotate }
}

/** What can be stood on: a span from one point to another, its height read along it. */
export interface Spanning {
  /** Where the span starts. */
  readonly from: Point
  /** Where the span ends. */
  readonly to: Point
}

/**
 * The floor under a point: of the surfaces whose span covers its `x`, the nearest whose height there is at or below
 * `y − slop` (`slop` 1 px unless given), with that height as `y`. None when nothing is under it.
 */
export const surfaceUnder = <S extends Spanning>(
  surfaces: ReadonlyArray<S>,
  point: Point,
  options?: { readonly slop?: number | undefined }
): Option.Option<S & { readonly y: number }> => {
  const floor = point.y - (options?.slop ?? 1)
  let best: (S & { readonly y: number }) | undefined
  for (const surface of surfaces) {
    const [left, right] = surface.from.x <= surface.to.x ? [surface.from, surface.to] : [surface.to, surface.from]
    if (!Number.between(point.x, { minimum: left.x, maximum: right.x })) continue
    const share = right.x === left.x ? 0 : (point.x - left.x) / (right.x - left.x)
    const y = left.y + (right.y - left.y) * share
    if (y >= floor && (best === undefined || y < best.y)) best = { ...surface, y }
  }
  return Option.fromNullishOr(best)
}
