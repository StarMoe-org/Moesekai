/**
 * The cast of a music video (src/lib/mv/core/cast.ts): each position as a performer with its
 * models, height, build and skin, and the notes on what could not be followed.
 * Run with: node --experimental-strip-types --test tests/mv-cast.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import { resolveCast } from "../src/lib/mv/core/cast.ts";

/** A position of a video, with what a test says of it. */
const position = (id, rest = {}) => ({
    id, headOptional: "", face: "", body: "", colorVariation: "", headOptionalColorVariation: "", prefabType: 0,
    isHeelOffset: 0, defaultHeelOffset: 0, motionInfo: { motionType: 0, uniqueCharacterIds: [] }, musicItemInfos: [],
    useHairShadow: 0, disinheritCharacterInfo: 0, isLoadInActive: 0, isInsertCharacter: 0, isUseSpringBoneController: 0, ...rest,
});
const video = characterInfos => ({ id: 1, name: "test", characterInfos });

const V2 = "live_pv/model/characterv2/";

/** A role's document: its default body and hair, and a default head that shows nothing. */
function catalog(name, { figure = "ladies", breastSize = "m", skin = { default: "#ff8040", shadow1: "#804020", shadow2: "#402010" }, body = true } = {}) {
    return {
        format: "costume-role",
        version: 1,
        role: { characterId: 1, unit: "light_sound", figure, breastSize, skin, defaultBody: 2, defaultHead: 1, defaultHair: 201 },
        parts: [
            { costume3dId: 1, slot: "head", colorId: 1, headType: "head_only" },
            { costume3dId: 2, slot: "body", colorId: 1, ...(body ? { model: { asset: `${V2}body/${name}/body` } } : {}) },
            { costume3dId: 201, slot: "hair", colorId: 1, headType: "head_and_hair", model: { asset: `${V2}face/${name}/face` } },
        ],
        notAvailable: [],
        defaultHairs: {},
    };
}

const missing = name => Object.assign(new Error(`not published: ${name}`), { reason: "missing" });

/** Sources with the roles `roles` (by asset name), the models `models`, and the heights of characters 1 to 26 as 1.4 m plus a centimetre each. */
function sources({ roles = {}, models = [], heights = id => (140 + id) / 100 } = {}) {
    const asked = [];
    return {
        asked,
        role: async name => {
            asked.push(name);
            if (!(name in roles)) throw missing(name);
            return roles[name];
        },
        hasModel: async asset => models.includes(asset),
        height: heights,
    };
}

test("a performer wears its role's default, and has the character's height, build and skin", async () => {
    const cast = await resolveCast(video([position(3), position(12)]), sources({
        roles: {
            "costume/role/3-light_sound": catalog("three"),
            "costume/role/12-street": catalog("twelve", { figure: "boys", breastSize: "none" }),
        },
    }));
    assert.deepEqual(cast.notes, []);
    assert.equal(cast.members.length, 2);
    const [first, second] = cast.members;
    assert.equal(first.slot.formation, 0);
    assert.equal(first.slot.characterId, 3);
    assert.deepEqual(first.parts, { body: { asset: `${V2}body/three/body` }, face: `${V2}face/three/face`, accessory: null });
    assert.deepEqual(first.sources, { body: "default", face: "default", accessory: null });
    assert.equal(first.height, 1.43);
    assert.equal(first.male, false);
    assert.deepEqual(first.skin, { base: [1, 128 / 255, 64 / 255, 1], shadow1: [128 / 255, 64 / 255, 32 / 255, 1], shadow2: [64 / 255, 32 / 255, 16 / 255, 1] });
    assert.equal(second.slot.formation, 1);
    assert.equal(second.height, 1.52);
    assert.equal(second.male, true);
});

