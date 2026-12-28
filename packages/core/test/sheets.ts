/** What the kit's tests draw with: a look whose measures are all different numbers and whose letters are half their size
 * wide, an attempt at a drawing in it, and the marks a drawing made, found by what they draw. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Sheet from "@effect-diagram/core/kit/Sheet"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { isRect, isText, measure } from "./fixtures.ts"

/**
 * The standard look, measured by `half`: a caption's character is 6 wide and its line 16 high, a body's 7 and 20, a
 * title's 10 and 28; an em is 14, the grid 4. Its margins and strokes differ from each other, so a test tells which one
 * was taken: 40 wide and 10 narrow; 1 for the grid, 2 for a border, 3 for a line and 4 for emphasis.
 */
export const look: Look.Look = Look.merge(Look.standard, {
  metrics: {
    font: { family: "half" },
    space: { margin: { wide: 40, narrow: 10 } },
    stroke: { grid: 1, border: 2, edge: 3, emphasis: 4 }
  }
})

/** An attempt at a drawing `width` wide, as a type's `drawing` is given it. */
export const attempt = (
  width?: number,
  settings: Layout.Settings = {},
  drawn: Look.Look = look
): Diagram.DrawAttempt => ({
  look: drawn,
  style: Look.stylesOf(drawn, "toy", [], {}),
  width,
  measure,
  settings,
  engines: [],
  previous: undefined
})

/** A small model: a title, and items with a key each. */
export interface Toy {
  readonly title?: string
  readonly items?: ReadonlyArray<{ readonly id: string }>
}

/** A model of these items. */
export const items = (...ids: ReadonlyArray<string>): Toy => ({ items: Array.map(ids, (id) => ({ id })) })

/** How a toy type keys its parts. */
export const collections = [{ key: "items", id: "id" }] as const

/** What a toy type says of itself, and what it is drawn with: 1000 wide in `look`, unless said. */
export interface Asks extends Omit<Parameters<typeof Sheet.sheet>[3], "collections"> {
  readonly look?: Look.Look
  readonly settings?: Layout.Settings
  readonly rules?: ReadonlyArray<Layout.Rule>
  readonly width?: number | undefined
}

/** The sheet of a toy type. */
export const sheet = (model: Toy = {}, asks: Asks = {}): Sheet.Sheet => {
  const { look: drawn, rules, settings = {}, width, ...own } = asks
  const asked = Layout.ReducerSettings.combine(settings, { rules })
  return Sheet.sheet("toy", model, attempt("width" in asks ? width : 1000, asked, drawn), { collections, ...own })
}

/** The marks of a part with a role, in the order they are drawn. */
export const drawnBy = (scene: Scene.Scene, part: string | undefined, role: Scene.Role): ReadonlyArray<Scene.Mark> =>
  Array.filter(scene.marks, (m) => m.part === part && m.role === role)

const one = <A>(found: Option.Option<A>, what: string): A =>
  Option.getOrThrowWith(found, () => new Error(`there is no ${what}`))

/** The first box a part draws in a role. */
export const boxOf = (scene: Scene.Scene, part: string | undefined, role: Scene.Role = "node"): Scene.Rect =>
  one(Array.findFirst(drawnBy(scene, part, role), isRect), `box of ${part} as a ${role}`)

/** The first words a part draws in a role. */
export const wordsOf = (scene: Scene.Scene, part: string | undefined, role: Scene.Role = "label"): Scene.Text =>
  one(Array.findFirst(drawnBy(scene, part, role), isText), `words of ${part} as a ${role}`)

/** The top of a mark's first line, to a thousandth: its letters, as high as the font, are in the middle of the line. */
export const topOf = ({ font, y }: Scene.Text): number =>
  Number.round(y - (font.size * (font.lineHeight ?? 1.25) + font.size) / 2, 3)

/** A mark by its whole id, for what a drawing names its marks. */
export const markOf = (scene: Scene.Scene, id: string): Scene.Mark =>
  one(Array.findFirst(scene.marks, (m) => m.id === id), `mark ${id}`)
