/**
 * Shenzhen-only snapshot exported read-only from the retired GoMate production D1
 * (gomate-db-v3, region-cn-shenzhen) on 2026-12-20.
 *
 * Scope: public catalog only — 16 raw locations (the duplicate 梧桐山 row is
 * folded into location-shenzhen-wutongshan by the mapping, yielding 15
 * imported locations), 14 referenced tags, 48 raw location_tag links (46 after
 * dedupe) and 5 teams mapped to activities. Old users, sessions, messages and
 * memberships are deliberately excluded; teams carry no old leader id.
 */

export type LegacyLocation = {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string | null;
  readonly description: string;
  readonly address: string | null;
  readonly latitude: number;
  readonly longitude: number;
  readonly supportedActivityTypes: readonly string[];
  readonly coverImageUrl: string | null;
  readonly images: readonly string[];
  readonly status: "published";
  readonly createdAt: number;
  readonly updatedAt: number;
};

export type LegacyTag = { readonly id: string; readonly name: string };
export type LegacyLocationTag = { readonly locationId: string; readonly tagId: string };

export type LegacyTeam = {
  readonly id: string;
  readonly locationId: string;
  readonly activityType: "hiking" | "travel" | "explore" | "leisure";
  readonly title: string;
  readonly description: string;
  readonly startAt: number;
  readonly endAt: number;
  readonly maxParticipants: number;
  readonly requirements: readonly string[];
  readonly recruitmentStatus: "open" | "closed";
  readonly formedAt: number | null;
  readonly cancelledAt: number | null;
  readonly meetingPoint: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly version: number;
};

export const TARGET_SHENZHEN_REGION_ID = "a2636593-1472-4b0d-b439-5cdf4bc3c7c0";

/** Synthetic host for imported activities; not an old GoMate user and has no credentials. */
export const LEGACY_IMPORT_HOST = {
  id: "legacy-import-gomate",
  name: "旧 GoMate 活动",
  nickname: "旧 GoMate 活动",
  email: "legacy-import@gomate.invalid",
} as const;

