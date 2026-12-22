# Contributing to this project

Feel free to contribute to this project doing pull requests. But first, discuss about it through issues, pull request's description, or Discord.

Please note we have a [code of conduct](https://github.com/NoxFly/canvas/blob/main/CODE_OF_CONDUCT.md), please follow it in all your interactions with the project.

## Development

The repository is a pnpm workspace: the library lives in [packages/canvas](packages/canvas), the examples gallery in [examples](examples), the documentation site in [docs](docs).

```bash
corepack enable pnpm   # once, or install pnpm globally
pnpm install
pnpm dev               # examples gallery, served by Vite against the library sources
pnpm docs:dev          # documentation site (VitePress)
pnpm build             # dist/: ESM + types, and the IIFE bundle for a classic <script> (global mode)
pnpm docs:build        # documentation site, in docs/.vitepress/dist
pnpm test              # Vitest
pnpm typecheck
pnpm lint              # Biome, blank lines around blocks, copyright headers
pnpm format            # fixes what lint reports, when it can
pnpm --filter examples visual   # visual test in Chrome, see below
```

### Visual test

[examples/visual-test.mjs](examples/visual-test.mjs) draws every scene of [examples/visual/scenes.js](examples/visual/scenes.js) with Canvas2D and with WebGL2 and compares the pixels (the images of a scene that fails go to `tmp/visual/`), checks that a lost WebGL2 context comes back, then opens the examples on WebGL2, several at once (alone for those listed in `SOLO`, which wait a lot on the GPU), and fails on an error, a shader that does not compile or what the renderer does not draw yet. The CI runs it on every pull request (the examples it touches, plus a few witnesses) and on every push to `main` (all the examples).

| Variable | Effect |
| --- | --- |
| `VISUAL_ONLY=a,b` | only these scenes, and no example |
| `VISUAL_EXAMPLES` | `all` (default); `changed`: the examples changed since `VISUAL_BASE`, committed or not, plus the witnesses listed in the script (all of them when a file the examples share changed); or a list such as `maze,notions/shapes` |
| `VISUAL_BASE` | the git ref `changed` compares to (default `origin/main`) |
| `VISUAL_JOBS` | examples open at once (default: the CPU count, from 2 to 6) |
| `VISUAL_TIMEOUT` | milliseconds a scene or an example gets before it fails (default 60000) |
| `VISUAL_KEEP=1` | writes the images of every scene, not only of those that fail |
| `VISUAL_STRICT=0` | what the WebGL renderer does not draw yet only warns |
| `CHROME_PATH` | the Chrome to use (default: the one of the machine; in CI, the one Playwright installs) |

## Pull Request process

1. Ensure you didn't removed any useful tool in your pull request that could create issues or similar things.
1. Update the guides in [docs/guide](docs/guide) and the [examples](examples) for the features you add or change.
1. Make sure `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass (the CI runs them).
1. Don't harass anyone for your pull request, wait until approved.

## Release

The CI publishes to npm ([release.yml](.github/workflows/release.yml), npm Trusted Publishing): set `version` in [packages/canvas/package.json](packages/canvas/package.json), merge, then push the matching tag from the released branch:

```sh
git tag v2.0.0
git push origin v2.0.0
```

The tag must match the version, or nothing is published. A prerelease (`2.0.0-alpha.1`) goes to the `next` dist-tag, a stable version to `latest`. The workflow then creates the GitHub release of the tag, with generated notes (marked as a prerelease for a prerelease).

## Code style

`pnpm format` applies most of these rules (Biome, plus `scripts/check-blank-lines.mjs` and `scripts/check-headers.mjs`); `pnpm lint` checks them.

- Every source file (`.ts`, `.js`, `.mjs`, `.css`) starts with the copyright header (AGPL-3.0-or-later, NoxFly), followed by a blank line; `pnpm format` adds it to new files.
- Double quotes, 4 spaces, semicolons, trailing commas in multiline literals, 120 columns.
- Always use braces for `if`, `else`, `for`, `while` and `do`, with the body on a new line.
- Leave a blank line before and after every block (control flow, functions, methods, `const f = () => { ... }`, calls taking a block callback), except at the start or end of the enclosing block.
- One statement per line.
- Explicit return types on functions and methods, and explicit visibility (`public`, `protected`, `private`) on every class member.
- At top level, prefer `export function name(...)` to `export const name = (...) =>`: stack traces show the name.
- Arrow function parameters get parentheses only when required.
- At most one ternary per statement, and none nested.
- Keep computing and returning apart: a complex expression, or a ternary, used in a `return` or as a call argument goes into a well-named `const` first. A simple `a + b` or a single plain call can stay inline.
- Prefer `interface` to `type` for object shapes.
- No non-null assertion (`!`): narrow with a guard, a default value or an error.
- File names in kebab-case.
- Comments explain why, not what.

# Issues

Ensure you follow the [code of conduct](https://github.com/NoxFly/canvas/blob/main/CODE_OF_CONDUCT.md) before submitting or answering to any issue.

Use it either to report bugs, discuss around suggestions, or any other useful stuff.
