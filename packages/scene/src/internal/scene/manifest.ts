/**
 * What every frame of some scenes needs before the first is drawn: the faces their text names, each picture's address
 * with the most CSS px any of them draws its box at (through every map, the camera's zoom included, and by the larger
 * scale where one way is stretched more), and each grain's size and seed. A timeline gives one so a film reads no frame
 * twice; a film reads its frames for one when it is not given.
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import { finished } from "./finish.ts"
import { isGrain, isImage, isText } from "./guards.ts"
import type { Defs, EffectDef, Matrix, Scene, Text as Words } from "./sceneTypes.ts"
import { worldMatrix } from "./space.ts"

/**
 * What every frame needs, known before the first is drawn. `dynamic` says frames may name what it does not (an
 * overlay drawn at a time), so a film reads the frames through first.
 */
export interface Manifest {
  readonly fonts: ReadonlyArray<Text.Font>
  readonly images: ReadonlyMap<string, Size>
  readonly grains: ReadonlyArray<readonly [size: number, seed: number]>
  readonly dynamic: boolean
}

/** What a manifest is built from, as each scene is read. */
interface Needs {
  readonly images: Map<string, Size>
  readonly fonts: Map<string, Text.Font>
  readonly grains: Map<string, readonly [number, number]>
}

const NONE: ReadonlyArray<EffectDef> = []

/** A width and a height (`Scene.Size`). */
interface Size {
  readonly width: number
  readonly height: number
}

/** A face's key: its family, weight and style. */
export const fontKey = (font: Text.Font): string => `${font.family}\n${font.weight ?? 400}\n${font.style ?? "normal"}`

/** A grain tile's key: its size and seed. */
export const grainKey = (size: number, seed: number): string => `${size} ${seed}`

/** How much a matrix scales at most: its longer column. */
const stretch = (m: Matrix): number => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))

/** The effects `names` names that `defs` defines, in order; lint reports the rest (`unknown-effect`). */
export const effectsOf = (
  defs: Defs | undefined,
  names: string | ReadonlyArray<string> | undefined
): ReadonlyArray<EffectDef> => {
  const own = defs?.effects
  if (names === undefined || own === undefined) return NONE
  return Array.flatMap(Array.ensure(names), (n) => {
    const d = Record.has(own, n) ? own[n] : undefined
    return d === undefined ? NONE : [d]
  })
}

/** The grain an effect list names, by size and seed. */
const grainsOf = (needs: Needs, scene: Scene, names: string | ReadonlyArray<string> | undefined): void => {
  for (const e of effectsOf(scene.defs, names)) {
    if (!isGrain(e) || e.amount <= 0) continue
    const size = e.size ?? 1
    const seed = e.seed ?? 0
    needs.grains.set(grainKey(size, seed), [size, seed])
  }
}

/** Each font a text is set in, by face and file: its own, and what its pieces change of it, whose family has its own file. */
const readFonts = (fonts: Map<string, Text.Font>, m: Words): void => {
  const read = (font: Text.Font) => fonts.set(`${fontKey(font)}\n${font.src ?? ""}`, font)
  read(m.font)
  for (const line of m.pieces ?? []) {
    for (const { font } of line) {
      if (font === undefined) continue
      const { family = m.font.family, src = family === m.font.family ? m.font.src : undefined } = font
      read({ ...m.font, ...font, src })
    }
  }
}

/** The fonts read, but one that names no file where another of its family, weight and style does. */
const facesIn = (fonts: ReadonlyMap<string, Text.Font>): ReadonlyArray<Text.Font> => {
  const all = [...fonts.values()]
  const filed = new Set(Array.map(Array.filter(all, (f) => f.src !== undefined), fontKey))
  return Array.filter(all, (f) => f.src !== undefined || !filed.has(fontKey(f)))
}

/** The fonts a scene's words are set in, each family, weight, style and file once. */
export const fontsOf = (scene: Scene): ReadonlyArray<Text.Font> => {
  const fonts = new Map<string, Text.Font>()
  for (const m of scene.marks) if (isText(m)) readFonts(fonts, m)
  return facesIn(fonts)
}

/** What a scene needs: its faces, its pictures at the CSS px they are drawn at, and its grain. */
const read = (needs: Needs, scene: Scene): void => {
  for (const m of scene.marks) {
    if (isText(m)) readFonts(needs.fonts, m)
    if (m.paint?.effect !== undefined) grainsOf(needs, scene, m.paint.effect)
    if (!isImage(m)) continue
    const s = stretch(worldMatrix(scene, m) ?? [1, 0, 0, 1, 0, 0]) * scene.fit.scale
    const seen = needs.images.get(m.href)
    needs.images.set(m.href, {
      width: Math.max(Math.abs(m.width) * s, seen?.width ?? 0),
      height: Math.max(Math.abs(m.height) * s, seen?.height ?? 0)
    })
  }
  for (const g of scene.groups ?? []) grainsOf(needs, scene, g.effect)
}

/** What every frame of these scenes needs, as written (`finished`), each read once: a scene given again in a row too. */
export const manifestOf = (scenes: Iterable<Scene>, dynamic = false): Manifest => {
  const needs: Needs = { images: new Map(), fonts: new Map(), grains: new Map() }
  let last: Scene | undefined
  for (const scene of scenes) {
    if (scene !== last) read(needs, finished(scene))
    last = scene
  }
  return { fonts: facesIn(needs.fonts), images: needs.images, grains: [...needs.grains.values()], dynamic }
}