export const LEGACY_LOCATIONS: readonly LegacyLocation[] = [
  {
    id: "-4SWWa9JWDhvNeqQU8_0d",
    name: "大雁顶",
    subtitle: "深圳第三高峰",
    description:
      "大雁顶位于大鹏半岛七娘山系，海拔801米，是深圳第三高峰。山顶可俯瞰大鹏湾、排牙山等美景，是摄影爱好者的天堂。山势险峻，沿途风光壮丽，是户外挑战的绝佳选择。\n\n另有路线：鹿嘴山庄环线（适中/2-3h/5km）",
    address: "深圳市大鹏新区杨梅坑鹿嘴山庄",
    latitude: 22.4789,
    longitude: 114.5678,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/dayan-peak/dayanding_01.jpg",
    images: ["https://cos.gomate.live/locations/hiking/dayan-peak/dayanding_01.jpg"],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "3gg6eJC6wotvSqTKwneZ1",
    name: "壹方天地",
    subtitle: "龙华最大商业综合体",
    description:
      "壹方天地是深圳龙华区最大的商业综合体，总建筑面积超过60万平方米，分为A、B、C、D四大主题商业区。这里汇集了国际时尚、潮流数码、餐饮美食、休闲娱乐等多种业态，是龙华区最热闹的社交聚集地。商场内设有IMAX影城、大型超市、儿童游乐中心等配套设施，是年轻人聚会、家庭休闲的理想场所。",
    address: "深圳市龙华区人民路4022号",
    latitude: 22.6543,
    longitude: 114.0321,
    supportedActivityTypes: ["leisure"],
    coverImageUrl: "https://images.unsplash.com/photo-1567449303078-57ad995bd17a?w=800&q=80",
    images: [
      "https://images.unsplash.com/photo-1567449303078-57ad995bd17a?w=800&q=80",
      "https://images.unsplash.com/photo-1519567241046-7f570eee3ce9?w=800&q=80",
      "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=800&q=80",
      "https://images.unsplash.com/photo-1555529669-e69e7aa0ba9a?w=800&q=80",
    ],
    status: "published",
    createdAt: 1772897870734,
    updatedAt: 1775378951099,
  },
  {
    id: "4KT7wxG41Lf1KJMcYbf_j",
    name: "大南山",
    subtitle: "俯瞰深圳湾",
    description:
      "大南山海拔336米，位于深圳南山区。山顶可俯瞰深圳湾、香港元朗、前海自贸区等美景，是观赏城市夜景的绝佳地点。交通便捷，是市民休闲健身的热门选择。\n\n另有路线：大南山海关登山道（轻松/1-1.5h/3.5km）",
    address: "深圳市南山区蛇口大南山",
    latitude: 22.5123,
    longitude: 113.9234,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/danan-mountain/dananshan_01.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/danan-mountain/dananshan_01.jpg",
      "https://cos.gomate.live/locations/hiking/danan-mountain/dananshan_02.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "ALARwo1GBuwF-SuRV0mxJ",
    name: "阳台山",
    subtitle: "城市绿肺",
    description:
      "阳台山（原名羊台山）位于深圳市西北部，是深圳八景之一。主峰海拔587.3米，是深圳西部的最高峰。这里风景秀丽，森林覆盖率高，是市民休闲健身的好去处，也是深圳市重要的生态屏障。\n\n另有路线：大小阳台山穿越（适中/3-4h/8km）；阳台山大环线（挑战/4-6h/12km）",
    address: "深圳市宝安区石岩街道阳台山森林公园",
    latitude: 22.6789,
    longitude: 113.9654,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/yangtai-mountain/yangtaishan_01.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/yangtai-mountain/yangtaishan_01.jpg",
      "https://cos.gomate.live/locations/hiking/yangtai-mountain/yangtaishan_02.jpg",
      "https://cos.gomate.live/locations/hiking/yangtai-mountain/yangtaishan_03.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "bbv3epGZWsZvHXCdN22Sx",
    name: "梅沙尖",
    subtitle: "360度观景平台",
    description:
      "梅沙尖海拔753米，是深圳第四高峰。山顶视野开阔，可360度俯瞰盐田港、大梅沙、梧桐山、七娘山等美景。山上常年云雾缭绕，如同仙境，是深圳不可多得的观景胜地。\n\n另有路线：三洲田线（适中/3-4h/6km）",
    address: "深圳市盐田区三洲田梅沙尖",
    latitude: 22.6012,
    longitude: 114.289,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_05.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_01.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_02.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_03.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_04.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_05.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_06.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_07.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_08.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_09.jpg",
      "https://cos.gomate.live/locations/hiking/meisha-peak/meishajian_10.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1775288599249,
  },
  {
    id: "dYoJC0GnpzQznxDjmwR05",
    name: "Kuddo Coffee",
    subtitle: "精品咖啡空间",
    description:
      "Kuddo Coffee 是一家源自深圳的精品咖啡品牌，以其简约的工业风设计和优质的咖啡出品受到年轻人的喜爱。位于壹方天地的门店空间宽敞明亮，提供舒适的休闲环境，是商务会谈、朋友聚会、安静办公的理想场所。店内提供手冲咖啡、意式咖啡、创意特调等多种选择，还有精致的甜点和简餐搭配。",
    address: "深圳市龙华区人民路4022号壹方天地B区",
    latitude: 22.6545,
    longitude: 114.0323,
    supportedActivityTypes: ["leisure"],
    coverImageUrl: "https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=800&q=80",
    images: [
      "https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=800&q=80",
      "https://images.unsplash.com/photo-1445116572660-236099ec97a0?w=800&q=80",
    ],
    status: "published",
    createdAt: 1772897870734,
    updatedAt: 1772897870734,
  },
  {
    id: "FKIOkqhS1UAP0tpE7ddW1",
    name: "七娘山",
    subtitle: "深圳第二高峰",
    description:
      "七娘山位于大鹏半岛南岛，主峰海拔869米，是深圳第二高峰。山上七座山峰错落有致，山势险峻，山中森林茂盛，保存着未经人为破坏的常绿阔叶林。这里是户外爱好者的天堂，可以俯瞰大鹏半岛的壮丽海景。\n\n另有路线：七娘山科考线（适中/3-4h/6km）",
    address: "深圳市大鹏新区南澳街道七娘山",
    latitude: 22.5289,
    longitude: 114.5456,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_06.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_01.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_02.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_03.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_04.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_05.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_06.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_07.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_08.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_09.jpg",
      "https://cos.gomate.live/locations/hiking/qiniang-mountain/qiniangshan_10.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1775288541322,
  },
  {
    id: "Ha2v4QFa518e_geUuz9eC",
    name: "梧桐山",
    subtitle: "深圳第一高峰",
    description:
      "梧桐山风景名胜区位于深圳东部，包括东湖公园、仙湖植物园、沙头角林场等，是国内少有的邻近市区、以滨海、山地和自然植被为景观主体的国家级风景名胜区。主峰大梧桐海拔943.7米，为深圳第一高峰。\n\n另有路线：好汉坡线路（挑战/1.5-2.5h/4km）；百年古道（轻松/2.5-3.5h/6.5km）",
    address: "深圳市罗湖区莲塘街道梧桐山风景区",
    latitude: 22.5964,
    longitude: 114.2185,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_01.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_01.jpg",
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_02.jpg",
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_03.jpg",
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_04.jpg",
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_05.jpg",
      "https://cos.gomate.live/locations/hiking/wutong-mountain/wutongshan_06.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "hgIQruWnKPMJN-kq0YMGF",
    name: "莲花山",
    subtitle: "市中心绿肺",
    description:
      "莲花山海拔106米，位于深圳市中心区。山顶有邓小平铜像，可俯瞰整个福田中心区，是市民休闲健身的热门场所。地势平缓，适合老人小孩，也是放风筝的好地方。\n\n另有路线：莲花山环湖线（轻松/0.8-1.3h/3km）",
    address: "深圳市福田区莲花山森林公园",
    latitude: 22.5534,
    longitude: 114.0567,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/lianhua-mountain/lianhuashan_01.jpeg",
    images: ["https://cos.gomate.live/locations/hiking/lianhua-mountain/lianhuashan_01.jpeg"],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "location-shenzhen-wutongshan",
    name: "梧桐山",
    subtitle: null,
    description: "深圳代表性山野地点。",
    address: "深圳市罗湖区",
    latitude: 22.5833,
    longitude: 114.2147,
    supportedActivityTypes: ["hiking", "explore"],
    coverImageUrl:
      "https://gomate.cos.jiahongw.com/locations/hiking/wutong-mountain/wutongshan_01.jpg",
    images: [],
    status: "published",
    createdAt: 1787392133000,
    updatedAt: 1787392133000,
  },
  {
    id: "MCpSM2OFiwnD17em5Oxvg",
    name: "凤凰山",
    subtitle: "宝安第一山",
    description:
      "凤凰山海拔376米，被誉为宝安第一山。山上有凤岩古庙，是深圳著名的祈福圣地，也是休闲徒步的好去处。山势平缓，适合全家老少一同登山。\n\n另有路线：凤凰山大环线（轻松/1.5-2.5h/5km）",
    address: "深圳市宝安区福永街道凤凰山森林公园",
    latitude: 22.7123,
    longitude: 113.8567,
    supportedActivityTypes: ["hiking"],
    coverImageUrl:
      "https://cos.gomate.live/locations/hiking/fenghuang-mountain/fenghuangshan_01.jpeg",
    images: ["https://cos.gomate.live/locations/hiking/fenghuang-mountain/fenghuangshan_01.jpeg"],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "MMET9RdCtlXHRmfKmzLkM",
    name: "牛奶排",
    subtitle: "深圳最难海岸线",
    description:
      "牛奶排位于大鹏半岛最南端，是深圳难度最高的海岸线穿越路线。需要攀爬、绳降、泅渡等多种技能，被誉为深圳户外毕业线路。风景绝美但难度极高，仅限经验丰富的户外达人挑战。\n\n另有路线：牛奶排休闲观光线（适中/2-3h/3km）",
    address: "深圳市大鹏新区西涌牛奶排",
    latitude: 22.4234,
    longitude: 114.5012,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/niunai-cape/nainiupai_01.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/niunai-cape/nainiupai_01.jpg",
      "https://cos.gomate.live/locations/hiking/niunai-cape/nainiupai_02.jpg",
      "https://cos.gomate.live/locations/hiking/niunai-cape/nainiupai_03.jpg",
      "https://cos.gomate.live/locations/hiking/niunai-cape/nainiupai_04.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "PLBLsohhxp0ZVnx6rIRpw",
    name: "马峦山",
    subtitle: "深圳最大瀑布群",
    description:
      "马峦山位于深圳市东部山区，有深圳最大的瀑布群。这里谷深林茂，溪流潺潺，空气清新，是远离城市喧嚣的好去处。马峦山徒步路线平缓，适合各年龄段的户外爱好者，尤其是夏季避暑纳凉的好地方。\n\n另有路线：马峦山大环线（适中/4-5h/10km）",
    address: "深圳市坪山区马峦街道马峦山郊野公园",
    latitude: 22.6456,
    longitude: 114.3456,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/maluan-mountain/maluanshan_01.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/maluan-mountain/maluanshan_01.jpg",
      "https://cos.gomate.live/locations/hiking/maluan-mountain/maluanshan_02.jpg",
      "https://cos.gomate.live/locations/hiking/maluan-mountain/maluanshan_03.jpg",
      "https://cos.gomate.live/locations/hiking/maluan-mountain/maluanshan_04.jpg",
      "https://cos.gomate.live/locations/hiking/maluan-mountain/maluanshan_05.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "TAL5nwPsO3Csw8mnaPP4C",
    name: "深圳",
    subtitle: "创新之都",
    description:
      "深圳是中国改革开放的前沿城市，从一个小渔村发展成为国际化大都市。这里不仅有繁华的都市景观、现代化的建筑群，还有丰富的自然资源。深圳拥有众多山体公园和海岸线，如梧桐山、七娘山、东西涌等，是户外爱好者的天堂。同时，深圳也是一座充满活力的创新之城，汇集了来自全国各地的年轻人，夜生活丰富多彩，美食文化多元包容。",
    address: "广东省深圳市",
    latitude: 22.5431,
    longitude: 114.0579,
    supportedActivityTypes: ["explore"],
    coverImageUrl: "https://cos.gomate.live/locations/city/shenzhen/shenzhen_06.jpg",
    images: [
      "https://cos.gomate.live/locations/city/shenzhen/shenzhen_01.jpg",
      "https://cos.gomate.live/locations/city/shenzhen/shenzhen_02.jpg",
      "https://cos.gomate.live/locations/city/shenzhen/shenzhen_03.jpg",
      "https://cos.gomate.live/locations/city/shenzhen/shenzhen_04.jpg",
      "https://cos.gomate.live/locations/city/shenzhen/shenzhen_05.jpg",
      "https://cos.gomate.live/locations/city/shenzhen/shenzhen_06.jpg",
    ],
    status: "published",
    createdAt: 1772897870734,
    updatedAt: 1775293471791,
  },
  {
    id: "TCx0S_SREyl-wARMAlvhr",
    name: "大笔架山",
    subtitle: "深圳十峰之一",
    description:
      "大笔架山位于深圳与惠州交界处，海拔717米，是深圳十峰之一。山势起伏，是深圳经典的三水线的重要组成部分。这里原始生态保持完好，是户外爱好者的挑战圣地。\n\n另有路线：大笔架山环线（适中/3-4h/6km）",
    address: "深圳市龙岗区葵涌街道大笔架山",
    latitude: 22.6456,
    longitude: 114.4123,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/dabijia-mountain/dabijiashan_01.jpg",
    images: ["https://cos.gomate.live/locations/hiking/dabijia-mountain/dabijiashan_01.jpg"],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1772897870733,
  },
  {
    id: "VG_eTzdrxfy6o9vWQsMtI",
    name: "东西涌",
    subtitle: "中国最美八大海岸线之一",
    description:
      "东西涌海岸线位于大鹏半岛，是中国最美丽的八大海岸线之一，也是深圳最经典的海岸徒步线路。东涌到西涌的穿越路线全长约6公里，沿途可以欣赏到壮观的海蚀地貌、奇特的海岸礁石和清澈的海水。\n\n另有路线：东涌环线（轻松/1.5-2.5h/4km）",
    address: "深圳市大鹏新区南澳街道东涌/西涌",
    latitude: 22.4765,
    longitude: 114.5689,
    supportedActivityTypes: ["hiking"],
    coverImageUrl: "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_04.jpg",
    images: [
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_01.jpg",
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_02.jpg",
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_03.jpg",
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_04.jpg",
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_05.jpg",
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_06.jpg",
      "https://cos.gomate.live/locations/hiking/dongxi-coast/dongxiyong_07.jpg",
    ],
    status: "published",
    createdAt: 1772897870733,
    updatedAt: 1775288566493,
  },
];

