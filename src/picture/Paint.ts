/**
 * One description of each mark, as an element tree: what both the board and the SVG string build from, so
 * the two can't drift apart. The SVG string writes the tree out; the board turns it into Effect UI's Html. And the
 * paint the rules set, written on each mark of the part it is set on (`apply`), and what a reader lit, a pin and a
 * step, painted by `Rule.PIN` or a page's own rules (`lit`, `walk`).
 *
 * The words it draws are measured against what they sit on, as WCAG reckons contrast, in light and in dark, with
 * no browser: `contrasts` for each mark's words, `contrastProblems` for those under `CONTRAST_LEAST`, and
 * `contrast` and `luminance` for two colours.
 *
 * @since 0.1.0
 */
import { Function } from "effect"
import { isPicture } from "../internal/model/IsPicture.ts"
import { find, resolve, type Resolved } from "../internal/model/Picks.ts"
import { PIN } from "../internal/model/Pin.ts"
import { TONES } from "../internal/picture/Colour.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Ties from "../internal/picture/Ties.ts"
import type { Lit } from "../internal/picture/Ties.ts"
import type * as Channel from "../model/Channel.ts"
import * as Mark from "../model/Mark.ts"
import type { Box, Inline, Mark as MarkType, Mix, Of, Picture, Run, TextLine, Tone, Words } from "../model/Mark.ts"
import type { Rule } from "../model/Rule.ts"

export { type Focus, type Lit, type Step, type Tint, tints } from "../internal/picture/Ties.ts"

export type { WordsContrast } from "../internal/picture/Contrast.ts"

export { TONES } from "../internal/picture/Colour.ts"

export { CONTRAST_LEAST, contrast, contrastProblems, contrasts, luminance } from "../internal/picture/Contrast.ts"

/**
 * An element of the tree a mark is described as: its tag, its attributes, and its children, each an element, a
 * resolver's markup or words.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Element = Readonly<{
  tag: string
  attrs: Readonly<Record<string, string>>
  children: ReadonlyArray<Element | Trusted | string>
}>

/**
 * SVG markup a host's own resolver gave for an icon or a formula, written as given: the SVG string writes it out,
 * and the board sets it as its group's inner HTML. It is always the only child of a `g` with the class
 * `ed-trusted`. Only `Mark.Inline.svg` makes one, which only a resolver sets: no source's text can.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Trusted = Readonly<{ tag: "#trusted"; markup: string }>

/**
 * Whether an element's child is markup a host's resolver gave, written as given, and not an element or words.
 *
 * @stability stable
 * @category guards
 * @since 0.1.0
 */
export const isTrusted = (child: Element | Trusted | string): child is Trusted => typeof child !== "string" && child.tag === "#trusted"

/**
 * A style attribute's declarations by property, each name as CSS reads it, in lower case.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const styles = (text: string | undefined): Record<string, string> => {
  const own: Record<string, string> = {}
  for (const part of (text ?? "").split(";")) {
    const colon = part.indexOf(":")
    if (colon > 0) own[part.slice(0, colon).trim().toLowerCase()] = part.slice(colon + 1).trim()
  }
  return own
}

/** An element and the elements in it with each x and y the given amount less. */
const shifted = (element: Element, x: number, y: number): Element => ({
  ...element,
  attrs: Object.fromEntries(
    Object.entries(element.attrs).map(([key, value]) => [key, key === "x" ? String(Mark.r(+value - x)) : key === "y" ? String(Mark.r(+value - y)) : value])
  ),
  children: element.children.map((child) => (typeof child === "string" || isTrusted(child) ? child : shifted(child, x, y)))
})

/**
 * Words placed by CSS's translate in place of their x and y, which are no CSS properties on text, as an HTML
 * presenter draws them: the same place, from which a motion's frame moves them by that one property and leaves
 * each line as it was, since each line's x and y are from that place.
 */
const translated = (element: Element): Element => {
  const { x = "0", y = "0", style, ...attrs } = element.attrs
  const text = shifted({ ...element, attrs }, +x, +y)
  return { ...text, attrs: { ...text.attrs, style: `translate:${x}px ${y}px${style === undefined ? "" : `;${style}`}` } }
}

