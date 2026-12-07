# effect-diagram-cli

The `effect-diagram` command on Bun: [effect-diagram](https://github.com/mannyc2/effect-diagram#readme)'s verbs
over its 33 diagram types, in a terminal and as an MCP server.

```sh
bun add -d effect-diagram-cli@beta effect
bun add -d @resvg/resvg-wasm                               # only to write PNGs
bunx effect-diagram guide --need "who approves a refund"   # which type fits
bunx effect-diagram check flow.mmd                         # problems with their fixes; exits 1 on an error
bunx effect-diagram draw flow.mmd --png flow.png           # also --svg, --as scene, parts or words, --width, --widths
bunx effect-diagram mcp                                    # the verbs over MCP on stdio
```

The command is `effect-diagram/Cli`'s, run on `@effect/platform-bun` with every built-in type served, the default
face measured and embedded, and PNGs through resvg in WASM. `--devtools[=url]` sends traces to Effect DevTools.

MIT licensed.