export const LEGACY_TAGS: readonly LegacyTag[] = [
  {
    id: "tag-challenge",
    name: "挑战",
  },
  {
    id: "tag-city-walk",
    name: "城市漫游",
  },
  {
    id: "tag-coast",
    name: "海岸",
  },
  {
    id: "tag-coffee",
    name: "咖啡",
  },
  {
    id: "tag-family-friendly",
    name: "亲子",
  },
  {
    id: "tag-food",
    name: "美食",
  },
  {
    id: "tag-hiking",
    name: "徒步",
  },
  {
    id: "tag-leisure",
    name: "休闲",
  },
  {
    id: "tag-mountain",
    name: "山野",
  },
  {
    id: "tag-nature",
    name: "自然",
  },
  {
    id: "tag-night-view",
    name: "夜景",
  },
  {
    id: "tag-photography",
    name: "摄影",
  },
  {
    id: "tag-shopping",
    name: "购物",
  },
  {
    id: "tag-weekend",
    name: "周末",
  },
];

export const LEGACY_LOCATION_TAGS: readonly LegacyLocationTag[] = [
  {
    locationId: "-4SWWa9JWDhvNeqQU8_0d",
    tagId: "tag-hiking",
  },
  {
    locationId: "-4SWWa9JWDhvNeqQU8_0d",
    tagId: "tag-mountain",
  },
  {
    locationId: "-4SWWa9JWDhvNeqQU8_0d",
    tagId: "tag-photography",
  },
  {
    locationId: "3gg6eJC6wotvSqTKwneZ1",
    tagId: "tag-family-friendly",
  },
  {
    locationId: "3gg6eJC6wotvSqTKwneZ1",
    tagId: "tag-leisure",
  },
  {
    locationId: "3gg6eJC6wotvSqTKwneZ1",
    tagId: "tag-shopping",
  },
  {
    locationId: "4KT7wxG41Lf1KJMcYbf_j",
    tagId: "tag-hiking",
  },
  {
    locationId: "4KT7wxG41Lf1KJMcYbf_j",
    tagId: "tag-night-view",
  },
  {
    locationId: "4KT7wxG41Lf1KJMcYbf_j",
    tagId: "tag-weekend",
  },
  {
    locationId: "ALARwo1GBuwF-SuRV0mxJ",
    tagId: "tag-family-friendly",
  },
  {
    locationId: "ALARwo1GBuwF-SuRV0mxJ",
    tagId: "tag-hiking",
  },
  {
    locationId: "ALARwo1GBuwF-SuRV0mxJ",
    tagId: "tag-weekend",
  },
  {
    locationId: "bbv3epGZWsZvHXCdN22Sx",
    tagId: "tag-hiking",
  },
  {
    locationId: "bbv3epGZWsZvHXCdN22Sx",
    tagId: "tag-mountain",
  },
  {
    locationId: "bbv3epGZWsZvHXCdN22Sx",
    tagId: "tag-photography",
  },
  {
    locationId: "dYoJC0GnpzQznxDjmwR05",
    tagId: "tag-coffee",
  },
  {
    locationId: "dYoJC0GnpzQznxDjmwR05",
    tagId: "tag-leisure",
  },
  {
    locationId: "dYoJC0GnpzQznxDjmwR05",
    tagId: "tag-weekend",
  },
  {
    locationId: "FKIOkqhS1UAP0tpE7ddW1",
    tagId: "tag-challenge",
  },
  {
    locationId: "FKIOkqhS1UAP0tpE7ddW1",
    tagId: "tag-hiking",
  },
  {
    locationId: "FKIOkqhS1UAP0tpE7ddW1",
    tagId: "tag-mountain",
  },
  {
    locationId: "Ha2v4QFa518e_geUuz9eC",
    tagId: "tag-hiking",
  },
  {
    locationId: "Ha2v4QFa518e_geUuz9eC",
    tagId: "tag-mountain",
  },
  {
    locationId: "Ha2v4QFa518e_geUuz9eC",
    tagId: "tag-weekend",
  },
  {
    locationId: "hgIQruWnKPMJN-kq0YMGF",
    tagId: "tag-family-friendly",
  },
  {
    locationId: "hgIQruWnKPMJN-kq0YMGF",
    tagId: "tag-hiking",
  },
  {
    locationId: "hgIQruWnKPMJN-kq0YMGF",
    tagId: "tag-weekend",
  },
  {
    locationId: "location-shenzhen-wutongshan",
    tagId: "tag-hiking",
  },
  {
    locationId: "location-shenzhen-wutongshan",
    tagId: "tag-nature",
  },
  {
    locationId: "location-shenzhen-wutongshan",
    tagId: "tag-weekend",
  },
  {
    locationId: "MCpSM2OFiwnD17em5Oxvg",
    tagId: "tag-family-friendly",
  },
  {
    locationId: "MCpSM2OFiwnD17em5Oxvg",
    tagId: "tag-hiking",
  },
  {
    locationId: "MCpSM2OFiwnD17em5Oxvg",
    tagId: "tag-weekend",
  },
  {
    locationId: "MMET9RdCtlXHRmfKmzLkM",
    tagId: "tag-challenge",
  },
  {
    locationId: "MMET9RdCtlXHRmfKmzLkM",
    tagId: "tag-coast",
  },
  {
    locationId: "MMET9RdCtlXHRmfKmzLkM",
    tagId: "tag-hiking",
  },
  {
    locationId: "PLBLsohhxp0ZVnx6rIRpw",
    tagId: "tag-family-friendly",
  },
  {
    locationId: "PLBLsohhxp0ZVnx6rIRpw",
    tagId: "tag-hiking",
  },
  {
    locationId: "PLBLsohhxp0ZVnx6rIRpw",
    tagId: "tag-nature",
  },
  {
    locationId: "TAL5nwPsO3Csw8mnaPP4C",
    tagId: "tag-city-walk",
  },
  {
    locationId: "TAL5nwPsO3Csw8mnaPP4C",
    tagId: "tag-food",
  },
  {
    locationId: "TAL5nwPsO3Csw8mnaPP4C",
    tagId: "tag-night-view",
  },
  {
    locationId: "TCx0S_SREyl-wARMAlvhr",
    tagId: "tag-challenge",
  },
  {
    locationId: "TCx0S_SREyl-wARMAlvhr",
    tagId: "tag-hiking",
  },
  {
    locationId: "TCx0S_SREyl-wARMAlvhr",
    tagId: "tag-mountain",
  },
  {
    locationId: "VG_eTzdrxfy6o9vWQsMtI",
    tagId: "tag-challenge",
  },
  {
    locationId: "VG_eTzdrxfy6o9vWQsMtI",
    tagId: "tag-coast",
  },
  {
    locationId: "VG_eTzdrxfy6o9vWQsMtI",
    tagId: "tag-hiking",
  },
];

