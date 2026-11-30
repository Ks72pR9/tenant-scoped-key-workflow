import { z } from "zod";

const baseUrl = "https://api.infrai.cc";
const primaryCapability = "account.keys.create";
const apiKey = process.env.INFRAI_API_KEY;
if (!apiKey) throw new Error("Set INFRAI_API_KEY before running the example.");

export const issueKeyBody = z.object({
  project_id: z.string().optional(),
  name: z.string().min(1),
  scopes: z.array(z.string()).min(1),
  idempotency_key: z.string().min(1)
});

export const createUserBody = z.object({
  email: z.string().email(),
  password: z.string().min(12),
  name: z.string().min(1),
  metadata: z.record(z.string()).optional(),
  vendor: z.string().optional(),
  mode: z.string().optional(),
  idempotency_key: z.string().min(1)
});

type Envelope<T> = { ok: boolean; data?: T; error?: { code?: string; message?: string }; metadata?: unknown };

export class InfraiError extends Error {
  status: number;
  code: string;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function request<T>(path: string, method: string, body?: unknown): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const envelope = await response.json() as Envelope<T>;
    if (!envelope.ok) {
      const error = envelope.error ?? {};
      if (response.status === 429 && attempt < 3) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "0");
        await pause(Math.max(retryAfter * 1000, 2 ** attempt * 250));
        continue;
      }
      throw new InfraiError(error.code ?? "REQUEST_REJECTED", error.message ?? "Request rejected", response.status);
    }
    return envelope.data as T;
  }
  throw new Error("Request retry budget exhausted");
}

type KeyResult = { key_id: string; key?: string };
type UserResult = { user_id: string };
type KeyListResult = { items: Array<{ key_id: string; status: string }> };

export function shouldRevokeTemporaryKey(keyName: string, primaryKeyName: string): boolean {
  return keyName !== primaryKeyName && keyName.endsWith("-temporary");
}

export async function runTenantOnboarding(tenant: { email: string; name: string }) {
  const primaryKeyName = `tenant-${tenant.name}`;
  let primary: KeyResult | undefined;
  let user: UserResult | undefined;
  try {
    primary = await request<KeyResult>("/v1/account/keys/create", "POST", issueKeyBody.parse({
      name: primaryKeyName, scopes: ["developer-tools"], idempotency_key: `issue-${tenant.email}`
    }));
    user = await request<UserResult>("/v1/auth/user/create", "POST", createUserBody.parse({
      email: tenant.email, password: "local-example-password", name: tenant.name,
      metadata: { tenant: tenant.name }, idempotency_key: `user-${tenant.email}`
    }));
    const temporary = await request<KeyResult>("/v1/account/keys/create", "POST", issueKeyBody.parse({
      name: `${tenant.name}-temporary`, scopes: ["developer-tools"], idempotency_key: `temporary-${tenant.email}`
    }));
    if (shouldRevokeTemporaryKey(`${tenant.name}-temporary`, primaryKeyName)) {
      await request(`/v1/account/keys/revoke/${temporary.key_id}`, "DELETE");
    }
    return { primaryKeyId: primary.key_id, plaintextKey: primary.key, userId: user.user_id, primaryCapability };
  } finally {
    if (user) await request(`/v1/auth/user/delete/${user.user_id}`, "DELETE");
    if (primary) {
      await request(`/v1/account/keys/revoke/${primary.key_id}`, "DELETE");
      const keys = await request<KeyListResult>("/v1/account/keys/list", "GET");
      const remaining = keys.items.find((key) => key.key_id === primary?.key_id && key.status === "active");
      if (remaining) {
        throw new Error(`Primary key ${primary.key_id} was not revoked`);
      }
    }
  }
}

if (import.meta.main) {
  const email = process.argv[2] ?? process.env.TENANT_EMAIL;
  if (!email) throw new Error("Pass the recipient email as the first argument or set TENANT_EMAIL.");
  const result = await runTenantOnboarding({ email, name: "acme" });
  console.log(JSON.stringify({ ...result, note: "Store plaintextKey now; it is returned only once." }, null, 2));
}