/**
 * An element as a page's DOM holds it, which a presenter writes as its framework's element: its attributes, its
 * style by each property's name as CSS reads it, the markup a host's resolver gave as its inner HTML, and its
 * children.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Html = Readonly<{
  tag: string
  attrs: Readonly<Record<string, string>>
  style?: Readonly<Record<string, string>> | undefined
  html?: string | undefined
  children: ReadonlyArray<Html | string>
}>

/** A space between two lines of words that draws nothing. */
const SPACE: Html = { tag: "tspan", attrs: { display: "none" }, children: [" "] }

/**
 * A tree as a page's DOM draws it, for the board and any page that puts a mark in its HTML: each attribute as itself
 * but the style, which is its declarations, and a host resolver's markup as its group's inner HTML. Words are placed
 * by CSS's translate (`translated`), so a motion's frame moves them by that one property. Words on more than one line
 * have a space between the lines that draws nothing, so they read as words where the page's text is read, as a
 * search, a copy or a test reads it: a space drawn at a line's end would move centred words half a space over.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const html = (element: Element): Html => {
  const own = element.tag === "text" && element.attrs["transform"] === undefined ? translated(element) : element
  const { style, ...attrs } = own.attrs
  const only = own.children[0]
  const markup = own.children.length === 1 && only !== undefined && isTrusted(only) ? only.markup : undefined
  const children = markup !== undefined
    ? []
    : own.children.map((child): Html | string =>
      typeof child === "string" ? child : isTrusted(child) ? { tag: "g", attrs: { class: "ed-trusted" }, html: child.markup, children: [] } : html(child)
    )
  return {
    tag: own.tag,
    attrs,
    ...(style === undefined ? {} : { style: styles(style) }),
    ...(markup === undefined ? {} : { html: markup }),
    children: own.tag === "text" ? children.flatMap((child, index) => (index === 0 ? [child] : [SPACE, child])) : children
  }
}

const el = (tag: string, attrs: Readonly<Record<string, string>>, children: ReadonlyArray<Element | Trusted | string> = []): Element => ({
  tag,
  attrs,
  children
})

/**
 * Literal colours in place of variables, for a rasterizer that reads no CSS.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Resolve = "light" | "dark" | undefined

/**
 * The CSS a tone names: the page's `--ed-<tone>`, else the theme's default that `css` sets, else its light
 * colour. Resolved, the light or dark colour itself. A mix is CSS's `color-mix()` of its tones, and a colour
 * written out, as `Svg.render` writes a mix for a rasterizer, is itself.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const tone = (name: Tone, resolve?: Resolve): string => {
  if (typeof name === "object") return mixed(name, resolve)
  if (name === "none" || name === "currentColor" || name[0] === "#" || name.startsWith("rgba(")) return name
  const known = TONES[name]
  if (resolve !== undefined) return known === undefined ? "currentColor" : known[resolve === "dark" ? 1 : 0]
  return known === undefined ? `var(--ed-${name})` : `var(--ed-${name},var(--ed0-${name},${known[0]}))`
}

/**
 * A mix as CSS: one `color-mix()` in sRGB for each tone after the first, the first holding the tones before it by
 * their share, "none" as transparent. A browser mixes them as `Colour.ofTone` works the colour out, which is what
 * `Svg.render` writes for a rasterizer in place of a mix.
 */
const mixed = (value: Mix, resolve: Resolve): string => {
  let css = ""
  let total = 0
  for (const [name, weight] of value.mix) {
    total += weight
    const own = name === "none" ? "transparent" : tone(name, resolve)
    css = css === "" ? own : `color-mix(in srgb,${css} ${Math.round((1 - weight / total) * 1000) / 10}%,${own})`
  }
  return css
}

