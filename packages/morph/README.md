# @effect-diagram/morph

Stateless interpolation shared by motion and drag: curves, non-snapping springs, an N-way blend of scenes and a
seekable transition between two.

It is the `morph` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Morph` and
`@effect-diagram/morph/Morph` are the same module.

## Install

```sh
bun add @effect-diagram/morph@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/morph/Curve`
- `@effect-diagram/morph/Morph`
- `@effect-diagram/morph/Spring`
- `@effect-diagram/morph/Transition`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/scene`, and `effect`.

## License

MIT.
