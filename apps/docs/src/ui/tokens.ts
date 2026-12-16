/**
 * The design system's foundations as data: every colour in both schemes, the type scale, space, radii, shadows and
 * motion. The build writes them into the stylesheet as custom properties (`css`), and /design draws its foundations
 * from these same values, so the page and the stylesheet cannot disagree. A component's CSS names only these
 * (test/design.test.ts), and the colours meant for words keep 4.5:1 on every surface in both schemes.
 */
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"

/**
 * A colour in the light and the dark scheme, and what it is for. `text` marks a colour words are set in (4.5:1 on
 * every surface, WCAG 1.4.3), `edge` one that marks a control's bounds or state (3:1, WCAG 1.4.11). An `inverse`
 * colour sits on the ink surface (GuideCard's), the page's opposite in either scheme, and is checked against it alone.
 */
export interface Colour {
  readonly light: string
  readonly dark: string
  readonly use: string
  readonly text?: boolean
  readonly edge?: boolean
  readonly inverse?: boolean
}

/** The surfaces words and controls sit on, which every `text` and `edge` colour is checked against. */
export const surfaces = ["paper", "paper-2", "card", "card-2"] as const

export const colours = {
  paper: { light: "#f4f0e6", dark: "#17150f", use: "The page." },
  "paper-2": { light: "#ebe5d6", dark: "#221f17", use: "Sunken parts: inline code, a hovered link, a track." },
  "paper-3": { light: "#e2dac8", dark: "#2c2920", use: "Deeper sunken parts: a pressed control." },
  card: { light: "#fbf8f1", dark: "#1e1b14", use: "Cards, plates and code blocks." },
  "card-2": { light: "#fffdf8", dark: "#272319", use: "Raised parts: a field, a popover, the chosen segment." },
  canvas: {
    light: "#ffffff",
    dark: "#111418",
    use: "The ground under a drawing on a card or a plate: the library's own canvas, so the drawing has no edge."
  },
  ink: { light: "#1d1b16", dark: "#f1ece0", use: "Words and lines.", text: true },
  "ink-2": { light: "#4a463d", dark: "#cfc8b8", use: "Words that support the main ones.", text: true },
  "ink-3": { light: "#67625a", dark: "#a59e8e", use: "Captions and placeholders.", text: true },
  "ink-4": { light: "#a39d8f", dark: "#6f6a5e", use: "Marks that carry no words: a box's edge, a faint line." },
  rule: { light: "#dcd5c5", dark: "#353126", use: "Hairlines between parts." },
  "rule-2": { light: "#cbc3b0", dark: "#4a4536", use: "A heavier hairline: a button's outline, a table's head." },
  edge: {
    light: "#857e71",
    dark: "#857e70",
    use: "The edge a field needs to be seen as one: 3:1 on every surface.",
    edge: true
  },
  link: { light: "#2a4196", dark: "#9db2ff", use: "Links in running text.", text: true },
  focus: { light: "#3a5fe0", dark: "#8fa8ff", use: "The ring around what has the keyboard's focus.", edge: true },
  ok: { light: "#1d6b49", dark: "#6fd3a6", use: "A check that passed.", text: true },
  warn: { light: "#8a5d00", dark: "#e9b44c", use: "A warning.", text: true },
  error: { light: "#972614", dark: "#ff8f78", use: "An error.", text: true },
  "on-ink": { light: "#fbf8f1", dark: "#1e1b14", use: "Words on the ink surface.", text: true, inverse: true },
  "on-ink-2": {
    light: "#c9c1ae",
    dark: "#4f4a40",
    use: "Words that support the main ones, on the ink surface.",
    text: true,
    inverse: true
  }
} as const satisfies Readonly<Record<string, Colour>>

export type ColourName = keyof typeof colours

/**
 * The twelve hues of the type icons, from sketch A. Each type keeps one (`glyphs.ts`), and a fill in any of them
 * carries ink lines in both schemes.
 */