/**
 * The series tone for the nth thing of a chart, counting from 0, wrapping after twelve.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const series = (index: number): string => `series-${(((index % 12) + 12) % 12) + 1}`

const num = (value: number): string => String(Mark.r(value))

const DASHES: Readonly<Record<string, string>> = { dashed: "5 4", dotted: "1 3" }

/** The attributes that say how a mark is painted. */
const paintOf = (mark: MarkType, resolve: Resolve): Record<string, string> => {
  const attrs: Record<string, string> = {}
  attrs["fill"] = mark.fill === undefined ? "none" : tone(mark.fill, resolve)
  if (mark.stroke !== undefined && mark.stroke !== "none") {
    attrs["stroke"] = tone(mark.stroke, resolve)
    attrs["stroke-width"] = num(mark.strokeWidth ?? 1)
    if (mark.dash !== undefined) attrs["stroke-dasharray"] = DASHES[mark.dash] ?? "5 4"
    if (mark.dash === "dotted") attrs["stroke-linecap"] = "round"
    // A marching line's dashes are Mermaid's, over its own, and `MARCH` moves them.
    if (mark.march !== undefined) Object.assign(attrs, { "stroke-dasharray": "9 5", "stroke-dashoffset": "900", "stroke-linecap": "round" })
    // A line drawn on is one dash its drawn share long and a gap the whole length, over its own dashes, in its own
    // pixels: a rasterizer reads no `pathLength`.
    if (mark.trace !== undefined && mark.trace < 1 - 1e-9 && mark.shape.type === "path") {
      const length = Mark.length(mark)
      attrs["stroke-dasharray"] = `${num(length * Math.max(0, mark.trace))} ${num(length)}`
      delete attrs["stroke-dashoffset"]
    }
    attrs["stroke-linejoin"] = "round"
  }
  return attrs
}

const transformOf = (mark: MarkType): string | undefined => {
  const parts: Array<string> = []
  if (mark.turn !== undefined) parts.push(`rotate(${num(mark.turn.angle)} ${num(mark.turn.x)} ${num(mark.turn.y)})`)
  if (mark.scale !== undefined) {
    const { by, x, y } = mark.scale
    parts.push(`translate(${num(x)} ${num(y)}) scale(${Math.round(by * 10000) / 10000}) translate(${num(-x)} ${num(-y)})`)
  }
  return parts.length === 0 ? undefined : parts.join(" ")
}

/** The element a shape is drawn as, painted. Words alone have no shape element. */
const outline = (mark: MarkType, resolve?: Resolve): Element | undefined => {
  const paint = paintOf(mark, resolve)
  const s = mark.shape
  switch (s.type) {
    case "box": {
      const at = Mark.placed(s)
      return el("rect", {
        x: String(at.x),
        y: String(at.y),
        width: String(at.width),
        height: String(at.height),
        ...(s.radius === undefined || s.radius === 0 ? {} : { rx: num(s.radius) }),
        ...paint
      })
    }
    case "ellipse":
      return el("ellipse", { cx: num(s.cx), cy: num(s.cy), rx: num(Math.max(0, s.rx)), ry: num(Math.max(0, s.ry)), ...paint })
    case "path":
      return el("path", { d: Mark.Path.d(s.segments), ...paint })
    case "text":
      return undefined
  }
}

const runAttrs = (run: Run): Record<string, string> => ({
  ...(run.bold === true ? { "font-weight": "600" } : {}),
  ...(run.italic === true ? { "font-style": "italic" } : {}),
  ...(run.code === true ? { class: "ed-code" } : {}),
  ...(run.strike === true ? { "text-decoration": "line-through" } : {})
})

/**
 * Where words sit in a box: their anchor's x and their top, centered from top to bottom.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const wordsAt = (words: Words, box: Box): Readonly<{ x: number; top: number }> => ({
  x: words.align === "start" ? box.x : words.align === "end" ? box.x + box.width : box.x + box.width / 2,
  top: box.y + (box.height - words.height) / 2
})

/** An icon or a formula in its line: a path in the words' tone, or the resolver's markup in a box of its size. */
const inlineOf = (inline: Inline, left: number, middle: number, ink: string): Element => {
  const x = left + inline.x
  const y = middle - inline.height / 2
  const [vw, vh] = inline.viewBox ?? [24, 24]
  if (inline.path !== undefined) {
    // The path's box fitted into the inline's, and centred, as an SVG viewBox meets its viewport.
    const scale = Math.min(inline.width / vw, inline.height / vh)
    const dx = x + (inline.width - vw * scale) / 2
    const dy = y + (inline.height - vh * scale) / 2
    return el("path", {
      d: inline.path,
      transform: `translate(${num(dx)} ${num(dy)}) scale(${Math.round(scale * 1e4) / 1e4})`,
      ...(inline.stroked === true ? { fill: "none", stroke: ink, "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" } : { fill: ink })
    })
  }
  return el(
    "svg",
    {
      class: "ed-inline",
      x: num(x),
      y: num(y),
      width: num(inline.width),
      height: num(inline.height),
      ...(inline.viewBox === undefined ? {} : { viewBox: `0 0 ${vw} ${vh}` }),
      overflow: "visible",
      color: ink
    },
    [el("g", { class: "ed-trusted" }, [{ tag: "#trusted", markup: inline.svg ?? "" }])]
  )
}

