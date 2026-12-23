/**
 * Colours and definitions as one drawing writes them: each colour a class that reads the palette's custom properties
 * (or, with literal colours, its value), each gradient, pattern, filter, clip and noise tile written once in the
 * drawing's `<defs>` under the hash of what it draws. Ids carry a placeholder for the drawing's prefix (`PREFIX`),
 * which the writer fills in once the drawing's hash is known.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { fillNode, fillOf, TILE, writeNode } from "./defs.ts"
import type { DefColour, DefNode, Noise } from "./defs.ts"
import { loadAsIs } from "./describe.ts"
import { cssVariable, ident, matrix, safeCssValue, xmlAttr } from "./escape.ts"
import { tiled } from "./tiled.ts"

export type Palette = Scene.Scene["palette"]
/**
 * A drawing's palette and rules, and each colour's class by property (`fill`, `stroke`), each found once; a fill
 * that names a gradient or a pattern finds its definition's class there. With literal colours, the maps hold each
 * colour's value instead (a fill naming a gradient or a pattern, its `url()`), and there are no rules.
 */
export interface Writer extends Readonly<Record<"fill" | "stroke", Map<string, string>>> {
  readonly palette: Palette
  readonly rules: Map<string, string>
  /** An image's address as written, none for a placeholder. */
  readonly load: (href: string) => string | undefined
  /** The scene's gradients, patterns and effects. */
  readonly defs: Scene.Defs | undefined
  /** Colours as their values (`colorMode: "literal"`), in the dark scheme's when `dark`. */
  readonly literal: boolean
  readonly dark: boolean
  /** The tile grain repeats, when the writer was given tiles. */
  readonly noise: Noise | undefined
  /** What the drawing defines, made when it first defines something. */
  fx: Fx | undefined
}

/** What a drawing defines, each written once in its `<defs>`: by what it is, the hash its id takes. */
export interface Fx {
  readonly ids: Map<string, string>
  readonly taken: Set<string>
  readonly out: Array<string>
  /** Each stop's and flood's colour class, by property and colour. */
  readonly colours: Map<string, string>
}

/** Stands for the id prefix until the drawing's hash is known; control characters never reach the output. */
export const PREFIX = "\u0001"
/** Stands for the id prefix as a class name takes it, with no `.`, in the class a gradient's or pattern's fill takes. */
export const CLASS = "\u0002"

/** A colour's class, made: a token's names its variable; a literal's is named by a hash of its rule. */
const classFor = (w: Writer, property: string, short: string, value: string): string => {
  const token = Record.has(w.palette, value)
  const rule = `{${property}:${token ? `var(${cssVariable(value)})` : value}}`
  const name = token || safeCssValue(value) ? `ed-${short}${token ? `-${ident(value)}` : Digest.of(rule)}` : ""
  if (name !== "") w.rules.set(name, rule)
  return name
}

/** A colour as a class, each found once. */
export const paintClass = (w: Writer, property: "fill" | "stroke", value: string | undefined): string => {
  if (value === undefined || value === "none") return ""
  const known = w[property].get(value)
  if (known !== undefined) return known
  const name = classFor(w, property, property === "fill" ? "f" : "s", value)
  w[property].set(value, name)
  return name
}

/** A colour's value: a token's in the drawing's scheme, a CSS colour as it is; `""` when it is not a safe value. */
const literalOf = (w: Writer, value: string): string => {
  const token = Record.has(w.palette, value) ? w.palette[value] : undefined
  const c = token === undefined ? value : w.dark && token.dark !== undefined ? token.dark : token.light
  return safeCssValue(c) ? c : ""
}

/** A colour as its value, each found once (a fill naming a gradient or a pattern, its `url()`); `""` for none. */
export const paintValue = (w: Writer, property: "fill" | "stroke", value: string | undefined): string => {
  if (value === undefined || value === "none") return ""
  const known = w[property].get(value)
  if (known !== undefined) return known
  const v = literalOf(w, value)
  w[property].set(value, v)
  return v
}

