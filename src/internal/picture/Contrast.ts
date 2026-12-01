/**
 * Words against what they sit on, as WCAG's contrast ratio, in light and in dark, which Paint gives as `contrast`,
 * `contrasts` and `contrastProblems`: the colours of the tone table,
 * and a mark's own inline style where it names a colour `Colour.parse` reads, such as Mermaid's
 * `style a fill:#fff,color:#333`. A still shows the words in these colours, so a test reads what a reader sees.
 *
 * A mark's words sit on its own fill, and where that lets something through, or the mark has none, on the marks
 * drawn before it, down to the page's bg. It measures only where the ground is certain: an upright box or an
 * ellipse that holds the whole of the words' box, in a colour it knows. Words over a path's area (a wedge, a
 * diamond drawn as a path), an image, a turned mark, a part of a box, a gradient, a mask, a blur or grain, or a
 * tone with no known colour are left unmeasured, never guessed. Every mark is judged as drawn, at its full
 * opacity: a step or a pin fades a part as a reader's state, and the check reads the drawing.
 *
 * @since 0.1.0
 */
import type { Box, Mark, Picture, Words } from "../../model/Mark.ts"
import * as MarkOps from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"
import * as Colour from "./Colour.ts"

/**
 * The least contrast WCAG's AA asks of words, from 1 to 21: 4.5, and 3 for large words, 24 pixels or 18.66 bold.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const CONTRAST_LEAST = { words: 4.5, large: 3 } as const

/**
 * How much light a colour gives, from 0 to 1, as WCAG reckons it from sRGB.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const luminance = ([red, green, blue]: Colour.Rgba): number => {
  const linear = (value: number): number => {
    const share = value / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

/**
 * The contrast of two colours, from 1 to 21: the lighter's luminance and 0.05 over the darker's and 0.05.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const contrast = (a: Colour.Rgba, b: Colour.Rgba): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)
}

/** A colour laid over an opaque one, by its alpha. */
const over = (top: Colour.Rgba, under: Colour.Rgba): Colour.Rgba => {
  const alpha = top[3]
  return [top[0] * alpha + under[0] * (1 - alpha), top[1] * alpha + under[1] * (1 - alpha), top[2] * alpha + under[2] * (1 - alpha), 1]
}

/**
 * What a mark's words measure in each theme, or none in a theme where what they sit on isn't certain.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type WordsContrast = Readonly<{ id: string; least: number; light?: number; dark?: number }>

/** Whether words are large to WCAG: 24 pixels, or 18.66 and bold. */
const isLarge = (words: Words): boolean =>
  words.size >= 24 || (words.size >= 18.66 && ((words.weight ?? 400) >= 600 || words.lines.every((line) => line.runs.every((run) => run.bold === true))))

/** The colour a mark paints its area in, its style's fill before its tone; none where it paints none, and undefined where it isn't known. */
const paintOf = (mark: Mark, theme: Colour.Theme): Colour.Rgba | "none" | undefined => {
  if (mark.gradient !== undefined || mark.mask !== undefined || mark.blur !== undefined || mark.grain !== undefined) return undefined
  const own = mark.style?.["fill"]
  if (own !== undefined) return Colour.parse(own) ?? (own.startsWith("var(--ed-") ? Colour.ofTone(/^var\(--ed-([a-z0-9-]+)/.exec(own)?.[1] ?? "", theme) : undefined)
  if (mark.fill === undefined || mark.fill === "none") return "none"
  return Colour.ofTone(mark.fill, theme)
}

const meets = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** Whether an upright box or ellipse holds the whole of the box; false for any other shape, or one turned or scaled. */
const holds = (mark: Mark, box: Box): boolean => {
  if (mark.turn !== undefined || mark.scale !== undefined) return false
  const shape = mark.shape
  const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]] as const
  if (shape.type === "box") return corners.every(([x, y]) => x >= shape.x && x <= shape.x + shape.width && y >= shape.y && y <= shape.y + shape.height)
  if (shape.type === "ellipse") return corners.every(([x, y]) => ((x - shape.cx) / shape.rx) ** 2 + ((y - shape.cy) / shape.ry) ** 2 <= 1)
  return false
}

/**
 * The colour under the box, from the marks drawn before the one given: each that paints an area over the box laid
 * on what is under it, down to the page's bg. Undefined where a mark meets the box and isn't certain.
 */
