// Place a language, then see the survey's figure. The quadrant's own drag moves a point in x and y, kept inside the
// chart, which the board solves each frame so the dot sits under the pointer. The page's drag (the board's `target`,
// `DragTarget.make(QuadrantChart, { drag })`) keeps it for the language and adds `Drag.onDrop`, which turns the drop
// into one more edit: the guess stays as a point of its own and the language moves to the survey's figures, a change
// the board plays from the guess.
import type * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import type { QuadrantChart } from "effect-diagram/types/quadrant"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"

/** The language the reader places, and what the guess is called once it lands. */
export const language = "Rust"
export const yours = "Your guess"

const path = (field: "x" | "y") => `/points/${language}/${field}`

/** The survey's chart with the language at the middle, where the reader picks it up. */
export const unplaced = (survey: QuadrantChart): QuadrantChart => ({
  ...survey,
  points: Array.map(survey.points, (p) => (p.label === language ? { ...p, x: 0.5, y: 0.5 } : p))
})

/** The page's drag: the quadrant's own for the language, until the survey's figure is shown; no other part moves. */
export const guess = (survey: QuadrantChart): Diagram.Override<QuadrantChart> => (generated, model, part) => {
  const truth = Option.getOrUndefined(Array.findFirst(survey.points, (p) => p.label === language))
  const shown = Array.some(model.points, (p) => p.label === yours)
  if (part.collection !== "points" || part.id !== language || truth === undefined || shown) return generated.stay
  return generated.all.pipe(
    // The drop: the guess where it landed, and the language where the survey puts it. The page's map sees the
    // quadrant's numbers as solved (its own map, inside this one, rounds them after), so the guess is rounded here.
    Drag.onDrop((choice): Diagram.Choice => {
      const of = (field: "x" | "y") => {
        const op = Option.getOrUndefined(Array.findFirst(choice.patch, (o) => o.path === path(field)))
        return op !== undefined && "value" in op && typeof op.value === "number"
          ? Number.round(op.value, 3)
          : 0.5
      }
      return {
        key: "survey",
        gesture: "custom",
        label: `${yours}: ${of("x")} across and ${of("y")} up; the survey's: ${truth.x} and ${truth.y}`,
        patch: [
          { op: "add", path: "/points/-", value: { label: yours, x: of("x"), y: of("y") } },
          { op: "replace", path: path("x"), value: truth.x },
          { op: "replace", path: path("y"), value: truth.y }
        ],
        layout: []
      }
    }),
    Drag.withDropTransition({ duration: 900, curve: "ease-in-out" })
  )
}
