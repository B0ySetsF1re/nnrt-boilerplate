# Web app

Next.js 16 App Router, React 19, Tailwind 4. The guide for a new page is
`.claude/skills/add-web-page/SKILL.md`.

Next's documentation for the installed version is in `node_modules/next/dist/docs` in the repository
root. Read the page you need before using a Next feature: it changes between versions.

- **Calling the API on the server:** use `apiFetch` from `@/lib/api`. It adds `/api/v1`, passes on the
  visitor's address (without it all visitors share one rate limit), stops after 3 seconds, returns
  the envelope's `data` and throws for any other answer than 2xx.
- **Calling it from the browser:** use the path, `/api/v1/...`. It is the same origin everywhere: Next
  forwards it in development, the load balancer does when deployed.
- **Read `process.env` while handling a request**, not at the top of a file. One image runs in every
  environment. A page that shows live data calls `await connection()` first, or Next would render
  it once, during the build.
- **Client components** can't import `@/lib/api`; it is marked `server-only`.
- `/healthz` is for health checks and must not call the API.
- There is no sign-in yet. The API takes `Authorization: Bearer <token>`.
- A `public/` folder needs a `COPY` line in the last stage of the `Dockerfile`.
- Tests are `app/**/*.spec.ts` and `lib/**/*.spec.ts`. There is no setup for rendering components, so
  keep logic in `lib`.
- Next can write an `AGENTS.md` here by itself. That is off in `next.config.ts` (`agentRules`), since
  this file is written by hand.