export const LEGACY_TEAMS: readonly LegacyTeam[] = [
  {
    id: "c5c9acfc-c4a9-4905-9f13-d8dc85936b9b",
    locationId: "hgIQruWnKPMJN-kq0YMGF",
    activityType: "hiking",
    title: "莲花山晨间散步 · 在山顶和深圳打个招呼",
    description:
      "周日早起走一走，沿公园开放步道慢慢上山，看一看城市风景，再结伴下山。计划中途留出休息和拍照时间，预计12:00结束。\n\n以轻松活动为主，不比速度，也不要求徒步经验。请带好饮水和薄外套；如遇雨天或公园管制，提前沟通调整。",
    startAt: 1796518800000,
    endAt: 1796529600000,
    maxParticipants: 6,
    requirements: [
      "穿防滑运动鞋，自备饮水",
      "遵守公园规定，不走未开放路线",
      "按自己的体力行走，及时告知身体不适",
    ],
    recruitmentStatus: "closed",
    formedAt: null,
    cancelledAt: null,
    meetingPoint: "09:00 莲花山公园南门外集合，出发前在队内确认具体位置。",
    createdAt: 1792249807082,
    updatedAt: 1796616045000,
    version: 2,
  },
  {
    id: "ea82a7d7-e1a6-4289-916e-6db15ad1c37f",
    locationId: "location-shenzhen-wutongshan",
    activityType: "hiking",
    title: "梧桐山年末登高 · 把这一年留在山风里",
    description:
      "用一场山间徒步给这一年收个尾。计划从梧桐山北大门出发，沿步道慢慢上行，途中休息、拍照，视天气和队员体力决定折返点，预计14:00左右返回山下。\n\n不赶速度、不追求登顶，大家结伴走完全程。午餐与饮水自备，交通各自安排；如遇降雨、大风或景区临时管制，提前沟通调整行程。",
    startAt: 1798678800000,
    endAt: 1798696800000,
    maxParticipants: 6,
    requirements: [
      "有基础徒步体能，穿防滑运动鞋",
      "自备饮水、简餐和防风外套",
      "遵守景区规定，不离队、不走未开放路线",
    ],
    recruitmentStatus: "closed",
    formedAt: 1792326473013,
    cancelledAt: null,
    meetingPoint: "09:00 梧桐山北大门广场集合，提前十分钟到达；具体碰面位置出发前在队内确认。",
    createdAt: 1792243052388,
    updatedAt: 1792326473013,
    version: 1,
  },
  {
    id: "54172dab-3fa7-43c3-96ba-c5cc827e06d3",
    locationId: "-4SWWa9JWDhvNeqQU8_0d",
    activityType: "travel",
    title: "大鹏年末短途游 · 去山海之间收个尾",
    description:
      "今年最后一天，给自己安排一次深圳市内的山海短途游。上午在杨梅坑碰面，沿海边走走，午间休息用餐，下午前往鹿嘴一带，视天气、开放情况和体力选择大雁顶步道的合适路段，预计18:00结束。\n\n以看海、拍照和慢慢走为主，不安排包车或住宿，也不强求登顶。交通、餐饮及可能产生的景区费用各自承担，出发前统一确认开放信息；遇恶劣天气或管制则调整或取消。",
    startAt: 1798682400000,
    endAt: 1798711200000,
    maxParticipants: 6,
    requirements: [
      "能接受一定步行与台阶，自备防滑鞋和饮水",
      "提前安排往返交通，按时集合",
      "遵守景区开放范围，不攀爬礁石、不擅自下海",
    ],
    recruitmentStatus: "open",
    formedAt: null,
    cancelledAt: null,
    meetingPoint: "10:00 杨梅坑公交站附近集合，具体碰面位置出发前在队内确认；往返交通自行安排。",
    createdAt: 1792243147103,
    updatedAt: 1792244333000,
    version: 1,
  },
  {
    id: "9247881e-cf94-485f-9ba6-4f462324b210",
    locationId: "dYoJC0GnpzQznxDjmwR05",
    activityType: "leisure",
    title: "年末咖啡小聚 · 聊聊这一年的小收获",
    description:
      "找一家咖啡馆，给忙碌的一年留两个小时的空白。每个人可以带来一本喜欢的书、一张照片，或者一件今年的小开心，想到哪里聊到哪里。\n\n四人小桌，轻松认识新朋友，不做正式分享，也不要求准备内容。饮品各自点单结账，预计16:30结束；座位以门店当天情况为准，出发前会确认营业安排。",
    startAt: 1798698600000,
    endAt: 1798705800000,
    maxParticipants: 4,
    requirements: [
      "按时到场，临时有事提前告知",
      "尊重不同观点，交流不劝酒、不推销",
      "饮品自理，拍照前征得同桌同意",
    ],
    recruitmentStatus: "open",
    formedAt: null,
    cancelledAt: null,
    meetingPoint: "14:30 在壹方天地B区 Kuddo Coffee 门口碰面，具体座位到店后在队内确认。",
    createdAt: 1792243123665,
    updatedAt: 1792244333000,
    version: 1,
  },
  {
    id: "ef64276f-b980-4cc0-b96a-deea346ebf3b",
    locationId: "TAL5nwPsO3Csw8mnaPP4C",
    activityType: "explore",
    title: "深圳年末漫游 · 收集最后一场日落",
    description:
      "把今年最后一个傍晚留给深圳湾。沿海滨步道散步，看看城市天际线，找个舒服的位置等日落，再一起聊聊这一年值得记住的小事。\n\n全程以轻松步行为主，约4公里，边走边停，预计19:00结束。手机或相机都欢迎，不安排赶场打卡；饮品和晚餐按个人需要自理。遇到雨天会提前沟通调整安排。",
    startAt: 1798704000000,
    endAt: 1798714800000,
    maxParticipants: 8,
    requirements: [
      "穿舒适的步行鞋，自备饮水和薄外套",
      "尊重彼此的拍摄意愿，合照发布前先征求同意",
      "按时集合，临时变动提前沟通",
    ],
    recruitmentStatus: "open",
    formedAt: null,
    cancelledAt: null,
    meetingPoint: "16:00 深圳湾公园地铁站D2出口集合，出发前在队内确认碰面位置。",
    createdAt: 1792243099243,
    updatedAt: 1792244333000,
    version: 1,
  },
];
