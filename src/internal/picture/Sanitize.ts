/**
 * What a diagram's source may put in a drawing as it is: the inline styles Mermaid's `style`, `classDef` and
 * `linkStyle` give, kept to properties and values that paint and nothing else, and the addresses a `click` or
 * an image may point to, kept to schemes a page allows. Anything else is left out, and the reader says so.
 */

const HEX = /#[0-9a-f]{3,8}/
const FUNCTION = /(rgb|rgba|hsl|hsla)\(\s*[\d.%\s,/+-]+\)/
/** A colour's name, transparent and currentcolor among them. */
const NAMED = /[a-z]{3,20}/
/** A tone as `Paint.tone` writes it: the page's variable for it, with the drawing's own default behind. */
const TONE = /var\(--ed-[a-z0-9-]+(,var\(--ed0-[a-z0-9-]+,(#[0-9a-f]{3,8}|rgba?\([\d.\s,]+\))\))?\)/
const COLOR = new RegExp(`^(${[HEX, FUNCTION, NAMED, TONE].map((part) => part.source).join("|")})$`, "i")
const LENGTH = /^\d+(\.\d+)?(px|em|rem|%)?$/
const DASHES = /^(\d+(\.\d+)?(px)?[\s,]*){1,8}$/
const NUMBER = /^\d+(\.\d+)?$/
const WEIGHT = /^(normal|bold|bolder|lighter|[1-9]00)$/
const FONT_STYLE = /^(normal|italic|oblique)$/
const DECORATION = /^(none|underline|line-through|overline)$/
const JOIN = /^(round|miter|bevel)$/
const ORDER = /^(normal|stroke|fill|markers)( (stroke|fill|markers)){0,2}$/

/** The CSS properties a style may set, each with a test of its value. */
export const STYLES: Readonly<Record<string, RegExp>> = {
  fill: COLOR,
  stroke: COLOR,
  color: COLOR,
  background: COLOR,
  "background-color": COLOR,
  "stroke-width": LENGTH,
  "stroke-dasharray": DASHES,
  "stroke-linejoin": JOIN,
  "stroke-opacity": NUMBER,
  "fill-opacity": NUMBER,
  "fill-rule": /^(nonzero|evenodd)$/,
  opacity: NUMBER,
  "paint-order": ORDER,
  "font-weight": WEIGHT,
  "font-style": FONT_STYLE,
  "font-size": LENGTH,
  "text-decoration": DECORATION,
  rx: LENGTH,
  ry: LENGTH
}

export type Styled = Readonly<{ style: Readonly<Record<string, string>>; dropped: ReadonlyArray<string> }>

/**
 * Whether the list passes a property with a value: a property the list itself names, so not `constructor`, which
 * every object has, and a value that names nothing to load or run.
 */
const passes = (property: string, value: string): boolean =>
  Object.hasOwn(STYLES, property) && STYLES[property]?.test(value) === true && !/url\(|expression|javascript:/i.test(value)

/** Reads `fill:#f9f,stroke:#333,stroke-width:4px` into the properties the allow-list passes, and those it leaves out. */
export const style = (text: string | ReadonlyArray<string>): Styled => {
  const parts = (typeof text === "string" ? text.split(/[;,](?![^(]*\))/) : text).map((part) => part.trim()).filter((part) => part !== "")
  const kept: Record<string, string> = {}
  const dropped: Array<string> = []
  for (const part of parts) {
    const colon = part.indexOf(":")
    if (colon <= 0) {
      dropped.push(part)
      continue
    }
    const key = part.slice(0, colon).trim().toLowerCase()
    const value = part.slice(colon + 1).trim().replace(/\s*!important$/i, "")
    if (passes(key, value)) kept[key] = value
    else dropped.push(part)
  }
  return { style: kept, dropped }
}

/** A style given by property, kept to the properties and values the list passes. */
export const styles = (given: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Object.fromEntries(
    Object.entries(given).flatMap(([property, value]) => {
      const name = property.trim().toLowerCase()
      return passes(name, value.trim()) ? [[name, value.trim()]] : []
    })
  )

/** The schemes a link may use besides a relative address, unless a page allows others. */
export const LINK_SCHEMES: ReadonlyArray<string> = ["http", "https", "mailto"]

/** The schemes an image may use besides a relative address, unless a page allows others. */
export const IMAGE_SCHEMES: ReadonlyArray<string> = ["https", "data"]

/**
 * The address, if its scheme is one allowed or it has none; undefined otherwise. The quotes and spaces at its ends
 * come off, every one, so an address it gives is one it gives as it is.
 */
export const href = (address: string, schemes: ReadonlyArray<string> = LINK_SCHEMES): string | undefined => {
  const trimmed = address.replace(/^[\s"']+|[\s"']+$/g, "")
  const cleaned = trimmed.replace(/[\u0000-\u001f\u007f\s]/g, "")
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(cleaned)
  // Two slashes of either kind name another host: a browser reads a backslash as a slash, past any tab or line break.
  if (scheme === null) return /^[\\/]{2}/.test(cleaned) ? undefined : trimmed
  const name = (scheme[1] ?? "").toLowerCase()
  if (!schemes.includes(name)) return undefined
  if (name === "data" && !/^data:image\/(png|gif|jpeg|webp|svg\+xml)[;,]/i.test(cleaned)) return undefined
  return trimmed
}
