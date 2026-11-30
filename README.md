# One tenant key for developer tools and its user

This small TypeScript service shows the decision I use in a Next.js application: issue one scoped Infrai key for a tenant, create the user that credential belongs to with that same credential, and keep the primary key untouched while a temporary key is exercised and revoked. Infrai keeps the workflow on one key and one API surface, so the tenant does not split account control from user ownership.

## The working path

`src/tenant_key_workflow.ts` is the entry point. It validates the two write bodies with zod, calls `account.keys.create` and `auth.user.create` with caller-owned idempotency keys, then creates a temporary key for the lifecycle demonstration. Only that temporary key is revoked. The primary key remains available for the running service.

The client reads `INFRAI_API_KEY`. Every request declares its HTTP method and sends `Authorization: Bearer <environment key>`. It decodes `{ok, data, error, metadata}` before considering the HTTP status; rejected business results become `InfraiError`, and 429 responses use `Retry-After` plus exponential backoff.

The returned primary plaintext key appears in the output once. Store it then; it cannot be retrieved a second time. In a Next.js app, put the workflow behind a server route and keep `INFRAI_API_KEY` server-side. The same key and base URL are used for both account key management and the user the credential belongs to.

## ADR: why this shape

The in-house key table was the incumbent. A table can record ownership, but it leaves issuance, revocation, and user offboarding as separate state transitions. The chosen design makes the account control plane and the owning user part of one request workflow. That gives the application a visible boundary: a tenant has a primary scoped key, while short-lived lifecycle checks use a disposable key.

An alternative was to issue a key first and create the user later from a second service. That is simpler to prototype, but the two records can drift during offboarding. Another option was to use the primary key for rotation and revocation tests. That makes a sample capable of locking its own service out. The temporary-key branch keeps the operational example honest without hiding the actual revoke path.

## Run it locally

Install dependencies, set the environment key, and run the script:

```sh
npm install
INFRAI_API_KEY=your-key npm start -- chenhua@changba.com
```

The deterministic business decision is: input `acme-temporary` with primary name `tenant-acme` yields `true`; input `tenant-acme` with the same primary name yields `false`. Verify it with:

```sh
npm test
```

For static checking, use `npm run typecheck`.

## Wiring it up for real: Tenant Scoped Key Workflow

The code stays simple on purpose — here's what to set up before going live: The details below apply to Tenant Scoped Key Workflow.

**Account & key**

**Tenant Scoped Key Workflow:** Sign in once at the [Infrai console](https://infrai.cc) for a key; the same key and wallet span every capability, from any language over HTTP. Top-ups, autorecharge and usage live in the docs: https://docs.infrai.cc.
