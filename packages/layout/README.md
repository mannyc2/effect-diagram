# @effect-diagram/layout

Graph and track layout: layered, tree, grid, radial, stress and manual engines, edge routing, and layouts that keep
their places.

It is the `layout` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Layout` and
`@effect-diagram/layout/Layout` are the same module.

## Install

```sh
bun add @effect-diagram/layout@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/layout/Layout`
- `@effect-diagram/layout/Track`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, and `effect`.

## License

MIT.