export const hues: ReadonlyArray<string> = [
  "#6b8cee",
  "#f1735c",
  "#47bc96",
  "#f8bd40",
  "#ad80dd",
  "#f59145",
  "#6ec3eb",
  "#e177a3",
  "#94b96d",
  "#949fb2",
  "#40b1b7",
  "#c38873"
]

export const fonts = {
  display: `"Fraunces ED", ui-serif, Georgia, serif`,
  ui: `"Geist", ui-sans-serif, system-ui, -apple-system, sans-serif`,
  mono: `"Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace`
} as const

/** One step of the type scale: a `font` shorthand, its letter spacing, and what it sets. */
export interface Step {
  readonly font: string
  readonly tracking: string
  readonly use: string
}

const display = "var(--font-display)"
const ui = "var(--font-ui)"
const mono = "var(--font-mono)"

export const type = {
  display: {
    font: `380 clamp(40px, 6vw, 64px)/1.03 ${display}`,
    tracking: "-0.028em",
    use: "The homepage's one title."
  },
  title: { font: `400 clamp(32px, 4.4vw, 44px)/1.08 ${display}`, tracking: "-0.022em", use: "A page's title." },
  heading: { font: `400 clamp(25px, 2.8vw, 32px)/1.14 ${display}`, tracking: "-0.018em", use: "A section's heading." },
  subheading: { font: `600 18px/1.35 ${ui}`, tracking: "-0.01em", use: "A heading inside a section." },
  lede: { font: `400 18px/1.55 ${ui}`, tracking: "-0.005em", use: "The paragraph under a title." },
  body: { font: `400 16px/1.6 ${ui}`, tracking: "0", use: "Running text." },
  strong: { font: `580 15.5px/1.35 ${ui}`, tracking: "-0.008em", use: "A card's title." },
  label: { font: `540 14.5px/1.25 ${ui}`, tracking: "0", use: "Buttons, tabs and the navigation's links." },
  small: { font: `400 14px/1.5 ${ui}`, tracking: "0", use: "Captions, table cells, notes beside a figure." },
  caption: { font: `450 13px/1.4 ${ui}`, tracking: "0", use: "The least words: a card's type, a sidebar's group." },
  code: { font: `400 13.5px/1.65 ${mono}`, tracking: "0", use: "Code, in blocks and in a line." }
} as const satisfies Readonly<Record<string, Step>>

/** The space scale in pixels: `--space-1` is the first. */
export const space: ReadonlyArray<number> = [4, 8, 12, 16, 20, 24, 32, 40, 56, 80, 120]

export const radii = {
  sm: { px: 6, use: "Keys and inline code." },
  md: { px: 10, use: "Fields and small surfaces." },
  lg: { px: 16, use: "Code blocks, notes and tables." },
  xl: { px: 22, use: "Cards and plates." },
  pill: { px: 999, use: "Buttons, tabs and chips." }
} as const

export const shadows = {
  1: {
    light: "0 1px 0 rgb(29 27 22 / 0.04), 0 2px 8px rgb(29 27 22 / 0.05)",
    dark: "0 1px 0 rgb(0 0 0 / 0.3), 0 2px 10px rgb(0 0 0 / 0.3)",
    use: "A card at rest."
  },
  2: {
    light: "0 2px 0 rgb(29 27 22 / 0.05), 0 14px 40px rgb(29 27 22 / 0.12)",
    dark: "0 2px 0 rgb(0 0 0 / 0.35), 0 16px 40px rgb(0 0 0 / 0.5)",
    use: "A hovered card, a popover."
  }
} as const

export const durations = {
  1: { ms: 120, use: "A press, a colour change." },
  2: { ms: 200, use: "A card lifting, a segment sliding." },
  3: { ms: 350, use: "A frame changing width." }
} as const

export const easings = {
  out: { curve: "cubic-bezier(0.2, 0.8, 0.2, 1)", use: "Things arriving." },
  "in-out": { curve: "cubic-bezier(0.65, 0, 0.35, 1)", use: "Things moving from one place to another." }
} as const

