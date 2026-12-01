/**
 * One label laid out: its runs of bold, italic and code, its lines wrapped to a width, and their sizes, from a
 * `Measure`. What `Mark.Words` holds, so a box has its size before layout, with no DOM.
 */
import * as Entities from "../internal/text/Entities.ts"
import type { Align, Inline, Picture, Run, TextLine, Words } from "../model/Mark.ts"
import * as Measure from "../internal/text/Measure.ts"

/**
 * How a label is laid out: its size, how wide its words are, the widest a line may be, its line height, alignment and
 * weight, whether it's set in mono, and a host's icons and formulas.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  size?: number | undefined
  measure?: Measure.Measure | undefined
  /** The widest a line may be. A longer one wraps at a space, or inside a word too long for a line alone. */
  maxWidth?: number | undefined
  lineHeight?: number | undefined
  align?: Align | undefined
  weight?: number | undefined
  mono?: boolean | undefined
} & Resolve>

export const SIZE = 14

const BREAK = /<br\s*\/?>|\n|\\n/gi

/** What a backslash keeps as written, and any character that can start markup, an escape or an entity. */
const ESCAPED = /[\\*_`~<#&]/

/**
 * The runs a label's text holds: `**bold**`, `*italic*` or `_italic_`, `` `code` ``, `~~struck~~`, and the
 * tags `<b>`, `<strong>`, `<i>`, `<em>`, `<code>` and `<s>`. A line break is a run of `\n`. A backslash keeps
 * the `\`, `*`, `_`, `` ` ``, `~`, `<`, `#` or `&` after it as written. A character code, `#quot;` or `&amp;`,
 * is the character it stands for, so `\#quot;` is how a label says `#quot;` itself.
 */
export const parse = (text: string): ReadonlyArray<Run> => {
  if (!ESCAPED.test(text) && !text.includes("\n")) return text === "" ? [] : [{ text }]
  const runs: Array<Run> = []
  const state = { bold: false, italic: false, code: false, strike: false }
  // The run so far: what is read already, then the text whose codes aren't. A code is read once the marks
  // are, so the star `#42;` stands for is a star and starts nothing.
  let read = ""
  let buffer = ""
  const flush = (): void => {
    const text = read + Entities.decode(buffer)
    read = ""
    buffer = ""
    if (text === "") return
    runs.push({
      text,
      ...(state.bold ? { bold: true } : {}),
      ...(state.italic ? { italic: true } : {}),
      ...(state.code ? { code: true } : {}),
      ...(state.strike ? { strike: true } : {})
    })
  }
  const source = text.replace(BREAK, "\n")
  let index = 0
  while (index < source.length) {
    const rest = source.slice(index)
    const char = source[index] ?? ""
    if (char === "\n") {
      flush()
      runs.push({ text: "\n" })
      index++
      continue
    }
    if (state.code) {
      const closing = /^<\/code>/i.exec(rest)
      if (char === "`" || closing !== null) {
        flush()
        state.code = false
        index += closing?.[0].length ?? 1
        continue
      }
      buffer += char
      index++
      continue
    }
    const escaped = char === "\\" ? source[index + 1] : undefined
    if (escaped !== undefined && ESCAPED.test(escaped)) {
      read += Entities.decode(buffer) + escaped
      buffer = ""
      index += 2
      continue
    }
    const tag = /^<(\/?)(b|strong|i|em|code|s|del)>/i.exec(rest)
    if (tag !== null) {
      flush()
      const name = (tag[2] ?? "").toLowerCase()
      const on = tag[1] !== "/"
      if (name === "b" || name === "strong") state.bold = on
      else if (name === "i" || name === "em") state.italic = on
      else if (name === "code") state.code = on
      else state.strike = on
      index += tag[0].length
      continue
    }
    if (rest.startsWith("**") || rest.startsWith("__")) {
      flush()
      state.bold = !state.bold
      index += 2
      continue
    }
    if (rest.startsWith("~~")) {
      flush()
      state.strike = !state.strike
      index += 2
      continue
    }
    if (char === "`") {
      flush()
      state.code = true
      index++
      continue
    }
    const before = source[index - 1] ?? " "
    const after = source[index + 1] ?? " "
    if ((char === "*" || char === "_") && (state.italic ? /\S/.test(before) : /\S/.test(after) && !/\w/.test(before))) {
      flush()
      state.italic = !state.italic
      index++
      continue
    }
    buffer += char
    index++
  }
  flush()
  return runs
}

/** An icon in a label, as Mermaid writes one: its pack and its name, such as `fa:fa-user` or `fab:fa-github`. */
export const ICON = /\b(fa[bklrs]?):fa-([\w-]+)/g

/**
 * What an icon is drawn as: the text of a glyph from an icon font the page loads, an SVG path, or SVG markup the
 * host trusts, each in a square of 24 units unless `viewBox` says otherwise.
 */
export type Icon =
  | string
  | Readonly<{ path: string; viewBox?: readonly [width: number, height: number] | undefined; stroked?: boolean | undefined }>
  | Readonly<{ svg: string; viewBox?: readonly [width: number, height: number] | undefined }>

/**
 * An icon by its name as written, such as `fa:fa-user`; undefined leaves it out, as Mermaid leaves out an icon it has
 * no pack for, and so does a label laid out with no resolver.
 */
export type Icons = (name: string) => Icon | null | undefined

/** A formula typeset at a size, in pixels: SVG markup the host trusts, or a path, with its width and height. */
export type Formula =
  | Readonly<{ svg: string; width: number; height: number }>
  | Readonly<{ path: string; width: number; height: number; viewBox?: readonly [width: number, height: number] | undefined }>

/** The TeX between `$$` and `$$` typeset at the label's size; undefined leaves the text as written. */
export type Math = (tex: string, size: number) => Formula | null | undefined

/**
 * What a host gives a label to draw what its text names but can't hold. None is bundled: a page passes its own,
 * from an icon set and a typesetter it trusts, since their SVG is written as given.
 */
export type Resolve = Readonly<{ icons?: Icons | undefined; math?: Math | undefined }>

/** The icons a label names, in order. */
export const icons = (text: string): ReadonlyArray<string> => text.match(ICON) ?? []

/**
 * The label with each icon as the text `icons` gives it, kept as written, or left out with the space after it
 * when it gives none or there's no `icons`, as Mermaid leaves out an icon it has no pack for.
 */
export const withIcons = (text: string, given?: Icons): string =>
  text.includes(":fa-")
    ? text.replace(new RegExp(`${ICON.source}\\s?`, "g"), (found) => {
      const drawn = given?.(found.trim())
      if (drawn === undefined || drawn === null) return ""
      // A path or markup can't be text: the icon stays as written for `layout`, given the same resolver, to draw.
      if (typeof drawn !== "string") return found
      return drawn.replace(/[\\*_`~<#&]/g, "\\$&") + found.slice(found.trim().length)
    })
    : text

/** A `<br>` as Mermaid writes one, in any of its spellings: a line break wherever a label is drawn or said. */
const TAG_BREAK = /<br\s*\/?>/gi

/**
 * The label with each `<br>` a line break and each character code read, as `parse` reads them, and its marks left
 * as written, for a type to say in words where the marks still mean something. A break is read before the codes, so
 * a `<br/>` the codes write, `#lt;br/#gt;`, is said as written, as the drawing shows it. A backslash keeps the `#` or
 * `&` after it as written. Each icon is left out with the space after it, before the breaks are read, as `layout`
 * leaves out one it has no resolver for: words have no drawing for one.
 */
export const decode = (text: string): string =>
  withIcons(text).replace(TAG_BREAK, "\n").split(/(\\[\\#&])/).map((piece, index) => (index % 2 === 1 ? piece : Entities.decode(piece))).join("")

/**
 * Whether a label says nothing in words, as `decode` says it: no word, only spaces and icons. A label of an icon alone
 * is said as an empty one, as `layout` draws it with no resolver.
 */
export const blank = (text: string): boolean => decode(text).trim() === ""

/**
 * The first of the texts given that says something in words, as `blank` reads them, or none: a diagram's title, say,
 * before its accessible title, so a title of no words, of spaces or of an icon alone gives way to the next.
 */
export const saying = (...texts: ReadonlyArray<string | undefined>): string | undefined => texts.find((text): text is string => text !== undefined && !blank(text))

/** A picture under its title as words say it: the title's codes read, as a label's are drawn, and none where they say nothing. */
export const titled = (picture: Picture): Picture => {
  const words = picture.title === undefined ? "" : decode(picture.title)
  if (words.trim() !== "") return { ...picture, title: words }
  const { title: _none, ...untitled } = picture
  return untitled
}

/** Whether laid-out words draw nothing: no word, and no icon or formula a resolver drew. */
export const empty = (words: Words): boolean => !words.lines.some((line) => line.runs.some((run) => run.inline !== undefined || run.text.trim() !== ""))

/** The label's text with its marks and icons taken out, as a screen reader or a text version says it. */
export const plain = (text: string): string => parse(withIcons(text)).map((run) => run.text).join("")

const fontOf = (run: Run, options: Options, size: number): Measure.Font => ({
  size,
  weight: run.bold === true ? 600 : options.weight,
  italic: run.italic === true,
  mono: run.code === true || options.mono === true
})

type Piece = Readonly<{ run: Run; width: number; space: boolean }>

/** An icon's slot along its line, and its height, in ems: Pele's, so labels with icons size as they do there. */
const ICON_SLOT = 1.25
const ICON_SIDE = 1.1

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0

/** A path's own box, kept only where both sides are positive numbers. */
const boxOf = (viewBox: unknown): Readonly<{ viewBox?: readonly [number, number] }> =>
  Array.isArray(viewBox) && finite(viewBox[0]) && finite(viewBox[1]) ? { viewBox: [viewBox[0], viewBox[1]] } : {}

/**
 * What a resolver gave as an inline at the size given, or undefined where it isn't one: a path or markup that
 * isn't a string, or a size that isn't a positive number, is left out rather than drawn wrong.
 */
const inlineOf = (given: unknown, width: number, height: number, square = false): Inline | undefined => {
  if (typeof given !== "object" || given === null || !finite(width) || !finite(height)) return undefined
  const path = Reflect.get(given, "path")
  const svg = Reflect.get(given, "svg")
  const viewBox = Reflect.get(given, "viewBox")
  const stroked = Reflect.get(given, "stroked")
  const box = { x: 0, width, height, ...boxOf(viewBox) }
  if (typeof path === "string") return { ...box, path, ...(stroked === true ? { stroked: true } : {}) }
  // An icon's markup is drawn in the 24 by 24 box icon sets draw in, unless it names its own; a formula's is in pixels.
  if (typeof svg === "string") return { ...(square && box.viewBox === undefined ? { viewBox: [24, 24] as const } : {}), ...box, svg }
  return undefined
}

/** An icon drawn as a path or markup, as a run in its line; a glyph's text is a run of text; undefined, nothing. */
const iconRun = (name: string, icon: Icon | null | undefined, run: Run, size: number): Run | undefined => {
  if (icon === undefined || icon === null) return undefined
  if (typeof icon === "string") return { ...run, text: icon }
  const inline = inlineOf(icon, size * ICON_SLOT, size * ICON_SIDE, true)
  return inline === undefined ? undefined : { text: name, inline }
}

/** A word's icons as runs of their own, where the label has a resolver for them; the rest of the word as it was. */
const iconPieces = (run: Run, word: string, options: Options, size: number): ReadonlyArray<Run> => {
  if (options.icons === undefined || run.code === true || !word.includes(":fa-")) return [{ ...run, text: word }]
  const out: Array<Run> = []
  let last = 0
  for (const match of word.matchAll(ICON)) {
    const at = match.index ?? 0
    if (at > last) out.push({ ...run, text: word.slice(last, at) })
    const drawn = iconRun(match[0], options.icons(match[0]), run, size)
    if (drawn !== undefined) out.push(drawn)
    last = at + match[0].length
  }
  if (last < word.length) out.push({ ...run, text: word.slice(last) })
  return out
}

/** Splits runs into words and the spaces between them, each measured, with each icon and formula a word of its own. */
const piecesOf = (runs: ReadonlyArray<Run>, options: Options, size: number, measure: Measure.Measure): ReadonlyArray<Piece | "break"> =>
  runs.flatMap((run): ReadonlyArray<Piece | "break"> => {
    if (run.text === "\n") return ["break"]
    if (run.inline !== undefined) return [{ run, width: run.inline.width, space: false }]
    return run.text
      .split(/(\s+)/)
      .filter((part) => part !== "")
      .flatMap((part): ReadonlyArray<Piece> => {
        const space = /^\s+$/.test(part)
        if (space) {
          const piece: Run = { ...run, text: " " }
          return [{ run: piece, width: measure(" ", fontOf(piece, options, size)), space }]
        }
        return iconPieces(run, part, options, size).map((piece) =>
          piece.inline === undefined
            ? { run: piece, width: measure(piece.text, fontOf(piece, options, size)), space: false }
            : { run: piece, width: piece.inline.width, space: false }
        )
      })
  })

const FORMULA = /\$\$([\s\S]+?)\$\$/g

/**
 * A resolver that asks `math` once for each formula at each size and keeps what it gave, nothing included, so a label
 * laid out again, as one is while its box is fitted and on every frame of a drag, isn't typeset again. It keeps
 * `limit` formulas, and then lets them go. A label asks a resolver it's given as it is each time it's laid out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const remembered = (math: Math, limit = 1000): Math => {
  const kept = new Map<string, Formula | null | undefined>()
  return (tex, size) => {
    const key = `${size}\n${tex}`
    if (kept.has(key)) return kept.get(key)
    const set = math(tex, size)
    if (kept.size >= limit) kept.clear()
    kept.set(key, set)
    return set
  }
}

/** The formula as the resolver typesets it; undefined where it gives nothing usable. */
const typeset = (math: Math, tex: string, size: number): Inline | undefined => {
  const set = math(tex, size)
  return set === undefined || set === null ? undefined : inlineOf(set, set.width, set.height)
}

/** A formula's run: its box from the resolver, or its text as written when there's none. */
const formulaRun = (tex: string, options: Options, size: number): Run => {
  const inline = options.math === undefined ? undefined : typeset(options.math, tex, size)
  return inline === undefined ? { text: `$$${tex}$$` } : { text: tex, inline }
}

/**
 * The label's runs, with each `$$...$$` a formula when there's a resolver for it, read before any markup is. With
 * no resolver for icons, each icon is left out with the space after it, as `withIcons` leaves it out: one rule
 * for every type, the flowchart's own, as Mermaid leaves out an icon it has no pack for.
 */
const runsOf = (given: string, options: Options, size: number): ReadonlyArray<Run> => {
  const text = options.icons === undefined ? withIcons(given) : given
  if (options.math === undefined || !text.includes("$$")) return parse(text)
  const out: Array<Run> = []
  let last = 0
  for (const match of text.matchAll(FORMULA)) {
    const at = match.index ?? 0
    if (at > last) out.push(...parse(text.slice(last, at)))
    out.push(formulaRun(match[1] ?? "", options, size))
    last = at + match[0].length
  }
  if (last < text.length) out.push(...parse(text.slice(last)))
  return out
}

const joinRuns = (pieces: ReadonlyArray<Piece>): ReadonlyArray<Run> => {
  const out: Array<Run> = []
  for (const piece of pieces) {
    const last = out[out.length - 1]
    const same = last !== undefined && last.inline === undefined && piece.run.inline === undefined
      && last.bold === piece.run.bold && last.italic === piece.run.italic && last.code === piece.run.code
      && last.strike === piece.run.strike && last.href === piece.run.href
    if (same) out[out.length - 1] = { ...last, text: last.text + piece.run.text }
    else out.push(piece.run)
  }
  return out
}

/** Breaks a word too wide for a line alone into pieces that fit. */
const splitWord = (piece: Piece, maxWidth: number, options: Options, size: number, measure: Measure.Measure): ReadonlyArray<Piece> => {
  const out: Array<Piece> = []
  let text = ""
  for (const char of piece.run.text) {
    const next = text + char
    if (text !== "" && measure(next, fontOf(piece.run, options, size)) > maxWidth) {
      out.push({ run: { ...piece.run, text }, width: measure(text, fontOf(piece.run, options, size)), space: false })
      text = char
    } else text = next
  }
  if (text !== "") out.push({ run: { ...piece.run, text }, width: measure(text, fontOf(piece.run, options, size)), space: false })
  return out
}

// NOTE: a label given no measure, icons or math is laid out once for its text and options, so a drawing made again,
// as a drag makes one a frame, lays out only the words whose width changed. A few thousand are kept, and then let
// go. No caller can tell.
const laid = new Map<string, Words>()

/**
 * Words laid out for a mark to carry as its `words`: broken into lines at `maxWidth`, at a size and weight, and
 * measured in Geist, the package's own table of its widths, unless a `measure` is given, as each type lays out its
 * own. A picture made by hand writes its words through this, as `Picture.words`.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const layout = (text: string | ReadonlyArray<Run>, options: Options = {}): Words => {
  if (typeof text !== "string" || options.measure !== undefined || options.icons !== undefined || options.math !== undefined) return fresh(text, options)
  const key = `${options.size}|${options.maxWidth}|${options.lineHeight}|${options.align}|${options.weight}|${options.mono}|${text}`
  let made = laid.get(key)
  if (made === undefined) {
    if (laid.size > 4e3) laid.clear()
    laid.set(key, (made = fresh(text, options)))
  }
  return made
}

/** The widest word of a label at its size and weight: the narrowest it wraps to with no word split. An icon or a formula is a word. */
export const widestWord = (text: string, options: Options = {}): number => {
  const size = options.size ?? SIZE
  const pieces = piecesOf(runsOf(text, options, size), options, size, options.measure ?? Measure.DEFAULT)
  return pieces.reduce((most, piece) => (piece === "break" || piece.space ? most : Math.max(most, piece.width)), 0)
}

/** A run a caller made from text of its own, with its character codes read as `parse` reads them. */
const decoded = (run: Run): Run => (run.inline === undefined && run.text.includes(";") ? { ...run, text: Entities.decode(run.text) } : run)

const fresh = (text: string | ReadonlyArray<Run>, options: Options): Words => {
  const size = options.size ?? SIZE
  const measure = options.measure ?? Measure.DEFAULT
  const lineHeight = options.lineHeight ?? Math.round(size * 1.3 * 10) / 10
  const runs = typeof text === "string" ? runsOf(text, options, size) : text.map(decoded)
  const maxWidth = options.maxWidth ?? Infinity
  const lines: Array<Array<Piece>> = [[]]
  let width = 0
  for (const item of piecesOf(runs, options, size, measure)) {
    if (item === "break") {
      lines.push([])
      width = 0
      continue
    }
    const line = lines[lines.length - 1] ?? []
    if (item.space) {
      if (line.length > 0) {
        line.push(item)
        width += item.width
      }
      continue
    }
    // A word wider than the line is split; an icon or a formula wider than it keeps a line of its own whole.
    const pieces = item.width > maxWidth && item.run.inline === undefined ? splitWord(item, maxWidth, options, size, measure) : [item]
    for (const piece of pieces) {
      const current = lines[lines.length - 1] ?? []
      if (current.length > 0 && width + piece.width > maxWidth) {
        while (current.length > 0 && current[current.length - 1]?.space === true) current.pop()
        lines.push([piece])
        width = piece.width
      } else {
        current.push(piece)
        width += piece.width
      }
    }
  }
  // How much taller than `lineHeight` the lines so far are, kept apart so plain lines sit where they always have.
  let taller = 0
  const laid: ReadonlyArray<TextLine> = lines.map((pieces, index) => {
    const kept = [...pieces]
    while (kept.length > 0 && kept[kept.length - 1]?.space === true) kept.pop()
    let x = 0
    let tallest = 0
    // Each icon and formula learns where it starts along its line, and a tall formula makes its line taller.
    const placed = kept.map((piece) => {
      const at = x
      x += piece.width
      if (piece.run.inline === undefined) return piece
      tallest = Math.max(tallest, piece.run.inline.height)
      return { ...piece, run: { ...piece.run, inline: { ...piece.run.inline, x: at } } }
    })
    const height = tallest > 0 ? Math.max(lineHeight, Math.ceil(tallest + size / 4)) : lineHeight
    const line = { runs: joinRuns(placed), width: x, baseline: index * lineHeight + taller + (height + size * 0.7) / 2 }
    taller += height - lineHeight
    return line
  })
  return {
    size,
    lineHeight,
    align: options.align ?? "middle",
    lines: laid,
    width: laid.reduce((most, line) => Math.max(most, line.width), 0),
    height: laid.length * lineHeight + taller,
    ...(options.weight === undefined ? {} : { weight: options.weight }),
    ...(options.mono === true ? { mono: true } : {})
  }
}

/**
 * An icon alone, such as an architecture service's, as words that fill a square of `side`: the resolver's path or
 * markup, or its glyph's text. Undefined where there's no resolver or it has nothing by that name.
 */
export const icon = (name: string, icons: Icons | undefined, side: number): Words | undefined => {
  const given = icons?.(name)
  if (given === undefined || given === null) return undefined
  if (typeof given === "string") return layout([{ text: given }], { size: Math.round(side * 0.8) })
  const inline = inlineOf(given, side, side, true)
  if (inline === undefined) return undefined
  // The baseline that puts the icon's middle on the square's, as Paint sets an inline about its line's middle.
  return { size: side, lineHeight: side, align: "middle", lines: [{ runs: [{ text: name, inline }], width: side, baseline: side * 0.85 }], width: side, height: side }
}
