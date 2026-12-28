# Releasing

Every package under `packages/`, and the command under `apps/cli`, is released together, at one version, by
`.github/workflows/publish.yml`: the library's groups (`packages/<group>`, published as `@effect-diagram/<group>`, one
per group of docs/layout.md), `effect-diagram` (`packages/effect-diagram`, the umbrella that re-exports them at the
paths it always had) and `effect-diagram-cli` (`apps/cli`, the command on Bun). Each pins the packages of the workspace
it depends on at its own version. The workflow runs on a `v<version>` tag that is on `main`. It runs `bun run ready`,
builds every package, packs each with `bun pm pack`, checks the archives in a clean project
(`bun bench/gates/packed.ts --tarball <archive>`, once per package), and publishes the archives it checked in
dependency order (`bun bench/release/packages.ts` lists it), through npm trusted publishing. There's no npm token,
and npm signs the release's provenance. CI never publishes, and preparing or testing a release doesn't authorize
publishing, tagging or changing account settings.

## The first release

npm trusts a workflow only for a name that exists, so each name's first version is published by hand, from the npm
account that will own the packages: the `@effect-diagram` scope first (an npm organization of that name), then the
archives `bun run check-packed` checks, in dependency order. `@effect-diagram/cli` and `effect-diagram-cli` pack to
the same file name, so each package packs into a folder of its own:

```sh
bun install --frozen-lockfile
bun run ready
bun bench/build.ts
mkdir packs && bun bench/release/packages.ts > packs/order.txt
# bun publish wants a package.json where it runs, even to publish an archive: a placeholder, never published.
printf '{ "name": "release-packs", "private": true }\n' > packs/package.json
# Each line's folder is from the root (packages/<group>, apps/cli), so each archive lands in packs/<that folder>.
while read -r dir name version; do
  mkdir -p "packs/$dir" && (cd "$dir" && bun pm pack --ignore-scripts --destination "../../packs/$dir")
done < packs/order.txt
bun bench/gates/packed.ts $(for t in packs/*/*/*.tgz; do printf -- '--tarball %s ' "$t"; done)
# The list on fd 3: bun publish reads stdin when npm's 2FA asks to open the browser, and would swallow it.
cd packs && while read -r dir name version <&3; do
  bun publish --access public --tag beta --tolerate-republish "$dir"/*.tgz
done 3< order.txt
```

