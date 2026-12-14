# AI project guidelines

`hfapi`: CLI for the Higgsfield pay-as-you-go API (`api.higgsfield.ai`).

- Key commands
  - `bun test`
  - `bun run lint`, `bun run typecheck`, `bun run format:check`, `bun run prose`

- Rules
  - Public repo: no real key, account id or local path.
  - A release is a `vX.Y.Z` tag matching `package.json`; `publish.yml` attaches the binaries.

- Iron Laws
  - State of the art AI models/harnesses need minimal guidance. Don't repeat yourself, don't babysit, don't be over-specific.
  - Only document items here when model diverges repeatedly from expected behavior. Don't document behaviors implemented without errors.
  - No journaling: code comments / documentation describe current state, they don't carry a log of their own edit history.