/**
 * A line with an icon or a formula in it: its text from its own start, each piece after an inline placed where
 * the inline ends, and the inlines drawn beside the text.
 */
const placedLine = (line: TextLine, anchor: number, align: Words["align"], top: number, size: number, ink: string): Readonly<{ text: Element; inlines: ReadonlyArray<Element> }> => {
  const left = align === "start" ? anchor : align === "end" ? anchor - line.width : anchor - line.width / 2
  const baseline = top + line.baseline
  const middle = baseline - size * 0.35
  const inlines: Array<Element> = []
  const spans: Array<Element> = []
  let after: number | undefined = left
  for (const run of line.runs) {
    if (run.inline !== undefined) {
      inlines.push(inlineOf(run.inline, left, middle, ink))
      after = left + run.inline.x + run.inline.width
      continue
    }
    spans.push(el("tspan", { ...(after === undefined ? {} : { x: num(after) }), ...runAttrs(run) }, [run.text]))
    after = undefined
  }
  // Kept spaces, so the space after an icon isn't dropped where the words go on beside it: xml:space for an SVG
  // file's reader, white-space for a page's DOM, which reads no xml:space set as a plain attribute.
  return { text: el("tspan", { x: num(left), y: num(baseline), "text-anchor": "start", "xml:space": "preserve", style: "white-space:pre" }, spans), inlines }
}

/**
 * Words as a `text` element, a line to a `tspan`, in the box given, and a group around it when a line has an icon or a formula.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const words = (value: Words, box: Box, toneName: Tone = "fg", resolve?: Resolve): Element => {
  const { x, top } = wordsAt(value, box)
  const ink = tone(toneName, resolve)
  const inlines: Array<Element> = []
  const text = el(
    "text",
    {
      x: num(x),
      y: num(top),
      "font-size": num(value.size),
      "text-anchor": value.align,
      fill: ink,
      ...(value.weight === undefined ? {} : { "font-weight": String(value.weight) }),
      ...(value.mono === true ? { class: "ed-mono" } : {})
    },
    value.lines.map((line) => {
      if (line.runs.some((run) => run.inline !== undefined)) {
        const placed = placedLine(line, x, value.align, top, value.size, ink)
        inlines.push(...placed.inlines)
        return placed.text
      }
      const runs = line.runs.length === 1 && Object.keys(runAttrs(line.runs[0] ?? { text: "" })).length === 0
        ? [line.runs[0]?.text ?? ""]
        : line.runs.map((run) => el("tspan", runAttrs(run), [run.text]))
      return el("tspan", { x: num(x), y: num(top + line.baseline) }, runs)
    })
  )
  return inlines.length === 0 ? text : el("g", { class: "ed-words" }, [text, ...inlines])
}

/**
 * How marks are described: without the words of marks the page draws a card for, with a prefix before every id, and
 * in literal colours in place of the CSS variables.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  /** Leaves out the words of marks the page draws its own card for, as the board does. */
  cards?: boolean | undefined
  /** Puts this before every id the description writes, so two drawings on a page don't share one. */
  idPrefix?: string | undefined
  /** Writes literal colours, light or dark, in place of the CSS variables. */
  resolve?: Resolve | undefined
}>

