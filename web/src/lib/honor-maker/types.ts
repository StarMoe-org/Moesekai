import type { ServerSourceType } from "@/lib/fetch";

export type HonorRarity = "low" | "middle" | "high" | "highest";
export type HonorRegion = ServerSourceType;
export type WordEngine = "jp" | "cn" | "custom";
export type WordStyle = "auto" | "normal" | "feather" | "flower" | "star" | "custom";
export type WordLayoutMode = "bonds" | "single";
export type OfficialWordKind = "bonds" | "single";
export type CnPreset = "game-lanting" | "game-sourcehan";
export type GradientMode = "auto" | "solid" | "whole" | "per_line";
export type FrameKind = "standard" | "white" | "special" | "none";
export type SlotKind = "main" | "sub";
export type LevelDisplayKind = "stars" | "birthday" | "fcap" | "none";
export type CustomPresetKind = "single_fan" | "single_oshi" | "event_wl" | "birthday" | "free";
export type BondsBgType = "character" | "solid" | "gradient" | "auto_avatar" | "upload";
export type CustomBgType =
    | "official_style_1"
    | "official_style_2"
    | "character"
    | "solid"
    | "gradient"
    | "auto_sprite"
    | "upload"
    | "official_honor";
export type BgFitMode = "cover" | "stretch" | "contain";
export type BgGradientAngle = "horizontal" | "vertical" | "diagonal";
export type SplitMode = "sharp" | "soft" | "diagonal";
export type BondsViewType =
    | "normal"
    | "reverse"
    | "unit_virtual_singer"
    | "unit_virtual_singer_reverse";
export type DeckLayoutKind = "horizontal" | "profile_row" | "multilive_card" | "stacked";
export type DeckThemeKind = "transparent" | "light_card" | "dark_card";
export type WorkspaceTab = "bonds" | "custom" | "official" | "deck";
export type PreviewBackdrop = "checker" | "light" | "game" | "dark";

export interface WordConfig {
    text: string;
    layout_mode: WordLayoutMode;
    engine: WordEngine;
    cn_preset: CnPreset;
    font_id: string | null;
    style: WordStyle;
    fill_top: string;
    fill_bottom: string;
    stroke_color: string;
    halo_color: string;
    gradient_mode: GradientMode;
    font_size: number | null;
    fill_weight: number | null;
    stroke_width: number | null;
    halo_width: number | null;
    tracking: number | null;
    line_height: number | null;
    max_width: number;
    center_x: number | null;
    offset_x: number;
    offset_y: number;
    auto_shrink: boolean;
    official_word_asset: string | null;
    official_word_kind: OfficialWordKind;
    official_word_tier: "01" | "02" | "03" | "04" | null;
    official_word_region: HonorRegion;
}

export interface BondsSideConfig {
    source_type: "character" | "blank_stamp" | "upload" | "none";
    character_unit_id: number;
    blank_stamp_path?: string | null;
    strip_white_outline?: boolean;
    upload_id: string | null;
    circle_crop: boolean;
    auto_trim: boolean;
    scale: number;
    offset_x: number;
    offset_y: number;
    flip_x: boolean;
    clip_center: boolean;
    bg_type: BondsBgType;
    bg_character_id: number | null;
    bg_color: string;
    bg_color_2: string;
    bg_upload_id: string | null;
    bg_texture_opacity: number;
}

export interface BondsRenderConfig {
    slot: SlotKind;
    rarity: HonorRarity;
    level: number;
    show_stars: boolean;
    left: BondsSideConfig;
    right: BondsSideConfig;
    split_mode: SplitMode;
    split_position: number;
    frame_kind: FrameKind;
    special_frame_name: string | null;
    special_frame_region: HonorRegion;
    word: WordConfig;
    show_word_on_sub: boolean;
    scale_out: number;
}

export interface CustomSpriteConfig {
    enabled: boolean;
    source_type: "blank_stamp" | "character" | "upload";
    blank_stamp_path: string | null;
    character_unit_id: number;
    upload_id: string | null;
    circle_crop: boolean;
    auto_trim: boolean;
    strip_white_outline: boolean;
    scale: number;
    x: number;
    y: number;
    sub_auto_center: boolean;
    sub_x: number;
    sub_y: number;
    sub_scale: number;
    flip_x: boolean;
}

export interface CustomPlateRenderConfig {
    slot: SlotKind;
    preset: CustomPresetKind;
    rarity: HonorRarity;
    level: number;
    level_display: LevelDisplayKind;
    show_medal: boolean;
    medal_tier: number;
    fcap_value: string;
    fcap_scroll_asset: string | null;
    bg_type: CustomBgType;
    bg_character_id: number;
    bg_color: string;
    bg_color_2: string;
    bg_gradient_angle: BgGradientAngle;
    bg_texture_opacity: number;
    bg_upload_id: string | null;
    bg_fit: BgFitMode;
    bg_offset_x: number;
    bg_offset_y: number;
    bg_scale: number;
    official_bg_asset: string | null;
    official_bg_is_rank_match: boolean;
    official_bg_region: HonorRegion;
    sprite: CustomSpriteConfig;
    secondary_sprite: CustomSpriteConfig;
    apply_mask: boolean;
    frame_kind: FrameKind;
    special_frame_name: string | null;
    special_frame_region: HonorRegion;
    official_rank_asset: string | null;
    official_rank_is_rank_match: boolean;
    official_rank_region: HonorRegion;
    official_rank_offset_x: number;
    official_rank_offset_y: number;
    word: WordConfig;
    word_above_frame: boolean;
    show_word_on_sub: boolean;
    scale_out: number;
}

