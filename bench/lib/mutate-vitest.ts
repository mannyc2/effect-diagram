/**
 * The vitest config of one `bun run mutate` run (bench/mutate.ts): the workspace's own (vitest.config.ts) and, for a
 * mutant's run, the mutant served in place of its module's file, the run's test files started in the order given, and
 * the first failure ending the run; for the clean run, every module of `packages/*\/src` served with its statements'
 * hits (bench/lib/mutate-cover.ts) and a setup file that writes each test file's. Vitest's cache stays in the run's
 * scratch folder. Each run's folder holds a config of two lines that calls `mutantConfig` with its setup
 * (bench/lib/mutate-run.ts writes it), so a mutant reaches vitest only through vite's `load` hook: the file in the
 * workspace is never written.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"
import ts from "typescript-5.9"
import type { Plugin } from "vitest/config"
import { mergeConfig } from "vitest/config"
import { BaseSequencer, type TestSpecification } from "vitest/node"
import workspace from "../../vitest.config.ts"
import { instrument } from "./mutate-cover.ts"

/** A mutant: the module it replaces, as an absolute path, and its text. */
export interface Served {
  readonly target: string
  readonly source: string
}

/** What a run's config is made of. */
export interface Setup {
  /** The workspace's root. */
  readonly root: string
  /** The mutant served, or none for the clean run. */
  readonly mutant: Served | null
  /** The clean run's folder of hits. */
  readonly hits: string | null
  /** Test files, as absolute paths, in the order they start; any other file after them, in vitest's order. */
  readonly order: ReadonlyArray<string>
  /** Vite's cache folder for this run. */
  readonly cacheDir: string
}

/** The path of a vite id, without the query vite may add. */
const pathOf = (id: string): string => Array.headNonEmpty(String.split(id, "?"))

/** Serves the mutant's text for its module. */
export const mutantPlugin = (mutant: Served): Plugin => ({
  name: "effect-diagram-mutant",
  enforce: "pre",
  load: (id) => pathOf(id) === mutant.target ? mutant.source : null
})

/** Whether a module is one a mutant can be made of: a package's source, no declaration file. */
const isSource = (root: string, file: string): boolean =>
  String.startsWith(file, `${root}/packages/`) && String.includes("/src/")(file) && String.endsWith(file, ".ts") &&
  !String.endsWith(file, ".d.ts")

/** Serves each package module with its statements' hits. */
export const hitsPlugin = (root: string): Plugin => ({
  name: "effect-diagram-mutant-hits",
  enforce: "pre",
  transform: (code, id) => {
    const file = pathOf(id)
    return isSource(root, file)
      ? { code: instrument(ts, String.slice(file, root.length + 1), code), map: null }
      : null
  }
})

/** A sequencer that starts the files in `order`'s order. */
const inOrder = (order: ReadonlyArray<string>) =>
  class Ordered extends BaseSequencer {
    override sort(files: Array<TestSpecification>): Promise<Array<TestSpecification>> {
      const rank = (spec: TestSpecification): number =>
        Option.getOrElse(Array.findFirstIndex(order, (file) => file === spec.moduleId), () => order.length)
      return super.sort(files).then((sorted) => Array.sort(sorted, Order.mapInput(Order.Number, rank)))
    }
  }

/** The workspace's vitest config for one run. */
export const mutantConfig = (setup: Setup) =>
  mergeConfig(workspace, {
    root: setup.root,
    cacheDir: setup.cacheDir,
    plugins: setup.mutant === null ? [hitsPlugin(setup.root)] : [mutantPlugin(setup.mutant)],
    test: setup.hits === null
      ? { bail: 1, sequence: { sequencer: inOrder(setup.order) } }
      : { setupFiles: [`${setup.root}/bench/lib/mutate-setup.ts`], provide: { mutateHits: setup.hits } }
  })