const groundOf = (marks: ReadonlyArray<Mark>, before: number, box: Box, theme: Colour.Theme): Colour.Rgba | undefined => {
  const page = Colour.ofTone("bg", theme) ?? [255, 255, 255, 1]
  const layers: Array<Colour.Rgba> = []
  for (let index = before - 1; index >= 0; index--) {
    const mark = marks[index]
    if (mark === undefined || mark.shape.type === "text") continue
    const paint = paintOf(mark, theme)
    if (!meets(MarkOps.bounds(mark), box) || (paint === "none" && mark.image === undefined)) continue
    if (paint === undefined || paint === "none" || mark.image !== undefined || !holds(mark, box)) return undefined
    layers.push(paint)
    if (paint[3] >= 1) break
  }
  return layers.reduceRight((under, layer) => over(layer, under), page)
}

/** The box a mark's words take: as wide and tall as they are, no larger than the mark, set to their side and its middle. */
const wordsBox = (mark: Mark, words: Words): Box => {
  const box = MarkOps.shapeBox(mark.shape)
  const width = Math.min(box.width, words.width)
  const height = Math.min(box.height, words.height)
  const x = words.align === "start" ? box.x : words.align === "end" ? box.x + box.width - width : box.x + (box.width - width) / 2
  return { x, y: box.y + (box.height - height) / 2, width, height }
}

/** One mark's words in a theme: their contrast against what they sit on, or undefined where that isn't certain. */
const measureIn = (marks: ReadonlyArray<Mark>, index: number, words: Words, theme: Colour.Theme): number | undefined => {
  const mark = marks[index]
  if (mark === undefined) return undefined
  // Words with no shape under them take the mark's style, as Paint draws them; a shape takes the style itself.
  const styled = mark.shape.type === "text" ? mark.style?.["fill"] : undefined
  const ink = styled === undefined ? Colour.ofTone(MarkOps.inkOf(mark), theme) : Colour.parse(styled)
  const box = wordsBox(mark, words)
  const own = mark.shape.type === "text" ? "none" : paintOf(mark, theme)
  if (ink === undefined || own === undefined || mark.turn !== undefined || mark.scale !== undefined || mark.mask !== undefined || mark.blur !== undefined) return undefined
  const under = own !== "none" && own[3] >= 1 ? own : groundOf(marks, index, box, theme)
  if (under === undefined) return undefined
  const ground = own === "none" ? under : over(own, under)
  return Math.round(contrast(over(ink, ground), ground) * 100) / 100
}

/**
 * Each mark with words, its least contrast, and what its words measure in light and dark where that is certain.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const contrasts = (picture: Picture): ReadonlyArray<WordsContrast> =>
  picture.marks.flatMap((mark, index): ReadonlyArray<WordsContrast> => {
    const words = mark.words
    if (words === undefined || !words.lines.some((line) => line.runs.some((run) => run.inline === undefined && run.text.trim() !== ""))) return []
    const [light, dark] = (["light", "dark"] as const).map((theme) => measureIn(picture.marks, index, words, theme))
    return [{ id: mark.id, least: isLarge(words) ? CONTRAST_LEAST.large : CONTRAST_LEAST.words, ...(light === undefined ? {} : { light }), ...(dark === undefined ? {} : { dark }) }]
  })

/**
 * A warning for each mark whose words measure under their least contrast, in the themes where they do.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const contrastProblems = (picture: Picture): ReadonlyArray<Problem.Problem> => {
  const byId = new Map(picture.marks.map((mark) => [mark.id, mark]))
  return contrasts(picture).flatMap((measured): ReadonlyArray<Problem.Problem> => {
    const low = (["light", "dark"] as const).filter((theme) => (measured[theme] ?? Infinity) < measured.least)
    if (low.length === 0) return []
    const worst = Math.min(...low.map((theme) => measured[theme] ?? Infinity))
    return [Problem.make({
      code: "low-contrast",
      severity: "warning",
      path: Problem.pathOf(byId.get(measured.id)?.of ?? []),
      what: `The words of "${measured.id}" are ${worst} to 1 against what they sit on, in ${low.join(" and ")}`,
      why: `WCAG asks ${measured.least} to 1 of words this size, or a reader who sees less contrast can't make them out`,
      fix: "Draw them in a tone further from their ground's, such as fg on bg or on-accent on accent, or give the part's style a fill and a color further apart"
    })]
  })
}
