/** What the tests of a draw draw: a type made of one drawing, saying nothing more unless told, and the marks it is made of. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"

/** A model as a page may have it: any fields, none checked. */
export type Loose = Readonly<Record<string, unknown>>

/** A type `toy` drawn by `drawing` in one form, never drawn tighter, with no engine of its own; and what else it says. */
export const typed = <M = Loose>(
  drawing: Diagram.Drawing<M>,
  own: Partial<Diagram.Drawable<M>> = {}
): Diagram.Drawable<M> => ({ name: "toy", drawing, forms: [{ name: "only", tight: false }], engines: [], ...own })

/** A type whose drawing is this scene, whatever the model. */
export const still = (scene: Scene.Scene, own?: Partial<Diagram.Drawable<Loose>>): Diagram.Drawable<Loose> =>
  typed<Loose>(() => Effect.succeed(scene), own)

/** A type that draws nothing, 10 by 20, and keeps each attempt it is given. */
export const watched = (own?: Partial<Diagram.Drawable<Loose>>) => {
  const attempts: Array<Diagram.DrawAttempt> = []
  const type = typed<Loose>((_, attempt) =>
    Effect.sync(() => {
      attempts.push(attempt)
      return Scene.empty(10, 20)
    }), own)
  return { attempts, type }
}

/** A scene 200 by 100 of these marks. */
export const sceneOf = (...marks: ReadonlyArray<Scene.Mark>): Scene.Scene => ({ ...Scene.empty(200, 100), marks })

/** The box of a part, `<part>#box`: 30 by 20 at 10, 40, unless said. */
export const box = (part: string, own: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id: `${part}#box`,
  part,
  role: "node",
  x: 10,
  y: 40,
  width: 30,
  height: 20,
  ...own
})

/** A word of a part, `<part>#word`: 30 wide, its line's foot at 10, 80, in 12 px, unless said. */
export const word = (part: string, own: Partial<Scene.Text> = {}): Scene.Text => ({
  _tag: "Text",
  id: `${part}#word`,
  part,
  role: "label",
  x: 10,
  y: 80,
  lines: ["words"],
  widths: [30],
  font: { family: "half", size: 12 },
  anchor: "start",
  ...own
})
