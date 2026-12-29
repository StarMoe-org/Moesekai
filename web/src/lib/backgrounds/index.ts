export type {
    BackgroundCatalog,
    BackgroundCategory,
    BackgroundEntry,
    BackgroundPrefix,
    BackgroundRegion,
} from "./types";
export {
    BACKGROUND_CATEGORIES,
    BACKGROUND_PREFIXES,
    BACKGROUND_REGIONS,
    DEFAULT_BACKGROUND_REGION,
    backgroundAssetSource,
    backgroundAssetSourceFrom,
    buildBackgroundCatalog,
    classifyBackground,
    fetchBackgroundCatalog,
    getBackgroundLosslessUrl,
    getBackgroundSearchText,
    getBackgroundWebpUrl,
    isBackgroundCategory,
    isBackgroundPrefix,
    normalizeBackgroundRegion,
} from "./catalog";
export { useBackgroundCatalog, type BackgroundCatalogState } from "./useBackgroundCatalog";
