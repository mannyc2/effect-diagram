/**
 * board.css, the stylesheet a board's page loads as `effect-diagram/board.css`, whichever framework drew the board:
 * its tones are what scripts/tones.ts writes from Paint.TONES, it gives no tone a colour of its own, it fades no part
 * itself, it keeps a board's words for a screen reader out of sight, and it leaves a node's border and background to
 * the page's own view.
 */
import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, FileSystem, Layer } from "effect"
import { Paint } from "effect-diagram"
import { filePath, isStale, tones } from "../scripts/tones.ts"

const Platform = Layer.mergeAll(BunFileSystem.layer, BunPath.layer)

const css = await Effect.gen(function*() {
  const [fs, file] = yield* Effect.zip(FileSystem.FileSystem, filePath)
  return yield* fs.readFileString(file)
}).pipe(Effect.provide(Platform), Effect.runPromise)

type Rule = Readonly<{ within: string | undefined; selectors: string; body: string }>

/**
 * Each rule's selectors and its declarations, a nested one's too, with the at-rule it sits in, the comments left out
 * and the spaces collapsed.
 */
const rules: ReadonlyArray<Rule> = (() => {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const found: Array<Rule> = []
  const open: Array<string> = []
  let start = 0
  for (const [at, char] of [...text].entries()) {
    if (char !== "{" && char !== "}") continue
    const part = text.slice(start, at).replace(/\s+/g, " ").trim()
    start = at + 1
    if (char === "{") open.push(part)
    else {
      const selectors = open.pop() ?? ""
      if (!selectors.startsWith("@")) found.push({ within: open.at(-1), selectors, body: part })
    }
  }
  return found
})()

/** The rules that declare a property, written out. */
const declaring = (property: string): ReadonlyArray<string> =>
  rules.filter(({ body }) => new RegExp(`(^|[;\\s])${property}\\s*:`).test(body)).map(({ selectors, body }) => `${selectors} { ${body} }`)

/** The rules whose selectors name a state's class, but inside `:not()`, each written out after the at-rule it sits in. */
const naming = (state: string): ReadonlyArray<string> =>
  rules
    .filter(({ selectors }) => new RegExp(`\\.ed-${state}(?![\\w-])`).test(selectors.replaceAll(/:not\([^()]*\)/g, "")))
    .map(({ within, selectors, body }) => `${within === undefined ? "" : `${within} `}${selectors} { ${body} }`)

