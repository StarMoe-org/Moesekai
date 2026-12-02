import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const webRoot = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const readWeb = (relativePath) => readFileSync(path.join(webRoot, relativePath), "utf8");
const modules = new Map();
function loadMessages(filename) {
    if (modules.has(filename)) return modules.get(filename);
    const exports = {};
    modules.set(filename, exports);
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    new Function("require", "exports", compiled)((id) => {
        if (id.startsWith(".")) {
            const base = path.resolve(path.dirname(filename), id);
            const resolved = [base + ".ts", path.join(base, "index.ts")].find(existsSync);
            assert.ok(resolved, `Cannot resolve ${id}`);
            return loadMessages(resolved);
        }
        return require(id);
    }, exports);
    return exports;
}

test("all five UI locales contain nonempty scoped view, filter range and home customization labels", () => {
    for (const [locale, exportName] of Object.entries({ "en-US": "enUSMessages", "ja-JP": "jaJPMessages", "ko-KR": "koKRMessages", "zh-CN": "zhCNMessages", "zh-TW": "zhTWMessages" })) {
        const messages = loadMessages(path.join(webRoot, `src/lib/i18n/messages/${locale}/index.ts`))[exportName];
        const groups = [
            ["common.view", messages.common.view, ["grid", "table", "label"]],
            ["common.filter", messages.common.filter, ["difficultyRange", "minimum", "maximum", "difficultiesHint", "sortDifficulty"]],
            ["common.action", messages.common.action, ["moveUp", "moveDown"]],
            ["page.home.customize", messages.page.home.customize, ["open", "title", "description", "reset"]],
            ["page.home.shortcutsCustomize", messages.page.home.shortcutsCustomize, ["open", "title", "description"]],
            ["settings.sidebarOrder", messages.settings.sidebarOrder, ["sectionTitle", "description", "open", "title", "groups", "items", "reset"]],
            ["page.honors.badgeVariant", messages.page.honors.badgeVariant, ["label", "main", "sub"]],
        ];
        for (const [prefix, group, keys] of groups) {
            assert.ok(group, `${locale} ${prefix}`);
            for (const key of keys) {
                assert.equal(typeof group[key], "string", `${locale} ${prefix}.${key}`);
                assert.ok(group[key].trim(), `${locale} ${prefix}.${key} must not be blank`);
            }
        }
    }
});

