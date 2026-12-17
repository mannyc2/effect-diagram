/**
 * Swimlane, its drag: a line's end moved onto a lane or a group that holds no node, which the lanes' layout routes no
 * line to (a line to a lane goes to its first node), is never offered (PLACELESS).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { endMoved } from "@effect-diagram/core/kit/Draw"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type { Swimlane } from "./model.ts"

/** A line's end moved onto a group no node is in, at any depth: the lanes route it nowhere. */
export const placeless: Diagram.Placeless<Swimlane> = (model, part, choice) =>
  Option.exists(endMoved(part, choice, "edges", "groups"), ({ id: group }) => {
    const up = new Map(Array.map(model.groups ?? [], (g) => [g.id, g.parent] as const))
    // The groups are acyclic (the Schema's check), so the walk up ends.
    const within = (g: string | undefined): boolean => g !== undefined && (g === group || within(up.get(g)))
    return !Array.some(model.nodes, (n) => within(n.group))
  })
