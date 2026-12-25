# @effect-diagram/testing

Laws and test sessions that check a diagram type, look, engine or drag of your own.

It is the `testing` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/testing` and
`@effect-diagram/testing/testing` are the same module.

## Install

```sh
bun add @effect-diagram/testing@beta effect
```

`effect` (~4.2.2) is a peer dependency.

## Entries

- `@effect-diagram/testing/testing`
- `@effect-diagram/testing/testing/agent`
- `@effect-diagram/testing/testing/text`: the text measures alone (`fixedText`, `TestTextMetrics`)
- `@effect-diagram/testing/testing/Ecosystem` (`effect-diagram/testing/Ecosystem`): `EcosystemLaws`, the laws of the
  opt-in integrations, on a path of their own as they expose `effect/eventlog` and `effect/ai`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, `@effect-diagram/layout`, `@effect-diagram/render`, `@effect-diagram/morph`, `@effect-diagram/motion`, `@effect-diagram/drag`, `@effect-diagram/core`, `@effect-diagram/board`, `@effect-diagram/agent`, and `effect`.

## License

MIT.