export interface OfficialRenderConfig {
    region: HonorRegion;
    profile_honor_type: "normal" | "bonds";
    honor_id: number;
    honor_level: number;
    slot: SlotKind;
    rarity_override: HonorRarity | null;
    honor_background_id: number | null;
    honor_word_id: number | null;
    bonds_honor_word_id: number | null;
    bonds_honor_view_type: BondsViewType;
    custom_word_override: WordConfig | null;
    fcap_value: string | null;
    scale_out: number;
}

export interface DeckSlotItem {
    mode: "empty" | "bonds" | "custom" | "official";
    label?: string;
    bonds?: BondsRenderConfig;
    custom?: CustomPlateRenderConfig;
    official?: OfficialRenderConfig;
}

export interface DeckRenderConfig {
    main: DeckSlotItem;
    sub1: DeckSlotItem;
    sub2: DeckSlotItem;
    layout: DeckLayoutKind;
    theme: DeckThemeKind;
    player_name: string;
    scale_out: number;
}

export interface SavedPreset {
    id: string;
    name: string;
    mode: "bonds" | "custom";
    createdAt: number;
    bonds?: BondsRenderConfig;
    custom?: CustomPlateRenderConfig;
}

export interface HonorMakerCharacterUnit {
    id: number;
    characterId: number;
    unit: string;
    unitShort: string;
    color: string;
    singleStrokeColor: string;
    isUnitVs: boolean;
    displayName: string;
    shortName: string;
}

export interface SpecialFrameEntry {
    frameName: string;
    category: "wl" | "event" | "birthday" | "other";
    sampleTitle: string;
    groupId: number;
    rarityTiers: number[];
    region: HonorRegion;
}

export interface SingleHonorWordEntry {
    id: number;
    groupId: number;
    characterId: number;
    seq: number;
    name: string;
    description: string;
    assetbundleName: string;
    isOshi: boolean;
}

export interface SingleHonorBackgroundEntry {
    id: number;
    groupId: number;
    characterId: number;
    seq: number;
    name: string;
    assetbundleName: string;
    styleIndex: 1 | 2;
}

export interface BondsWordEntry {
    id: number;
    bondsGroupId: number;
    cid1: number;
    cid2: number;
    seq: number;
    name: string;
    description: string;
    assetbundleName: string;
    region: HonorRegion;
}

export interface BlankStampEntry {
    id: string;
    characterId: number;
    characterKey: string;
    img: string;
    name: string;
    tag: string;
    color: string;
}

export type OfficialCategory =
    | "all"
    | "wl"
    | "character"
    | "bonds"
    | "birthday"
    | "event"
    | "achievement"
    | "rank_match";

export interface OfficialCatalogItem {
    profileHonorType: "normal" | "bonds";
    honorId: number;
    region: HonorRegion;
    name: string;
    groupName: string;
    groupId: number;
    honorType: string;
    category: Exclude<OfficialCategory, "all">;
    rarity: HonorRarity;
    maxLevel: number;
    defaultLevel: number;
    hasSpecialFrame: boolean;
    frameName: string | null;
    isMedalDisplayed: boolean;
    isFcap: boolean;
    characterIds: number[];
    bondsGroupId?: number;
    unitId1?: number;
    unitId2?: number;
    supportsCharacterStyle: boolean;
}

export interface RemixDraft {
    targetTab: "bonds" | "custom";
    label: string;
    bonds?: BondsRenderConfig;
    custom?: CustomPlateRenderConfig;
}

export interface HonorMakerFontEntry {
    id: string;
    family: string;
    labelKey?: string;
    customLabel?: string;
    source: "cdn" | "local-open" | "uploaded";
    url?: string;
    weight?: string;
    loaded: boolean;
}

export const DEFAULT_BONDS_WORD: WordConfig = {
    text: "Leo/need\u306e\u306f\u3058\u307e\u308a",
    layout_mode: "bonds",
    engine: "jp",
    cn_preset: "game-lanting",
    font_id: null,
    style: "auto",
    fill_top: "#FFFFFF",
    fill_bottom: "#FFEC9E",
    stroke_color: "#666688",
    halo_color: "#FFFFFF",
    gradient_mode: "auto",
    font_size: null,
    fill_weight: null,
    stroke_width: null,
    halo_width: null,
    tracking: null,
    line_height: null,
    max_width: 170,
    center_x: null,
    offset_x: 0,
    offset_y: 0,
    auto_shrink: true,
    official_word_asset: null,
    official_word_kind: "bonds",
    official_word_tier: null,
    official_word_region: "jp",
};

