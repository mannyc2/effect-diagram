/**
 * Reads a font's files and writes the table of their advance widths and kerning, as a module `Measure.table` reads,
 * with the reader `Fonts.fromFiles` reads a host's font with at run time (src/FontFile.ts). Each face is
 * `role=path[@weight]`, so one variable file gives the regular and the bold table, and the family is the one the
 * regular face's name table names. The core's table of Geist is written so, from this package's folder:
 *
 *   bun scripts/font-table.ts --out ../effect-diagram/src/internal/text/fonts/Geist.ts \
 *     regular=../effect-diagram/fonts/geist-latin.woff2@400 bold=../effect-diagram/fonts/geist-latin.woff2@600 \
 *     mono=../effect-diagram/fonts/geist-mono-latin.woff2@400
 *
 * This file is an edge of the library, so it reads files; nothing in `src/` imports it.
 */
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem } from "effect"
import { Argument, CliError, Command, Flag } from "effect/cli"
import type * as Measure from "../../src/internal/text/Measure.ts"
import { faceOf, tableOf } from "../../src/png/FontFile.ts"

const rangesOf = (codes: ReadonlyArray<number>): string => {
  const parts: Array<string> = []
  let start = codes[0] ?? 0
  let previous = start
  for (const code of [...codes.slice(1), Number.NaN]) {
    if (code === previous + 1) {
      previous = code
      continue
    }
    parts.push(start === previous ? String(start) : `${start}-${previous}`)
    start = previous = code
  }
  return codes.length === 0 ? "" : parts.join(",")
}

const encode = (numbers: ReadonlyArray<number>, digits: number): string => numbers.map((n) => n.toString(36).padStart(digits, "0")).join("")

const digitsFor = (numbers: ReadonlyArray<number>): number => Math.max(1, ...numbers.map((n) => n.toString(36).length))

const pack = (table: Measure.Table): Measure.Packed => {
  const codes = Object.keys(table.widths).map(Number).sort((a, b) => a - b)
  const widths = codes.map((code) => table.widths[code] ?? 0)
  const digits = digitsFor(widths)
  const kerning = table.kerning
  let packedKerning: Measure.Packed["kerning"]
  if (kerning !== undefined) {
    const offset = -Math.min(0, ...kerning.values)
    const classes = (record: Readonly<Record<number, number>>) => codes.map((code) => record[code] ?? 0)
    const left = classes(kerning.left)
    const right = classes(kerning.right)
    const classDigits = digitsFor([...left, ...right])
    const shifted = kerning.values.map((value) => value + offset)
    const valueDigits = digitsFor(shifted)
    packedKerning = {
      left: `${classDigits}:${encode(left, classDigits)}`,
      right: `${classDigits}:${encode(right, classDigits)}`,
      columns: kerning.columns,
      values: `${valueDigits}:${encode(shifted, valueDigits)}`,
      offset
    }
  }
  return {
    family: table.family,
    ...(table.weight === undefined ? {} : { weight: table.weight }),
    unitsPerEm: table.unitsPerEm,
    fallback: table.fallback,
    ...(table.symbol === undefined ? {} : { symbol: table.symbol }),
    codes: rangesOf(codes),
    widths: encode(widths, digits),
    digits,
    ...(packedKerning === undefined ? {} : { kerning: packedKerning })
  }
}

const faceArg = Argument.String("faces").pipe(
  Argument.mapEffect((text) =>
    Effect.fromResult(faceOf(text)).pipe(
      Effect.mapError((expected) => CliError.InvalidValue.make({ option: "faces", value: text, expected, kind: "argument" }))
    )
  ),
  Argument.variadic({ min: 1 })
)

const command = Command.make(
  "font-table",
  { out: Flag.String("out"), faces: faceArg },
  Effect.fnUntraced(function*({ out, faces }) {
    const fs = yield* FileSystem.FileSystem
    if (!faces.some((face) => face.role === "regular")) {
      return yield* CliError.UserError.make({
        cause: undefined,
        userMessage: "Usage: bun scripts/font-table.ts --out <file.ts> regular=<font>[@weight] [bold=<font>@600] [mono=<font>]"
      })
    }
    const parsedFaces = yield* Effect.forEach(
      faces,
      Effect.fnUntraced(function*({ role, path, weight }) {
        const bytes = yield* fs.readFile(path)
        const table = yield* Effect.fromResult(tableOf(new Uint8Array(bytes), { weight })).pipe(
          Effect.mapError((why) => CliError.UserError.make({ cause: undefined, userMessage: `${path}: ${why}` }))
        )
        return { role, table, source: `${role}: ${path.split("/").pop()} at weight ${weight}` }
      }),
      { concurrency: "unbounded" }
    )
    const read = Object.fromEntries(parsedFaces.map(({ role, table }) => [role, table]))
    const sources = parsedFaces.map(({ source }) => source)
    const family = read["regular"]?.family
    const lines = Object.entries(read).map(([role, table]) => `export const ${role}: Packed = ${JSON.stringify(pack(table))}`)
    const module = [
      "/**",
      ` * ${family}'s advance widths and kerning, for Latin and the common punctuation. Written by`,
      " * scripts/font-table.ts from the font files below; don't edit it, run the script again.",
      ...sources.map((source) => ` *   ${source}`),
      ` * ${family} is licensed under the SIL Open Font License 1.1.`,
      " */",
      'import type { Packed } from "../Measure.ts"',
      "",
      ...lines,
      ""
    ].join("\n")
    yield* fs.writeFileString(out, module)
    yield* Effect.forEach(
      Object.entries(read),
      ([role, table]) => {
        const pairs = table.kerning === undefined ? 0 : table.kerning.values.filter((value) => value !== 0).length
        return Console.log(`${role}: ${Object.keys(table.widths).length} characters, ${pairs} kerning cells, fallback ${table.fallback} of ${table.unitsPerEm}`)
      },
      { discard: true }
    )
    yield* Console.log(`wrote ${out}: ${module.length} bytes`)
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
