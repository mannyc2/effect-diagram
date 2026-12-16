/**
 * One scene placed inside another as a group of its own: a character drawn into a film's frame, a prop at its
 * holder's hand. The guest's marks and groups take its id as a prefix, its outermost groups and loose marks hang from
 * one root group with the guest's map, and its named points come along, mapped into the host.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Defs, Group, Matrix, Placement, Point, Scene } from "./sceneTypes.ts"

/** Where a guest goes in its host: the map from its space into the host's, and how opaque it is drawn. */
export interface PlaceOptions {
  /** The guest's id in the host: its marks' group, and what a later place under it replaces. */
  readonly id: string
  /** The map from the guest's space into the host's (none unless given). */
  readonly transform?: Matrix | undefined
  /** How much of the guest shows, 0 to 1 (1 unless given), composited once for all of it. */
  readonly opacity?: number | undefined
}

const apply = (m: Matrix | undefined, p: Point): Point =>
  m === undefined ? p : { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }

/**
 * Two sets of defs as one: each family (`fills`, `effects`) merged by name, the second's def of a name replacing
 * the first's, and a family neither has left out. Associative, and `{}` changes nothing on either side.
 */
export const combineDefs = (first: Defs, second: Defs): Defs => ({
  ...((first.fills !== undefined || second.fills !== undefined) && { fills: { ...first.fills, ...second.fills } }),
  ...((first.effects !== undefined || second.effects !== undefined) &&
    { effects: { ...first.effects, ...second.effects } })
})

/** A host's defs over its guest's. */
const mergeDefs = (host: Defs | undefined, guest: Defs | undefined): Defs | undefined =>
  host === undefined ? guest : guest === undefined ? host : combineDefs(guest, host)

/** The host with the guest placed in it; a guest placed before under the same id is replaced. */
export const place = (host: Scene, guest: Scene, placement: PlaceOptions): Scene => {
  const root = placement.id
  const prefix = (id: string) => `${root}/${id}`
  const mine = (id: string | undefined) => id !== undefined && (id === root || String.startsWith(id, `${root}/`))
  const rootGroup: Group = {
    id: root,
    ...(placement.transform === undefined ? {} : { transform: placement.transform }),
    ...(placement.opacity === undefined ? {} : { opacity: placement.opacity })
  }
  const groups: ReadonlyArray<Group> = [
    ...Array.filter(host.groups ?? [], (g) => !mine(g.id)),
    rootGroup,
    ...Array.map(
      guest.groups ?? [],
      (g) => ({ ...g, id: prefix(g.id), parent: g.parent === undefined ? root : prefix(g.parent) })
    )
  ]
  const marks = [
    ...Array.filter(host.marks, (m) => !mine(m.group)),
    ...Array.map(
      guest.marks,
      (m) => ({ ...m, id: prefix(m.id), group: m.group === undefined ? root : prefix(m.group) })
    )
  ]
  const points = {
    ...Record.filter(host.points, (_, key) => !String.startsWith(key, `${root}/`)),
    ...Record.mapEntries(guest.points, (p, key) => [prefix(key), apply(placement.transform, p)])
  }
  const defs = mergeDefs(host.defs, guest.defs)
  return {
    ...host,
    marks,
    groups,
    points,
    palette: { ...guest.palette, ...host.palette },
    ...(defs === undefined ? {} : { defs })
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
  const p = options.by === undefined ? undefined : drawing.points[options.by]
  const [px, py] = p === undefined ? [0, 0] : [p.x, p.y]
  const r = (at.rotate * Math.PI) / 180
  const [c, s] = [Math.cos(r) * at.scale, Math.sin(r) * at.scale]
  return { x: at.x - (c * px - s * py), y: at.y - (s * px + c * py), scale: at.scale, rotate: at.rotate }
}

/** A placement as a map: scaled, then turned about the origin, then moved to its `x`, `y`. */
export const matrixOf = (placement: Placement): Matrix => {
  const r = (placement.rotate * Math.PI) / 180
  const [c, s] = [Math.cos(r) * placement.scale, Math.sin(r) * placement.scale]
  return [c, s, -s, c, placement.x, placement.y]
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