test("mobile navbar keeps the keyboard shortcut help inside a desktop-only wrapper", () => {
    const source = ts.createSourceFile("MainNavbar.tsx", readWeb("src/components/MainNavbar.tsx"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let found = false;
    function visit(node) {
        if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === "IconButton" && node.attributes.getText(source).includes("icon={mdKeyboard}")) {
            found = true;
            const wrapper = node.parent;
            assert.ok(ts.isJsxElement(wrapper));
            assert.match(wrapper.openingElement.attributes.getText(source), /className="hidden md:block"/);
            assert.match(node.attributes.getText(source), /onClick=\{onShortcutsHelpToggle\}/);
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    assert.ok(found, "keyboard shortcut help remains available on desktop");
});

test("story entry cards use primary/surface styling rather than tertiary actions", () => {
    const source = readWeb("src/app/story/client.tsx");
    assert.match(source, /<Card\b[^>]*variant="filled"/);
    assert.match(source, /bg-primary-container text-on-primary-container/);
    assert.doesNotMatch(source, /(?:bg-|text-|color=")tertiary/);
});

test("card filter thumbnail choice shares the global preference setter", () => {
    const source = readWeb("src/components/cards/CardFilters.tsx");
    assert.match(source, /const \{ useTrainedThumbnail, setUseTrainedThumbnail(?:, \w+)* \} = useTheme\(\)/);
    assert.match(source, /value=\{useTrainedThumbnail \? "trained" : "normal"\}/);
    assert.match(source, /onValueChange=\{\(value\) => setUseTrainedThumbnail\(value === "trained"\)\}/);
    assert.doesNotMatch(source, /useState|localStorage|sessionStorage/);
});

test("card tables show both available artworks, without inventing missing normal or trained art", () => {
    const React = require("react");
    const { renderToStaticMarkup } = require("react-dom/server");
    const compile = (relativePath, resolve) => {
        const output = ts.transpileModule(readWeb(relativePath), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
        }).outputText;
        const exports = {};
        new Function("require", "exports", output)(resolve, exports);
        return exports;
    };
    const types = compile("src/types/types.ts", id => id === "@/lib/theme-seeds" ? { THEME_SEED_COLORS: {} } : require(id));
    // The table view lives in CardTable; CardGrid hands `view="table"` to it.
    assert.match(readWeb("src/components/cards/CardGrid.tsx"), /view === "table"[\s\S]{0,40}<CardTable cards=\{cards\}/);
    const { default: CardGrid } = compile("src/components/cards/CardTable.tsx", (id) => {
        if (id === "react") return React;
        if (id === "@/types/types") return types;
        if (id === "@/contexts/I18nContext") return { useI18n: () => ({ t: key => key, formatDate: String }) };
        if (id === "@/contexts/ThemeContext") return { useTheme: () => ({ assetSource: "main" }) };
        if (id === "@/lib/i18n") return { getCharacterName: () => "Character" };
        if (id === "@/lib/assets") return { getAttrIconUrl: () => "", getCharacterChibiIconUrl: () => "", getUnitTabIconUrl: () => "" };
        if (id === "@/lib/skill") return { getCardMaxSkillMultiplier: () => null, getCardSkillTypes: () => [] };
        if (id === "@/hooks/useCardSupplyType") return { getCardSupplyMeta: () => ({ colorClass: "", icon: "M0 0" }) };
        if (id === "./SekaiCardThumbnail") return { __esModule: true, default: ({ trained }) => React.createElement("img", { "data-trained": String(trained) }) };
        if (id === "@/components/common/TranslatedText") return { TranslatedText: () => null };
        if (id === "@/components/md3") return { Icon: () => null };
        return { __esModule: true, default: ({ children }) => React.createElement("a", null, children) };
    });
    const base = { id: 1, cardRarityType: "rarity_4", specialTrainingPower1BonusFixed: 1, specialTrainingPower2BonusFixed: 0, specialTrainingPower3BonusFixed: 0 };
    const artworks = card => [...renderToStaticMarkup(React.createElement(CardGrid, { cards: [card], view: "table" })).matchAll(/data-trained="(true|false)"/g)].map(match => match[1]);
    assert.deepEqual(artworks(base), ["false", "true"]);
    assert.deepEqual(artworks({ ...base, initialSpecialTrainingStatus: "done" }), ["true"]);
    assert.deepEqual(artworks({ ...base, specialTrainingPower1BonusFixed: 0 }), ["false"]);
    assert.deepEqual(artworks({ ...base, cardRarityType: "rarity_birthday" }), ["false"]);
});

test("honor detail dialogs toggle between main and sub badge previews and export filenames", async () => {
    const { JSDOM } = require("jsdom");
    const React = require("react");
    const { act } = React;
    const { createRoot } = require("react-dom/client");
    const { renderToStaticMarkup } = require("react-dom/server");

    const compile = (relativePath, resolve) => {
        const output = ts.transpileModule(readWeb(relativePath), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
        }).outputText;
        const exports = {};
        new Function("require", "exports", output)(resolve, exports);
        return exports;
    };

    let lastPreviewFileName = "";
    // Character honor style tables: two backgrounds and two words for honor group 17.
    const honorStyleTables = {
        backgrounds: [
            { id: 11702, seq: 2, honorGroupId: 17, assetbundleName: "honor_bg_style_02_17", name: "BG2", description: "Rank 180" },
            { id: 11701, seq: 1, honorGroupId: 17, assetbundleName: "honor_bg_style_01_17", name: "BG1", description: "Rank 5" },
            { id: 10101, seq: 1, honorGroupId: 1, assetbundleName: "honor_bg_style_01_01", name: "Other", description: "" },
        ],
        words: [
            { id: 11701, seq: 1, honorGroupId: 17, assetbundleName: "honor_word_17_01", name: "Fan", description: "Rank 5" },
            { id: 11702, seq: 2, honorGroupId: 17, assetbundleName: "honor_word_17_02", name: "Oshi", description: "Rank 180" },
        ],
    };
    const honorStyles = compile("src/lib/character-honor-styles.ts", (id) => {
        if (id === "@/lib/fetch") return { fetchMasterData: async () => [], getCurrentServer: () => "jp" };
        return require(id);
    });
    const assets = new Proxy({}, { get: (_target, name) => () => "https://example.com/" + String(name) + ".webp" });
    const bondsLayout = compile("src/lib/bonds-honor-layout.ts", require);
    const honorArt = compile("src/lib/honor-art.ts", (id) => {
        if (id === "@/lib/bonds-honor-layout") return bondsLayout;
        if (id === "@/lib/assets") return assets;
        return require(id);
    });
    const degreeProps = [];
    const resolve = (id) => {
        if (id === "./HonorLevelPicker") return honorLevelPicker;
        if (id === "react") return React;
        if (id === "@/hooks/useCharacterHonorStyles") {
            return { useCharacterHonorStyles: (_server, enabled) => (enabled ? honorStyleTables : null) };
        }
        if (id === "@/lib/character-honor-styles") return honorStyles;
        if (id === "@/components/md3/icons") return { mdSwapHoriz: "M0 0" };
        if (id === "@/lib/honor-art") return honorArt;
        if (id === "@/lib/honor-level-descriptions") return { getHonorLevelSongRequirement: () => undefined };
        if (id === "@/contexts/I18nContext") return { useI18n: () => ({ t: (key) => key }) };
        if (id === "@/lib/i18n") return { getCharacterName: (_t, charId) => `Chara${charId}` };
        if (id === "@/hooks/useSvgPreviewActions") {
            return {
                useSvgPreviewActions: ({ fileName }) => {
                    lastPreviewFileName = fileName;
                    return { headerActions: null, errorMessage: null };
                },
            };
        }
        if (id === "@/components/common/Modal") {
            return {
                __esModule: true,
                default: ({ isOpen, children }) => (isOpen ? React.createElement("div", { "data-modal": "open" }, children) : null),
            };
        }
        if (id === "@/components/md3") {
            return {
                Button: ({ children, disabled, onClick, selected, "aria-label": label }) => React.createElement(
                    "button", { disabled, onClick, "aria-label": label, "aria-pressed": selected }, children,
                ),
                Radio: ({ name, value, checked, onSelect, label }) => React.createElement(
                    "label", null, React.createElement("input", { type: "radio", name, value, checked, onChange: onSelect }), label,
                ),
                TextField: ({ id, type, value, onValueChange }) => React.createElement("input", { id, type, value, onInput: (event) => onValueChange(event.target.value), onChange: () => {} }),
                SegmentedButton: ({ value, onValueChange, options }) =>
                    React.createElement(
                        "div",
                        { role: "radiogroup" },
                        options.map((opt) =>
                            React.createElement(
                                "button",
                                {
                                    key: opt.value,
                                    type: "button",
                                    "data-segment": opt.value,
                                    disabled: opt.disabled,
                                    "aria-checked": String(value === opt.value),
                                    onClick: () => onValueChange(opt.value),
                                },
                                opt.label,
                            ),
                        ),
                    ),
            };
        }
        if (id === "./DegreeImage") {
            return {
                __esModule: true,
                default: (props) => {
                    const { sub = false, honorLevel } = props;
                    degreeProps.push(props);
                    return React.createElement("svg", { "data-degree-sub": String(sub), "data-level": String(honorLevel ?? "") });
                },
            };
        }
        if (id === "./BondsDegreeImage") {
            return {
                __esModule: true,
                default: ({ sub = false, honorLevel, bondsHonorWordAssetbundleName, viewType }) => React.createElement("svg", {
                    "data-bonds-sub": String(sub), "data-level": String(honorLevel), "data-word": bondsHonorWordAssetbundleName,
                    "data-view-type": viewType,
                }),
            };
        }
        return require(id);
    };

    const honorLevelPicker = compile("src/components/honor/HonorLevelPicker.tsx", resolve);
    const { default: HonorDetailDialog } = compile("src/components/honor/HonorDetailDialog.tsx", resolve);
    const { default: BondsHonorDetailDialog } = compile("src/components/honor/BondsHonorDetailDialog.tsx", resolve);

    const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>");
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    try {
        const container = dom.window.document.getElementById("root");
        const root = createRoot(container);

        const sampleHonor = {
            id: 42,
            seq: 1,
            groupId: 10,
            name: "TestHonor",
            honorRarity: "high",
            levels: [
                { honorId: 42, level: 1, bonus: 10, description: "Original requirement", assetbundleName: "honor_lv1" },
                { honorId: 42, level: 2, bonus: 10, description: "Original requirement", assetbundleName: "honor_lv1" },
            ],
        };

        const step = async (direction) => {
            await act(async () => {
                container.querySelector('button[aria-label="page.honors.levelPreview.' + direction + '"]').click();
            });
        };

        await act(async () => {
            root.render(React.createElement(HonorDetailDialog, {
                open: true,
                onClose: () => {},
                honor: sampleHonor,
                honorMissions: [],
                levelDescriptions: ["Recovered first requirement", "Recovered second requirement"],
            }));
        });
        assert.match(container.textContent, /Recovered first requirement/);
        assert.doesNotMatch(container.textContent, /Original requirement|Recovered second requirement/);
        await step("increase");
        assert.match(container.textContent, /Recovered second requirement/);
        assert.doesNotMatch(container.textContent, /Recovered first requirement/);
        assert.equal(lastPreviewFileName, "TestHonor_42");
        assert.deepEqual(
            [...container.querySelectorAll("svg[data-degree-sub]")].map((el) => el.getAttribute("data-degree-sub")),
            ["false"],
        );

        await act(async () => {
            container.querySelector('button[data-segment="sub"]').click();
        });
        assert.equal(lastPreviewFileName, "TestHonor_42_sub");
        assert.deepEqual(
            [...container.querySelectorAll("svg[data-degree-sub]")].map((el) => el.getAttribute("data-degree-sub")),
            ["true"],
        );

        // Character honors pick a background style (both slots) and a word (main slot only).
        const characterGroup = { id: 17, name: "KanadeFan", honorType: "character" };
        const characterHonor = (id) => ({
            id,
            seq: 1,
            groupId: 17,
            name: "KanadeFan",
            honorRarity: "highest",
            levels: [
                { honorId: id, level: 1, bonus: 0, description: "Rank 5" },
                { honorId: id, level: 10, bonus: 0, description: "Rank 175" },
                { honorId: id, level: 11, bonus: 0, description: "Rank 180" },
                { honorId: id, level: 12, bonus: 0, description: "Rank 185" },
            ],
        });
        const preview = () => degreeProps[degreeProps.length - 1];
        const groups = () => container.querySelectorAll('[role="radiogroup"]');
        const pickIn = async (groupIndex, value) => {
            await act(async () => {
                groups()[groupIndex].querySelector(`button[data-segment="${value}"]`).click();
            });
        };

        await act(async () => {
            root.render(React.createElement(HonorDetailDialog, { open: true, onClose: () => {}, honor: characterHonor(68), honorGroup: characterGroup }));
        });
        assert.equal(groups().length, 2);
        assert.equal(preview().honorBackgroundId, 11701);
        assert.equal(lastPreviewFileName, "KanadeFan_68_11701_sub");

        await pickIn(0, "main");
        assert.equal(groups().length, 3);
        assert.equal(container.querySelector("select"), null);
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11701, 11701]);
        assert.equal(lastPreviewFileName, "KanadeFan_68_11701-11701");

        const secondOption = (groupIndex) => groups()[groupIndex].querySelector('button[data-segment="11702"]');
        assert.equal(secondOption(1).disabled, false);
        assert.equal(secondOption(2).disabled, false);
        assert.equal(secondOption(1).textContent, "BG2");
        assert.equal(secondOption(2).textContent, "Oshi");

        assert.equal(preview().honorLevel, 1);
        assert.match(container.textContent, /Rank 5/);
        await pickIn(1, "11702");
        assert.equal(preview().honorLevel, 11);
        assert.match(container.textContent, /Rank 180/);
        assert.doesNotMatch(container.textContent, /Rank 5/);
        assert.equal(container.querySelector("input").value, "11");
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11702, 11701]);

        await step("decrease");
        await pickIn(1, "11701");
        assert.equal(preview().honorLevel, 10);
        await pickIn(2, "11702");
        assert.equal(preview().honorLevel, 11);
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11701, 11702]);

        await step("increase");
        await pickIn(1, "11702");
        assert.equal(preview().honorLevel, 12);
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11702, 11702]);
        assert.equal(lastPreviewFileName, "KanadeFan_68_11702-11702");

        await pickIn(0, "sub");
        assert.equal(groups().length, 2);
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11702, undefined]);
        await step("decrease");
        await step("decrease");
        await pickIn(0, "main");
        assert.equal(preview().honorLevel, 10);
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11701, 11701]);

        await act(async () => {
            root.render(React.createElement(HonorDetailDialog, {
                key: "68-11702-11701",
                open: true,
                onClose: () => {},
                honor: characterHonor(68),
                honorGroup: characterGroup,
                honorMissions: [],
                initialLevel: 11,
                initialBackgroundId: 11702,
                initialWordId: 11701,
            }));
        });
        assert.equal(preview().honorLevel, 11);
        assert.deepEqual([preview().honorBackgroundId, preview().honorWordId], [11702, 11701]);
        assert.match(container.textContent, /Rank 180/);

        // The game's fallback: an id the group doesn't have resolves to its first row.
        const resolved = honorStyles.resolveCharacterHonorStyle(honorStyleTables, 17, 99999, 11702);
        assert.deepEqual([resolved.background.id, resolved.word.id], [11701, 11702]);
        assert.deepEqual(honorStyles.resolveCharacterHonorStyle({ backgrounds: [], words: [] }, 17), { background: undefined, word: undefined });

        const sampleBondsHonor = {
            id: 99,
            seq: 1,
            bondsGroupId: 5,
            gameCharacterUnitId1: 1,
            gameCharacterUnitId2: 2,
            honorRarity: "middle",
            name: "TestBonds",
            levels: [
                { id: 1, bondsHonorId: 99, level: 1, description: "Reach bond rank 80" },
                { id: 2, bondsHonorId: 99, level: 2, description: "Reach bond rank 85" },
                { id: 3, bondsHonorId: 99, level: 3, description: "Reach bond rank 90" },
            ],
        };
        const gameCharaUnits = [
            { id: 1, gameCharacterId: 1, unit: "light_sound", colorCode: "#33aaee", skinColorCode: "#fff", skinShadowColorCode: "#ccc" },
            { id: 2, gameCharacterId: 2, unit: "light_sound", colorCode: "#ffdd44", skinColorCode: "#fff", skinShadowColorCode: "#ccc" },
        ];

        const bondsHonorWords = [
            { id: 1, seq: 1, bondsGroupId: 5, assetbundleName: "word_1", name: "First word", description: "Reach bond rank 5" },
            { id: 2, seq: 2, bondsGroupId: 5, assetbundleName: "word_2", name: "Second word", description: "Reach bond rank 26" },
            { id: 3, seq: 1, bondsGroupId: 6, assetbundleName: "other_word", name: "Another group", description: "" },
        ];
        await act(async () => {
            root.render(React.createElement(BondsHonorDetailDialog, { open: true, onClose: () => {}, bondsHonor: sampleBondsHonor, bondsHonorWords, gameCharaUnits }));
        });
        assert.equal(lastPreviewFileName, "TestBonds_99");
        const bondsPreview = () => container.querySelector("svg[data-bonds-sub]").dataset;
        const bondsLevelInput = container.querySelector('input[type="text"]');
        const swapButton = [...container.querySelectorAll("button")].find(button => button.textContent === "page.honors.swapBondsCharacters");
        assert.equal(swapButton.getAttribute("aria-pressed"), "false");
        assert.equal(bondsPreview().viewType, "normal");
        const wordOptions = () => [...container.querySelectorAll('input[type="radio"]')];
        assert.equal(bondsPreview().bondsSub, "false");
        assert.equal(bondsPreview().level, "1");
        assert.equal(bondsLevelInput.value, "1");
        assert.match(container.textContent, /Reach bond rank 80/);
        assert.doesNotMatch(container.textContent, /Reach bond rank 85/);
        assert.equal(bondsPreview().word, "word_1");
        assert.deepEqual(wordOptions().map(option => option.checked), [true, false]);
        assert.match(container.textContent, /Reach bond rank 26/);
        await act(async () => wordOptions()[1].click());
        assert.equal(bondsPreview().word, "word_2");
        assert.equal(bondsPreview().level, "1");
        assert.deepEqual(wordOptions().map(option => option.checked), [false, true]);

        await step("increase");
        assert.equal(bondsPreview().level, "2");
        assert.equal(bondsLevelInput.value, "2");
        assert.match(container.textContent, /Reach bond rank 85/);
        assert.doesNotMatch(container.textContent, /Reach bond rank 80/);

        await act(async () => swapButton.click());
        assert.equal(swapButton.getAttribute("aria-pressed"), "true");
        assert.equal(bondsPreview().viewType, "reverse");
        assert.equal(bondsPreview().level, "2");
        assert.equal(bondsPreview().word, "word_2");

        await act(async () => {
            container.querySelector('button[data-segment="sub"]').click();
        });
        assert.equal(lastPreviewFileName, "TestBonds_99_sub");
        assert.equal(bondsPreview().bondsSub, "true");
        assert.equal(bondsPreview().level, "2");
        assert.equal(bondsPreview().word, undefined);
        assert.equal(wordOptions().length, 0);
        assert.equal(bondsPreview().viewType, "reverse");
        await act(async () => swapButton.click());
        assert.equal(swapButton.getAttribute("aria-pressed"), "false");
        assert.equal(bondsPreview().viewType, "normal");

        await act(async () => {
            bondsLevelInput.value = "3";
            bondsLevelInput.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
        });
        assert.equal(bondsPreview().level, "3");
        await step("increase");
        assert.equal(bondsPreview().level, "3");
        await step("decrease");
        assert.equal(bondsPreview().level, "2");
        assert.equal(bondsLevelInput.value, "2");
        await pickIn(0, "main");
        assert.equal(bondsPreview().word, "word_2");
        assert.deepEqual(wordOptions().map(option => option.checked), [false, true]);

        await act(async () => {
            root.unmount();
        });

        const { default: RealBondsDegreeImage } = compile("src/components/honor/BondsDegreeImage.tsx", (id) => {
            if (id === "react") return React;
            if (id === "@/lib/honor-art") return honorArt;
            return require(id);
        });
        const twoBadgesMarkup = renderToStaticMarkup(
            React.createElement(
                "div",
                null,
                React.createElement(RealBondsDegreeImage, { bondsHonor: sampleBondsHonor, gameCharaUnits, sub: true }),
                React.createElement(RealBondsDegreeImage, { bondsHonor: sampleBondsHonor, gameCharaUnits, sub: true }),
            ),
        );
        const svgIds = [...twoBadgesMarkup.matchAll(/<(?:mask|clipPath) id="([^"]+)"/g)].map((m) => m[1]);
        assert.equal(svgIds.length, 6);
        assert.equal(new Set(svgIds).size, 6, "duplicate BondsDegreeImage instances must not share SVG mask or clip path IDs");
    } finally {
        globalThis.window = prevWindow;
        globalThis.document = prevDocument;
        globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    }
});

