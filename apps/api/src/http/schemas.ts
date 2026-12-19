import { z } from "@hono/zod-openapi";

export const ErrorResponseSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    code: z.string(),
    request_id: z.string(),
    errors: z
      .array(z.object({ path: z.string(), code: z.string() }))
      .optional(),
  })
  .passthrough()
  .openapi("Problem");

export const MeSchema = z
  .object({
    user_id: z.string(),
    name: z.string(),
    nickname: z.string().nullable(),
    email: z.string(),
    email_verified: z.boolean(),
    avatar_url: z.string().nullable(),
    bio: z.string().nullable(),
    gender: z.enum(["male", "female", "other"]).nullable(),
    role: z.enum(["user", "admin"]),
    status: z.enum(["active", "suspended", "banned", "deleted"]),
    created_at: z.string(),
  })
  .openapi("Me");

export const PatchMeBodySchema = z
  .object({
    nickname: z.string().min(1).max(30).optional(),
    bio: z.string().max(200).nullable().optional(),
    gender: z.enum(["male", "female", "other"]).nullable().optional(),
  })
  .strict();

export const CitySchema = z.object({ id: z.string(), name: z.string() }).openapi("City");
export const TagSchema = z.object({ id: z.string(), name: z.string() }).openapi("Tag");

export const LocationPublicSchema = z
  .object({
    id: z.string(),
    region_id: z.string(),
    name: z.string(),
    description: z.string(),
    address: z.string().nullable(),
    suitable_activity_types: z.array(
      z.enum(["travel", "citywalk", "hiking", "food_and_drink"]),
    ),
    images: z.array(z.string()),
    open_activity_count: z.number().int(),
  })
  .openapi("LocationPublic");

export const ActivityTypeSchema = z.enum([
  "travel",
  "citywalk",
  "hiking",
  "food_and_drink",
  "other",
]);

export const ActivityLifecycleSchema = z.enum([
  "pending_confirmation",
  "confirmed",
  "in_progress",
  "ended",
  "cancelled",
  "unformed",
]);

export const ActivityPublicSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    description: z.string(),
    type: ActivityTypeSchema,
    tags: z.array(TagSchema),
    primary_location: z.object({
      id: z.string(),
      name: z.string(),
      address: z.string().nullable(),
      cover_image: z.string().nullable(),
    }),
    is_multi_stop: z.boolean(),
    starts_at: z.string(),
    ends_at: z.string(),
    timezone: z.string(),
    capacity: z.number().int(),
    going_count: z.number().int(),
    spots_left: z.number().int(),
    recruitment_open: z.boolean(),
    lifecycle: ActivityLifecycleSchema,
    plan_revision: z.number().int(),
    confirmed_at: z.string().nullable(),
    cancelled_at: z.string().nullable(),
    host: z.object({
      nickname: z.string().nullable(),
      avatar_url: z.string().nullable(),
    }),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .openapi("ActivityPublic");

export const ActivityViewerSchema = z
  .object({
    role: z.enum(["host", "member", "none", "former_member"]),
    joined: z.boolean(),
    membership: z
      .object({ joined_at: z.string(), join_no: z.number().int() })
      .nullable(),
    conversation_id: z.string().nullable(),
    left_reason: z.enum(["withdrawn", "removed"]).nullable(),
    can_join: z.boolean(),
    can_leave: z.boolean(),
    can_confirm: z.boolean(),
    can_edit: z.boolean(),
    can_cancel: z.boolean(),
    can_remove_members: z.boolean(),
    can_read_group: z.boolean(),
    can_ask_host: z.boolean(),
    can_view_members: z.boolean(),
  })
  .openapi("ActivityViewer");

export const ActivityDetailSchema = ActivityPublicSchema.extend({
  viewer: ActivityViewerSchema.nullable(),
}).openapi("ActivityDetail");

export const ActivityMemberSchema = z
  .object({
    user_id: z.string(),
    nickname: z.string().nullable(),
    avatar_url: z.string().nullable(),
    role: z.enum(["host", "member"]),
    joined_at: z.string(),
    left_at: z.string().nullable(),
    left_reason: z.enum(["withdrawn", "removed"]).nullable(),
  })
  .openapi("ActivityMember");

export const RemoveMemberResultSchema = z
  .object({ removed: z.literal(true), user_id: z.string() })
  .openapi("RemoveMemberResult");

export const PublishActivityBodySchema = z
  .object({
    request_key: z.string().min(1).max(64),
    title: z.string().min(1).max(60),
    description: z.string().max(2000).default(""),
    primary_location_id: z.string().min(1),
    type: ActivityTypeSchema,
    tag_ids: z.array(z.string()).default([]),
    starts_at: z.string().datetime(),
    ends_at: z.string().datetime(),
    capacity: z.number().int().min(2).max(100),
    is_multi_stop: z.boolean().default(false),
  })
  .strict();

export const PatchActivityBodySchema = z
  .object({
    plan_revision: z.number().int().min(1),
    title: z.string().min(1).max(60).optional(),
    description: z.string().max(2000).optional(),
    type: ActivityTypeSchema.optional(),
    tag_ids: z.array(z.string()).optional(),
    capacity: z.number().int().min(2).max(100).optional(),
    is_multi_stop: z.boolean().optional(),
    starts_at: z.string().datetime().optional(),
    ends_at: z.string().datetime().optional(),
    primary_location_id: z.string().min(1).optional(),
  })
  .strict();

export const PlanRevisionBodySchema = z
  .object({ plan_revision: z.number().int().min(1) })
  .strict();

export const EmptyBodySchema = z.object({}).strict();

export const PageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20).optional(),
  cursor: z.string().optional(),
});

export const ListActivitiesQuerySchema = z.object({
  city_id: z.string().optional(),
  location_id: z.string().optional(),
  type: ActivityTypeSchema.optional(),
  tag_ids: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const MyActivitiesQuerySchema = z.object({
  role: z.enum(["joined", "hosted"]).optional(),
  when: z.enum(["upcoming", "past"]).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const IdParamsSchema = z.object({ id: z.string().min(1) });

export const MemberParamsSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1),
});
