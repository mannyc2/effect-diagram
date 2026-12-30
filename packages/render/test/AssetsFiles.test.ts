/**
 * `Assets.layerFiles` over a disk of the test's own, a table of files and links: which file an address names, and that
 * none outside the folder is read. The whole library's `Image` test asks the same of a real disk.
 */
import * as Assets from "@effect-diagram/render/Assets"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { pngOf } from "./pictures.ts"

/** Each file by where it is, and the width its picture says: 2 high, so no two read alike. */
const FILES: Readonly<Record<string, number>> = {
  "/site/assets/logo.png": 11,
  "/site/assets/art/a cat.png": 12,
  "/site/assets/..x.png": 13,
  "/site/secret.png": 15,
  "/site/assets-old/logo.png": 16
}

/** Each link, and the file it leads to. */
const LINKS: Readonly<Record<string, string>> = {
  "/site/assets/alias.png": "/site/assets/logo.png",
  "/site/assets/out.png": "/site/secret.png",
  "/site/linked": "/site/assets"
}

/** The service over the folder `root`, and every file it read. */
const over = (root: string) => {
  const read: Array<string> = []
  const none = (method: string, path: string) =>
    PlatformError.systemError({ _tag: "NotFound", module: "FileSystem", method, pathOrDescriptor: path })
  const disk = FileSystem.layerNoop({
    realPath: (path) => {
      const real = LINKS[path] ?? String.replace(path, /^\/site\/linked\//, "/site/assets/")
      return real in FILES || real === "/site/assets" ? Effect.succeed(real) : Effect.fail(none("realPath", path))
    },
    readFile: (path) => {
      const width = FILES[path]
      read.push(path)
      return width === undefined ? Effect.fail(none("readFile", path)) : Effect.succeed(pngOf(width, 2))
    }
  })
  return { read, layer: Assets.layerFiles(root).pipe(Layer.provide(Layer.merge(disk, Path.layer))) }
}

/** The width of the picture at an address, or why there is none; and what was read for it. */
const at = (href: string, root = "/site/assets") => {
  const { layer, read } = over(root)
  return Effect.gen(function*() {
    const assets = yield* Assets.Assets
    const found = yield* Effect.match(assets.probe(href), {
      onFailure: (e): number | string => e.reason,
      onSuccess: (size) => size.width
    })
    return [found, read]
  }).pipe(Effect.provide(layer))
}

describe("Assets.layerFiles", () => {
  const found: ReadonlyArray<readonly [string, string, number]> = [
    ["an asset's id", "asset:logo.png", 11],
    ["an asset's id in capitals", "ASSET:logo.png", 11],
    ["a relative address", "art/a%20cat.png", 12],
    ["an address with a query", "logo.png?v=2", 11],
    ["an address with a fragment", "logo.png#top", 11],
    ["an address that goes out of a folder within", "art/../logo.png", 11],
    ["an address from the root, which is the folder", "/logo.png", 11],
    ["a name that only starts with two dots", "asset:..x.png", 13],
    ["a link that stays in the folder", "alias.png", 11]
  ]
  for (const [what, href, width] of found) {
    it.effect(`reads the file of ${what}`, () =>
      Effect.gen(function*() {
        const file = Array.filter(Record.toEntries(FILES), ([, w]) => w === width)
        expect(yield* at(href)).toEqual([width, Array.map(file, ([path]) => path)])
      }))
  }

  it.effect("reads under a folder that is itself a link", () =>
    Effect.gen(function*() {
      expect(yield* at("logo.png", "/site/linked")).toEqual([11, ["/site/assets/logo.png"]])
    }))

  const refused: ReadonlyArray<readonly [string, string, string]> = [
    ["the folder's own parent", "..", "it leaves the assets folder"],
    ["a file beside the folder", "../secret.png", "it leaves the assets folder"],
    [
      "a file beside the folder, its step out written in escapes",
      "asset:%2e%2e%2fsecret.png",
      "it leaves the assets folder"
    ],
    ["a folder whose name starts as this one's", "../assets-old/logo.png", "it leaves the assets folder"],
    ["a link that leads out", "out.png", "it links outside the assets folder"],
    ["a web address", "https://a.test/logo.png", "layerFiles reads files, not web addresses"],
    ["a web address in capitals", "HTTP://a.test/logo.png", "layerFiles reads files, not web addresses"],
    ["an address whose escapes do not decode", "a%zz.png", "its % escapes do not decode"]
  ]
  for (const [what, href, reason] of refused) {
    it.effect(`reads nothing for ${what}`, () =>
      Effect.gen(function*() {
        expect(yield* at(href)).toEqual([reason, []])
      }))
  }

  it.effect("says what the disk says of a file that is not there", () =>
    Effect.gen(function*() {
      const [reason] = yield* at("gone.png")
      expect(reason).toMatch(/NotFound.*gone\.png/)
    }))

  it.effect("reads a file once for one address, however often it is asked", () =>
    Effect.gen(function*() {
      const { layer, read } = over("/site/assets")
      yield* Effect.gen(function*() {
        const assets = yield* Assets.Assets
        yield* assets.resolve("logo.png")
        yield* assets.probe("logo.png")
        yield* assets.resolve("logo.png")
      }).pipe(Effect.provide(layer))
      expect(read).toEqual(["/site/assets/logo.png"])
    }))
})
