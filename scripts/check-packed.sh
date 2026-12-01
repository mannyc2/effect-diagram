#!/usr/bin/env bash
# The package as a consumer installs it, outside this repository: the archive `npm pack` writes, installed beside
# effect, Effect UI's snapshot and the optional peers. Every entry is imported under Node; the declarations type a
# page that draws a diagram and a board with its own card; under Bun that page checks the diagram, draws it as an SVG,
# reads Mermaid and renders the board and the still on the server; and the command line checks a file and draws it as
# a PNG.
#
#   bash scripts/check-packed.sh [the folder holding effect-diagram-<version>.tgz]
#
# With no folder it packs into a temporary one first.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
field() { node -p "require('$root/package.json').$1"; }
version=$(field version)

packages=${1:-}
if [ -z "$packages" ]; then
  packages="$work/packages"
  mkdir "$packages"
  (cd "$root" && npm pack --pack-destination "$packages" >/dev/null)
fi

mkdir "$work/consumer"
cd "$work/consumer"
printf '{ "name": "consumer", "private": true, "type": "module" }\n' > package.json
dev() { field "devDependencies['$1']"; }
bun add --silent "$packages/effect-diagram-$version.tgz" "effect@$(dev effect)" "@effect/ui@$(dev @effect/ui)" \
  "@effect/platform-bun@$(dev @effect/platform-bun)" "@resvg/resvg-js@$(dev @resvg/resvg-js)" "geist@$(dev geist)" \
  "effect-oxlint@$(dev effect-oxlint)" "typescript@$(dev typescript)"

# Every subpath but the stylesheet, under Node, which runs no TypeScript in node_modules.
node --input-type=module -e "
const exports = JSON.parse(await (await import('node:fs/promises')).readFile('node_modules/effect-diagram/package.json', 'utf8')).exports
for (const key of Object.keys(exports).filter((key) => !key.endsWith('.css'))) {
  const entry = 'effect-diagram' + key.slice(1)
  const module = await import(entry)
  if (Object.keys(module).length === 0) throw new Error(entry + ' exports nothing')
}
console.log('node: every entry imports')
"
test -f node_modules/effect-diagram/src/internal/browser/board.css

cat > draw.ts <<'EOF'
import { HtmlServer } from "@effect/ui/html"
import { Effect, Result } from "effect"
import { Svg, Type } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { Flowchart } from "effect-diagram/types"
import { Board, Still } from "effect-diagram/ui"

const order = Flowchart.make({
  title: "An order",
  nodes: { shop: { label: "Shop" }, warehouse: { label: "Warehouse" } },
  edges: [{ from: "shop", to: "warehouse", label: "sends the order" }]
})
if (Flowchart.check(order).length > 0) throw new Error("the diagram has problems")
const svg = Result.map(Type.render(Flowchart.type, order), (picture) => Svg.render(picture, { theme: "light" }))
if (Result.isFailure(svg) || !svg.success.includes("Warehouse")) throw new Error("the SVG doesn't draw the diagram")
if (Result.isFailure(Mermaid.Flowchart.decode("flowchart LR\n  a --> b"))) throw new Error("Mermaid isn't read")

// A page's own card, typed by the state the page draws, as the board's and the still's props take it.
const drawn = <S>(of: Board.Of<S>, card: Board.Card<S>, still: Still.Card<S>) => [
  Effect.runSync(HtmlServer.renderToHtml(Board.Board, { id: "order", type: of.type, state: of.state, allow: [Board.pin], card }, { budget: 0 })).html,
  Effect.runSync(HtmlServer.renderToHtml(Still.Still, { id: "still", type: of.type, state: of.state, card: still }, { budget: 0 })).html
]
const [board, shown] = drawn({ type: Flowchart.type, state: order }, () => undefined, () => undefined)
if (!board?.includes("sends the order") || !shown?.includes("Warehouse")) throw new Error("the board doesn't draw the diagram")
console.log("bun: drew the SVG, the board and the still")
EOF
cat > tsconfig.json <<'EOF'
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM"],
    "types": [],
    "strict": true,
    "exactOptionalPropertyTypes": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "files": ["draw.ts"]
}
EOF
node_modules/.bin/tsc -p .
echo "tsc: the page types against the declarations"
bun draw.ts

printf 'flowchart LR\n  shop --> warehouse\n' > order.mmd
bunx effect-diagram check order.mmd
bunx effect-diagram draw order.mmd -o order.png
test -s order.png
