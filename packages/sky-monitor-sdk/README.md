# Sky Monitor SDK Package Skeleton

This package folder is the interview-production packaging target for the monitor SDK.

Current working implementation lives in `../../src/monitor-sdk` and is already integrated with `ai-chat`.

Production packaging plan:

- Move `src/monitor-sdk` into this package.
- Build with `tsup` to emit ESM, CJS, and type declarations.
- Keep plugins tree-shakable.
- Publish only `dist`.
- Link into `ai-chat` through workspace dependency during local development.

The current skeleton exists to show the package boundary and release contract without turning this repository into a full monorepo yet.
