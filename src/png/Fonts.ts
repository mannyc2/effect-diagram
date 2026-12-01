/**
 * A host's font read from its files: `fromFiles` reads each face's file through Effect's FileSystem, as `FontFile`
 * reads a font, and provides the font they make as `Font.Current`, so a drawer made under it measures words by the
 * files' own widths and a PNG sets them in the same files. It's how the command line's `--font` and the MCP server's
 * `--fonts` give a font, and where a file can't be read, the font fails, by its path.
 *
 * @since 0.1.0
 */
import { Effect, FileSystem, Layer, Schema } from "effect"
import { Font } from "effect-diagram"
import * as FontFile from "./FontFile.ts"

/**
 * A font that couldn't be read from its files, in words that name the file: it isn't there, it's no font file this
 * reads, or the faces name no regular one or one face twice. What the file system threw, where it did, is its cause.
 *
 * @stability unstable
 * @category errors
 * @since 0.1.0
 */
export class FontFailed extends Schema.TaggedError<FontFailed>()("FontFailed", { message: Schema.String, cause: Schema.Defect() }) {}

/** A face's file read as its table of widths, or the failure that names it. */
const tableIn = /* @__PURE__ */ Effect.fnUntraced(function*(face: FontFile.Face): Effect.fn.Return<Font.Table, FontFailed, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem
  const file = yield* Effect.mapError(fs.readFile(face.path), (cause) => FontFailed.make({ message: `No font file can be read at ${face.path}: ${cause.message}`, cause }))
  return yield* Effect.fromResult(FontFile.tableOf(file, { weight: face.weight })).pipe(
    Effect.mapError((why) => FontFailed.make({ message: `${face.path} can't be read as a font: ${why}`, cause: undefined }))
  )
})

/**
 * The font the faces given make, provided as `Font.Current`: its family and its code's as the files' name tables name
 * them, its words measured by their widths and kerning, a weight between the regular face's and the bold one's between
 * theirs, and its files, by their paths, for a PNG. Its faces name its regular one, and each face once; with no faces,
 * it provides nothing, and the font is the one provided around it.
 *
 * @stability unstable
 * @category layers
 * @since 0.1.0
 */
export const fromFiles = (faces: ReadonlyArray<FontFile.Face>): Layer.Layer<never, FontFailed, FileSystem.FileSystem> =>
  faces.length === 0 ? Layer.empty : Layer.effect(Font.Current)(Effect.gen(function*() {
    const twice = faces.find((face, index) => faces.findIndex((each) => each.role === face.role) !== index)
    if (twice !== undefined) return yield* FontFailed.make({ message: `The faces name ${twice.role} twice, the second at ${twice.path}: give each face once`, cause: undefined })
    const regular = faces.find((face) => face.role === "regular")
    if (regular === undefined) {
      const named = faces.map((face) => `${face.role}=${face.path}`).join(", ")
      return yield* FontFailed.make({ message: `The faces name no regular one, only ${named}: a font's words are set in its regular face`, cause: undefined })
    }
    // Each role is named once at most, so the tables of a role's faces are one or none.
    const tablesAs = (role: FontFile.Face["role"]) => Effect.forEach(faces.filter((face) => face.role === role), (face) => tableIn(face))
    const { words, bold: [bold], mono: [mono] } = yield* Effect.all(
      { words: tableIn(regular), bold: tablesAs("bold"), mono: tablesAs("mono") },
      { concurrency: "unbounded" }
    )
    return Font.make({ family: words.family, mono: mono?.family, measure: Font.table({ regular: words, bold, mono }), files: [...new Set(faces.map((face) => face.path))] })
  }))