/** A mark's picture over its box, where the allow-list passes its address for images; nothing otherwise. */
const imageOf = (image: Mark.Image, box: Box): Element | undefined => {
  const href = Sanitize.href(image.href, Sanitize.IMAGE_SCHEMES)
  if (href === undefined) return undefined
  return el("image", {
    href,
    x: num(box.x),
    y: num(box.y),
    width: num(Math.max(0, box.width)),
    height: num(Math.max(0, box.height)),
    preserveAspectRatio: image.fit === "fill" ? "none" : "xMidYMid meet"
  })
}

/** A class name for each word given, joined. */
const classes = (...names: ReadonlyArray<string | false | undefined>): string => names.filter(Boolean).join(" ")

const safeClass = (value: string): string => value.replace(/[^A-Za-z0-9_-]/g, "-")

/**
 * The class a part of a kind takes, so a page's `.ed-kind-<id>` rule reaches it: on its mark's group, and on the
 * board's box for the page's card of it and that card's copy. Each character of the kind's id a class can't hold is a
 * hyphen. None for a part of no kind.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const kindClass = (kind: string | undefined): string | undefined => (kind === undefined ? undefined : `ed-kind-${safeClass(kind)}`)

/**
 * A mark's inline style as an attribute, kept to what the allow-list passes; no attribute where nothing is left.
 * A mark can come from a diagram anyone wrote, so its style is held to the list here, whatever made the mark.
 * Its opacity is not in it: that is the group's opacity attribute (`opacityOf`).
 */
const styleOf = (styled: Readonly<Record<string, string>>): Readonly<{ style?: string }> => {
  const css = Object.entries(styled).map(([property, v]) => `${property}:${v}`).join(";")
  return css === "" ? {} : { style: css }
}

/**
 * How much of a mark shows, to a thousandth: its own opacity times its style's, as one attribute on its group,
 * which fades all that is in it. A look fades a mark by its own (`Mark.fade`), and a browser takes a style over an
 * attribute, so a style's opacity left in the style would undo the fade. CSS holds an opacity to 1 at most, and so
 * does this. No attribute where neither gives one.
 */
const opacityOf = (own: number | undefined, styled: string | undefined): Readonly<{ opacity?: string }> => {
  if (own === undefined && styled === undefined) return {}
  const shows = (own ?? 1) * Math.min(1, styled === undefined ? 1 : Number(styled))
  return { opacity: String(Math.round(shows * 1000) / 1000) }
}

/**
 * How much of a mark shows at an opacity of its own, as its group's `opacity` attribute would say it: that opacity
 * times its style's, to a thousandth. Undefined where neither sets one. A board writes it for a part a pin faded,
 * which shows through at it under a mouse.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const shows = (value: MarkType, own: number | undefined): string | undefined =>
  opacityOf(own, value.style === undefined ? undefined : Sanitize.styles(value.style)["opacity"]).opacity

/** Adds attributes to an element. */
const withAttrs = (element: Element, attrs: Readonly<Record<string, string>>): Element => ({ ...element, attrs: { ...element.attrs, ...attrs } })

/**
 * A gradient, a mask or a filter a mark refers to, with an id made from what it draws, after the prefix: two marks
 * or two boards on a page that draw the same one share its id, and two that draw different ones can't.
 */
const def = (prefix: string, tag: string, attrs: Readonly<Record<string, string>>, children: ReadonlyArray<Element>): Element => {
  const text = JSON.stringify([tag, attrs, children])
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
  return el(tag, { id: `${prefix}fx-${(hash >>> 0).toString(36)}`, ...attrs }, children)
}

const url = (element: Element): string => `url(#${element.attrs["id"]})`

/** A box grown by `by` on each side. */
const grown = (box: Box, by: number): Record<string, string> => ({ x: num(box.x - by), y: num(box.y - by), width: num(box.width + by * 2), height: num(box.height + by * 2) })

/** A gradient across a box at an angle clockwise from left to right, from the box's edge on one side to its edge on the other. */
const gradient = (prefix: string, box: Box, angle: number, stops: ReadonlyArray<Readonly<Record<string, string>>>): Element => {
  const [dx, dy] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]
  const half = (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
  return def(
    prefix,
    "linearGradient",
    { gradientUnits: "userSpaceOnUse", x1: num(cx - dx * half), y1: num(cy - dy * half), x2: num(cx + dx * half), y2: num(cy + dy * half) },
    stops.map((stop) => el("stop", stop))
  )
}