export const widths = {
  page: { px: 1240, use: "The page's column." },
  prose: { px: 680, use: "A column of running text." }
} as const

/** Every custom property the foundations define, by name and its value in each scheme. */
export const properties = (): ReadonlyArray<
  { readonly name: string; readonly light: string; readonly dark: string }
> => {
  const both = (name: string, value: string) => ({ name, light: value, dark: value })
  return [
    ...Array.map(Record.toEntries(colours), ([k, c]) => ({ name: `--${k}`, light: c.light, dark: c.dark })),
    ...Array.map(hues, (h, i) => both(`--hue-${i + 1}`, h)),
    ...Array.map(Record.toEntries(fonts), ([k, f]) => both(`--font-${k}`, f)),
    ...Array.flatMap(
      Record.toEntries(type),
      ([k, s]) => [both(`--type-${k}`, s.font), both(`--tracking-${k}`, s.tracking)]
    ),
    ...Array.map(space, (px, i) => both(`--space-${i + 1}`, `${px}px`)),
    ...Array.map(Record.toEntries(radii), ([k, r]) => both(`--radius-${k}`, `${r.px}px`)),
    ...Array.map(Record.toEntries(shadows), ([k, s]) => ({ name: `--shadow-${k}`, light: s.light, dark: s.dark })),
    ...Array.map(Record.toEntries(durations), ([k, d]) => both(`--duration-${k}`, `${d.ms}ms`)),
    ...Array.map(Record.toEntries(easings), ([k, e]) => both(`--ease-${k}`, e.curve)),
    ...Array.map(Record.toEntries(widths), ([k, w]) => both(`--width-${k}`, `${w.px}px`))
  ]
}

/**
 * The foundations as CSS: the light values on the root, the dark ones when the reader asks for dark, and no motion
 * when the reader asks for less.
 */
export const css = (): string => {
  const all = properties()
  const light = Array.join(Array.map(all, (p) => `${p.name}:${p.light}`), ";")
  const dark = Array.join(Array.map(Array.filter(all, (p) => p.dark !== p.light), (p) => `${p.name}:${p.dark}`), ";")
  const still = Array.join(Array.map(Record.keys(durations), (k) => `--duration-${k}:0ms`), ";")
  return Array.join([
    `:root{color-scheme:light dark;${light}}`,
    `@media (prefers-color-scheme:dark){:root{${dark}}}`,
    `@media (prefers-reduced-motion:reduce){:root{${still}}}`
  ], "\n")
}

// CONTRAST ---------------------------------------------------------------------------------------------------------

const channel = (hex: string, at: number): number => {
  const v = Number.parseInt(String.slice(hex, at, at + 2), 16) / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

/** WCAG 2's relative luminance of a `#rrggbb` colour. */
const luminance = (hex: string): number =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)

/** WCAG 2's contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export const contrast = (a: string, b: string): number => {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** One contrast the foundations promise: a colour on a surface in a scheme, its ratio and the least it may be. */
export interface Check {
  readonly colour: string
  readonly on: string
  readonly scheme: "light" | "dark"
  readonly ratio: number
  readonly least: number
}

/**
 * Every contrast the foundations promise: each `text` colour at 4.5:1 and each `edge` colour at 3:1, on every
 * surface (an `inverse` one on ink alone), in both schemes. test/design.test.ts holds them; /design lists them.
 */
export const checks = (): ReadonlyArray<Check> => {
  const all: Readonly<Record<string, Colour>> = colours
  return Array.flatMap(Record.toEntries(all), ([name, c]) => {
    if (c.text !== true && c.edge !== true) return []
    const least = c.text === true ? 4.5 : 3
    const under = c.inverse === true ? ["ink"] : surfaces
    return Array.flatMap(under, (on) =>
      Array.map(["light", "dark"] as const, (scheme) => {
        const ground = all[on]
        return {
          colour: name,
          on,
          scheme,
          ratio: ground === undefined ? 0 : contrast(c[scheme], ground[scheme]),
          least
        }
      }))
  })
}
