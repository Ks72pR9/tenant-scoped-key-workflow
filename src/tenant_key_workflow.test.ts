import assert from "node:assert/strict";
import { shouldRevokeTemporaryKey } from "./tenant_key_workflow.ts";

assert.equal(shouldRevokeTemporaryKey("acme-temporary", "tenant-acme"), true);
assert.equal(shouldRevokeTemporaryKey("tenant-acme", "tenant-acme"), false);
console.log("tenant key decision tests passed");