export const DEFAULT_SINGLE_WORD: WordConfig = {
    text: "\u30df\u30af\u63a8\u3057",
    layout_mode: "single",
    engine: "jp",
    cn_preset: "game-lanting",
    font_id: null,
    style: "auto",
    fill_top: "#F7DE7B",
    fill_bottom: "#FBFEBE",
    stroke_color: "#119988",
    halo_color: "#FFFFFF",
    gradient_mode: "auto",
    font_size: null,
    fill_weight: null,
    stroke_width: null,
    halo_width: null,
    tracking: null,
    line_height: null,
    max_width: 215,
    center_x: 136.5,
    offset_x: 0,
    offset_y: 0,
    auto_shrink: true,
    official_word_asset: null,
    official_word_kind: "single",
    official_word_tier: null,
    official_word_region: "jp",
};

export const DEFAULT_BONDS_CONFIG: BondsRenderConfig = {
    slot: "main",
    rarity: "high",
    level: 8,
    show_stars: true,
    left: {
        source_type: "character",
        character_unit_id: 1,
        blank_stamp_path: "ichika/ichika1.webp",
        strip_white_outline: true,
        upload_id: null,
        circle_crop: true,
        auto_trim: true,
        scale: 1,
        offset_x: 0,
        offset_y: 0,
        flip_x: false,
        clip_center: true,
        bg_type: "character",
        bg_character_id: null,
        bg_color: "#33AAEE",
        bg_color_2: "#66DDFF",
        bg_upload_id: null,
        bg_texture_opacity: 0.85,
    },
    right: {
        source_type: "character",
        character_unit_id: 2,
        blank_stamp_path: "saki/saki1.webp",
        strip_white_outline: true,
        upload_id: null,
        circle_crop: true,
        auto_trim: true,
        scale: 1,
        offset_x: 0,
        offset_y: 0,
        flip_x: false,
        clip_center: true,
        bg_type: "character",
        bg_character_id: null,
        bg_color: "#FFDD44",
        bg_color_2: "#FFEE88",
        bg_upload_id: null,
        bg_texture_opacity: 0.85,
    },
    split_mode: "sharp",
    split_position: 0.5,
    frame_kind: "standard",
    special_frame_name: null,
    special_frame_region: "jp",
    word: { ...DEFAULT_BONDS_WORD },
    show_word_on_sub: false,
    scale_out: 2,
};

export const DEFAULT_CUSTOM_CONFIG: CustomPlateRenderConfig = {
    slot: "main",
    preset: "single_oshi",
    rarity: "highest",
    level: 11,
    level_display: "stars",
    show_medal: true,
    medal_tier: 1,
    fcap_value: "39",
    fcap_scroll_asset: null,
    bg_type: "official_style_2",
    bg_character_id: 21,
    bg_color: "#33CCBB",
    bg_color_2: "#4A78E8",
    bg_gradient_angle: "diagonal",
    bg_texture_opacity: 0.9,
    bg_upload_id: null,
    bg_fit: "cover",
    bg_offset_x: 0,
    bg_offset_y: 0,
    bg_scale: 1,
    official_bg_asset: null,
    official_bg_is_rank_match: false,
    official_bg_region: "jp",
    sprite: {
        enabled: false,
        source_type: "blank_stamp",
        blank_stamp_path: "miku/miku1.webp",
        character_unit_id: 21,
        upload_id: null,
        circle_crop: false,
        auto_trim: true,
        strip_white_outline: true,
        scale: 1,
        x: 294,
        y: 38,
        sub_auto_center: true,
        sub_x: 90,
        sub_y: 38,
        sub_scale: 1,
        flip_x: false,
    },
    secondary_sprite: {
        enabled: false,
        source_type: "blank_stamp",
        blank_stamp_path: null,
        character_unit_id: 1,
        upload_id: null,
        circle_crop: false,
        auto_trim: true,
        strip_white_outline: true,
        scale: 0.9,
        x: 78,
        y: 38,
        sub_auto_center: true,
        sub_x: 90,
        sub_y: 38,
        sub_scale: 1,
        flip_x: false,
    },
    apply_mask: true,
    frame_kind: "standard",
    special_frame_name: null,
    special_frame_region: "jp",
    official_rank_asset: null,
    official_rank_is_rank_match: false,
    official_rank_region: "jp",
    official_rank_offset_x: 0,
    official_rank_offset_y: 0,
    word: { ...DEFAULT_SINGLE_WORD },
    word_above_frame: false,
    show_word_on_sub: false,
    scale_out: 2,
};

export const DEFAULT_DECK_CONFIG: DeckRenderConfig = {
    main: { mode: "empty" },
    sub1: { mode: "empty" },
    sub2: { mode: "empty" },
    layout: "multilive_card",
    theme: "light_card",
    player_name: "Sekai Player",
    scale_out: 2,
};

export function cloneConfig<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}
