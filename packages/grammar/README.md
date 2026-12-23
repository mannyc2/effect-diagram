# @effect-diagram/grammar

Line grammars in Effect: each line described once, as it looks, is read and written by that description, with blocks,
sections, trees and problems that point at the text.

It is the `grammar` group of [effect-diagram](https://github.com/mannyc2/effect-diagram) (docs/layout.md, LAY-02),
published on its own. `effect-diagram` re-exports it at the paths it always had, so `effect-diagram/Grammar` and
`@effect-diagram/grammar/Grammar` are the same module.

## Install

```sh
bun add @effect-diagram/grammar@beta effect
```

`effect` (~4.2.0) is a peer dependency.

## Entries

- `@effect-diagram/grammar/Grammar`

Every module is free of side effects (`sideEffects: false`); `internal/` is not exported.

## Depends on

`@effect-diagram/doc`, and `effect`.

## License

MIT.
