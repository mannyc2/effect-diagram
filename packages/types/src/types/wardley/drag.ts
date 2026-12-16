/**
 * Wardley map, its drag: the moves of a link's end the map draws no line for, which it never offers (PLACELESS): onto
 * its other end (the map draws no loop), and a part's link onto its own pipeline (drawn as the pipeline's box).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Wardley } from "./model.ts"

const LINKS: Part.Keying = { key: "links", ends: ["from", "to"] }

/** A link's end moved onto its other end, or a part's onto its own pipeline: the map draws no line for either. */
export const placeless: Diagram.Placeless<Wardley> = (model, part, choice) => {
  const [gesture, end, to] = String.split(choice.key, ":")
  if (part.collection !== "links" || gesture !== "end" || to === undefined || !String.startsWith("nodes/")(to)) {
    return false
  }
  const k = String.slice(6)(to)
  return Option.exists(
    Option.flatMap(
      Array.findFirstIndex(Part.keysOf(model.links, LINKS), (key) => key === part.id),
      (i) => Array.get(model.links, i)
    ),
    (link) => {
      const [a, b] = end === "from" ? [k, link.to] : [link.from, k]
      return a === b || Array.some(model.nodes, (n) => n.id === a && n.pipeline === b)
    }
  )
}
