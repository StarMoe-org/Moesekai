/**
 * The performers of a music video (src/lib/mv/core/lineup.ts): the character and unit at each
 * position, the names the timelines address a performer by, and the models a performer wears.
 * Run with: node --experimental-strip-types --test tests/mv-lineup.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
    MV_CHARACTER_LIGHTS, characterTracks, characterUnit, figureDirectory, isMaleFigure, lightTracks, lineupSlots, otherBuildTrack, performerPresence, resolveParts,
} from "../src/lib/mv/core/lineup.ts";
import { MvFormatError } from "../src/lib/mv/core/config.ts";

/** A position of a video, with what a test says of it. */
const position = (id, rest = {}) => ({
    id, headOptional: "", face: "", body: "", colorVariation: "", headOptionalColorVariation: "", prefabType: 0,
    isHeelOffset: 0, defaultHeelOffset: 0, motionInfo: { motionType: 0, uniqueCharacterIds: [] }, musicItemInfos: [],
    useHairShadow: 0, disinheritCharacterInfo: 0, isLoadInActive: 0, isInsertCharacter: 0, isUseSpringBoneController: 0, ...rest,
});
const inserted = (id, rest = {}) => position(id, { isInsertCharacter: 1, ...rest });
const video = characterInfos => ({ id: 1, name: "test", characterInfos });

const V2 = "live_pv/model/characterv2/";
const V1 = "live_pv/model/character/";

/** A role's document: its default body and hair, and a default head that by default shows nothing. */
function catalog({ figure = "ladies", breastSize = "m", head = { headType: "head_only" } } = {}) {
    return {
        format: "costume-role",
        version: 1,
        role: {
            characterId: 1, unit: "light_sound", figure, breastSize, skin: { default: "#ffffff", shadow1: "#eeeeee", shadow2: "#dddddd" },
            defaultBody: 2, defaultHead: 1, defaultHair: 201,
        },
        parts: [
            { costume3dId: 1, slot: "head", colorId: 1, ...head },
            { costume3dId: 2, slot: "body", colorId: 1, model: { asset: `${V2}body/own/0001/${figure}/body`, colors: { color: "own-colour" } } },
            { costume3dId: 201, slot: "hair", colorId: 1, headType: "head_and_hair", model: { asset: `${V2}face/own/0000/face` } },
            { costume3dId: 9, slot: "body", colorId: 1, model: { asset: `${V2}body/other/0001/${figure}/body` } },
        ],
        notAvailable: [],
        defaultHairs: {},
    };
}

/** What is published, and a record of what was asked about, in order. */
function publication(...assets) {
    const asked = [];
    const exists = async asset => { asked.push(asset); return assets.includes(asset); };
    return { asked, exists };
}

