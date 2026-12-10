# @effect-diagram/text

Text measurement that is the same on a server, in a browser and in a worker: widths, wrapping, font files and the Geist
face.

It is the `text` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/FontFiles` and
`@effect-diagram/text/FontFiles` are the same module.

## Install

```sh
bun add @effect-diagram/text@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/text/FontFiles`
- `@effect-diagram/text/Text`
- `@effect-diagram/text/fonts/geist`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`effect` alone.

## License

MIT. The Geist fonts are under the SIL Open Font License (fonts/OFL.txt).
