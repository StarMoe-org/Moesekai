import assert from "node:assert/strict";
import test from "node:test";
import { decodeCompactResourceBoxes } from "../src/lib/resourceBoxes.ts";

const COMPACT = {
    __ENUM__: { resourceBoxPurpose: ["ad_reward", "material_exchange"], resourceType: ["material", "card"] },
    resourceBoxId: [1, 7, 7, 8, 7],
    resourceBoxPurpose: [0, 1, 1, "material_exchange", 0],
    resourceType: [0, 1, 0, "stamp", 0],
    resourceId: [1, 1001, 15, 300, 2],
    resourceLevel: [null, null, null, null, null],
    resourceQuantity: [1, 1, 20, null, 9],
};

test("the compact file gives the boxes of one purpose, in order", () => {
    const boxes = decodeCompactResourceBoxes(COMPACT, "material_exchange");
    assert.deepEqual([...boxes.keys()], [7, 8]);
    assert.deepEqual(boxes.get(7).map(({ seq, resourceType, resourceId, resourceQuantity }) => [seq, resourceType, resourceId, resourceQuantity]), [
        [1, "card", 1001, 1],
        [2, "material", 15, 20],
    ]);
    assert.deepEqual(boxes.get(8), [{
        resourceBoxPurpose: "material_exchange", resourceBoxId: 8, seq: 1, resourceType: "stamp", resourceId: 300, resourceLevel: undefined, resourceQuantity: undefined,
    }]);
});

test("only the boxes asked for, and nothing without the file", () => {
    assert.deepEqual([...decodeCompactResourceBoxes(COMPACT, "material_exchange", new Set([8])).keys()], [8]);
    assert.equal(decodeCompactResourceBoxes(null, "material_exchange").size, 0);
    assert.equal(decodeCompactResourceBoxes({ ...COMPACT, __ENUM__: undefined }, "material_exchange").get(7), undefined);
});