test("an oshi style plate is previewed at the rank that unlocks it, so its medal survives", () => {
    const compile = (relativePath, resolve) => {
        const output = ts.transpileModule(readWeb(relativePath), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        const exports = {};
        new Function("require", "exports", output)(resolve, exports);
        return exports;
    };

    const styles = compile("src/lib/character-honor-styles.ts", (id) => {
        if (id === "@/lib/fetch") return { fetchMasterData: async () => [], getCurrentServer: () => "jp" };
        return require(id);
    });
    const honorArt = compile("src/lib/honor-art.ts", (id) => {
        if (id === "@/lib/bonds-honor-layout") return { getBondsHonorLayout: () => ({}) };
        if (id === "@/lib/assets") {
            return new Proxy({}, { get: (_target, name) => (_source, tier) => `https://example.com/${String(name)}/${tier}` });
        }
        return require(id);
    });

    // A star character title's own levels mirror the character rank it asks for: honor_0004
    // ("一歌ファン", `highest`) runs level 1 → rank 130 up to level 16 → rank 205 in steps of five,
    // so the style's "rank 180" sentence lands on level 11 — the level its medal starts at.
    const rank = (value) => `星乃一歌のキャラクターランクを${value}まで上げよう。`;
    const levels = Array.from({ length: 16 }, (_unused, index) => ({
        level: index + 1,
        description: rank(130 + index * 5),
        honorRarity: "highest",
    }));
    const fan = { seq: 1, description: rank(5) };
    const oshi = { seq: 2, description: rank(180) };

    assert.equal(levels[10].description, rank(180));

    // The plain plate keeps the title's first level, the look the game shows at rank 130.
    assert.equal(styles.characterHonorStyleLevel(levels, fan, fan), undefined);
    // An "oshi" plate cannot exist below the rank that unlocks it, and that level carries the medal.
    assert.equal(styles.characterHonorStyleLevel(levels, oshi, fan), 11);
    assert.equal(styles.characterHonorStyleLevel(levels, fan, oshi), 11);
    assert.equal(styles.characterHonorStyleLevel(levels, oshi, oshi), 11);
    assert.equal(styles.characterHonorStyleLevel([{ level: 1, description: rank(130) }], oshi, oshi), undefined);

    const honor = { honorRarity: "highest", assetbundleName: "honor_0004", levels };
    const group = { id: 1, honorType: "character", isMedalDisplayed: true };
    const medalAt = (level) => honorArt.resolveHonorArt({ honor, group, level, sub: false, sources: ["main-jp"] }).medal;

    // Level 1 draws no medal, the oshi plate's level does: a plate drawn at level 1 loses its medal.
    assert.deepEqual(medalAt(1), []);
    assert.deepEqual(medalAt(10), []);
    assert.deepEqual(
        medalAt(styles.characterHonorStyleLevel(levels, oshi, oshi)),
        ["https://example.com/getHonorMedalUrl/1"],
    );

});
