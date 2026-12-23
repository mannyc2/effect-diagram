/**
 * A scene's elements as the views write them: each colour inline through its CSS variable (both schemes through
 * `light-dark()` for `auto` and `attribute`), and what they name defined once in the view's `<defs>`, each id a hash of
 * what it draws with its colours resolved, so two views on a page share one only where it draws the same.
 */
import * as Digest from "@effect-diagram/doc/Digest"
import * as Svg from "@effect-diagram/render/Svg"
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Record from "effect/Record"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"

const { $is: isMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()
const isImage = /*#__PURE__*/ isMark("Image")

/**
 * A view's paints: its palette in a scheme, and what it defines, by id, for its `<defs>`.
 * @stability experimental
 */
export interface Paints {
  readonly palette: Scene.Scene["palette"]
  readonly scheme: Look.Scheme
  readonly defined: Map<string, Attributes>
}

/** An element's attributes as a view takes them, and what it holds. */
interface Attributes {
  readonly attrs: Record<string, string | undefined>
  readonly element: Svg.Element
}

/**
 * A colour in the view's scheme: a token through its variable, its safe colour the fallback (`light-dark()` for `auto`
 * and `attribute`), a safe CSS colour as it is; none for any other.
 * @stability experimental
 */
export const colour = (p: Paints, value: string): string | undefined => {
  const s = Record.has(p.palette, value) ? p.palette[value] : undefined
  if (s === undefined) return Svg.safeCssValue(value) ? value : undefined
  const light = Svg.safeCssValue(s.light) ? s.light : undefined
  const dark = s.dark !== undefined && Svg.safeCssValue(s.dark) ? s.dark : light
  const both = light !== undefined && dark !== undefined && p.scheme !== "light" && p.scheme !== "dark"
  const fallback = both ? `light-dark(${light},${dark})` : p.scheme === "light" ? light : dark
  return `var(${Svg.cssVariable(value)}${fallback === undefined ? "" : `,${fallback}`})`
}

/**
 * The cut of a picture to its box, as CSS `inset()` from the picture's own edges: a browser finds a `<clipPath>` by its
 * id in the first view that holds it, and cuts nothing when that view is hidden (`Responsive`'s other forms).
 */
const insetOf = ({ clip, rect }: Scene.Placed): string | undefined => {
  if (clip === undefined) return undefined
  const b = clip.box
  const right = rect.x + rect.width - b.x - b.width
  const bottom = rect.y + rect.height - b.y - b.height
  const edges = Array.map([b.y - rect.y, right, bottom, b.x - rect.x], (v) => `${Svg.num(v)}px`)
  return `clip-path:inset(${Array.join(edges, " ")}${clip.radius > 0 ? ` round ${Svg.num(clip.radius)}px` : ""})`
}

/** An element's attributes: numbers in the writer's format, colours as style, and what it names by its id. */
const attributes = (p: Paints, n: Svg.Element): Record<string, string | undefined> => {
  const out: Record<string, string | undefined> = {}
  for (const [k, v] of Record.toEntries(n.attrs)) {
    out[k] = typeof v === "number" ? Svg.num(v) : v === undefined ? v : Svg.safeText(v)
  }
  if (n.tag === "image") {
    return { ...out, style: n.mark !== undefined && isImage(n.mark) ? insetOf(Scene.placeImage(n.mark)) : undefined }
  }
  for (const [k, def] of Record.toEntries(n.refs ?? {})) {
    if (def !== undefined) out[k] = k === "href" ? `#${define(p, def)}` : `url(#${define(p, def)})`
  }
  const colours = Array.flatMap(n.colours ?? [], ({ property, value }) => {
    const v = colour(p, value)
    return v === undefined ? [] : [`${property}:${v}`]
  })
  out["style"] = Array.join(out["style"] === undefined ? colours : [out["style"], ...colours], ";") || undefined
  return out
}

/** What an element draws, as text to hash. */
const said = (p: Paints, n: Svg.Element | string): string =>
  typeof n === "string" ?
    n :
    `<${n.tag}${
      Array.join(Array.map(Record.toEntries(attributes(p, n)), ([k, v]) => (v === undefined ? "" : ` ${k}="${v}"`)), "")
    }>${Array.join(Array.map(n.children ?? [], (c) => said(p, c)), "")}</>`

/** A definition the view writes once in its `<defs>`: its id. */
const define = (p: Paints, element: Svg.Element): string => {
  const id = `ed-fx-${Digest.ofLong(said(p, element))}`
  if (!p.defined.has(id)) p.defined.set(id, { element, attrs: { ...attributes(p, element), id } })
  return id
}

/** Each element under a key of its own among its siblings: a group's second run is `ed-group:a:1`. */
const keyed = <Msg>(
  all: ReadonlyArray<Svg.Element | string>,
  draw: (n: Svg.Element) => View.ContainerBuilder<Msg>
): Array<View.Content<Msg> | string> => {
  const seen = new Map<string, number>()
  return Array.map(all, (n) => {
    if (typeof n === "string") return Svg.safeText(n)
    if (n.key === undefined) return draw(n)
    const k = seen.get(n.key) ?? 0
    seen.set(n.key, k + 1)
    return draw(n).key(k === 0 ? n.key : `${n.key}:${k}`)
  })
}

/**
 * Elements as views, each keyed by its name; `mark` gives what the view adds to a mark's own attributes.
 * @stability experimental
 */
export const drawn = <Msg>(
  h: Html.H<Msg>,
  p: Paints,
  all: ReadonlyArray<Svg.Element | string>,
  mark: (m: Scene.Mark, attrs: Record<string, string | undefined>) => Record<string, string | undefined> = (_, a) => a
): Array<View.Content<Msg> | string> => {
  const draw = (n: Svg.Element): View.ContainerBuilder<Msg> => {
    const attrs = attributes(p, n)
    return h.el(n.tag).attrs(n.mark === undefined ? attrs : mark(n.mark, attrs)).children(keyed(n.children ?? [], draw))
  }
  return keyed(all, draw)
}

/**
 * What a view defined, once each, by id; none when it defined nothing. Read once its elements are drawn.
 * @stability experimental
 */
export const defsOf = <Msg>(h: Html.H<Msg>, p: Paints) =>
  p.defined.size === 0 ? undefined : h.el("defs").key("ed-defs").children(
    Array.map(
      [...p.defined],
      ([id, { attrs, element }]) => h.el(element.tag).key(id).attrs(attrs).children(drawn(h, p, element.children ?? []))
    )
  )
