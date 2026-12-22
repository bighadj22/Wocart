# What goes with each kind of change

`AGENTS.md` holds the rules. This is where the pieces of each change live.
Read only the sections you need.

## An API endpoint

In `cod-server/src/endpoints/<resource>/`; `customer-tags/` is a small, complete
example.

- `routes.ts` declares it with `defineRoute()` and a scope from `SCOPES`;
  `validation.ts` holds its input schemas.
- Handlers stay thin. A query more than one place needs goes in
  `cod-shared/queries/`.
- Its answer matches its declared OpenAPI response, reusing
  `cod-server/src/openapi/schemas.ts`.
- Errors use the codes in `cod-shared/errors/codes.ts`.
- Test the refusals too: without the scope, with invalid input, with an id that
  does not exist.

## A database query

- D1 takes at most 100 bound parameters a statement: use the helpers in
  `cod-shared/queries/d1-limits.ts` for lists.
- Writes that belong together go in one `batch`.
- Lists are paged, and filter and sort on an index.
- Business logic on D1 is tested on a real one: `createTestD1`
  (`cod-server/src/test-utils/d1.ts`), in a `*.e2e.test.ts` file.

## A migration

Red lane. Only what the approved issue describes.

- Write the next number by hand in `cod-server/src/db/migrations/`
  (`NNNN_what_it_does.sql`), and the same change in `cod-shared/db/schema.ts`.
  `db:generate` is not used: its snapshots stopped long ago.
- Open the file with a comment saying why it exists and what it does to a store
  that already has data.
- The server running before the update must keep working after it.
- Deleting or rewriting rows needs the `data-safety` declaration and the
  migration's own test, as `AGENTS.md` explains.
- Someone else may take your number first: rebase and take the next one.
- Run `npx vitest --run src/db/migration-safety.e2e.test.ts` in `cod-server`.
- A new column shifts the fixtures of cod-server's mock db (`AGENTS.md`, "Known
  traps").

## A dashboard screen or text

In `cod-client-astro/src/features/<feature>/`.

- Data comes only through `src/lib/api.ts`.
- Use the kit in `src/components/ui/`, and `notify` for messages.
- Every string is a key in `locales/ar`, `locales/fr` and `locales/en`, read
  with `useT`. Write real Arabic and French; when you are not sure of a
  sentence, say so in the pull request.
- Layout uses logical sides (`ms-`, `pe-`, `start-`), so Arabic mirrors.
- An action the member has no permission for is not offered.

## A carrier

Yellow lane; it turns red with a migration.

- An adapter in `cod-server/src/carriers/<carrier>/`, holding to
  `carriers/contract.ts` and listed in `carriers/registry.ts`. `noest/` is an
  example without webhooks, `yalidine/` one with them.
- The adapter knows the carrier's API and nothing about orders or the database.
- A write whose outcome is unknown (a timeout, a server error) is `ambiguous`,
  never a plain failure: retrying it could ship a parcel twice.
- Tests run against a mock server with invented data, never the carrier.

## An MCP tool

- In the resource's `ai-tools.ts`, and registered under its scope in
  `cod-server/src/mcp/registry.ts`, with its title and annotations beside it.
- It calls the same code as the REST route, so the two never disagree.

## A business event

Red lane.

- `recordEvent` in the same batch as the change it reports.
- A released event keeps every field it has. New fields are recorded with
  `npm run events:release-catalogue` in `cod-server`.

## The extension contract

Red lane. In `wocart-extension/src`, the only place it is written. A changed
public surface is recorded with `npm run api:accept`.

## The theme

Read `cod-astro/theme-00/AGENTS.md`. Platform logic belongs in the SDK, whose
source is not in this repository: open an issue for what is missing there.

## Documentation

Read `cod-docs/README.md`. Describe only what the code does today, and check it
in the code.