/**
 * Grain's dots in a tile of 32 pixels, the dark and the light: one tile for every mark, from a fixed seed, so every
 * renderer draws the same pixels, where a noise filter's differ from one renderer to the next.
 */
const GRAIN = ((): ReadonlyArray<string> => {
  let seed = 7
  const next = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8
  const dots = (): string => Array.from({ length: 90 }, () => `M${next() % 32} ${next() % 32}h1v1h-1z`).join("")
  return [dots(), dots()]
})()

/**
 * What a mark's paints and effects add, each in coordinates of the mark's own box so a turn or a scale carries
 * them: the defs to write, the fill of a gradient, the group's mask and filter, and the fill of grain laid over an
 * area. The mask and the filter take a region around the box wide enough for the stroke and the blur, and grain's
 * tile starts at the box's corner, on a whole pixel.
 */
const effectsOf = (value: MarkType, prefix: string, resolve: Resolve): Readonly<{ defs: ReadonlyArray<Element>; fill?: string; group: Record<string, string>; grain?: string }> => {
  const box = Mark.shapeBox(value.shape)
  const defs: Array<Element> = []
  const group: Record<string, string> = {}
  const opacity = (share: number | undefined): Record<string, string> => (share === undefined ? {} : { "stop-opacity": num(share) })
  const fill = value.gradient === undefined
    ? undefined
    : gradient(prefix, box, value.gradient.angle ?? 0, value.gradient.stops.map((stop) => ({ offset: num(stop.at), "stop-color": tone(stop.tone, resolve), ...opacity(stop.opacity) })))
  if (fill !== undefined) defs.push(fill)
  const reach = (value.strokeWidth ?? 1) + 3 * ((value.blur ?? 0) + (value.glow?.blur ?? 0))
  if (value.mask !== undefined) {
    const shows = gradient(prefix, box, value.mask.angle ?? 0, value.mask.stops.map((stop) => ({ offset: num(stop.at), "stop-color": "#fff", ...opacity(stop.opacity) })))
    const region = grown(box, reach)
    const mask = def(prefix, "mask", { maskUnits: "userSpaceOnUse", ...region }, [el("rect", { ...region, fill: url(shows) })])
    defs.push(shows, mask)
    group["mask"] = url(mask)
  }
  const glow = value.glow
  const primitives = [
    ...(value.blur === undefined || value.blur <= 0 ? [] : [el("feGaussianBlur", { stdDeviation: num(value.blur) })]),
    ...(glow === undefined ? [] : [el("feDropShadow", { dx: "0", dy: "0", stdDeviation: num(glow.blur), "flood-color": tone(glow.tone, resolve), ...(glow.opacity === undefined ? {} : { "flood-opacity": num(glow.opacity) }) })])
  ]
  if (primitives.length > 0) {
    const filter = def(prefix, "filter", { filterUnits: "userSpaceOnUse", ...grown(box, reach) }, primitives)
    defs.push(filter)
    group["filter"] = url(filter)
  }
  const area = value.gradient !== undefined || (value.fill !== undefined && value.fill !== "none")
  const shows = value.grain ?? 0
  const grain = !area || shows <= 0
    ? undefined
    : def(prefix, "pattern", { patternUnits: "userSpaceOnUse", x: num(Math.round(box.x)), y: num(Math.round(box.y)), width: "32", height: "32" }, GRAIN.map((d, index) => el("path", { d, fill: index === 0 ? "#000" : "#fff", "fill-opacity": num(shows) })))
  if (grain !== undefined) defs.push(grain)
  return { defs, ...(fill === undefined ? {} : { fill: url(fill) }), group, ...(grain === undefined ? {} : { grain: url(grain) }) }
}

