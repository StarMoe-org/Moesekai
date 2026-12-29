import assert from "node:assert/strict";
import test from "node:test";
import { HOME_LAYOUT_CSS_SOURCE, HOME_SECTION_IDS, HOME_SHORTCUT_IDS } from "../src/lib/home-layout.ts";
import { moveListItem } from "../src/lib/ordered-preferences.ts";

const css = (stored) => new Function(`return (${HOME_LAYOUT_CSS_SOURCE})(this)`).call({ getItem: (key) => (key in stored ? stored[key] : null) });

test("the default layout, and none at all, need no rule before the first paint", () => {
    assert.equal(css({}), "");
    assert.equal(css({ home_dynamic_sections: JSON.stringify({ order: HOME_SECTION_IDS, hidden: [] }), home_shortcuts: JSON.stringify({ order: HOME_SHORTCUT_IDS, hidden: [] }) }), "");
});

test("a saved layout orders and hides by known ids only", () => {
    const out = css({ home_dynamic_sections: JSON.stringify({ order: ["live", "live", "x\"]{}body{display:none}["], hidden: ["cards", "nope"] }) });
    assert.match(out, /^\[data-home-section="live"\]\{order:0\}\[data-home-section="event"\]\{order:1\}/);
    assert.match(out, /\[data-home-section="cards"\]\{display:none!important\}/);
    assert.doesNotMatch(out, /body|nope/);
    assert.equal(css({ home_shortcuts: "not json", home_dynamic_sections: "null" }), "");
});

test("an entry moves by any number of places and the others close up", () => {
    assert.deepEqual(moveListItem(["a", "b", "c", "d"], 3, -3), ["d", "a", "b", "c"]);
    assert.deepEqual(moveListItem(["a", "b", "c", "d"], 1, 1), ["a", "c", "b", "d"]);
    assert.deepEqual(moveListItem(["a", "b"], 0, -1), ["a", "b"]);
});
