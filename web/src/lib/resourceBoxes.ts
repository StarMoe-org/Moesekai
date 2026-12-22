import type { ICompactResourceBoxDetails, IResourceBoxDetail } from "@/types/virtualLive";

function enumValue(values: string[] | undefined, value: number | string | undefined): string | undefined {
    if (typeof value === "string") return value;
    if (typeof value === "number") return values?.[value];
    return undefined;
}

/**
 * What the boxes of one purpose hold, by box id, from `compactResourceBoxDetails.json`: the CN, TW and
 * KR servers publish the contents there, column by column, and leave `details` out of `resourceBoxes.json`.
 */
export function decodeCompactResourceBoxes(
    compact: ICompactResourceBoxDetails | null | undefined,
    purpose: string,
    wanted?: ReadonlySet<number>,
): Map<number, IResourceBoxDetail[]> {
    const boxes = new Map<number, IResourceBoxDetail[]>();
    if (!compact?.resourceBoxId?.length) return boxes;
    const purposes = compact.__ENUM__?.resourceBoxPurpose;
    const types = compact.__ENUM__?.resourceType;

    compact.resourceBoxId.forEach((resourceBoxId, index) => {
        if (wanted && !wanted.has(resourceBoxId)) return;
        if (enumValue(purposes, compact.resourceBoxPurpose[index]) !== purpose) return;
        const resourceType = enumValue(types, compact.resourceType[index]);
        if (!resourceType) return;
        const details = boxes.get(resourceBoxId) ?? [];
        boxes.set(resourceBoxId, details);
        details.push({
            resourceBoxPurpose: purpose,
            resourceBoxId,
            seq: details.length + 1,
            resourceType,
            // an empty cell is null in the file
            resourceId: compact.resourceId?.[index] ?? undefined,
            resourceLevel: compact.resourceLevel?.[index] ?? undefined,
            resourceQuantity: compact.resourceQuantity?.[index] ?? undefined,
        });
    });
    return boxes;
}
