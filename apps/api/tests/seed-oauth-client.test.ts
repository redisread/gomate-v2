/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { testEnv } from "./helpers";
import {
  NATIVE_OAUTH_CLIENT,
  SEED_NATIVE_OAUTH_CLIENT_SQL,
  VERIFY_NATIVE_OAUTH_CLIENT_SQL,
  nativeOAuthClientProblems,
} from "../src/scripts/seed-oauth-client";

async function seed(): Promise<void> {
  await testEnv.DB.prepare(SEED_NATIVE_OAUTH_CLIENT_SQL).run();
}

describe("native OAuth client seed", () => {
  it("registers gomate-native with the expected fields and is idempotent", async () => {
    await seed();
    await seed();
    await seed();

    const rows = await testEnv.DB.prepare(
      "SELECT * FROM oauth_client WHERE client_id = 'gomate-native'",
    ).all<Record<string, unknown>>();
    expect(rows.results).toHaveLength(1);
    const row = rows.results![0]!;
    expect(nativeOAuthClientProblems(row)).toEqual([]);
    expect(row["name"]).toBe("GoMate 客户端");
    expect(row["id"]).toBe(NATIVE_OAUTH_CLIENT.id);
    expect(row["client_secret"]).toBeNull();
    expect(JSON.parse(String(row["redirect_uris"]))).toEqual(["gomate-auth://auth/callback"]);
    expect(JSON.parse(String(row["scopes"]))).toEqual(["profile", "email", "offline_access"]);
    expect(JSON.parse(String(row["grant_types"]))).toEqual(["authorization_code", "refresh_token"]);
    expect(JSON.parse(String(row["response_types"]))).toEqual(["code"]);
    expect(row["application_type"]).toBe("native");
    expect(row["token_endpoint_auth_method"]).toBe("none");
    expect(row["require_pkce"]).toBe(1);
    expect(row["disabled"]).toBe(0);

    const verify = await testEnv.DB.prepare(VERIFY_NATIVE_OAUTH_CLIENT_SQL).all<Record<string, unknown>>();
    expect(verify.results).toHaveLength(1);
    expect(nativeOAuthClientProblems(verify.results![0])).toEqual([]);
  });

  it("reports differences instead of silently accepting a different existing row", async () => {
    expect(nativeOAuthClientProblems(undefined)).toEqual(["oauth_client row is missing"]);

    await testEnv.DB.prepare(
      `INSERT INTO oauth_client (id, client_id, name, redirect_uris, scopes, application_type,
         token_endpoint_auth_method, grant_types, response_types, require_pkce)
       VALUES ('client-other', 'gomate-native', 'GoMate 手机端', '["gomate-auth://auth/callback"]',
         '["profile","email","offline_access"]', 'native', 'none',
         '["authorization_code","refresh_token"]', '["code"]', 1)`,
    ).run();
    // INSERT OR IGNORE leaves the mismatched row untouched; verification flags it.
    await seed();
    const rows = await testEnv.DB.prepare(
      "SELECT * FROM oauth_client WHERE client_id = 'gomate-native'",
    ).all<Record<string, unknown>>();
    expect(rows.results).toHaveLength(1);
    const problems = nativeOAuthClientProblems(rows.results![0]);
    expect(problems.some((problem) => problem.includes("name"))).toBe(true);
    expect(problems.some((problem) => problem.includes("id"))).toBe(true);
    expect(rows.results![0]!["name"]).toBe("GoMate 手机端");
  });
});
