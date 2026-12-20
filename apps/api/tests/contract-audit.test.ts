/// <reference types="@cloudflare/vitest-plugin/types" />
import { describe, expect, it } from "vitest";
import {
  api,
  bearer,
  createBearerUser,
  jsonRequest,
  seedCatalog,
  testEnv,
  type BearerUser,
} from "./helpers";

interface Problem {
  code: string;
  status: number;
  errors?: { path: string; code: string }[];
}

interface Detail {
  id: string;
  lifecycle: string;
  viewer: {
    role: string;
    joined: boolean;
    can_join: boolean;
    conversation_id: string | null;
  } | null;
}

function futureIso(hours: number): string {
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

function patchMe(user: BearerUser, body: Record<string, unknown>): Promise<Response> {
  return api("/v1/me", {
    method: "PATCH",
    headers: { "content-type": "application/json", ...bearer(user.token) },
    body: JSON.stringify(body),
  });
}

async function publish(
  host: BearerUser,
  locationId: string,
  overrides: Record<string, unknown> = {},
): Promise<Response> {
  return api(
    "/v1/activities",
    jsonRequest(
      {
        request_key: crypto.randomUUID(),
        title: "契约核对活动",
        description: "",
        primary_location_id: locationId,
        type: "citywalk",
        tag_ids: [],
        starts_at: futureIso(48),
        ends_at: futureIso(51),
        capacity: 3,
        is_multi_stop: false,
        ...overrides,
      },
      bearer(host.token),
    ),
  );
}

async function publishOk(
  host: BearerUser,
  locationId: string,
  overrides: Record<string, unknown> = {},
): Promise<Detail> {
  const res = await publish(host, locationId, overrides);
  if (res.status !== 201) throw new Error(`publish failed ${res.status} ${await res.text()}`);
  return (await res.json()) as Detail;
}

function action(user: BearerUser, id: string, name: string, body?: unknown): Promise<Response> {
  return api(`/v1/activities/${id}/${name}`, jsonRequest(body ?? {}, bearer(user.token)));
}

describe("existing endpoints contract audit", () => {
  it("PATCH /v1/me enforces strict fields, length limits, nullable bio/gender, and trimming", async () => {
    const user = await createBearerUser("audit-me@example.com", "Me");

    const unknownField = await patchMe(user, { nickname: "林默", extra: true });
    expect(unknownField.status).toBe(400);
    expect(((await unknownField.json()) as Problem).code).toBe("validation_failed");

    const tooLongNickname = await patchMe(user, { nickname: "x".repeat(31) });
    expect(tooLongNickname.status).toBe(400);
    expect(((await tooLongNickname.json()) as Problem).code).toBe("validation_failed");

    const tooLongBio = await patchMe(user, { bio: "b".repeat(201) });
    expect(tooLongBio.status).toBe(400);
    expect(((await tooLongBio.json()) as Problem).code).toBe("validation_failed");

    const badGender = await patchMe(user, { gender: "unknown" });
    expect(badGender.status).toBe(400);
    expect(((await badGender.json()) as Problem).code).toBe("validation_failed");

    const ok = await patchMe(user, { nickname: "  林默  ", bio: "简介", gender: "female" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ nickname: "林默", bio: "简介", gender: "female" });

    const cleared = await patchMe(user, { bio: null, gender: null });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ nickname: "林默", bio: null, gender: null });

    const me = await api("/v1/me", { headers: bearer(user.token) });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({
      user_id: user.userId,
      nickname: "林默",
      bio: null,
      gender: null,
    });
  });

  it("GET /v1/activities/{id}: 404 missing, terminal activities stay publicly readable, viewer reflects facts", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("audit-detail-host@example.com", "Host");
    const member = await createBearerUser("audit-detail-member@example.com", "Member");
    const stranger = await createBearerUser("audit-detail-stranger@example.com", "Stranger");

    const missing = await api("/v1/activities/does-not-exist");
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as Problem).code).toBe("not_found");

    const activity = await publishOk(host, catalog.locationId);
    expect((await action(member, activity.id, "join", { plan_revision: 1 })).status).toBe(201);
    expect((await action(host, activity.id, "cancel")).status).toBe(200);

    const anon = await api(`/v1/activities/${activity.id}`);
    expect(anon.status).toBe(200);
    const anonBody = (await anon.json()) as Detail;
    expect(anonBody.lifecycle).toBe("cancelled");
    expect(anonBody.viewer).toBeNull();

    const hostView = (await (
      await api(`/v1/activities/${activity.id}`, { headers: bearer(host.token) })
    ).json()) as Detail;
    expect(hostView.viewer?.role).toBe("host");
    expect(hostView.viewer?.joined).toBe(true);
    // Terminal groups remain readable for retained eligibility (host + effective member).
    expect(hostView.viewer?.conversation_id).not.toBeNull();

    const memberView = (await (
      await api(`/v1/activities/${activity.id}`, { headers: bearer(member.token) })
    ).json()) as Detail;
    expect(memberView.viewer?.role).toBe("member");
    expect(memberView.viewer?.joined).toBe(true);
    expect(memberView.viewer?.conversation_id).not.toBeNull();

    const strangerView = (await (
      await api(`/v1/activities/${activity.id}`, { headers: bearer(stranger.token) })
    ).json()) as Detail;
    expect(strangerView.viewer?.role).toBe("none");
    expect(strangerView.viewer?.joined).toBe(false);
    expect(strangerView.viewer?.can_join).toBe(false);
    expect(strangerView.viewer?.conversation_id).toBeNull();
  });

  it("locations: validation/city_not_open, archived referenced readability, and open_activity_count consistency", async () => {
    const catalog = await seedCatalog();
    const host = await createBearerUser("audit-locations-host@example.com");
    const member = await createBearerUser("audit-locations-member@example.com");

    const emptyCity = await api("/v1/locations?city_id=");
    expect(emptyCity.status).toBe(400);
    expect(((await emptyCity.json()) as Problem).code).toBe("validation_failed");

    const province = await testEnv.DB.prepare(
      "SELECT id FROM region WHERE level = 'province' LIMIT 1",
    ).first<{ id: string }>();
    const nonCity = await api(`/v1/locations?city_id=${province!.id}`);
    expect(nonCity.status).toBe(404);
    expect(((await nonCity.json()) as Problem).code).toBe("city_not_open");

    const open = await publishOk(host, catalog.locationId);
    const full = await publishOk(host, catalog.locationId, { capacity: 2 });
    expect((await action(member, full.id, "join", { plan_revision: 1 })).status).toBe(201);
    const cancelled = await publishOk(host, catalog.locationId);
    expect((await action(host, cancelled.id, "cancel")).status).toBe(200);
    const confirmed = await publishOk(host, catalog.locationId);
    expect((await action(host, confirmed.id, "confirm", { plan_revision: 1 })).status).toBe(200);

    const locationDetail = (await (await api(`/v1/locations/${catalog.locationId}`)).json()) as {
      open_activity_count: number;
    };
    expect(locationDetail.open_activity_count).toBe(1);
    const listed = (await (await api(`/v1/locations?city_id=${catalog.cityId}`)).json()) as {
      items: { id: string; open_activity_count: number }[];
      next_cursor: string | null;
    };
    expect(listed.items.find((l) => l.id === catalog.locationId)?.open_activity_count).toBe(1);
    expect(listed.next_cursor).toBeNull();

    const openActivities = (await (
      await api(`/v1/activities?location_id=${catalog.locationId}`)
    ).json()) as { items: { id: string }[]; next_cursor: string | null };
    expect(openActivities.items.map((a) => a.id)).toEqual([open.id]);
    expect(openActivities.next_cursor).toBeNull();

    // Archived location still referenced by an activity: readable by id, absent from list.
    const referenced = await publishOk(host, catalog.secondLocationId);
    expect(referenced.lifecycle).toBe("pending_confirmation");
    await testEnv.DB.prepare("UPDATE location SET status = 'archived' WHERE id = ?")
      .bind(catalog.secondLocationId)
      .run();
    const archivedDetail = await api(`/v1/locations/${catalog.secondLocationId}`);
    expect(archivedDetail.status).toBe(200);
    const archivedList = (await (await api(`/v1/locations?city_id=${catalog.cityId}`)).json()) as {
      items: { id: string }[];
    };
    expect(archivedList.items.some((l) => l.id === catalog.secondLocationId)).toBe(false);
  });
});
