/** The files of this package and its peers, read for real, for the engines that need them; each read is noted. */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import { readFile } from "node:fs/promises"

/** A failure of the file system on `file`. */
export const broken = (method: string, file: string) =>
  PlatformError.systemError({ _tag: "NotFound", module: "FileSystem", method, pathOrDescriptor: file })

/** The files as a platform gives them; `more` stands in for the rest of the file system, or for some of these. */
export const packageFiles = (more: Partial<FileSystem.FileSystem> = {}) => {
  const read: Array<string> = []
  const bytes = (file: string) =>
    Effect.tryPromise({ try: () => readFile(file), catch: () => broken("readFile", file) })
  const layer = Layer.merge(
    FileSystem.layerNoop({
      readFile: (file) =>
        Effect.suspend(() => {
          read.push(file)
          return bytes(file)
        }),
      ...more
    }),
    Path.layer
  )
  return { bytes, read, layer }
}
