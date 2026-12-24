# Veyra Plugins SDK

A small, dependency-free, offline JavaScript toolkit for Veyra plugin metadata. It validates native manifests and converts locally exported MCP tools and OpenAPI operations into a common format for review. **It does not install, fetch, call, or run plugins.**

## Try it

Requires Node.js 20+. Clone the repository, then:

```sh
npm test
node veyra-plugins.mjs validate manifest.json
node veyra-plugins.mjs import-mcp mcp-tools.json metadata.json
node veyra-plugins.mjs import-openapi openapi.json metadata.json
node veyra-plugins.mjs fingerprint manifest.json
```

No external packages or API keys are required. The npm package name is reserved for local development only; it is not published to npm.

## Native format

See [manifest.json](manifest.json). A version 1 manifest declares an ID, display name, description, version, source, optional HTTPS homepage, permissions, and 1–32 named tool definitions with inline object-root JSON Schema input metadata. Names must be unambiguous. Descriptions are untrusted display text, not instructions. A declaration does not implement the tools.

| Permission | Review meaning |
|---|---|
| read:public | Read public data |
| network:external | Send requests outside Veyra |
| write:external | Potentially change external systems |

Every imported MCP and OpenAPI manifest conservatively requests both external permissions, regardless of any server-supplied annotations or HTTP method. No credentials, endpoint addresses, executable code, commands, server transport options or authorization grants are retained.

## JavaScript API

```js
import {
  validateManifest,
  importMcpTools,
  importOpenApi,
  fingerprintManifest,
  createReviewReceipt,
  matchesReviewReceipt
} from "./index.mjs";

// After a user has inspected the manifest and individually selected tools:
const manifest = validateManifest(localJson);
const receipt = createReviewReceipt(manifest, {
  confirmed: true,
  approvedTools: ["summarize"],
  approvedPermissions: ["read:public"]
});
console.log(matchesReviewReceipt(manifest, receipt)); // true
```

A review receipt invalidates when the manifest content changes. It is a metadata checksum, **not** a signed security token or runtime authorization. The host must store authenticated, user-specific approval separately, bind the approved capability to a separately verified execution adapter and destination, and re-check before every call. No tool execution is implemented in this version.

## Compatibility

- Native Veyra v1 manifests.
- [MCP tools/list](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) JSON or arrays exported locally; paginated lists must be assembled first.
- [OpenAPI 3.0–3.2](https://spec.openapis.org/oas/latest.html) JSON, inline operations with operationId, path/query parameters, optional inline application/json body. External references, header and cookie parameters, non-JSON bodies, and YAML are rejected. Endpoint/auth metadata is not imported. This is a descriptive transformation, not a full OpenAPI validator.
- Common AI tooling can expose one of these interchange formats, but private GPT actions, Claude extensions and vendor-only plugins are **not** automatically executable or supported.

Input is capped at 128 KiB, bounded nesting and size, and 32 tools. Only JSON is supported. Inline schema metadata is checked for the supported shape; this module is not a full JSON Schema validator. Schema references, dialect identifiers, examples and defaults are rejected. Never include secrets in descriptions or any source export. Render text safely and never give untrusted descriptions instruction authority. Do not automatically follow homepage links.

## License

MIT.

## Local registry state

`installManifest(registry, manifest, review)` returns a new array of reviewed
manifest and receipt pairs, after the caller obtains explicit review. It refuses
duplicate IDs and invalid existing receipts. `removeManifest(registry, id)`
returns a new array without the specified manifest. Neither mutates input,
writes files or activates tools. A host can persist this inert metadata in
its own authenticated, account-scoped store. Remove and re-review replacements.
