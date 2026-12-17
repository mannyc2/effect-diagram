# @effect-diagram/render

A scene written as SVG, drawn as PNG by resvg (an optional peer) or as frames, encoded to video through a swappable
`Video.Encoder` (including optional `Video.layerFfmpeg*` via `ChildProcessSpawner`), with an asset service for its
images.

It is the `render` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Assets` and
`@effect-diagram/render/Assets` are the same module.

## Install

```sh
bun add @effect-diagram/render@beta effect
```

`effect` (~4.2.0) is a peer dependency. `@resvg/resvg-js` and `@resvg/resvg-wasm` are optional peers: only a PNG needs
one, and without it a PNG fails with an error that names it.

## Entries

- `@effect-diagram/render/Assets`
- `@effect-diagram/render/Frames`
- `@effect-diagram/render/Png`
- `@effect-diagram/render/Svg`
- `@effect-diagram/render/Video`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, `@effect-diagram/text`, `@effect-diagram/scene`, and `effect`.

## License

MIT. The Geist fonts are under the SIL Open Font License (fonts/OFL.txt).
