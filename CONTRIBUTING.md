# Contributing to this project

Feel free to contribute to this project doing pull requests. But first, discuss about it through issues, pull request's description, or Discord.

Please note we have a [code of conduct](https://github.com/NoxFly/canvas/blob/main/CODE_OF_CONDUCT.md), please follow it in all your interactions with the project.

## Pull Request process

1. Ensure you didn't removed any useful tool in your pull request that could create issues or similar things.
1. Update the README.md to let people known which features you added / which issues you fixed.
1. Make sure `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass (the CI runs them).
1. Don't harass anyone for your pull request, wait until approved.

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
