/**
 * A scene as the elements it is drawn with: one walk, whatever writes them. `writer.ts` writes them as text and the
 * board's views as Effect UI, each writing colours and definitions its own way.
 *
 * A mark cut to its clip is drawn inside a `<g>` that holds its map and the clip; one with effects or a blend inside a
 * `<g>` outside that, so a shadow falls the same way however the mark turns.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { clipNode, fillNode, groupFilter, markFilter, type Noise, TILE } from "./defs.ts"
import { type Drawing, type Element, loadAsIs, markOf, matrix, painted } from "./describe.ts"
import { safeCssValue, safeHref } from "./escape.ts"
import { isText, matchNode } from "./tags.ts"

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

/** A mark with all it is drawn through: its clip, its effects and blend, its link. */
const drawn = (w: Walk, m: Scene.Mark): Element => {
  const { clip, link, paint, transform } = m
  const own = markOf(w, clip === undefined ? m : { ...m, transform: undefined })
  const cut: Element = clip === undefined ? own : {
    tag: "g",
    attrs: { transform: transform && matrix(transform) },
    refs: { "clip-path": clipNode(clip) },
    children: [own],
    key: m.id
  }
  const all = wrapped(cut, markFilter(m, w.defs, w.noise), paint?.blend)
  const href = link === undefined ? undefined : safeHref(link)
  return href === undefined ? all : { tag: "a", attrs: { href, rel: "noopener" }, children: [all], key: m.id }
}

/** One matcher a run, its cases holding the walk, so a node is one call and a mark takes no guard. */
const nodes = (w: Walk, all: ReadonlyArray<Scene.Nested>): Array<Element> => {
  const mark = (m: Scene.Mark) => drawn(w, m)
  return Array.map(
    all,
    matchNode({
      Camera: (n): Element => ({
        tag: "g",
        attrs: { "data-camera": "", transform: matrix(n.transform) },
        children: nodes(w, n.children),
        key: "ed-camera"
      }),
      Group: (n): Element =>
        wrapped(
          {
            tag: "g",
            attrs: { "data-group": n.id, transform: n.transform && matrix(n.transform), opacity: n.opacity },
            refs: { "clip-path": n.clip && clipNode(n.clip) },
            children: nodes(w, n.children),
            key: `ed-group:${n.id}`
          },
          groupFilter(n, w.defs, w.noise),
          n.blend
        ),
      Layer: (n): Element => ({
        tag: "g",
        attrs: { "data-layer": n.id },
        children: nodes(w, n.children),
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
  )
}

/**
 * The face a drawing's own rule names, its first text's; an element names any other itself. Plain.
 * @stability unstable
 */
export const faceOf = (scene: Scene.Scene): string =>
  Option.match(Array.findFirst(scene.marks, isText), { onNone: () => "", onSome: (t) => t.font.family })

/** What shows behind the marks: a rect in its colour; none when transparent, unsafe or not in the palette. */
const backingOf = (w: Walk, value: string): Element | undefined =>
  value !== "transparent" && (Record.has(w.palette, value) || (value !== "canvas" && safeCssValue(value)))
    ? { ...painted(w, value), tag: "rect", attrs: { width: "100%", height: "100%" }, key: "ed-canvas" }
    : undefined

/** Grain's tiles as the images a filter repeats, each made once; none, and the noise computed, for a refused address. */
const tilesOf = (tile: NonNullable<ElementOptions["noise"]>): Noise => {
  const made = new Map<string, Element | undefined>()
  return (size, seed) => {
    const key = `${size} ${seed}`
    if (!made.has(key)) {
      const given = tile(size, seed)
      const href = given === undefined ? undefined : loadAsIs(given)
      made.set(key, href === undefined ? undefined : { tag: "image", attrs: { href, width: TILE, height: TILE } })
    }
    return made.get(key)
  }
}

/** A scene as elements: what shows behind it, if anything, and its nodes. */
interface Elements {
  readonly backing: Element | undefined
  readonly nodes: ReadonlyArray<Element>
}

/**
 * A scene as the elements `write` writes: what shows behind it, and its nodes, the camera and each group's run and layer
 * a `<g>`, and what each names (a gradient, a clip, a filter) held beside it in `refs`. Plain.
 * @stability unstable
 */
export const elements: {
  (options?: ElementOptions): (scene: Scene.Scene) => Elements
  (scene: Scene.Scene, options?: ElementOptions): Elements
} = /*#__PURE__*/ dual((args) => Scene.isScene(args[0]), (
  scene: Scene.Scene,
  { background = "canvas", images, noise }: ElementOptions = {}
): Elements => {
  const { defs, palette } = scene
  const fills = new Map(Array.map(Record.toEntries(defs?.fills ?? {}), ([name, def]) => [name, fillNode(def)]))
  const load = (href: string) => {
    const to = images === undefined ? href : images(href)
    return to === undefined ? undefined : loadAsIs(to)
  }
  const w: Walk = { palette, fills, defs, load, face: faceOf(scene), noise: noise && tilesOf(noise) }
  return { backing: backingOf(w, background), nodes: nodes(w, Scene.nested(scene)) }
})
