/** FontFiles: a host's faces read from their files, measured from their own tables and inlined as data URLs. */
import { expect, it } from "@effect/vitest"
import * as FontFiles from "effect-diagram/FontFiles"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { files } from "./host.ts"

const regular = new URL("../fonts/geist-400.ttf", import.meta.url).pathname
const font = (family: string): Text.Font => ({ family, size: 14 })
const fonts = (paths: Record<string, string>) =>
  Effect.provide(Effect.service(Text.Fonts), Layer.provide(FontFiles.layer(paths), files))

it.effect("measures a family from its file's tables and inlines the file", () =>
  Effect.gen(function*() {
    const f = yield* fonts({ Brand: regular })
    const table = yield* f.table(font("Brand"))
    expect(table.unitsPerEm).toBe(1000)
    expect(table.ascent).toBeGreaterThan(0)
    expect(table.advance(0x57)).toBeGreaterThan(table.advance(0x69))
    expect((yield* f.inline(font("Brand"))).src).toMatch(/^data:font\/ttf;base64,AAEAAA/)
  }))

it.effect("measures and embeds other families as the bundled default face", () =>
  Effect.gen(function*() {
    const f = yield* fonts({ Brand: regular })
    expect(yield* f.table(font("Other"))).toBe(Text.builtin)
    expect((yield* f.inline(font("Other"))).src).toMatch(/^data:font\/woff2;base64,/)
  }))

it.effect("refuses a WOFF file and a file that is no font", () =>
  Effect.gen(function*() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fontfiles-"))
    fs.writeFileSync(path.join(dir, "a.woff2"), new Uint8Array([0x77, 0x4f, 0x46, 0x32, ...new Array(40).fill(0)]))
    fs.writeFileSync(path.join(dir, "b.ttf"), new Uint8Array(40))
    const woff = yield* Effect.flip(fonts({ A: path.join(dir, "a.woff2") }))
    expect(woff).toMatchObject({ _tag: "FontError", family: "A" })
    expect(woff.reason).toMatch(/WOFF/)
    expect((yield* Effect.flip(fonts({ B: path.join(dir, "b.ttf") }))).reason).toMatch(/not a TrueType/)
  }))
