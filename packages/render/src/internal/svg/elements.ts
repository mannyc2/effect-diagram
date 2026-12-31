/**
 * A scene as the elements it is drawn with: one walk, whatever writes them. `writer.ts` writes them as text and the
 * board's views as Effect UI, each writing colours and definitions its own way.
 *
 * A mark cut to its clip is drawn inside a `<g>` that holds its map and the clip; one with effects or a blend inside a
 * `<g>` outside that, so a shadow falls the same way however the mark turns.
 *
 * For a renderer that draws in layers and keeps of each what lies near its canvas, the walk knows where it is on the
 * canvas (`Place`): what of a layer may not show is left out, and what of it could not be kept is cut (`near.ts`).
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import {
  clipNode,
  cutNode,
  effectsOf,
  fillNode,
  groupFilter,
  markFilter,
  type Noise,
  reach,
  strokeOf,
  TILE
} from "./defs.ts"
import { type Drawing, type Element, loadAsIs, markOf, matrix, painted } from "./describe.ts"
import { safeCssValue, safeHref } from "./escape.ts"
import { cutOf, drawnAt, isGiant, layerIn, mapped, type Place } from "./near.ts"
import { isGroup, isPosed, matchNode } from "./tags.ts"
import { tiled } from "./tiled.ts"

/** How a scene's elements are made. */
export interface ElementOptions {
  /** Each image's address as written, none for a dashed placeholder; what it gives must still be safe. */
  readonly images?: ((href: string) => string | undefined) | undefined
  /** The image a grain repeats, as an address; none to compute its noise in the filter. */
  readonly noise?: ((size: number, seed: number) => string | undefined) | undefined
  /**
   * What shows behind the marks: the palette's `"canvas"` (the default; none when the palette has no canvas),
   * nothing (`"transparent"`, for a picture with an alpha channel), or a token or a CSS colour.
   */
  readonly background?: "canvas" | "transparent" | (string & {}) | undefined
}

interface Walk extends Drawing {
  readonly defs: Scene.Defs | undefined
  readonly noise: Noise | undefined
}

/** What is drawn, inside its filter and its blend when it takes either. */
const wrapped = (inner: Element, filter: Element | undefined, blend: Scene.BlendMode | undefined): Element => {
  const mixed = blend === undefined || blend === "normal" ? undefined : `mix-blend-mode:${blend}`
  if (filter === undefined && mixed === undefined) return inner
  return { tag: "g", attrs: { style: mixed }, refs: { filter }, children: [inner], key: inner.key }
}

/** What may have an element drawn in a layer: its fade or its clip, and its effects or its blend around that. */
type Layered = Pick<Scene.Group, "opacity" | "clip" | "effect" | "blend">

const isLayered = ({ blend, clip, effect, opacity }: Layered): boolean =>
  opacity !== undefined || clip !== undefined || effect !== undefined || blend !== undefined

/** Whether nodes written at `at` hold a layer, or words that only a layer of their own keeps (`isGiant`). */
const holdLayer = (all: ReadonlyArray<Scene.Nested>, at: Place): boolean =>
  Array.some(all, (n) => {
    if ("children" in n) return (isGroup(n) && isLayered(n)) || holdLayer(n.children, at)
    const m = isPosed(n) ? n.mark : n
    return Scene.isImage(m) || isLayered({ ...m.paint, clip: m.clip }) || isGiant(at, m)
  })

/** The place of what an element's effects read: a layer's, when it is one, that may hold another (`holds`). */
const placeIn = (w: Walk, at: Place, l: Layered, holds: () => boolean): Place => {
  if (!isLayered(l)) return at
  const two = (l.effect !== undefined || l.blend !== undefined) && (l.opacity !== undefined || l.clip !== undefined)
  // What a layer holds is asked once, of the outermost.
  return layerIn(at, reach(effectsOf(w.defs, l.effect)), at.layers !== "none" || two || holds())
}

