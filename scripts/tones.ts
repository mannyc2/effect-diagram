/**
 * Writes the tones at the top of `src/internal/browser/board.css` from `Paint.TONES`, so the stylesheet never
 * copies the table by hand (REDESIGN.md at f57f40e5a, problem 18). Each tone is a custom property, `--ed0-` and its name: in light
 * on `.ed-board`, in dark where the reader's system is dark and no root `data-theme` says light, and in dark again
 * for a root `data-theme` of dark, as kace's study notebook sets. `bun scripts/tones.ts` writes them; `--check`
 * writes nothing and fails when the file's tones aren't what it writes. A test runs the check, so a tone changed in
 * the table fails `bun run test` until the stylesheet is written again.
 *
 * A legend is the marks of the role `legend` inside its board, which take the board's tones, since the one board
 * draws it (step 11). The old board's legend beside a board, `.ed-legend`, was the one element outside a board that
 * read them, and no view writes it now.
 *
 * It also writes what a mouse's hover does to each series tone, which the types draw their kinds in: an outline in
 * one goes toward the words' colour, a rule a tone, since a selector reads the tone from the mark's own `stroke`.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path, Runtime, Schema } from "effect"
import { Command, Flag } from "effect/cli"
import { TONES } from "../src/picture/Paint.ts"

/** Path to `src/internal/browser/board.css`, resolved through Effect's `Path`. */
export const filePath = Effect.map(Path.Path, (path) => path.join(import.meta.dirname, "..", "src", "internal", "browser", "board.css"))

/** Where the tones end: the script writes everything above it, and leaves the rest of the stylesheet. */
export const END = "/* The tones end here. scripts/tones.ts writes everything above this line. */"

const HEAD = [
  "/*",
  " * The tones a mark names, each with its colour in light and dark, as the SVG string writes them: Paint.TONES,",
  " * written here by scripts/tones.ts, so run `bun scripts/tones.ts` again, don't edit. A page's own --ed-* come",
  " * first; these are what a board shows where a page sets none, so a chart's series or a C4 diagram's raised boxes",
  " * read on a dark page as on a light one. The dark ones follow the reader's system, and a root data-theme of light",
  " * or dark, as kace's pages set, wins.",
  " */"
]

/**
 * The series tones, which the types draw their kinds in. Under a mouse, a part of a kind's outline in one goes toward
 * the words' colour, darker on a light page and lighter on a dark one, as a line's tones go stronger (the hover's
 * rules below the tones), and stays its kind's colour. A mark's group holds its outline, and a shaped card's outline
 * is drawn in the card's own SVG. Each selector is written out, with no `:is()` and no list in a `:not()`, which Bun's
 * minifier writes three times over, for `-webkit-any()` and `-moz-any()`.
 */
const HOVERED = [
  "/*",
  " * A part of a kind under a mouse: its outline in its series tone goes toward the words' colour, one rule a tone,",
  " * since a selector reads the tone from the mark's own stroke. The part pinned keeps the pin's tint.",
  " */",
  "@media (hover: hover) {",
  ...Object.keys(TONES).filter((name) => name.startsWith("series-")).flatMap((name, index) => [
    ...(index === 0 ? [] : [""]),
    `  .ed-board .ed-hover:not(.ed-pinned) > [stroke^="var(--ed-${name},"],`,
    `  .ed-shaped.ed-hover:not(.ed-pinned):not(.ed-focused):not(.ed-held) > .ed-outline > .ed-shape > [stroke^="var(--ed-${name},"] {`,
    `    stroke: color-mix(in srgb, var(--ed-${name}, var(--ed0-${name})) 70%, var(--ed-fg, var(--ed0-fg)));`,
    "  }"
  ]),
  "}"
]

const block = (selectors: ReadonlyArray<string>, which: 0 | 1, indent: string): ReadonlyArray<string> => [
  ...selectors.map((selector, index) => `${indent}${selector}${index === selectors.length - 1 ? " {" : ","}`),
  ...Object.entries(TONES).map(([name, pair]) => `${indent}  --ed0-${name}: ${pair[which]};`),
  `${indent}}`
]

/** The tones as the stylesheet writes them, from its first line to `END`. */
export const tones = (): string =>
  [
    ...HEAD,
    ...block([".ed-board"], 0, ""),
    "",
    "@media (prefers-color-scheme: dark) {",
    ...block([':root:not([data-theme="light"]) .ed-board'], 1, "  "),
    "}",
    "",
    ...block([':root[data-theme="dark"] .ed-board'], 1, ""),
    "",
    ...HOVERED,
    "",
    END
  ].join("\n")

/** The stylesheet with its tones written from the table, and the rest of it as it was. */
export const written = (css: string, file = "board.css"): string => {
  const end = css.indexOf(END)
  if (end < 0) throw new Error(`${file} has no line \`${END}\`, so the script can't tell its tones from the rest`)
  return tones() + css.slice(end + END.length)
}

/** Whether the stylesheet's tones are other than the table's. */
export const isStale = Effect.fnUntraced(function*() {
  const [fs, file] = yield* Effect.zip(FileSystem.FileSystem, filePath)
  const css = yield* fs.readFileString(file)
  return written(css, file) !== css
})

class TonesStale extends Schema.TaggedError<TonesStale>()("TonesStale", {}) {
  override readonly [Runtime.errorExitCode] = 1
  override readonly [Runtime.errorReported] = false
}

const command = Command.make(
  "tones",
  { check: Flag.Boolean("check").pipe(Flag.withDefault(false)) },
  Effect.fnUntraced(function*({ check }) {
    const [fs, file] = yield* Effect.zip(FileSystem.FileSystem, filePath)
    const css = yield* fs.readFileString(file)
    const next = written(css, file)
    if (check) {
      if (next !== css) {
        yield* Console.error("board.css's tones aren't Paint.TONES', so run `bun scripts/tones.ts`")
        return yield* TonesStale.make()
      }
      yield* Console.log("board.css's tones are Paint.TONES'.")
    } else {
      if (next !== css) yield* fs.writeFileString(file, next)
      yield* Console.log(next === css ? "Nothing to write." : "Wrote board.css's tones.")
    }
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
