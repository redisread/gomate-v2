/** Subset of the Phase 1 contract DTOs used by the Web app (docs/api-contract-phase1.md §2–§3). */

export interface Tag {
  id: string;
  name: string;
}

export interface City {
  id: string;
  name: string;
}

export interface Paged<T> {
  items: T[];
  next_cursor: string | null;
}

export interface LocationPublic {
  id: string;
  region_id: string;
  name: string;
  description: string;
  address: string;
  suitable_activity_types: string[];
  images: string[];
  open_activity_count: number;
}

export interface ActivityHost {
  nickname: string;
  avatar_url: string | null;
}

export interface ActivityPrimaryLocation {
  id: string;
  name: string;
  address: string;
  cover_image: string | null;
}

export interface ActivityPublic {
  id: string;
  title: string;
  description: string;
  type: string;
  tags: Tag[];
  primary_location: ActivityPrimaryLocation;
  is_multi_stop: boolean;
  starts_at: string;
  ends_at: string;
  timezone: string;
  capacity: number;
  going_count: number;
  spots_left: number;
  recruitment_open: boolean;
  lifecycle: string;
  plan_revision: number;
  confirmed_at: string | null;
  cancelled_at: string | null;
  host: ActivityHost;
  created_at: string;
  updated_at: string;
}

export interface ActivityMembership {
  joined_at: string;
  join_no: number;
}

export interface ActivityViewer {
  role: "host" | "member" | "none" | "former_member";
  joined: boolean;
  membership: ActivityMembership | null;
  conversation_id: string | null;
  left_reason: string | null;
  can_join: boolean;
  can_leave: boolean;
  can_confirm: boolean;
  can_edit: boolean;
  can_cancel: boolean;
  can_remove_members: boolean;
  can_read_group: boolean;
  can_ask_host: boolean;
  can_view_members: boolean;
}

export interface ActivityDetail extends ActivityPublic {
  viewer: ActivityViewer | null;
}

export interface ActivityMember {
  user_id: string;
  nickname: string;
  avatar_url: string | null;
  role: "host" | "member";
  joined_at: string;
  left_at: string | null;
  left_reason: string | null;
}

export type Gender = "male" | "female" | "other";

/** Contract §1 `Me`. */
export interface Me {
  user_id: string;
  name: string;
  nickname: string | null;
  email: string;
  email_verified: boolean;
  avatar_url: string | null;
  bio: string | null;
  gender: Gender | null;
  role: string;
  status: string;
  created_at: string;
}