/** Whether a mark's own element is a layer: faded, or a picture cut to its box or its round corners. */
const isLayer = ({ attrs, refs }: Element): boolean =>
  (attrs["opacity"] ?? 1) !== 1 || refs?.["clip-path"] !== undefined

/**
 * A mark's own element where it is written: in a layer, or when it is one, none if none of it may show, and cut to what
 * may if it could not be kept (`cutOf`), the cut taking its fade so that both are one layer.
 */
const kept = (at: Place, m: Scene.Mark, own: Element): Element | undefined => {
  if (at.layers === "none" && !isLayer(own)) return own
  const seen = drawnAt(at, m, strokeOf(m))
  if (seen === undefined) return undefined
  const cut = at.layers === "one" ? undefined : cutOf(at, seen)
  if (cut === undefined) return own
  const { opacity, ...attrs } = own.attrs
  return { tag: "g", attrs: { opacity }, refs: { filter: cutNode(cut) }, children: [{ ...own, attrs }], key: m.id }
}

/** A mark with all it is drawn through: its clip, its effects and blend, its link; none when none of it may show. */
const drawn = (w: Walk, m: Scene.Mark, at: Place | undefined): Element | undefined => {
  const { clip, link, paint, transform } = m
  const bare = clip === undefined ? m : { ...m, transform: undefined }
  const made = markOf(w, bare)
  const inside = at && placeIn(w, at, { effect: paint?.effect, blend: paint?.blend, clip }, () => isLayer(made))
  const own = inside === undefined ? made : kept(mapped(inside, clip && transform), bare, made)
  if (own === undefined) return undefined
  const cut: Element = clip === undefined ? own : {
    tag: "g",
    attrs: { transform: transform && matrix(transform) },
    refs: { "clip-path": clipNode(clip) },
    children: [own],
    key: m.id
  }
  const all = wrapped(cut, markFilter(m, w.defs, w.noise, inside), paint?.blend)
  const href = link === undefined ? undefined : safeHref(link)
  return href === undefined ? all : { tag: "a", attrs: { href, rel: "noopener" }, children: [all], key: m.id }
}

/** One matcher a run, its cases holding the walk, so a node is one call and a mark takes no guard. */
const nodes = (w: Walk, all: ReadonlyArray<Scene.Nested>, at: Place | undefined): Array<Element> => {
  const mark = (m: Scene.Mark) => drawn(w, m, at)
  return Array.filter(
    Array.map(
      all,
      matchNode({
        Camera: (n): Element | undefined => ({
          tag: "g",
          attrs: { "data-camera": "", transform: matrix(n.transform) },
          children: nodes(w, n.children, at && mapped(at, n.transform)),
          key: "ed-camera"
        }),
        Group: (n) => {
          const inside = at && placeIn(w, at, n, () => holdLayer(n.children, at))
          const children = nodes(w, n.children, inside && mapped(inside, n.transform))
          if (children.length === 0) return undefined
          return wrapped(
            {
              tag: "g",
              attrs: { "data-group": n.id, transform: n.transform && matrix(n.transform), opacity: n.opacity },
              refs: { "clip-path": n.clip && clipNode(n.clip) },
              children,
              key: `ed-group:${n.id}`
            },
            groupFilter(n, w.defs, w.noise, inside),
            n.blend
          )
        },
        Layer: (n) => ({
          tag: "g",
          attrs: { "data-layer": n.id },
          children: nodes(w, n.children, at),
          key: `ed-layer:${n.id}`
        }),
        Posed: (n) => mark({ ...n.mark, transform: n.transform }),
        Rect: mark,
        Ellipse: mark,
        Path: mark,
        Text: mark,
        Icon: mark,
        Image: mark
      })
    ),
    (n) => n !== undefined
  )
}

/**
 * The face a drawing's own rule names, its first text's; an element names any other itself. Plain.
 * @stability unstable
 */
