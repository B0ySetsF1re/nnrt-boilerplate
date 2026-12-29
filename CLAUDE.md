@AGENTS.md

## Look libraries up first

Before writing code or config that uses a library, framework or CLI tool, look it up in Context7, even
when you are sure: what you remember may be out of date, and versions here are recent. The server is
`context7` in `.mcp.json`. Call `resolve-library-id`, then `query-docs` with one topic per question
and the version from `package.json`.

- Not needed for code that only uses what the file already uses, or for plain TypeScript and shell.
- Never put secrets, names or project details into a query.
- If Context7 doesn't answer, use the package's own types and docs in `node_modules`, and say so.
