/**
 * What the tests of `Visual` share: a look whose words are counted (8 px a character, a line 16 px high), whose lines
 * are 1 px wide and whose borders 2, boxes that draw a part, and a drawing read back: where each box is, and where each
 * line bends.
 */
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { font, isPath, isRect, measure } from "./fixtures.ts"

/** The standard look in the face `half`, its body and label text 16 px on a line as high. */
export const look: Look.Look = Look.merge(Look.standard, {
  metrics: {
    font,
    type: { body: { size: 16, line: 16, weight: 400 }, label: { size: 16, line: 16, weight: 500 } },
    stroke: { border: 2, edge: 1 }
  }
})

type Limits = Pick<Visual.CompileOptions, "width" | "height">

/** A visual drawn at rest. */
export const draw = (v: Visual.Visual, limits?: Limits) => Visual.compile(v, { measure, look, ...limits })

/** A visual prepared, for what is asked of a preparation. */
export const prepare = (v: Visual.Visual, limits?: Limits) => Visual.prepare(v, { measure, look, ...limits })

/** A box of a size that draws the part `name`, bound to that name too. */
export const box = (name: string, width: number, height: number): Visual.Visual =>
  Visual.rect({ width, height }).pipe(Visual.withId(name), Visual.bind(Visual.ref(name)))

/** A number without the noise of its last digits, and no minus zero. */
export const tidy = (n: number): number => Number.round(n, 6) + 0

/** Each box drawn, by the part it draws: its x, its y, its width and its height. */
export const boxesOf = (scene: Scene.Scene): Record<string, ReadonlyArray<number>> =>
  Record.fromEntries(
    Array.flatMap(
      scene.marks,
      (m) => (isRect(m) ? [[m.part ?? m.id, Array.map([m.x, m.y, m.width, m.height], tidy)] as const] : [])
    )
  )

/** A drawing read back: its size, and the numbers of each box it draws, by part. */
export interface Boxes {
  readonly size: ReadonlyArray<number>
  readonly [part: string]: ReadonlyArray<number>
}

/** A visual drawn: its size, and each box it draws, by part. */
export const boxes = (v: Visual.Visual, limits?: Limits) =>
  Effect.map(
    draw(v, limits),
    (scene): Boxes => ({ size: Array.map([scene.width, scene.height], tidy), ...boxesOf(scene) })
  )

/** A visual drawn: its size, and the top left corner of each box it draws, by part. */
export const corners = (v: Visual.Visual, limits?: Limits) =>
  Effect.map(boxes(v, limits), Record.map((sides) => Array.take(sides, 2)))

/** The mark drawn under an id. */
export const markOf = (scene: Scene.Scene, id: string): Scene.Mark =>
  Option.getOrThrowWith(Array.findFirst(scene.marks, (m) => m.id === id), () => new Error(`no mark ${id}`))

const pairs = (points: ReadonlyArray<number>): ReadonlyArray<ReadonlyArray<number>> =>
  Array.chunksOf(Array.map(points, tidy), 2)

/** Every point a line is written with: its start, then two handles and an end for each segment. */
export const handles = (m: Scene.Mark): ReadonlyArray<ReadonlyArray<number>> =>
  isPath(m) ? pairs(m.outline.contours[0]?.points ?? []) : []

/** A line's start, and where each of its segments ends. */
export const bends = (m: Scene.Mark): ReadonlyArray<ReadonlyArray<number>> =>
  Array.filter(handles(m), (_, i) => i % 3 === 0)