test("Hatsune Miku of another unit has that unit's role and her own height", async () => {
    const given = sources({ roles: { "costume/role/21-idol": catalog("miku-idol"), "costume/role/21-piapro": catalog("miku") } });
    const cast = await resolveCast(video([position(28), position(21)]), given);
    assert.deepEqual(given.asked.sort(), ["costume/role/21-idol", "costume/role/21-piapro"]);
    assert.deepEqual(cast.members.map(member => [member.slot.characterId, member.slot.unit, member.parts.face, member.height]), [
        [21, "idol", `${V2}face/miku-idol/face`, 1.61],
        [21, "piapro", `${V2}face/miku/face`, 1.61],
    ]);
});

test("a part the video names is worn when it is published, and noted when it is not", async () => {
    const roles = { "costume/role/5-idol": catalog("five") };
    const named = video([position(5, { body: "05/0007", face: "05/0003" })]);
    const published = await resolveCast(named, sources({ roles, models: [`${V2}body/05/0007/ladies_m/body`, `${V2}face/05/0003/face`] }));
    assert.deepEqual(published.notes, []);
    assert.deepEqual(published.members[0].parts, { body: { asset: `${V2}body/05/0007/ladies_m/body` }, face: `${V2}face/05/0003/face`, accessory: null });
    assert.deepEqual(published.members[0].sources, { body: "video", face: "video", accessory: null });

    const absent = await resolveCast(named, sources({ roles }));
    assert.deepEqual(absent.notes, [
        `position 0: ${V2}body/05/0007/ladies_m/body is not published`,
        `position 0: ${V2}face/05/0003/face is not published`,
    ]);
    assert.deepEqual(absent.members[0].sources, { body: "default", face: "default", accessory: null });

    // What the reference player shows: the defaults, whatever the video names.
    const defaults = await resolveCast(named, sources({ roles, models: [`${V2}body/05/0007/ladies_m/body`] }), { defaults: true });
    assert.deepEqual(defaults.members[0].sources, { body: "default", face: "default", accessory: null });
    assert.deepEqual(defaults.notes, []);
});

test("a position that cannot be staged is left out and noted, in the order of the positions", async () => {
    const infos = Array.from({ length: 12 }, (_, i) => position(i + 1));
    const roles = {};
    for (let id = 1; id <= 12; id++) {
        const unit = ["light_sound", "idol", "street"][Math.floor((id - 1) / 4)];
        // The roles of the characters at positions 2 and 10 are not published; the one at position 5 has no body.
        if (id !== 3 && id !== 11) roles[`costume/role/${id}-${unit}`] = catalog(`c${id}`, { body: id !== 6 });
    }
    const cast = await resolveCast(video(infos), sources({ roles, heights: id => (id === 8 ? undefined : 1.5) }));
    assert.deepEqual(cast.notes, [
        "position 2: costume/role/3-light_sound is not published",
        "position 5: costume/role/6-idol has no body",
        "position 7: character 8 has no height",
        "position 10: costume/role/11-street is not published",
    ]);
    assert.deepEqual(cast.members.map(member => member.slot.formation), [0, 1, 3, 4, 6, 7, 8, 9, 11]);
    assert.equal(cast.members.find(member => member.slot.formation === 7).height, 1.6, "a height the table lacks is taken as an ordinary one");
});

test("a role that cannot be read for another reason ends the resolving", async () => {
    const given = sources();
    given.role = async () => { throw new Error("503"); };
    await assert.rejects(resolveCast(video([position(1)]), given), /503/);
});

test("a role without all three colours of skin leaves the models their own", async () => {
    const roles = {
        "costume/role/1-light_sound": catalog("one", { skin: { default: "#ffffff", shadow1: "", shadow2: "#000000" } }),
        "costume/role/2-light_sound": catalog("two", { skin: null }),
    };
    const cast = await resolveCast(video([position(1), position(2)]), sources({ roles }));
    assert.deepEqual(cast.members.map(member => member.skin), [null, null]);
});

test("a video without positions has an empty cast", async () => {
    assert.deepEqual(await resolveCast(video([]), sources()), { members: [], notes: [] });
});
