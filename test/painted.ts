/**
 * What a board paints of the style, the link and the picture a diagram's source gives a part, read off `Paint.mark`:
 * what the tests that hold a type's reader to Pele's parser put Pele's styles, links and images in the model's terms
 * by, so a model keeps of each just what a board draws of it.
 */
import { Paint } from "effect-diagram"
import type { Mark } from "effect-diagram"

/** A mark with the least a mark has, painted to see what a board paints of a style, a link or a picture. */
const MARK: Mark.Mark = { id: "a", role: "node", of: ["nodes", 0], shape: { type: "box", x: 0, y: 0, width: 1, height: 1 } }

/** Whether a board paints a mark's style with the property at the value: in its style, or as its opacity apart. */
const paints = (property: string, value: string): boolean => {
  const drawn = Paint.mark({ ...MARK, style: { [property]: value } })
  return property === "opacity" ? drawn.attrs["opacity"] !== undefined : Paint.styles(drawn.attrs["style"])[property] === value
}

/**
 * A style as a model keeps Pele's parts of it: each part's property in lower case and its value with no
 * `!important`, where a board paints the two. A part with no property before a colon sets nothing.
 */
export const styleOf = (styles: ReadonlyArray<string>): Readonly<Record<string, string>> =>
  Object.fromEntries(styles.flatMap((style) => {
    const part = style.trim()
    const colon = part.indexOf(":")
    const property = part.slice(0, colon).trim().toLowerCase()
    const value = part.slice(colon + 1).trim().replace(/\s*!important$/i, "")
    return colon > 0 && paints(property, value) ? [[property, value]] : []
  }))

/** The address a board links a mark to for one given, or undefined where it draws no link. */
export const linkOf = (href: string): string | undefined => {
  const drawn = Paint.mark({ ...MARK, link: { href } })
  return drawn.tag === "a" ? drawn.attrs["href"] : undefined
}

/** The address a board draws a mark's picture from for one given, or undefined where it draws none. */
export const imageOf = (href: string): string | undefined =>
  Paint.mark({ ...MARK, image: { href } }).children.flatMap((child) => (typeof child === "object" && "tag" in child && child.tag === "image" ? [child.attrs["href"]] : []))[0]