/**
 * The whole description of one mark: a group with its shape, its words and its title, and its link around them
 * where the allow-list passes the link's address.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const mark = (value: MarkType, options: Options = {}): Element => {
  const children: Array<Element | Trusted | string> = []
  if (value.title !== undefined) children.push(el("title", {}, [value.title]))
  const { opacity, ...painted } = value.style === undefined ? {} : Sanitize.styles(value.style)
  const style = styleOf(painted)
  const effects = value.gradient === undefined && value.mask === undefined && value.blur === undefined && value.glow === undefined && value.grain === undefined
    ? undefined
    : effectsOf(value, options.idPrefix ?? "", options.resolve)
  if (effects !== undefined && effects.defs.length > 0) children.push(el("defs", {}, effects.defs))
  const shape = outline(value, options.resolve)
  const drawn = shape === undefined || effects?.fill === undefined ? shape : withAttrs(shape, { fill: effects.fill })
  // The style goes on the shape itself: a shape's own fill and stroke would win over a style it only inherits.
  if (drawn !== undefined) children.push(withAttrs(drawn, style))
  // Grain is the shape again over it, filled with the dots and with no stroke.
  if (shape !== undefined && effects?.grain !== undefined) children.push(withAttrs(shape, { fill: effects.grain, stroke: "none" }))
  const picture = value.image === undefined ? undefined : imageOf(value.image, Mark.shapeBox(value.shape))
  if (picture !== undefined) children.push(picture)
  if (value.words !== undefined && !(options.cards === true && value.card === true)) {
    const text = words(value.words, Mark.shapeBox(value.shape), Mark.inkOf(value), options.resolve)
    // Words with no shape under them take the mark's style themselves, as a shape does, so a colour reaches them.
    children.push(drawn === undefined ? withAttrs(text, style) : text)
  }
  const transform = transformOf(value)
  const group = el(
    "g",
    {
      class: classes("ed-m", `ed-${safeClass(value.role)}`, kindClass(value.kind), value.press === true && "ed-pressable", value.march !== undefined && `ed-march-${value.march}`),
      "data-mark": `${options.idPrefix ?? ""}${value.id}`,
      ...(transform === undefined ? {} : { transform }),
      ...opacityOf(value.opacity, opacity),
      ...effects?.group,
      ...style
    },
    children
  )
  const link = value.link
  const href = link === undefined ? undefined : Sanitize.href(link.href)
  if (link === undefined || href === undefined) return group
  return el("a", { href, ...(link.target === undefined ? {} : { target: link.target }), rel: "noopener" }, [group])
}

/**
 * Every mark of a picture, in paint order.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const marks: {
  (options?: Options): (picture: Picture) => ReadonlyArray<Element>
  (picture: Picture, options?: Options): ReadonlyArray<Element>
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, options: Options = {}): ReadonlyArray<Element> => picture.marks.map((item) => mark(item, options)))

/**
 * The CSS that moves a marching line's dashes toward its end, as Mermaid moves an animated line's, for a reader who
 * hasn't asked for less motion. The SVG string writes it where a line marches, and board.css holds it.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const MARCH = "@keyframes ed-march{to{stroke-dashoffset:0}}@media (prefers-reduced-motion:no-preference){.ed-march-fast path{animation:ed-march 20s linear infinite}.ed-march-slow path{animation:ed-march 50s linear infinite}}"

/**
 * The CSS that gives each tone its default colour in light and dark, for a page or a file that sets none.
 * It sets `--ed0-*`, which a page's own `--ed-*` comes before.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const css = (scope: string, theme: "light" | "dark" | "auto" | "resolved" = "auto"): string => {
  const fonts = theme === "resolved"
    ? `${scope}{font-family:Geist,ui-sans-serif,system-ui,sans-serif}${scope} .ed-mono,${scope} .ed-code{font-family:'Geist Mono',ui-monospace,monospace}`
    : `${scope}{font-family:var(--ed-font,Geist,ui-sans-serif,system-ui,sans-serif)}${scope} .ed-mono,${scope} .ed-code{font-family:var(--ed-font-mono,'Geist Mono',ui-monospace,monospace)}`
  if (theme === "resolved") return fonts
  const entries = Object.entries(TONES)
  const block = (which: 0 | 1): string => entries.map(([name, pair]) => `--ed0-${name}:${pair[which]}`).join(";")
  const base = `${scope}{${block(theme === "dark" ? 1 : 0)}}${fonts}`
  return theme === "auto" ? `${base}@media (prefers-color-scheme:dark){${scope}{${block(1)}}}` : base
}

/**
 * The mark with paint channels written on it: a fill, a stroke, its width and a dash on its shape, which words alone
 * have none of, the ink on its words where it says some, and an opacity that fades it by its own, as `Mark.fade`
 * does. The mark as it is where they set nothing of it.
 */