`effect-diagram-cli` is new in the release after 0.1.0-beta.0 (the bin was `effect-diagram`'s until then), and so are
the `@effect-diagram/*` packages (the library was one package until then). `effect-diagram` isn't on npm either: on
2026-12-12 the registry had none of the 17 names, so 0.1.0-beta.1 is every name's first version and goes up this way.
A version published by hand carries no provenance (npm signs it only from a CI run), so the hand publish is
`bun publish`, which asks for none; the workflow's publishes after it are signed.

`@effect-diagram/morph` is new after 0.1.0-beta.2 (curves, springs, blends and transitions were motion's until then), so it
is the 18th name, and on 2026-12-17 the registry did not have it (the other 17 were at 0.1.0-beta.2). It is the one a
release must publish by hand first, and then trust (item 1 below). Publish only its archive: the loop above over
every name would put the other 17 up by hand too, with no provenance. After packing as above:

```sh
cd packs && grep ' @effect-diagram/morph ' order.txt > first.txt
while read -r dir name version <&3; do
  bun publish --access public --tag beta --tolerate-republish "$dir"/*.tgz
done 3< first.txt
```

npm points `latest` at a name's first version, so `latest` stays on `0.1.0-beta.1` until a plain `x.y.z` release, and
`beta` moves with each prerelease.

Then, once, in npm's and GitHub's settings:

1. **Trust the workflow on npm, on the day of the first workflow release.** npm drops a trust that hasn't published
   within 2 days of being made ("Trusted publisher configuration expiry" in npm's trusted publishing docs), so make
   them once the release's tag is pushed (step 3 of the release, below) and before the publish is dispatched (step
   4). Open each package's **Settings → Trusted publishing** on npmjs.com, choose **GitHub Actions**, and enter:

   | Field                | Value            |
   | -------------------- | ---------------- |
   | Organization or user | `mannyc2`        |
   | Repository           | `effect-diagram` |
   | Workflow filename    | `publish.yml`    |
   | Environment name     | `npm`            |
   | Allowed actions      | `npm publish`    |

   Or all 18 from a terminal, from the repository's root. `npm trust` needs npm 11.15.0 or later for
   `--allow-publish`, so this runs npm 11 through `bunx`, whatever npm is installed. Without `--allow-publish` a
   trust made after 2026-09-03 allows only `npm stage publish`, and the workflow's `npm publish` fails. npm asks for
   2FA only when it runs in a terminal (from a script or a pipe it fails with `EOTP`), and after the first approval
   it offers to skip 2FA for 5 minutes, which covers the rest:

   ```sh
   # The list on fd 3, so npm's 2FA prompt reads the terminal.
   while read -r dir name version <&3; do
     bunx npm@11 trust github "$name" --repo mannyc2/effect-diagram --file publish.yml --env npm \
       --allow-publish --yes || break
   done 3< <(bun bench/release/packages.ts)
   ```

   npm doesn't check a trust when it's made, so a typo shows only when the workflow publishes;
   `bunx npm@11 trust list <name>` shows what one holds. A name has one trust: `bunx npm@11 trust revoke --id <id>
   <name>` removes it so it can be made again.

2. **Protect the `npm` environment.** In the repository's **Settings → Environments**, make an `npm` environment
   with the owner as a required reviewer, and its deployment branches and tags limited to the tag pattern `v*`. Only
   the publish job uses it, so a dry run is never held for approval. (Done 2026-12-12.)

3. **Close the token path.** Set each package's **Publishing access** to "Require two-factor authentication and
   disallow tokens", or run `bunx npm@11 access set mfa=publish "$name"` in the same loop, in a terminal. Unlike the
   trusts it doesn't expire, so it can be done any day. The workflow's publishes aren't affected: npm trusts it
   through GitHub's OIDC token, not an npm token.

## Peer ranges

- **`effect` is `~4.2.2`:** 4.2's patch releases from the one the package is tested on, and never 4.3. Effect 4 marks
  some of the modules the package uses as unstable, and Effect UI (`effect/ui`, behind `effect-diagram/ui`) as
  experimental since 4.2.1, and a minor release may change them. Widen it in the release
  that is checked against the next minor.
- **`@effect/platform-bun` is `effect-diagram-cli`'s dependency** (`~4.2.2`, with `effect`), and the library has
  none: the bin imports it first, so a bare `bunx -p effect-diagram-cli effect-diagram` needs it installed with the
  command, as `@effect/docgen` lists its runtime, `@effect/platform-node` (the user's ruling U-aligned, 2026-12-03).
  The library's users never install it (docs/archive/NOTES.md DECISIONS 1, the split).
- **`@resvg/resvg-wasm` is an optional peer of `@effect-diagram/render`** (`^2.6.2`, 2.5 MB of WASM), and of no
  other package: only PNGs need it, and without it a PNG fails with an error that names the package to install.
  check-packed runs the bin with nothing but `effect` (and the packages it pins) installed and checks both, then adds
  the optional peers and draws a PNG.

## Cut a release

Steps 1 and 2 prepare a release and publish nothing. Steps 3 and 4 tag and publish: the package's owner runs
them, when they decide to.

1. Set the new version in every `packages/*/package.json`, in `apps/cli/package.json` (the bin's `--version` reads
   it), in `VERSION` in `packages/types/src/types/info/draw.ts` (the info diagram draws it under its title as
   `effect-diagram v<version>` and says it in words; `packages/effect-diagram/test/Types.test.ts` holds the two the
   same), and in `VERSION` in `packages/agent/src/internal/agent/mcp.ts` (re-exported as `Agent.VERSION`, what the MCP
   server reports in `serverInfo`; `packages/effect-diagram/test/Agent.test.ts` holds `Agent.VERSION` and
   `Agent.mcp().version` to `packages/agent/package.json`). Then refresh the version-bearing docs data and snapshots:
   regenerate `apps/docs/examples/data/mcp-client-config.session.json` with
   `bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts` (checked by
   `apps/docs/test/code/bin.test.ts`) and update the docs snapshots (`apps/docs/test/snapshots/info-version.*.txt` and
   `mcp-client-config.*.txt`) with `bun run test --project docs -u`. Run `bun install` so `bun.lock`'s workspace
   entries carry the new version (`--frozen-lockfile` does not catch a stale one), and give `CHANGELOG.md`'s heading
   the version and date. Nothing else in the repository holds the version: `docs/MIGRATING.md` and `CHANGELOG.md`
   name 0.1.0-beta.2 as the release they move from, and stay. Each manifest's `publishConfig.tag` (`beta`) can stay:
   the workflow passes `--tag` from the tag's name, and npm does not read `publishConfig.tag` from an archive. To
   review the public surface the release ships, write the API reports (nothing commits them; diff them against a run
   on the last release's tag):

   ```sh
   bun run api            # bench/runs/api/<name>.api.md: the umbrella's and each group's, 17 reports
   ```

   `effect-diagram-cli` is a bin with no `exports`, so it has no report.

2. Run every gate in one run, on the commit you mean to tag:

   ```sh
   bun bench/release.ts
   ```

   It runs seven stages: `ready` (`bun run ready`; `READY_WORKERS=<n>` caps vitest's workers on a shared machine),
   `yardstick` (the rows `ready` does not hold: layout, each type's draw, the first draw and board, the hot paths and
   motion), `drag` and `behind` (dragging, and what renders behind the pointer, on chains of 100 and 500 nodes),
   `character` (a frame of the docs character), `audit` (the render audit in Chrome) and `hydration` (the board's
   hydration state). It writes `bench/runs/release-<time>.json` and `.md`. `--only` and `--skip` take stage names,
   `--quick` makes a smoke run, and `--dry-run` lists what it would run. Chrome is found at macOS's app or at
   `/usr/bin/google-chrome` (or `chromium`) on Linux, unless `--chrome` or `bench/local.json` names it. Without it the
   audit is skipped.

   Its time rows are judged at their row's ratio of a quiet figure, and those figures were measured on the owner's
   Mac. Run it when the machine is quiet. On another machine, run the same stages on the last release's tag, in a
   worktree, back to back with this one, to tell a slower machine from a slower library. A failed gate stops the
   release. An open target (a `target` row missed) and an unheld row (one no script measures) are listed for the owner
   to decide, and neither fails the run.

3. Once that's on `main`, tag it and push the tag:

   ```sh
   git fetch origin
   git tag v2.0.0 origin/main
   git push origin v2.0.0
   ```

4. Dry run, then publish:

   ```sh
   gh workflow run publish.yml --ref v2.0.0
   gh workflow run publish.yml --ref v2.0.0 -f dry-run=false
   ```

   The dry run checks the tag against every manifest, runs `bun run ready`, packs every package, checks the archives
   in a clean project, and runs `npm publish --dry-run` on each, in dependency order. With `dry-run=false` the publish
   job then waits for approval in the `npm` environment and publishes the archives the build job checked. The first
   release through the workflow needs npm's trusts made first, the same day ("The first release", item 1): the dry
   run doesn't use them, so a missing or wrong one shows only in the publish job.

A prerelease `x.y.z-alpha.N`, `-beta.N` or `-rc.N` goes to the dist-tag of that name, and only a plain `x.y.z` goes
to `latest`. A version already on npm is skipped, so dispatching the same tag again finishes an interrupted release.
A published version can't be replaced: fix a bad one with a new version.
