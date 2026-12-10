# @effect-diagram/cli

The effect-diagram command, with no platform code: effect-diagram-cli runs it on Bun.

It is the `cli` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02), published
on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Cli` and
`@effect-diagram/cli/Cli` are the same module.

## Install

```sh
bun add @effect-diagram/cli@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/cli/Cli`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/layout`,
`@effect-diagram/render`, `@effect-diagram/motion`, `@effect-diagram/core`, `@effect-diagram/agent`, and `effect`.

## License

MIT.
