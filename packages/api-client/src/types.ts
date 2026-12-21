/**
 * Named DTO aliases over the generated OpenAPI types (`src/generated.ts`).
 * Shapes stay owned by `contract/openapi.json`; this file only names them and
 * derives the few nested/generic helpers used by the shared app.
 */

import type { components, paths } from "./generated";

type Schemas = components["schemas"];

export type Tag = Schemas["Tag"];
export type City = Schemas["City"];
export type LocationPublic = Schemas["LocationPublic"];
export type ActivityPublic = Schemas["ActivityPublic"];
export type ActivityViewer = Schemas["ActivityViewer"];
export type ActivityDetail = Schemas["ActivityDetail"];
export type ActivityMember = Schemas["ActivityMember"];
export type Me = Schemas["Me"];
export type Appearance = Schemas["Appearance"];
export type Unread = Schemas["UnreadTotals"];
export type AskHostResult = Schemas["AskHostResult"];
export type Conversation = Schemas["Conversation"];
export type Message = Schemas["Message"];
export type Notice = Schemas["Notice"];
export type NoticeActivity = Schemas["NoticeActivity"];
export type RemoveMemberResult = Schemas["RemoveMemberResult"];
export type ReadState = Schemas["ReadState"];
export type NoticeReadResult = Schemas["NoticeReadResult"];
export type NoticeReadAllResult = Schemas["NoticeReadAllResult"];

export type ActivityHost = ActivityPublic["host"];
export type ActivityPrimaryLocation = ActivityPublic["primary_location"];
export type ActivityMembership = NonNullable<NonNullable<ActivityViewer>["membership"]>;
export type Gender = NonNullable<Me["gender"]>;
export type UserSummary = NonNullable<Conversation["peer"]>;
export type ConversationActivitySummary = NonNullable<Conversation["activity"]>;
export type ConversationAnnouncement = NonNullable<Conversation["announcement"]>;
export type ConversationMembership = NonNullable<Conversation["membership"]>;
export type ConversationLastMessage = NonNullable<Conversation["last_message"]>;
export type MessageKind = Message["kind"];
export type NoticeKind = Notice["kind"];

/**
 * List envelopes are expressed inline per operation in the contract, so the
 * generic wrapper stays a local helper over the generated item DTOs.
 */
export interface Paged<T> {
  items: T[];
  next_cursor: string | null;
}

export type NoticePage =
  paths["/v1/notices"]["get"]["responses"][200]["content"]["application/json"];

type Json200<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { "application/json": infer J } } } };
}
  ? J
  : never;

export type CityList = Json200<"/v1/cities">;
export type TagList = Json200<"/v1/tags">;
export type ActivityList = Json200<"/v1/activities">;
export type ActivityMemberList = Json200<"/v1/activities/{id}/members">;
export type LocationList = Json200<"/v1/locations">;
export type MyActivityList = Json200<"/v1/me/activities">;
export type ConversationList = Json200<"/v1/conversations">;
export type MessageList = Json200<"/v1/conversations/{id}/messages">;
