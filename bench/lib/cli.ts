/** CLI argument and local config helpers shared across bench scripts. */
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { ROOT } from "./workspace.ts"

/** Value following `--name` in `argv`, or `undefined`. */
export const flag = (name: string, argv: ReadonlyArray<string> = process.argv.slice(2)): string | undefined => {
  const at = argv.indexOf(name)
  return at >= 0 ? argv[at + 1] : undefined
}

/** Whether `--name` appears in `argv`. */
export const hasFlag = (name: string, argv: ReadonlyArray<string> = process.argv.slice(2)): boolean =>
  argv.includes(name)

/** Resolves a path after expanding a leading `~` to the user's home directory. */
export const home = (p: string): string => path.resolve(p.replace(/^~(?=\/|$)/, os.homedir()))

/** Reads optional gitignored `bench/local.json`, or `{}` when absent. */
export const localConfig = (root = ROOT): Record<string, string | undefined> => {
  const file = path.join(root, "bench/local.json")
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {}
}
