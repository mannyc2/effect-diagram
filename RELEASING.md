# Releasing

`effect-diagram` and `effect-diagram-cli` (the workspace's `packages/effect-diagram`, the library, and
`packages/effect-diagram-cli`, the command on Bun) are released together, at one version, by
`.github/workflows/publish.yml`: the command pins the library at its own version. The workflow runs on a
`v<version>` tag that is on `main`. It runs `bun run ready`, packs each package with `bun pm pack`, checks the archives
in a clean project (`bun bench/gates/packed.ts --tarball <library> --tarball <command>`), and publishes the archives
it checked, the library first, through npm trusted publishing. There's no npm token,
and npm signs the release's provenance. CI never publishes, and preparing or testing a release doesn't authorize
publishing, tagging or changing account settings.

## The first release

npm trusts a workflow only for a name that exists, so each name's first version is published by hand, from the npm
account that will own the packages. They're the archives `bun run check-packed` checked:

```sh
bun install --frozen-lockfile
bun run ready
(cd packages/effect-diagram && bun pm pack --destination ../..)
(cd packages/effect-diagram-cli && bun pm pack --destination ../..)
bun bench/gates/packed.ts --tarball effect-diagram-0.1.0-beta.0.tgz --tarball effect-diagram-cli-0.1.0-beta.0.tgz
npm publish effect-diagram-0.1.0-beta.0.tgz --tag beta
npm publish effect-diagram-cli-0.1.0-beta.0.tgz --tag beta
```

`effect-diagram-cli` is new in the release after 0.1.0-beta.0 (the bin was `effect-diagram`'s until then), so its
first version, whichever it is, goes up this way too.

npm points `latest` at a name's first version, so `latest` stays on `0.1.0-beta.0` until a plain `x.y.z` release, and
`beta` moves with each prerelease.

Then, once, in npm's and GitHub's settings:

1. **Trust the workflow on npm.** Open each package's **Settings → Trusted publishing** on npmjs.com, choose
   **GitHub Actions**, and enter:

   | Field                | Value            |
   | -------------------- | ---------------- |
   | Organization or user | `mannyc2`        |
   | Repository           | `effect-diagram` |
   | Workflow filename    | `publish.yml`    |
   | Environment name     | `npm`            |
   | Allowed actions      | `npm publish`    |

2. **Protect the `npm` environment.** In the repository's **Settings → Environments**, make an `npm` environment
   with the owner as a required reviewer, and its deployment branches and tags limited to the tag pattern `v*`. Only
   the publish job uses it, so a dry run is never held for approval.

3. **Close the token path.** Set each package's **Publishing access** to "Require two-factor authentication and
   disallow tokens".

## Peer ranges

- **`effect` is `~4.2.0`:** 4.2's patch releases from the one the package is tested on, and never 4.3. Effect 4 marks
  some of the modules the package uses as unstable, Effect UI (`effect/ui`, behind `effect-diagram/ui`) among them,
  and a minor release may change them. Widen it in the release
  that is checked against the next minor.
- **`@effect/platform-bun` is `effect-diagram-cli`'s dependency** (`~4.2.0`, with `effect`), and the library has
  none: the bin imports it first, so a bare `bunx -p effect-diagram-cli effect-diagram` needs it installed with the
  command, as `@effect/docgen` lists its runtime, `@effect/platform-node` (the user's ruling U-aligned, 2026-12-03).
  The library's users never install it (NOTES.md DECISIONS 1, the split).
- **`@resvg/resvg-wasm` is an optional peer** (`^2.6.2`, 2.5 MB of WASM): only PNGs need it, and without it a PNG
  fails with an error that names the package to install. check-packed runs the bin with nothing but `effect` (and
  the library it pins) installed and checks both.

## Cut a release

Steps 1 and 2 prepare a release and publish nothing. Steps 3 and 4 tag and publish: the package's owner runs
them, when they decide to.

1. Set the new version in `packages/effect-diagram/package.json`, in `packages/effect-diagram-cli/package.json`
   (the bin's `--version` reads it) and in `VERSION`
   in `packages/effect-diagram/src/types/info/draw.ts`: the info diagram draws it under its title, as
   `effect-diagram v<version>`, and says it in words (`An info diagram, drawn by effect-diagram <version>.`).
   `packages/effect-diagram/test/Info.test.ts` holds the two the same. The API report carries `VERSION`, so write it
   again and commit it with the version:

   ```sh
   bun run api --local    # packages/effect-diagram/etc/effect-diagram.api.md
   ```

   `VERSION` is package code: while the lines gate runs, the commit carries a `Step:` trailer.

2. Run every gate in one run, on the commit you mean to tag:

   ```sh
   bun bench/release.ts
   ```

   It runs `bun run ready`, `bun bench/plant.ts`, the yardstick rows `ready` does not hold (layout, each type's draw,
   the first draw and board, the hot paths, motion, dragging and what renders behind the pointer), the A/B ratios
   against 0.1.0-beta.0 (a worktree of it at `~/Documents/effect-diagram-pinned-main`, or `--pinned <path>`), the
   render audit in Chrome, and the hydration state, and writes `bench/runs/release-<time>.json` and `.md`. A full run
   took 35.2 minutes on the shared Mac (NOTES.md, "Release preparation"); its time rows are judged at their row's
   ratio of a quiet figure, so run it when the machine is quiet. A failed gate stops the release. An open target (a
   `target` row missed) and an unheld row (one no script measures) are listed for the owner to decide; neither fails
   the run. `--dry-run` lists what it would run.

3. Once that's on `main`, tag it and push the tag:

   ```sh
   git fetch origin
   git tag v0.1.0-beta.1 origin/main
   git push origin v0.1.0-beta.1
   ```

4. Dry run, then publish:

   ```sh
   gh workflow run publish.yml --ref v0.1.0-beta.1
   gh workflow run publish.yml --ref v0.1.0-beta.1 -f dry-run=false
   ```

   The dry run checks the tag against both manifests, runs `bun run ready`, packs both, checks the archives in a
   clean project, and runs `npm publish --dry-run` on each. With `dry-run=false` the publish job then waits for
   approval in the `npm` environment and publishes the archives the build job checked.

A prerelease `x.y.z-alpha.N`, `-beta.N` or `-rc.N` goes to the dist-tag of that name, and only a plain `x.y.z` goes
to `latest`. A version already on npm is skipped, so dispatching the same tag again finishes an interrupted release.
A published version can't be replaced: fix a bad one with a new version.
