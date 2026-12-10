# @effect-diagram/scale

D3-style scales with no DOM: linear, log, time, band and point, with calendar-aware ticks thinned to the width they get.

It is the `scale` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Scale` and
`@effect-diagram/scale/Scale` are the same module.

## Install

```sh
bun add @effect-diagram/scale@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/scale/Scale`
- `@effect-diagram/scale/Time`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, and `effect`.

## License

MIT.
