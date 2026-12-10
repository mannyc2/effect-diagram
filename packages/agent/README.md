# @effect-diagram/agent

The agent verbs (guide, check, draw, edit, diff, moves) as an effect/ai toolkit and an MCP server, over the types a host
gives.

It is the `agent` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Agent` and
`@effect-diagram/agent/Agent` are the same module.

## Install

```sh
bun add @effect-diagram/agent@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/agent/Agent`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/render`,
`@effect-diagram/drag`, `@effect-diagram/core`, and `effect`.

## License

MIT.