/** A definition's colour as an attribute: a tile's fill or line as a mark's, a stop's or a flood's its own class. */
const colourAttr = (w: Writer, fx: Fx, c: DefColour): string => {
  if (c.value === "none") return ` ${c.property}="none"`
  if (w.literal) {
    const fills = c.property === "fill" || c.property === "stroke"
    // A tile painted with a gradient or a pattern could name its own: it takes no paint.
    const v = !fills
      ? literalOf(w, c.value)
      : fillOf(w.defs, c.value) === undefined
      ? paintValue(w, c.property, c.value)
      : ""
    return v === "" ? "" : ` ${c.property}="${v}"`
  }
  let name = ""
  if (c.property === "fill" || c.property === "stroke") {
    // A tile painted with a gradient or a pattern could name its own: it takes no paint.
    if (fillOf(w.defs, c.value) === undefined) name = paintClass(w, c.property, c.value)
  } else {
    const key = `${c.property}\n${c.value}`
    name = fx.colours.get(key) ?? classFor(w, c.property, c.property === "stop-color" ? "sc" : "fc", c.value)
    fx.colours.set(key, name)
  }
  return name === "" ? "" : ` class="${name}"`
}

export const newFx = (): Fx => ({ ids: new Map(), taken: new Set(), out: [], colours: new Map() })

/** A definition written once in the drawing's `<defs>`: the hash its id takes, of what it is. */
export const define = (w: Writer, n: DefNode): string => {
  const fx = (w.fx ??= newFx())
  const body = writeNode(n, (c) => colourAttr(w, fx, c))
  const known = fx.ids.get(body)
  if (known !== undefined) return known
  let h = Digest.of(body)
  let seed = 0
  while (fx.taken.has(h)) h = Digest.of(body, ++seed)
  fx.taken.add(h)
  fx.ids.set(body, h)
  fx.out.push(`<${n.tag} id="${PREFIX}:fx-${h}"${String.slice(body, n.tag.length + 1)}`)
  return h
}

/** What `define` wrote, as `filter`, `clip-path` or `fill` names it: written as it is, as `attr` would drop the prefix. */
export const url = (h: string): string => `url(#${PREFIX}:fx-${h})`

/**
 * Each gradient and pattern as the class a fill naming it takes (with literal colours, the `url()` itself), so a
 * mark's paint finds it as it finds a colour.
 */
export const defineFills = (w: Writer): void => {
  const fills = w.defs?.fills
  if (fills === undefined) return
  for (const [name, def] of Record.toEntries(fills)) {
    const h = define(w, fillNode(def))
    if (w.literal) {
      w.fill.set(name, url(h))
      continue
    }
    const cls = `ed-fx-${CLASS}${h}`
    w.rules.set(cls, `{fill:${url(h)}}`)
    w.fill.set(name, cls)
  }
}

/** Where the tile of the `TILE` grid that holds a place starts. */
const onGrid = (at: number): number => Math.floor(at / TILE) * TILE

/**
 * Grain's tiles, each defined once in the drawing's `<defs>` as the image a filter repeats (`#id`), from the
 * addresses `tile` gives; none, and the noise computed, where it gives none or a refused one. A tile is laid on the
 * `TILE` grid at or before the region's corner, so the noise stays where it is as the region moves. For a renderer that
 * draws in layers it is laid as resvg repeats one (`tiled`), and what is drawn there defined too when that is not the
 * tile as it is.
 */
export const tilesOf = (
  tile: (size: number, seed: number) => string | undefined,
  add: (def: string) => void
): Noise => {
  const made = new Map<string, string | undefined>()
  const once = (key: string, write: (id: string) => string | undefined): string | undefined => {
    if (made.has(key)) return made.get(key)
    const id = `${PREFIX}:noise-${made.size}`
    const def = write(id)
    if (def !== undefined) add(def)
    const ref = def === undefined ? undefined : `#${id}`
    made.set(key, ref)
    return ref
  }
  return (size, seed, { inside, region, whole }) => {
    const image = once(`${size} ${seed}`, (id) => {
      const given = tile(size, seed)
      const href = given === undefined ? undefined : loadAsIs(given)
      return href && `<image id="${id}" href="${xmlAttr(href)}" width="${TILE}" height="${TILE}"/>`
    })
    if (image === undefined) return undefined
    if (inside === undefined) {
      return { href: image, x: onGrid(region.x), y: onGrid(region.y), width: TILE, height: TILE }
    }
    const { laid, maps } = tiled(inside, whole, region, TILE)
    const drawn = Array.map(maps, matrix)
    if (drawn.length === 1 && drawn[0] === matrix(Geometry.ID)) return { href: image, ...laid }
    const parts = Array.join(Array.map(drawn, (map) => `<use href="${image}" transform="${map}"/>`), "")
    const href = once(parts, (id) => `<g id="${id}">${parts}</g>`)
    return href === undefined ? undefined : { href, ...laid }
  }
}
