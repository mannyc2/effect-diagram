/** Reads the documented Mermaid corpus directly from `packages/effect-diagram/test/corpus/*-docs.json`. */
import * as fs from "node:fs"
import * as path from "node:path"
import type { Corpus } from "../probe.ts"
import { ROOT } from "./workspace.ts"

export const CORPUS_DIR = path.join(ROOT, "packages/effect-diagram/test/corpus")

export const loadCorpus = (dir = CORPUS_DIR): Corpus => {
  const files: Record<string, ReadonlyArray<string>> = {}
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith("-docs.json")).sort()) {
    files[file] = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as ReadonlyArray<string>
  }
  return { files }
}