const paintOn = (mark: MarkType, paint: Channel.Paint): MarkType => {
  const shaped = mark.shape.type !== "text"
  const { fill, stroke, width, dash, ink, opacity = 1 } = paint
  const own: Partial<MarkType> = {
    ...(shaped && fill !== undefined ? { fill } : {}),
    ...(shaped && stroke !== undefined ? { stroke } : {}),
    ...(shaped && width !== undefined ? { strokeWidth: width } : {}),
    ...(shaped && dash !== undefined ? { dash } : {}),
    ...(mark.words !== undefined && ink !== undefined ? { ink } : {})
  }
  const toned = Object.keys(own).length === 0 ? mark : { ...mark, ...own }
  return opacity === 1 ? toned : Mark.fade(toned, opacity)
}

/**
 * The picture with each mark painted by the rules: the paint channels resolved for the instance whose path is the
 * longest start of the mark's `of`, which is the part the mark draws (`Part.find`). Moves nothing, so a rule that only
 * paints repaints a figure without laying it out again. Data-first or in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const apply: {
  (resolved: Resolved): (picture: Picture) => Picture
  (picture: Picture, resolved: Resolved): Picture
} = /* @__PURE__ */ Function.dual(2, (picture: Picture, resolved: Resolved): Picture => {
  const owner = find(resolved.instances)
  const places = new Map(resolved.instances.map((instance, at) => [instance, at]))
  return {
    ...picture,
    marks: picture.marks.map((mark) => {
      const instance = owner(mark.of)
      const paint = instance === undefined ? undefined : resolved.paint[places.get(instance) ?? -1]
      return paint === undefined ? mark : paintOn(mark, paint)
    })
  }
})

/**
 * The picture with what a reader lit written into its marks by the rules given, `Rule.PIN` where none are: the pin
 * and the step held as selections over the picture's marks (`pin`, `pinned`, `step`, `seen` and `ahead`), each mark
 * an instance of the part its role names, keyed by its id, and each painted as the rules paint it; and the part pinned
 * in its tint, its line tones in the foreground and its lines at least 2 wide, which a rule on `pinned` paints over.
 * So a board and a figure fade them, and a page's own rules in PIN's place light it its own way. Data-first or in a
 * pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lit: {
  (lit: Lit, rules?: ReadonlyArray<Rule>): (picture: Picture) => Picture
  (picture: Picture, lit: Lit, rules?: ReadonlyArray<Rule>): Picture
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, lit: Lit, rules: ReadonlyArray<Rule> = PIN): Picture => {
  const { instances, held } = Ties.lighting(picture.marks, lit)
  const { paint } = resolve(rules, instances, held)
  return {
    ...picture,
    marks: picture.marks.map((mark, at) => {
      const instance = instances[at]
      const drawn = instance !== undefined && held.pinned(instance) ? Ties.pinnedLook(mark) : mark
      const own = paint[at]
      return own === undefined ? drawn : paintOn(drawn, own)
    })
  }
})

/**
 * The picture at each of the steps given, each the parts it is about, as `lit` lights them by the rules given, for
 * `Svg.walk`: a type's `steps` of the model the picture draws. The picture unlit where there are none. Data-first or
 * in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const walk: {
  (steps: ReadonlyArray<ReadonlyArray<Of>>, rules?: ReadonlyArray<Rule>): (picture: Picture) => readonly [Picture, ...Array<Picture>]
  (picture: Picture, steps: ReadonlyArray<ReadonlyArray<Of>>, rules?: ReadonlyArray<Rule>): readonly [Picture, ...Array<Picture>]
} = /* @__PURE__ */ Function.dual((args) => isPicture(args[0]), (picture: Picture, steps: ReadonlyArray<ReadonlyArray<Of>>, rules?: ReadonlyArray<Rule>): readonly [Picture, ...Array<Picture>] => {
  const [first = picture, ...rest] = steps.map((_, step) => lit(picture, { step, steps }, rules))
  return [first, ...rest]
})
