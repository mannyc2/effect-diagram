/** The bench scripts' arguments, paths given on the command line, and the machine's optional bench/local.json. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as String from "effect/String"
import * as os from "node:os"
import * as Json from "./json.ts"
import { ROOT } from "./workspace.ts"

/** Value following `--name` in `argv`, or `undefined`. */
export const flag = (name: string, argv: ReadonlyArray<string> = Array.drop(process.argv, 2)): string | undefined =>
  Option.getOrUndefined(
    Option.flatMap(Array.findFirstIndex(argv, (arg) => arg === name), (at) => Array.get(argv, at + 1))
  )

/** Whether `--name` appears in `argv`. */
export const hasFlag = (name: string, argv: ReadonlyArray<string> = Array.drop(process.argv, 2)): boolean =>
  Array.some(argv, (arg) => arg === name)

/** A path given on the command line, resolved after a leading `~` is expanded to the user's home directory. */
export const home = Effect.fn("bench/cli/home")(function*(p: string) {
  const path = yield* Path.Path
  return path.resolve(String.replace(p, /^~(?=\/|$)/, os.homedir()))
})

/** The optional, gitignored bench/local.json, or `{}` when there is none. */
export const localConfig = Effect.fn("bench/cli/localConfig")(function*(root: string = ROOT) {
  const path = yield* Path.Path
  const found = yield* Json.readIf(path.join(root, "bench/local.json"))
  return Option.getOrElse(found, () => ({})) as Readonly<Record<string, string | undefined>>
})
