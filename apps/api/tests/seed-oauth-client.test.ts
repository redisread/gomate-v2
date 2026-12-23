/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import { testEnv } from "./helpers";
import {
  NATIVE_OAUTH_CLIENT,
  SEED_NATIVE_OAUTH_CLIENT_SQL,
  VERIFY_NATIVE_OAUTH_CLIENT_SQL,
  nativeOAuthClientProblems,
  resolveNativeOAuthClientTarget,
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
    expect(row["skip_consent"]).toBe(0);
    expect(row["client_credentials_scopes"]).toBe("[]");

    const verify = await testEnv.DB.prepare(VERIFY_NATIVE_OAUTH_CLIENT_SQL).all<
      Record<string, unknown>
    >();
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

    const good = {
      id: NATIVE_OAUTH_CLIENT.id,
      client_id: NATIVE_OAUTH_CLIENT.clientId,
      client_secret: null,
      disabled: 0,
      skip_consent: 0,
      name: NATIVE_OAUTH_CLIENT.name,
      application_type: "native",
      token_endpoint_auth_method: "none",
      require_pkce: 1,
      dpop_bound_access_tokens: 0,
      client_credentials_scopes: "[]",
      redirect_uris: JSON.stringify(NATIVE_OAUTH_CLIENT.redirectUris),
      scopes: JSON.stringify(NATIVE_OAUTH_CLIENT.scopes),
      grant_types: JSON.stringify(NATIVE_OAUTH_CLIENT.grantTypes),
      response_types: JSON.stringify(NATIVE_OAUTH_CLIENT.responseTypes),
    };
    expect(nativeOAuthClientProblems(good)).toEqual([]);
    expect(
      nativeOAuthClientProblems({ ...good, skip_consent: 1 }).some((problem) =>
        problem.includes("skip_consent"),
      ),
    ).toBe(true);
    expect(
      nativeOAuthClientProblems({ ...good, client_credentials_scopes: '["profile"]' }).some(
        (problem) => problem.includes("client_credentials_scopes"),
      ),
    ).toBe(true);
  });
});

describe("native OAuth client seed target guard", () => {
  it("keeps local and preview as the defaults", () => {
    expect(resolveNativeOAuthClientTarget({ target: "local" })).toEqual({
      kind: "ok",
      env: "local",
      envArgs: [],
      label: "local D1",
    });
    expect(resolveNativeOAuthClientTarget({ target: "remote" })).toEqual({
      kind: "ok",
      env: "preview",
      envArgs: ["--env", "preview"],
      label: "preview D1 (gomate-v2-db-preview)",
    });
    expect(
      resolveNativeOAuthClientTarget({ target: "remote", env: "preview", yesProduction: true }),
    ).toEqual({
      kind: "ok",
      env: "preview",
      envArgs: ["--env", "preview"],
      label: "preview D1 (gomate-v2-db-preview)",
    });
    expect(resolveNativeOAuthClientTarget({ target: "local", yesProduction: true })).toEqual({
      kind: "ok",
      env: "local",
      envArgs: [],
      label: "local D1",
    });
  });

  it("refuses production unless --remote --env production --yes-production are all given", () => {
    const refused = resolveNativeOAuthClientTarget({ target: "remote", env: "production" });
    expect(refused.kind).toBe("refused");
    if (refused.kind === "refused") expect(refused.message).toContain("--yes-production");

    for (const options of [
      { target: "local" as const, env: "production" },
      { target: "local" as const, env: "production", yesProduction: true },
      { target: "local" as const, env: "preview" },
    ]) {
      expect(resolveNativeOAuthClientTarget(options)).toMatchObject({ kind: "refused" });
    }

    expect(resolveNativeOAuthClientTarget({ target: "remote", env: "staging" })).toMatchObject({
      kind: "refused",
    });
    expect(
      resolveNativeOAuthClientTarget({ target: "remote", env: "staging", yesProduction: true }),
    ).toMatchObject({ kind: "refused" });

    expect(
      resolveNativeOAuthClientTarget({ target: "remote", env: "production", yesProduction: true }),
    ).toEqual({
      kind: "ok",
      env: "production",
      envArgs: [],
      label: "production D1 (gomate-v2-db)",
    });
  });
});