describe("board.css", () => {
  it.effect("has the tones scripts/tones.ts writes from Paint.TONES", () =>
    Effect.gen(function*() {
      expect(yield* isStale(), "run `bun scripts/tones.ts`").toBe(false)
    }).pipe(Effect.provide(Platform)))

  it("writes the tones on the board alone, in light, in dark for the reader's system unless a root `data-theme` says light, and in dark for a root `data-theme` of dark: a legend is marks inside its board, which take the board's", () => {
    const toned = rules.filter((rule) => /--ed0-[\w-]+\s*:/.test(rule.body)).map((rule) => `${rule.within ?? ""} ${rule.selectors}`.trim())
    expect(toned).toEqual([".ed-board", '@media (prefers-color-scheme: dark) :root:not([data-theme="light"]) .ed-board', ':root[data-theme="dark"] .ed-board'])
  })

  it("gives every tone a mark names the SVG string's light and dark colours, where a page sets none", () => {
    const blocks = [...tones().matchAll(/\{([^{}]*--ed0-[\w-]+:[^{}]*)\}/g)].map((match) =>
      Object.fromEntries([...(match[1] ?? "").matchAll(/--ed0-([\w-]+):\s*([^;]+);/g)].map((pair) => [pair[1], pair[2]?.trim()]))
    )
    const light = Object.fromEntries(Object.entries(Paint.TONES).map(([name, pair]) => [name, pair[0]]))
    const dark = Object.fromEntries(Object.entries(Paint.TONES).map(([name, pair]) => [name, pair[1]]))
    // The light block, then the dark one for the reader's system and again for a root data-theme of dark.
    expect(blocks).toEqual([light, dark, dark])
    // Every fallback the stylesheet gives a tone is that tone's default, so a dark page with no tokens reads.
    const literal = [...css.matchAll(/var\(--ed-([\w-]+),\s*(#[0-9a-f]+|rgba?\([^)]*\))\)/gi)].map((match) => match[1])
    expect(literal.filter((name) => name !== undefined && name in Paint.TONES)).toEqual([])
  })

  it("leaves a node's border and background to the page's own view", () => {
    const styled = css
      .split("}")
      .map((rule) => rule.split("{"))
      .filter(([selectors = ""]) => selectors.split(",").some((item) => /\.ed-node(?![\w-])/.test(item) && !/\.ed-node\s*[>+~ ]\s*\S/.test(item.trim())))
      .filter(([, body = ""]) => /(^|[;\s])(border|background|box-shadow|outline)\s*:/.test(body))
      .map(([selectors = ""]) => selectors.trim())
    expect(styled).toEqual([])
  })

  it("fades no part itself: what a board shows of each part is the look the view writes into its mark or card, and only a part a pin faded shows through under the mouse, at its own opacity", () => {
    // A card's fade is its own style, which only an important rule outweighs.
    // A part shows through at its own opacity, which the view writes as `--ed-opacity` where it isn't whole.
    expect(declaring("opacity")).toEqual([".ed-far.ed-hover { opacity: var(--ed-opacity, 1) !important; }"])
  })

  it("tints the part under a mouse only for a reader with one, in its lines' tones, a part of a kind's outline in its series tone, the words' plate and words, and a shaped card's outline, and shows it through a pin's fade", () => {
    // A finger's tap leaves a board the hover it moved to and never takes it away, so the tint asks for a mouse.
    // A line's colour of its own stays, as the pin's tint leaves it, and the pinned part keeps the pin's tint.
    // An outline in a series tone, which the types draw their kinds in, goes toward the words' colour: darker on a
    // light page and lighter on a dark one, as a line's tones go stronger, and still its kind's colour.
    const series = Object.keys(Paint.TONES).filter((name) => name.startsWith("series-"))
    expect(series).toHaveLength(12)
    expect(naming("hover")).toEqual([
      ...series.map((name) =>
        `@media (hover: hover) .ed-board .ed-hover:not(.ed-pinned) > [stroke^="var(--ed-${name},"], .ed-shaped.ed-hover:not(.ed-pinned):not(.ed-focused):not(.ed-held) > .ed-outline > .ed-shape > [stroke^="var(--ed-${name},"] { stroke: color-mix(in srgb, var(--ed-${name}, var(--ed0-${name})) 70%, var(--ed-fg, var(--ed0-fg))); }`
      ),
      '@media (hover: hover) .ed-board .ed-hover:not(.ed-pinned) > [stroke^="var(--ed-line"] { stroke: var(--ed-line-strong, var(--ed-muted, var(--ed0-muted))); }',
      '@media (hover: hover) .ed-board .ed-hover:not(.ed-pinned) > [fill^="var(--ed-line"] { fill: var(--ed-line-strong, var(--ed-muted, var(--ed0-muted))); }',
      "@media (hover: hover) .ed-board .ed-label.ed-hover > text { fill: var(--ed-fg, var(--ed0-fg)); }",
      "@media (hover: hover) .ed-shaped.ed-hover:not(.ed-pinned, .ed-focused, .ed-held) > .ed-outline > .ed-shape > * { stroke: var(--ed-line-strong, var(--ed-muted, var(--ed0-muted))); }",
      "@media (hover: hover) .ed-far.ed-hover { opacity: var(--ed-opacity, 1) !important; }"
    ])
  })

  it("leaves the pin's tint of a line and its words to the look, which writes it into their marks, and draws only a shaped card's outline for its card's state", () => {
    // Paint.lit gives the part pinned its tint, so a still from `draw --pin` shows what a page shows.
    expect(naming("pinned")).toEqual([".ed-shaped:is(.ed-pinned, .ed-focused, .ed-held) > .ed-outline > .ed-shape > * { stroke: var(--ed-fg, var(--ed0-fg)); stroke-width: 2; }"])
    // The colours it gives every part of a kind, a line's words' plate in the page's line and their words muted, as
    // the board drew them before, it gives all but the part pinned, so the tint the look wrote into it shows.
    const everyday = rules.filter(({ selectors, body }) => /(^|[;\s])(stroke|fill)\s*:/.test(body) && !/\.ed-(hover|pinned|focused|held)(?![\w-])|:focus-visible/.test(selectors.replaceAll(/:not\([^()]*\)/g, "")))
    expect(everyday.map(({ selectors }) => selectors)).toEqual([".ed-board .ed-label:not(.ed-pinned) > rect", ".ed-board .ed-label:not(.ed-pinned) > text"])
  })

  it("leaves a part's cursor and touch-action to the view, which writes a control's in its style, so a still board's parts, which nobody presses, show the page's", () => {
    // A card's press is the board's own button, and a drag's plane shows the held hand between the parts.
    expect(rules.filter(({ body }) => /(^|[;\s])(cursor|touch-action)\s*:/.test(body)).map(({ selectors }) => selectors)).toEqual([".ed-press", ".ed-board .ed-dragging"])
  })

  it("rings what a reader reaches by the keyboard: a card beside its press, in the card's corners, and a line along the line, the outline it's pressed by filled faint in the accent, with no box around its group", () => {
    // The outline is a line's press target, 24 pixels across (Picture.target), which the line's group holds.
    expect(rules.filter(({ selectors }) => selectors.includes(":focus-visible")).map(({ selectors, body }) => `${selectors} { ${body} }`)).toEqual([
      ".ed-press:focus-visible + * { outline: 2px solid var(--ed-accent, var(--ed0-accent)); outline-offset: 2px; }",
      ".ed-m:focus-visible:has(> .ed-hit) { outline: none; }",
      ".ed-m:focus-visible > .ed-hit { fill: var(--ed-accent, var(--ed0-accent)); fill-opacity: 0.35; }"
    ])
  })

  it("keeps what a board says to a screen reader out of sight, a still's description and a drag's live words, whichever framework drew it", () => {
    expect(declaring("clip")).toEqual([".ed-said { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }"])
  })

  it("moves a marching line's dashes as the SVG string does, for a reader who hasn't asked for less motion: it holds Paint.MARCH", () => {
    const tight = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;>,])\s*/g, "$1").replaceAll(";}", "}")
    expect(tight(css)).toContain(tight(Paint.MARCH))
    expect(rules.filter(({ body }) => body.includes("animation")).map(({ within, selectors, body }) => `${within} ${selectors} { ${body} }`)).toEqual([
      "@media (prefers-reduced-motion: no-preference) .ed-march-fast path { animation: ed-march 20s linear infinite; }",
      "@media (prefers-reduced-motion: no-preference) .ed-march-slow path { animation: ed-march 50s linear infinite; }"
    ])
  })

  it("times every part's fade alike, a mark's and a card's, but while a change plays, whose frames the board draws, and for a reader who asks for less motion", () => {
    expect(declaring("transition")).toEqual([
      ".ed-m, .ed-card { transition: opacity 200ms ease-out; }",
      ".ed-playing :is(.ed-m, .ed-card) { transition: none; }",
      ".ed-m, .ed-card { transition: none; }"
    ])
  })
})
