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

`effect` (~4.2.2) is a peer dependency.

## Entries

- `@effect-diagram/layout/Layout`
- `@effect-diagram/layout/Solver`: the interface of a layout solver, and the errors one fails with
- `@effect-diagram/layout/Track`
- `@effect-diagram/layout/Elk`: ELK (elkjs) as a layout solver, in process or behind a worker the host makes

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/scene`, and `effect`.

`elkjs` is an optional peer dependency, used only by `@effect-diagram/layout/Elk` and loaded only when an ELK layer is
built; no other entry imports it. Install it to use that entry:

```sh
bun add elkjs
```

## License

MIT. elkjs, which `@effect-diagram/layout/Elk` loads when you install it, is licensed EPL-2.0 OR GPL-3.0-or-later
(the Eclipse Public License 2.0, with the GPL as a secondary licence); it is not bundled here.