test("a position is a character in a unit", () => {
    const slots = lineupSlots(video([position(1), position(8), position(9), position(16), position(20), position(21), position(26)]));
    assert.deepEqual(slots.map(slot => [slot.characterId, slot.unit, slot.role]), [
        [1, "light_sound", "costume/role/1-light_sound"],
        [8, "idol", "costume/role/8-idol"],
        [9, "street", "costume/role/9-street"],
        [16, "theme_park", "costume/role/16-theme_park"],
        [20, "school_refusal", "costume/role/20-school_refusal"],
        [21, "piapro", "costume/role/21-piapro"],
        [26, "piapro", "costume/role/26-piapro"],
    ]);
    assert.deepEqual(slots.map(slot => slot.formation), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual([4, 5, 12, 13, 17, 22].map(characterUnit), ["light_sound", "idol", "street", "theme_park", "school_refusal", "piapro"]);
});

test("27 to 31 are Hatsune Miku as she appears in each of the other units", () => {
    const slots = lineupSlots(video([27, 28, 29, 30, 31].map(id => position(id))));
    assert.deepEqual(slots.map(slot => [slot.characterId, slot.unit, slot.role]), [
        [21, "light_sound", "costume/role/21-light_sound"],
        [21, "idol", "costume/role/21-idol"],
        [21, "street", "costume/role/21-street"],
        [21, "theme_park", "costume/role/21-theme_park"],
        [21, "school_refusal", "costume/role/21-school_refusal"],
    ]);
    assert.equal(slots[2].info.id, 29, "the position keeps what the video says");
});

test("a position with no character the player knows is refused", () => {
    for (const id of [0, 32, -1, 1.5, NaN, undefined, "3"]) {
        assert.throws(() => lineupSlots(video([position(1), position(id)])), error => error instanceof MvFormatError && error.what === "lineup", `id ${id}`);
    }
    assert.deepEqual(lineupSlots({ id: 1, name: "empty" }), []);
});

test("inserted performers are numbered apart from the main ones", () => {
    // Five main performers and six that are added while the video plays.
    const slots = lineupSlots(video([
        position(1), position(2), position(3), position(4), position(27),
        inserted(5, { isLoadInActive: 1 }), inserted(6), inserted(7), inserted(8), inserted(28), inserted(21),
    ]));
    assert.deepEqual(slots.map(slot => slot.insert), [false, false, false, false, false, true, true, true, true, true, true]);
    assert.deepEqual(slots.map(slot => slot.trackIndex), [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5]);
    assert.deepEqual(slots.map(slot => slot.lightIndex), [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5]);
    assert.deepEqual(slots.map(slot => slot.loadInactive), [false, false, false, false, false, true, false, false, false, false, false]);

    const names = slots.map(slot => characterTracks(slot, false));
    assert.deepEqual(names.map(tracks => tracks.motion), [
        "Character0", "Character1", "Character2", "Character3", "Character4",
        "Character0_insert", "Character1_insert", "Character2_insert", "Character3_insert", "Character4_insert", "Character5_insert",
    ]);
    assert.deepEqual(names[4], {
        motion: "Character4",
        motionMv: "Character4_MV",
        meshOff: "Character4_MeshOff",
        reflectionOff: "Character4_ReflectionOff",
        heelOffsetOff: "Character4_HeelOffsetOff",
        heightOverride: "Character4_HeightOverride",
        waterEye: "Water Eye Track 4",
        eyeFlipbook: "Eye Flipbook Track 4",
        drawCameraSelect: "Character4_DrawCameraSelect",
        springBoneSlow: "Spring Bone Slow Track 4",
        springBoneControl: "Spring Bone Control Track 4",
        windVolume: "Wind Volume Track 4",
        partsAmbientLight: "Character4_PartsAmbientLight",
        override: "Character4 Override",
        positionUpdate: "Character4_PositionUpdate",
    });
    assert.deepEqual(names[6], {
        motion: "Character1_insert",
        motionMv: "Character1_insert_MV",
        meshOff: "Character1_MeshOff_insert",
        reflectionOff: "Character1_ReflectionOff_insert",
        heelOffsetOff: "Character1_HeelOffsetOff_insert",
        heightOverride: "Character1_HeightOverride_insert",
        waterEye: "Water Eye Track 1_insert",
        eyeFlipbook: "Eye Flipbook Track 1_insert",
        drawCameraSelect: "Character1_DrawCameraSelect_insert",
        springBoneSlow: "Spring Bone Slow Track 1_insert",
        springBoneControl: "Spring Bone Control Track 1_insert",
        windVolume: "Wind Volume Track 1_insert",
        partsAmbientLight: "Character1_PartsAmbientLight_insert",
        override: "Character1 Override (Insert)",
        positionUpdate: "Character1_PositionUpdate_insert",
    });
    assert.deepEqual(lightTracks(slots[4]), { rim: "Character4RimLight", ambient: "Character4AmbientLight" });
    assert.deepEqual(lightTracks(slots[5]), { rim: "Character0RimLight_insert", ambient: "Character0AmbientLight_insert" });
});

test("only the first positions have lights, numbered by how many of their kind came before", () => {
    // Six main performers and twenty inserted ones: the lights end with the twelfth position.
    const slots = lineupSlots(video([...Array.from({ length: 6 }, () => position(1)), ...Array.from({ length: 20 }, () => inserted(2))]));
    assert.equal(MV_CHARACTER_LIGHTS, 12);
    assert.deepEqual(slots.map(slot => slot.lightIndex), [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5, ...Array.from({ length: 14 }, () => -1)]);
    assert.deepEqual(slots.slice(6).map(slot => slot.trackIndex), Array.from({ length: 20 }, (_, i) => i), "the tracks go on");
    assert.equal(lightTracks(slots[12]), null);
    assert.deepEqual(lightTracks(slots[11]), { rim: "Character5RimLight_insert", ambient: "Character5AmbientLight_insert" });

    // The lights count positions of a kind, wherever they stand.
    const mixed = lineupSlots(video([position(1), inserted(2), position(3), inserted(4)]));
    assert.deepEqual(mixed.map(slot => slot.lightIndex), [0, 0, 1, 1]);
});

test("where a video names motions by gender, a performer's track is that of its position and its build", () => {
    const byGender = { motionInfo: { motionType: 1, uniqueCharacterIds: [] } };
    const slots = lineupSlots(video([position(1), position(2, byGender), position(3), inserted(4, byGender)]));
    assert.deepEqual(characterTracks(slots[1], false).motion, "Character1_Female");
    assert.deepEqual(characterTracks(slots[1], true).motion, "Character1_Male");
    assert.deepEqual(characterTracks(slots[1], true).motionMv, "Character1_Male_MV");
    // The position, not the number among the inserted, and no suffix.
    assert.deepEqual(characterTracks(slots[3], true).motion, "Character3_Male");
    assert.deepEqual(characterTracks(slots[3], true).meshOff, "Character0_MeshOff_insert", "the other tracks are named as ever");
    assert.deepEqual(characterTracks(slots[0], true).motion, "Character0", "the build does not matter elsewhere");
    assert.deepEqual(["ladies", "girls", "boys", "mens", ""].map(isMaleFigure), [false, false, true, true, false]);
});

test("the motion track of the other build of a position is told from every other track", () => {
    assert.equal(otherBuildTrack("Character1_Male"), "Character1_Female");
    assert.equal(otherBuildTrack("Character12_Female_MV"), "Character12_Male_MV");
    assert.equal(otherBuildTrack("Character1"), null);
    assert.equal(otherBuildTrack("Character1_MeshOff"), null);
    assert.equal(otherBuildTrack("Character1_Males"), null);
    assert.equal(otherBuildTrack("SubCharacter1_Male"), null);
});

test("a performer is bound by a track of its motion, and one that is not may be an insert that never shows", () => {
    const slots = lineupSlots(video([position(1), position(2), inserted(3, { isLoadInActive: 1 }), inserted(4), position(5, { isLoadInActive: 1 })]));
    const names = new Set(["Character0", "Character1_MV", "Character0_MeshOff", "Character2_MeshOff"]);
    const presence = slot => performerPresence(slot, characterTracks(slot, false), names);
    assert.equal(presence(slots[0]), "bound");
    assert.equal(presence(slots[1]), "bound", "by the name the game gives a video's own tracks");
    assert.equal(presence(slots[2]), "absent", "an insert that starts hidden and that nothing moves");
    assert.equal(presence(slots[3]), "unbound", "an insert that would show");
    assert.equal(presence(slots[4]), "unbound", "a main performer, though only its other tracks exist");
});

test("a body's directory is the figure, with the bust where the figure has one", () => {
    assert.equal(figureDirectory({ figure: "ladies", breastSize: "s" }), "ladies_s");
    assert.equal(figureDirectory({ figure: "boys", breastSize: "none" }), "boys");
    assert.equal(figureDirectory({ figure: "mens", breastSize: "" }), "mens");
});

test("a performer whose video names nothing wears the default of its role", async () => {
    const { asked, exists } = publication();
    const parts = await resolveParts(position(1), catalog(), exists);
    assert.deepEqual(parts, {
        body: { asset: `${V2}body/own/0001/ladies/body`, colors: { color: "own-colour" } },
        face: `${V2}face/own/0000/face`,
        accessory: null,
        sources: { body: "default", face: "default", accessory: null },
        missing: [],
    });
    assert.deepEqual(asked, [], "what the role's document names is published with it");
});

test("the default head is the face when it has its own hair, and an accessory when it is one", async () => {
    const { exists } = publication();
    const full = await resolveParts(position(1), catalog({ head: { headType: "head_and_hair", model: { asset: `${V2}face/own/0001/face` } } }), exists);
    assert.deepEqual([full.face, full.accessory, full.sources.face], [`${V2}face/own/0001/face`, null, "default"]);

    const model = { asset: `${V1}head_optional/0001/a05/optional`, attach: "a05", colors: { color: "ribbon" } };
    const worn = await resolveParts(position(1), catalog({ head: { headType: "head_only", model } }), exists);
    assert.deepEqual(worn.face, `${V2}face/own/0000/face`);
    assert.deepEqual(worn.accessory, { model, attach: "a05" });
    assert.equal(worn.sources.accessory, "default");

    // A head that names its hair apart but shows nothing is no accessory.
    const none = await resolveParts(position(1), catalog({ head: { headType: "head_and_hair" } }), exists);
    assert.deepEqual([none.face, none.accessory], [`${V2}face/own/0000/face`, null]);
});

test("a part the video names is worn where it is published, the remade model first", async () => {
    const info = position(1, { body: "27/9001", face: "27/9001", headOptional: "0515/a02" });
    const remade = publication(
        `${V2}body/27/9001/ladies_m/body`, `${V1}body/27/9001/ladies_m/body`, `${V2}face/27/9001/face`, `${V2}head_optional/0515/a02/optional`,
    );
    assert.deepEqual(await resolveParts(info, catalog(), remade.exists), {
        body: { asset: `${V2}body/27/9001/ladies_m/body` },
        face: `${V2}face/27/9001/face`,
        accessory: { model: { asset: `${V2}head_optional/0515/a02/optional`, attach: "a02" }, attach: "a02" },
        sources: { body: "video", face: "video", accessory: "video" },
        missing: [],
    });
    assert.deepEqual(remade.asked, [`${V2}body/27/9001/ladies_m/body`, `${V2}face/27/9001/face`, `${V2}head_optional/0515/a02/optional`]);

    const old = publication(`${V1}body/27/9001/ladies_m/body`, `${V1}face/27/9001/face`, `${V1}head_optional/0515/a02/optional`);
    const parts = await resolveParts(info, catalog(), old.exists);
    assert.deepEqual([parts.body, parts.face, parts.accessory?.model.asset, parts.accessory?.attach], [
        { asset: `${V1}body/27/9001/ladies_m/body` }, `${V1}face/27/9001/face`, `${V1}head_optional/0515/a02/optional`, "a02",
    ]);
    assert.deepEqual(parts.sources, { body: "video", face: "video", accessory: "video" });
    assert.deepEqual(parts.missing, []);
    assert.deepEqual(old.asked.slice(0, 2), [`${V2}body/27/9001/ladies_m/body`, `${V1}body/27/9001/ladies_m/body`]);
});

test("each part is decided on its own", async () => {
    const { asked, exists } = publication(`${V2}body/23/0004/boys/body`);
    const parts = await resolveParts(position(1, { body: "23/0004" }), catalog({ figure: "boys", breastSize: "none" }), exists);
    assert.deepEqual(parts.body, { asset: `${V2}body/23/0004/boys/body` });
    assert.deepEqual(parts.face, `${V2}face/own/0000/face`);
    assert.deepEqual(parts.sources, { body: "video", face: "default", accessory: null });
    assert.deepEqual(asked, [`${V2}body/23/0004/boys/body`]);
});

test("a named body that is not published is replaced by the common costume of the figure, then by the role's own", async () => {
    const info = position(1, { body: "88/0001" });
    for (const [figure, breastSize, directory, common] of [["ladies", "l", "ladies_l", "99/0001"], ["girls", "none", "girls", "99/0001"], ["boys", "none", "boys", "99/0002"], ["mens", "none", "mens", "99/0002"]]) {
        const { asked, exists } = publication(`${V1}body/${common}/${directory}/body`);
        const parts = await resolveParts(info, catalog({ figure, breastSize }), exists);
        assert.deepEqual(parts.body, { asset: `${V1}body/${common}/${directory}/body` }, figure);
        assert.equal(parts.sources.body, "fallback");
        assert.deepEqual(parts.missing, [`${V2}body/88/0001/${directory}/body`]);
        assert.deepEqual(asked, [`${V2}body/88/0001/${directory}/body`, `${V1}body/88/0001/${directory}/body`, `${V1}body/${common}/${directory}/body`]);
    }
    const nothing = publication();
    const parts = await resolveParts(info, catalog(), nothing.exists);
    assert.deepEqual(parts.body, { asset: `${V2}body/own/0001/ladies/body`, colors: { color: "own-colour" } });
    assert.equal(parts.sources.body, "default");
    assert.deepEqual(parts.missing, [`${V2}body/88/0001/ladies_m/body`]);
});

test("a named face that is not published is replaced by the one numbered 0001, then by the role's own", async () => {
    const info = position(1, { face: "06/0000" });
    const second = publication(`${V1}face/06/0001/face`);
    const parts = await resolveParts(info, catalog(), second.exists);
    assert.deepEqual([parts.face, parts.sources.face, parts.missing], [`${V1}face/06/0001/face`, "fallback", [`${V2}face/06/0000/face`]]);
    assert.deepEqual(second.asked, [`${V2}face/06/0000/face`, `${V1}face/06/0000/face`, `${V2}face/06/0001/face`, `${V1}face/06/0001/face`]);

    const remade = publication(`${V2}face/06/0001/face`, `${V1}face/06/0001/face`);
    assert.equal((await resolveParts(info, catalog(), remade.exists)).face, `${V2}face/06/0001/face`);

    // A face of another number has no such stand-in.
    const other = publication(`${V2}face/06/0001/face`);
    const own = await resolveParts(position(1, { face: "06/0518" }), catalog(), other.exists);
    assert.deepEqual([own.face, own.sources.face, own.missing], [`${V2}face/own/0000/face`, "default", [`${V2}face/06/0518/face`]]);
    assert.deepEqual(other.asked, [`${V2}face/06/0518/face`, `${V1}face/06/0518/face`]);

    const nothing = publication();
    const last = await resolveParts(info, catalog(), nothing.exists);
    assert.deepEqual([last.face, last.sources.face], [`${V2}face/own/0000/face`, "default"]);
});

test("a named accessory that is not published is not worn, and no other is", async () => {
    const model = { asset: `${V1}head_optional/0001/a05/optional`, attach: "a05" };
    const { exists } = publication();
    const parts = await resolveParts(position(1, { headOptional: "0515/a02" }), catalog({ head: { headType: "head_only", model } }), exists);
    assert.deepEqual([parts.accessory, parts.sources.accessory, parts.missing], [null, null, [`${V2}head_optional/0515/a02/optional`]]);
});

test("for a comparison with the reference player every part is the role's default", async () => {
    const info = position(1, { body: "27/9001", face: "27/9001", headOptional: "0515/a02" });
    const { asked, exists } = publication(`${V2}body/27/9001/ladies_m/body`, `${V2}face/27/9001/face`, `${V2}head_optional/0515/a02/optional`);
    const parts = await resolveParts(info, catalog(), exists, { defaults: true });
    assert.deepEqual(parts.sources, { body: "default", face: "default", accessory: null });
    assert.deepEqual([parts.body?.asset, parts.face, parts.accessory], [`${V2}body/own/0001/ladies/body`, `${V2}face/own/0000/face`, null]);
    assert.deepEqual(asked, []);
});

test("a role that names no default leaves the part out", async () => {
    const empty = catalog();
    empty.parts = [];
    const parts = await resolveParts(position(1), empty, publication().exists);
    assert.deepEqual(parts, { body: null, face: null, accessory: null, sources: { body: null, face: null, accessory: null }, missing: [] });
});
