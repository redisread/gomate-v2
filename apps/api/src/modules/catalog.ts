import type { Env } from "../env";

export async function listCities(env: Env): Promise<{ items: { id: string; name: string }[] }> {
  const rows = await env.DB.prepare(
    "SELECT id, name FROM region WHERE level = 'city' AND service_enabled = 1 ORDER BY sort_order, id",
  ).all<{ id: string; name: string }>();
  return { items: rows.results ?? [] };
}

export async function listTags(env: Env): Promise<{ items: { id: string; name: string }[] }> {
  const rows = await env.DB.prepare(
    "SELECT id, name FROM tag ORDER BY name COLLATE NOCASE, id",
  ).all<{ id: string; name: string }>();
  return { items: rows.results ?? [] };
}
