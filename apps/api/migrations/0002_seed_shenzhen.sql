-- ---------------------------------------------------------------------------
-- 0002: Phase 0 #9 seed data for Shenzhen (first open city).
--
-- Scope (deliberately minimal, matches "首版仅深圳"):
--   * region hierarchy: country 中国 -> province 广东省 -> city 深圳市
--     (city open: timezone Asia/Shanghai, center 22.5431, 114.0579, hot).
--   * 4 published locations from product-ui sample data (南头古城, 深圳湾公园,
--     大鹏所城, 中心书城旧书摊). 中心书城旧书摊 is text-address only: no
--     coordinates, matching "仅文字地址 · 未提供坐标".
--   * 3 public tags: 看日落, 适合初次参加, 老城漫步, with location_tag links.
--
-- Admin bootstrapping is NOT in this migration (no credentials in the repo).
-- An account registers through the Web entry (/v1/auth/sign-up/email), then:
--   pnpm --filter @gomate/api run admin:bootstrap -- --email <email> --remote --env preview
-- promotes it to users.role = 'admin'.
--
-- IDs are fixed constants and every insert is INSERT OR IGNORE so re-running
-- this file in tests/local stays idempotent.
-- ---------------------------------------------------------------------------

-- Regions --------------------------------------------------------------------
INSERT OR IGNORE INTO region
  (id, name, parent_id, country_code, level, timezone, center_latitude, center_longitude, service_enabled, is_hot, sort_order)
VALUES
  ('cba29536-6342-4c4a-9798-cb8edc2751d6', '中国', NULL, 'CN', 'country', NULL, NULL, NULL, 0, 0, 0),
  ('6fe2d16c-84ef-40ad-bd08-4c251af6cd37', '广东省', 'cba29536-6342-4c4a-9798-cb8edc2751d6', 'CN', 'province', NULL, NULL, NULL, 0, 0, 0),
  ('a2636593-1472-4b0d-b439-5cdf4bc3c7c0', '深圳市', '6fe2d16c-84ef-40ad-bd08-4c251af6cd37', 'CN', 'city', 'Asia/Shanghai', 22.5431, 114.0579, 1, 1, 0);

-- Locations -----------------------------------------------------------------
INSERT OR IGNORE INTO location
  (id, region_id, name, description, address, latitude, longitude, suitable_activity_types, images, status, first_published_at, created_by)
VALUES
  (
    'ef7da3a7-71f0-4c51-bc32-1cbaf363267f',
    'a2636593-1472-4b0d-b439-5cdf4bc3c7c0',
    '南头古城',
    '街巷里是城墙遗迹、老屋和小店。',
    '深圳市南山区南头古城',
    22.5362,
    113.9238,
    '["citywalk"]',
    '[]',
    'published',
    (unixepoch() * 1000),
    NULL
  ),
  (
    '18cc9167-bbba-4d89-8e5f-6894c67c6e4f',
    'a2636593-1472-4b0d-b439-5cdf4bc3c7c0',
    '深圳湾公园',
    '海滨栈道、红树林与晨光。',
    '深圳市南山区深圳湾公园',
    22.4860,
    113.9455,
    '["citywalk"]',
    '[]',
    'published',
    (unixepoch() * 1000),
    NULL
  ),
  (
    'f1782fbf-07f1-4bc4-8c60-31b18daf5e7c',
    'a2636593-1472-4b0d-b439-5cdf4bc3c7c0',
    '大鹏所城',
    '从城门走进青石小巷。',
    '深圳市大鹏新区大鹏所城',
    22.5960,
    114.5038,
    '["citywalk"]',
    '[]',
    'published',
    (unixepoch() * 1000),
    NULL
  ),
  (
    'fac4a3ab-2630-4bc3-883a-ef2445ab0a5e',
    'a2636593-1472-4b0d-b439-5cdf4bc3c7c0',
    '中心书城旧书摊',
    '书城门口的旧书摊，翻翻旧书，淘一本带回家。',
    '深圳市福田区福中一路2014号中心书城',
    NULL,
    NULL,
    '["citywalk"]',
    '[]',
    'published',
    (unixepoch() * 1000),
    NULL
  );

-- Tags ----------------------------------------------------------------------
INSERT OR IGNORE INTO tag (id, name) VALUES
  ('c22e2fde-4165-4595-afaa-69839523a491', '看日落'),
  ('f9abf0d9-c3fd-478e-9599-a928ead57c86', '适合初次参加'),
  ('75a3cc5e-90c2-4660-b412-8776fe2fec63', '老城漫步');

-- Location tags -------------------------------------------------------------
INSERT OR IGNORE INTO location_tag (location_id, tag_id) VALUES
  -- 南头古城: 适合初次参加, 老城漫步
  ('ef7da3a7-71f0-4c51-bc32-1cbaf363267f', 'f9abf0d9-c3fd-478e-9599-a928ead57c86'),
  ('ef7da3a7-71f0-4c51-bc32-1cbaf363267f', '75a3cc5e-90c2-4660-b412-8776fe2fec63'),
  -- 深圳湾公园: 看日落, 适合初次参加
  ('18cc9167-bbba-4d89-8e5f-6894c67c6e4f', 'c22e2fde-4165-4595-afaa-69839523a491'),
  ('18cc9167-bbba-4d89-8e5f-6894c67c6e4f', 'f9abf0d9-c3fd-478e-9599-a928ead57c86'),
  -- 大鹏所城: 看日落, 老城漫步
  ('f1782fbf-07f1-4bc4-8c60-31b18daf5e7c', 'c22e2fde-4165-4595-afaa-69839523a491'),
  ('f1782fbf-07f1-4bc4-8c60-31b18daf5e7c', '75a3cc5e-90c2-4660-b412-8776fe2fec63');
