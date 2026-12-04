# Releasing

`effect-diagram` (the workspace's `packages/effect-diagram`) is released by `.github/workflows/publish.yml`. The
workflow runs on a `v<version>` tag that is on `main`. It runs `bun run ready`, packs the package with `bun pm pack`,
checks the archive in a clean project (`bun bench/gates/packed.ts --tarball <archive>`), and publishes the archive it checked through npm trusted publishing. There's no npm token,
and npm signs the release's provenance. CI never publishes, and preparing or testing a release doesn't authorize
publishing, tagging or changing account settings.

## The first release

npm trusts a workflow only for a name that exists, so the first version is published by hand, from the npm account
that will own the package. It's the archive `bun run check-packed` checked:

```sh
bun install --frozen-lockfile
bun run ready
(cd packages/effect-diagram && bun pm pack --destination ../..)
bun bench/gates/packed.ts --tarball effect-diagram-0.1.0-beta.0.tgz
npm publish effect-diagram-0.1.0-beta.0.tgz --tag beta
```

npm points `latest` at a name's first version, so `latest` stays on `0.1.0-beta.0` until a plain `x.y.z` release, and
`beta` moves with each prerelease.

Then, once, in npm's and GitHub's settings:

1. **Trust the workflow on npm.** Open the package's **Settings → Trusted publishing** on npmjs.com, choose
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

3. **Close the token path.** Set the package's **Publishing access** to "Require two-factor authentication and
   disallow tokens".

## Peer ranges

- **`effect` is `~4.2.0`:** 4.2's patch releases from the one the package is tested on, and never 4.3. Effect 4 marks
  some of the modules the package uses as unstable, Effect UI (`effect/ui`, behind `effect-diagram/ui`) among them,
  and a minor release may change them. Widen it in the release
  that is checked against the next minor.
- **`@effect/platform-bun` is a dependency** (`~4.2.0`, with `effect`): the bin imports it first, so a bare
  `bunx effect-diagram` needs it installed with the package, as `@effect/docgen` lists its runtime,
  `@effect/platform-node` (the user's ruling U-aligned, 2026-12-03).
- **`@resvg/resvg-wasm` is an optional peer** (`^2.6.2`, 2.5 MB of WASM): only PNGs need it, and without it a PNG
  fails with an error that names the package to install. check-packed runs the bin with nothing but `effect`
  installed and checks both.

## Cut a release

1. Set the new version in `package.json` and in `VERSION` in `src/types/Info.ts`: the info diagram draws it, and
   `test/types/info.test.ts` holds the two the same. The info diagram's drawings move with it, so write them again
   and commit them with the version:

   ```sh
   UPDATE_DRAWN=1 UPDATE_ROOMS=1 bun x vitest run test/Drawn.test.ts
   bun run elements --check
   ```

   A version of another length changes the bytes `bun run elements --check` holds: move `bench/ui/elements.json`'s
   bytes in the same commit, and say why in its note.

2. Once that's on `main`, tag it and push the tag:

   ```sh
   git fetch origin
   git tag v0.1.0-beta.1 origin/main
   git push origin v0.1.0-beta.1
   ```

3. Dry run, then publish:

   ```sh
   gh workflow run publish.yml --ref v0.1.0-beta.1
   gh workflow run publish.yml --ref v0.1.0-beta.1 -f dry-run=false
   ```

   The dry run checks the tag, runs `bun run ready`, packs, checks the archive in a clean project, and runs
   `npm publish --dry-run`. With `dry-run=false` the publish job then waits for approval in the `npm` environment
   and publishes the archive the build job checked.

A prerelease `x.y.z-alpha.N`, `-beta.N` or `-rc.N` goes to the dist-tag of that name, and only a plain `x.y.z` goes
to `latest`. A version already on npm is skipped, so dispatching the same tag again finishes an interrupted release.
A published version can't be replaced: fix a bad one with a new version.
