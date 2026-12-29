/**
 * What the home page is made of, for the page itself and for the script that runs before the first
 * paint: a visitor's own layout is applied there as CSS, or the default would show for a second.
 */
export const HOME_SECTION_IDS = ["event", "cards", "music", "live"] as const;
export const HOME_SHORTCUT_IDS = [
    "deckRecommend", "deckComparator", "scoreControl", "cards", "music", "events", "gacha", "character", "sticker", "comic",
    "live", "mysekai", "costumes", "honors", "profile", "prediction", "predictionPlanner", "guessWho", "chartPreview", "bilibili",
] as const;
export const HOME_LAYOUT_STORAGE_KEY = "home_dynamic_sections";
export const HOME_SHORTCUTS_STORAGE_KEY = "home_shortcuts";
export const HOME_LAYOUT_STYLE_ID = "home-layout-boot";

/**
 * Source of a function `(storage) => css`: the order and the hidden entries of both lists, as rules on
 * `data-home-section` and `data-shortcut`. Only ids known here get into the CSS.
 */
export const HOME_LAYOUT_CSS_SOURCE = `function (storage) {
    var css = '';
    [
        [${JSON.stringify(HOME_SHORTCUTS_STORAGE_KEY)}, 'data-shortcut', ${JSON.stringify(HOME_SHORTCUT_IDS)}],
        [${JSON.stringify(HOME_LAYOUT_STORAGE_KEY)}, 'data-home-section', ${JSON.stringify(HOME_SECTION_IDS)}]
    ].forEach(function (list) {
        try {
            var saved = JSON.parse(storage.getItem(list[0]) || 'null');
            if (!saved) return;
            var known = list[2];
            var pick = function (ids) {
                return (Array.isArray(ids) ? ids : []).filter(function (id, at, all) { return known.indexOf(id) >= 0 && all.indexOf(id) === at; });
            };
            var order = pick(saved.order);
            order = order.concat(known.filter(function (id) { return order.indexOf(id) < 0; }));
            if (order.join() !== known.join()) {
                order.forEach(function (id, at) { css += '[' + list[1] + '="' + id + '"]{order:' + at + '}'; });
            }
            pick(saved.hidden).forEach(function (id) { css += '[' + list[1] + '="' + id + '"]{display:none!important}'; });
        } catch (e) {}
    });
    return css;
}`;
