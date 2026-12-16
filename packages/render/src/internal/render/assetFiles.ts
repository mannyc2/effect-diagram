/** Pictures from files under a folder: `Assets.layerFiles`, the one layer that reads through `FileSystem` and `Path`. */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Assets, make, refuse } from "./assets.ts"

const decoded = /*#__PURE__*/ Schema.decodeEffect(Schema.StringFromUriComponent)

/**
 * Pictures from files under `root`: an `asset:` id and a relative address both name a file there (its query and
 * fragment dropped, `%` escapes decoded). An address that leaves the folder, through `..` or a link, is refused, and so
 * is a web address: this layer reads no network.
 * @stability unstable
 */
export const layerFiles = (root: string): Layer.Layer<Assets, never, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    Assets,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const home = path.resolve(root)
      /** Whether `file` is `base` or inside it: a parent step (`..` alone, or `../`) leaves it; `..x.png` does not. */
      const under = (file: string, base: string) => {
        const rel = path.relative(base, file)
        const up = rel === ".." || String.startsWith(rel, "../") || String.startsWith(rel, "..\\")
        return !(up || path.isAbsolute(rel))
      }
      return yield* make((href) =>
        Effect.gen(function*() {
          if (/^https?:/i.test(href)) return yield* refuse(href, "layerFiles reads files, not web addresses")
          const name = yield* Effect.mapError(
            decoded(String.replace(String.replace(href, /^asset:/i, ""), /[?#].*$/, "")),
            () => refuse(href, "its % escapes do not decode")
          )
          const file = path.join(home, name)
          if (!under(file, home)) return yield* refuse(href, "it leaves the assets folder")
          const fail = (e: { readonly message: string }) => refuse(href, e.message)
          const [real, realHome] = yield* Effect.mapError(
            Effect.all([fs.realPath(file), fs.realPath(home)], { concurrency: 2 }),
            fail
          )
          if (!under(real, realHome)) return yield* refuse(href, "it links outside the assets folder")
          return yield* Effect.mapError(fs.readFile(real), fail)
        })
      )
    })
  )
