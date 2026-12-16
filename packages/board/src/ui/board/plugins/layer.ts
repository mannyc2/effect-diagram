/**
 * What the board's plugins share: the parts a minimap draws and a guide lines up with, and a drawing over the board's,
 * in its box and its viewBox, whose children stand in the scene's space under the board's camera.
 */
import * as Svg from "@effect-diagram/render/Svg"
import type * as Scene from "@effect-diagram/scene/Scene"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { transformOf } from "../plane.ts"
import type { Seen } from "../seen.ts"

/** The roles of a scene's furniture and lines, which are no box a minimap draws or a guide lines a part up with. */
const UNBOXED: ReadonlySet<Scene.Role> = /*#__PURE__*/ new Set<Scene.Role>([
  "edge",
  "decoration",
  "handle",
  "grid",
  "axis"
])

/** Whether a part of this role is a box: neither a line nor the scene's furniture. */
export const isBoxed = (role: Scene.Role): boolean => !UNBOXED.has(role)

/**
 * The viewBox of the scene on screen: what a drawing over the board stands in, and what a minimap draws whole.
 * @stability experimental
 */
export const sceneViewBox = (seen: Seen): string =>
  `0 0 ${Svg.num(seen.onScreen.width)} ${Svg.num(seen.onScreen.height)}`

/**
 * A drawing over the board's: the board's box and viewBox (the scene on screen's), its children in the scene's space
 * under the board's camera, hidden from readers and taking no pointer.
 * @stability experimental
 */
export const overScene = <Msg>(
  h: Html.H<Msg>,
  seen: Seen,
  name: string,
  children: ReadonlyArray<View.Content<Msg>>
) =>
  h.svg.attrs({
    xmlns: "http://www.w3.org/2000/svg",
    class: name,
    viewBox: sceneViewBox(seen),
    width: "100%",
    height: "100%",
    style: "position:absolute;inset:0;overflow:visible;pointer-events:none",
    "aria-hidden": "true"
  }).children(h.g.attrs({ transform: transformOf(seen.state) }).children(children))
