/**
 * One scene placed inside another as a group of its own: a character drawn into a film's frame, a prop at its
 * holder's hand. The guest's marks and groups take its id as a prefix, its outermost groups and loose marks hang from
 * one root group with the guest's map, and its named points come along, mapped into the host.
 */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import type { Defs, Group, Matrix, Point, Scene } from "./sceneTypes.ts"

/** Where a guest goes in its host: the map from its space into the host's, and how opaque it is drawn. */
export interface PlaceOptions {
  readonly id: string
  readonly transform?: Matrix | undefined
  readonly opacity?: number | undefined
}

const apply = (m: Matrix | undefined, p: Point): Point =>
  m === undefined ? p : { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }

const mergeDefs = (host: Defs | undefined, guest: Defs | undefined): Defs | undefined =>
  host === undefined
    ? guest
    : guest === undefined
    ? host
    : { fills: { ...guest.fills, ...host.fills }, effects: { ...guest.effects, ...host.effects } }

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
