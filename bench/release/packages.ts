/**
 * The packages a release publishes, in dependency order (a package after those it depends on, as npm must receive
 * them): one line each, its folder from the repository's root (`packages/<folder>`, or `apps/cli` for the command),
 * its name and its version. The publish workflow packs, checks and publishes in this order.
 *
 *   bun bench/release/packages.ts
 */
import * as Array from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import * as String from "effect/String"
import * as Host from "../lib/host.ts"
import { packages, ROOT } from "../lib/workspace.ts"

Host.main(Effect.gen(function*() {
  const path = yield* Path.Path
  const published = Array.filter(yield* packages(), (pkg) => pkg.json.private !== true)
  yield* Effect.forEach(
    published,
    (pkg) =>
      Console.log(
        `${Array.join(String.split(path.relative(ROOT, pkg.dir), path.sep), "/")} ${pkg.name} ${pkg.json.version}`
      ),
    { concurrency: 1, discard: true }
  )
}))
