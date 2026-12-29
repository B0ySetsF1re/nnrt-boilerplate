---
name: add-trpc
description: Adds tRPC to the project, with a router in the API at /api/trpc and a typed client in the web app, or adds a procedure to it. Use when someone asks for tRPC or for end-to-end typed calls between web and API.
---

# Add tRPC

`docs/trpc.md` has the whole recipe, with every new file and a test.

1. Read `docs/trpc.md` to the end before you change anything. "What protects `/api/trpc`" matters most: guards,
   validation and the serializer of the REST API don't apply there.
2. Look up `@trpc/server` and `@trpc/client` in Context7, and compare with the versions named at the top of the
   guide.
3. Follow sections 1 to 5 in order and run the commands of section 5.
4. Add `/api/trpc` to `SPEC.md` and take tRPC out of its "Not included". Remove that tRPC isn't installed from
   `docs/trpc.md` and `AGENTS.md`.

If `apps/api/src/trpc` is already there, go straight to "Adding a procedure" in the guide. Pick the procedure
type with care: `publicProcedure` is open to everyone.
