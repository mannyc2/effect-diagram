// Place a language, then see the survey's figure. The quadrant has no drag of its own for a point, so the page
// writes one (Board's `drag` option): a `Drag.vary` over the point's x and y, kept inside the chart, which the board
// solves each frame so the dot sits under the pointer. `Drag.onDrop` turns the drop into one more edit: the guess
// stays as a point of its own and the language moves to the survey's figures, a change the board plays from the guess.
import * as Drag from "effect-diagram/Drag"
import type { Model_ as Quadrant } from "effect-diagram/types/quadrant"

/** The language the reader places, and what the guess is called once it lands. */
export const language = "Rust"
export const yours = "Your guess"

const round = (v: number) => Math.round(v * 100) / 100
const path = (field: "x" | "y") => `/points/${language}/${field}`

/** The survey's chart with the language at the middle, where the reader picks it up. */
export const unplaced = (survey: Quadrant): Quadrant => ({
  ...survey,
  points: survey.points.map((p) => (p.label === language ? { ...p, x: 0.5, y: 0.5 } : p))
})

/** The page's drag: the language's dot anywhere in the chart, until the survey's figure is shown. */
export const guess = (survey: Quadrant): Drag.Override<Quadrant> => (generated, model, part) => {
  const truth = survey.points.find((p) => p.label === language)
  const now = model.points.find((p) => p.label === language)
  const shown = model.points.some((p) => p.label === yours)
  if (part.collection !== "points" || part.id !== language || truth === undefined || now === undefined || shown) {
    return generated.all
  }
  const placed = (x: number, y: number): Drag.Choice => ({
    key: `guess:${x},${y}`,
    gesture: "custom",
    label: `Place ${language} at ${x} across and ${y} up`,
    patch: [{ op: "replace", path: path("x"), value: x }, { op: "replace", path: path("y"), value: y }],
    layout: []
  })
  return Drag.vary<Quadrant>({
    params: [now.x, now.y],
    state: ([x = now.x, y = now.y]) => placed(round(x), round(y)),
    constraint: ([x = 0, y = 0]) => [-x, x - 1, -y, y - 1],
    step: [0.05, 0.05]
  }).pipe(
    // The drop: the guess where it landed, and the language where the survey puts it.
    Drag.onDrop((choice) => {
      const of = (field: "x" | "y") => {
        const op = choice.patch.find((o) => o.path === path(field))
        return op !== undefined && "value" in op && typeof op.value === "number" ? op.value : 0.5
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
    Drag.withDropTransition({ duration: 900, easing: "ease-in-out" })
  )
}
