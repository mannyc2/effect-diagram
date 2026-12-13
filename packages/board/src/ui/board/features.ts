/**
 * The live board's features a page passes by name, each made here so that a page loads only those it uses: `zoom`,
 * a `build` played on the board's scene, and the page's `cards` over the parts.
 */
import * as Motion from "@effect-diagram/motion/Motion"
import * as Svg from "@effect-diagram/render/Svg"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { boxesOf } from "../drawing/parts.ts"
import { memo } from "../memo.ts"
import { type BoardFeature, featureOf } from "./definition.ts"
import { TrackZoomGestures } from "./gestures.ts"
import { zoomed } from "./zoom.ts"

/**
 * Zoom and pan for `BoardView`'s `zoom`: the view's own placement (`Camera.Placement`). Ctrl or Cmd with the wheel zooms
 * about the pointer, a pinch zooms, `+`/`=`, `-`/`_` and `0` zoom and reset, and dragging the ground pans, bounded to
 * a quarter of the room. A board without it leaves those keys, the wheel and the ground to the page and the session.
 * @stability experimental
 */
export const zoom: BoardFeature<"Zoom"> = /*#__PURE__*/ featureOf("Zoom", { zoomed, gestures: TrackZoomGestures })

/** The build's timeline on a scene, keyed by scene and build options (#19). */
// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache.
const walks = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, Motion.Timeline>>()

/**
 * A build for `BoardView`'s `build`: plays `Motion.build` on the board's scene, each part `step` ms (default 400) in
 * `order`, held `hold` ms (default none) between parts; a reader's press or key ends it.
 * @stability experimental
 */
export const build = (options?: {
  readonly order?: ReadonlyArray<string> | undefined
  readonly step?: number | undefined
  readonly hold?: number | undefined
}): BoardFeature<"Build"> => {
  const order = options?.order === undefined ? "" : Array.join(options.order, "\u0000")
  const optKey = `${options?.step ?? ""}\n${options?.hold ?? ""}\n${order}`
  return featureOf("Build", {
    walk: (scene) =>
      memo(memo(walks, scene, () => new Map()), optKey, () => {
        const hold = options?.hold ?? 0
        const held = (s: Motion.Step, i: number): ReadonlyArray<Motion.Step> =>
          i < 2 || hold <= 0 ? [s] : [{ _tag: "Hold", duration: hold }, s]
        return Motion.timeline(Array.flatMap(Motion.build(scene, options).steps, held))
      })
  })
}

/**
 * The page's cards for `BoardView`'s `cards`: `card` for a part, drawn over its mark, the overlay letting every
 * pointer event through to the board; each is measured out of sight at its mark's width into `Board.resize`'s sizes.
 * @stability experimental
 */
export const cards = (card: <A>(part: string, h: Html.H<A>) => View.Content<A> | undefined): BoardFeature<"Cards"> =>
  featureOf("Cards", {
    cards: (h, scene, z) => {
      const W = (n: number) => `${scene.width > 0 ? Svg.num((n / scene.width) * 100) : 0}%`
      const H = (n: number) => `${scene.height > 0 ? Svg.num((n / scene.height) * 100) : 0}%`
      const parts = Array.flatMap([...boxesOf(scene)], ([part, { box: b }]) => {
        const shown = card(part, h)
        return shown === undefined ? [] : [{ part, b, shown }]
      })
      if (parts.length === 0) return []
      const overlay = h.div.attrs({
        class: "ed-cards",
        style: `position:absolute;inset:0;pointer-events:none;transform-origin:0 0;transform:translate(${W(z.x)},${
          H(z.y)
        }) scale(${Svg.num(z.scale)})`
      }).children(Array.map(parts, ({ part, b, shown }) =>
        h.div.key(part).attrs({
          class: "ed-card",
          "data-card": part,
          style: `position:absolute;left:${W(b.x)};top:${H(b.y)};width:${W(b.width)};height:${H(b.height)}`
        }).children(shown)))
      const copies = h.div.attrs({
        class: "ed-measure",
        "aria-hidden": "true",
        inert: "",
        style:
          "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict"
      }).children(
        Array.map(parts, ({ part, b, shown }) =>
          h.div.key(part).attrs({
            "data-measure": part,
            style: `display:grid;width:${Svg.num(b.width * scene.fit.scale)}px`
          }).children(shown))
      )
      return [overlay, copies]
    }
  })
