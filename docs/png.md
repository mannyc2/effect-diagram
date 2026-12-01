# effect-diagram/png

An SVG string from effect-diagram as a PNG, through resvg, so an agent with no browser can look at what it drew.
It's an edge of the library, apart from the core: it loads a native module and font files, and a page that draws
loads none of it. It also reads a host's own font from its files, so a drawing's words are measured, and a PNG's
set, by the same widths. Each name is unstable, by Effect's rule for an API that exposes another package, here
resvg's: it changes as resvg does.

## A PNG

Write the SVG with `Svg.render(picture, { theme: "light" })`, since resvg reads no CSS variables. `png(svg,
options)` is an Effect that gives the PNG's bytes, at a `scale`, a `width` or a `height`, its longer side never
more than 8,000 pixels, on a `background` where one is given. It sets the words in the font files given as `fonts`,
or Geist's, which it asks Effect's FileSystem and Path to find in the `geist` package where it's installed. It fails
with `PngFailed` in resvg's words, as it does where resvg isn't installed. resvg is a peer dependency that `png`
loads on each call, so a program that imports it and never draws a PNG runs where resvg isn't installed.

```ts
import { png } from "effect-diagram/png"
import { Svg } from "effect-diagram"

const bytes = yield* png(Svg.render(picture, { theme: "light" }), { scale: 2, background: "white" })
```

`fontsBeside(entry, files)` finds another installed package's font files the same way, to pass as `fonts`, and
`geistFonts` finds Geist's.

`Png` is the writer as a service, and `layer` is resvg's, the one the command line and the MCP server run. It reads
`Font.Current` when it's built and sets every PNG's words in that font's files, or Geist's where the font names
none, found once, and it loads resvg once. resvg reads TrueType and OpenType files, not WOFF or WOFF2, so `layer`'s
writer refuses every PNG, naming the file, where one of its font's files is WOFF or WOFF2, rather than drawing it
with no words. `effect-diagram/png/service` gives the `Png` service, its `Options` and `PngFailed` alone, for code
that asks for a writer and loads no resvg, no font file and no platform.

## A host's font

`Fonts.fromFiles(faces)` reads a font's files and provides the font they make as `Font.Current`: its family as the
regular face's name table names it, its words measured by the files' own widths and kerning, and its files, for a
PNG to set them in. Each face is a role, `regular`, `bold` or `mono`, a path and a weight, so one variable file
gives both the regular and the bold face. It fails with `FontFailed`, naming the file, where a file isn't there or
isn't a font it reads, or where the faces name no regular one or one role twice. The command line's `--font` and
the MCP server's `--fonts` give a font this way.

`FontFile` is the reader: `FontFile.tableOf(file, options)` reads one font file's advance widths and kerning as the
table `Font.table` measures by, and `FontFile.faceOf("bold=path@600")` reads a face as the command line writes it.
`test/png/FontFile.test.ts` holds that Geist's own files give the table the core keeps.

`scripts/png/font-table.ts` writes such a table as a module, as the core's table of Geist is written:

```sh
bun scripts/png/font-table.ts --out src/internal/text/fonts/Geist.ts \
  regular=fonts/geist-latin.woff2@400 bold=fonts/geist-latin.woff2@600 \
  mono=fonts/geist-mono-latin.woff2@400
```

`test/png/Measure.test.ts` holds that table within 2% of Chrome's widths, recorded in the core's
`test/fixtures/chrome-widths.json`.

## Develop

```sh
bun run test       # vitest
bun run typecheck
bun run build      # dist/ + .d.ts, for publishing
```