export const faceOf = (scene: Scene.Scene): string =>
  Option.match(Array.findFirst(scene.marks, Scene.isText), { onNone: () => "", onSome: (t) => t.font.family })

/** What shows behind the marks: a rect in its colour; none when transparent, unsafe or not in the palette. */
const backingOf = (w: Walk, value: string): Element | undefined =>
  value !== "transparent" && (Record.has(w.palette, value) || (value !== "canvas" && safeCssValue(value)))
    ? { ...painted(w, value), tag: "rect", attrs: { width: "100%", height: "100%" }, key: "ed-canvas" }
    : undefined

/** Where the tile of the `TILE` grid that holds a place starts. */
const onGrid = (at: number): number => Math.floor(at / TILE) * TILE

/**
 * Grain's tiles as the images a filter repeats, each made once; none, and the noise computed, for a refused address. A
 * tile is laid on the `TILE` grid at or before the region's corner, so the noise stays where it is as the region moves.
 * For a renderer that draws in layers it is laid as resvg repeats one (`tiled`), in parts where it starts inside itself.
 */
const tilesOf = (tile: NonNullable<ElementOptions["noise"]>): Noise => {
  const made = new Map<string, Element | undefined>()
  return (size, seed, { inside, region, whole }) => {
    const key = `${size} ${seed}`
    if (!made.has(key)) {
      const given = tile(size, seed)
      const href = given === undefined ? undefined : loadAsIs(given)
      made.set(key, href === undefined ? undefined : { tag: "image", attrs: { href, width: TILE, height: TILE } })
    }
    const image = made.get(key)
    if (image === undefined) return undefined
    if (inside === undefined) return { image, x: onGrid(region.x), y: onGrid(region.y), width: TILE, height: TILE }
    const { laid, maps } = tiled(inside, whole, region, TILE)
    const parts = Array.map(maps, (map): Element => ({
      tag: "use",
      attrs: { transform: matrix(map) },
      refs: { href: image }
    }))
    const asIs = parts.length === 1 && parts[0]?.attrs["transform"] === matrix(Geometry.ID)
    return { ...laid, image: asIs ? image : { tag: "g", attrs: {}, children: parts } }
  }
}

/**
 * A scene as elements: what shows behind it, if anything, and its nodes.
 * @stability unstable
 */
export interface Elements {
  readonly backing: Element | undefined
  readonly nodes: ReadonlyArray<Element>
}

/** What `elements` gives; from `at` in, for a renderer that draws in layers, each layer kept near the canvas. */
export const elementsAt = (
  scene: Scene.Scene,
  { background = "canvas", images, noise }: ElementOptions = {},
  at?: Place
): Elements => {
  const { defs, palette } = scene
  const fills = new Map(Array.map(Record.toEntries(defs?.fills ?? {}), ([name, def]) => [name, fillNode(def)]))
  const load = (href: string) => {
    const to = images === undefined ? href : images(href)
    return to === undefined ? undefined : loadAsIs(to)
  }
  const w: Walk = { palette, fills, defs, load, face: faceOf(scene), noise: noise && tilesOf(noise) }
  return { backing: backingOf(w, background), nodes: nodes(w, Scene.nested(scene), at) }
}

/**
 * A scene as the elements `write` writes: what shows behind it, and its nodes, the camera and each group's run and layer
 * a `<g>`, and what each names (a gradient, a clip, a filter) held beside it in `refs`. The scene's finish is laid on
 * it first (`Scene.finished`), whose colours its palette holds. Plain.
 * @stability unstable
 */
export const elements: {
  (options?: ElementOptions): (scene: Scene.Scene) => Elements
  (scene: Scene.Scene, options?: ElementOptions): Elements
} = /*#__PURE__*/ dual(
  (args) => Scene.isScene(args[0]),
  (scene: Scene.Scene, options?: ElementOptions): Elements =>
    elementsAt(Scene.finished(scene, { sheet: (options?.background ?? "canvas") === "canvas" }), options)
)
