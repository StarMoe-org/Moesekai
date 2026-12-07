/**
 * What the game's `PenlightParameter` gives the material of the penlights each frame, worked out
 * from the values of the scripts of its children (`components/penlight.ts`), in single
 * precision as the game works it out.
 *
 * The shader draws each stick from its vertices alone: the colour of a vertex holds a random
 * number of its stick, the one-hundred-and-twenty-eighth of the sticks it falls in, which picks
 * one of the 128 slots of `_ColorArray`. A slot gives the colour of the sticks that fall in it,
 * and which of the eight movements of `_AnimationKey` they make. The colours share out the
 * slots by their weights, one after another, and so do the movements: a colour has a part of
 * the sticks as large as its part of the weights of all colours.
 */
import { MV_PENLIGHT_ANIMATION_KEY } from "./scripts.ts";

/** The colours and the movements the script has: the game's `COLOR_COUNT` and `ANIM_COUNT`. */
export const MV_PENLIGHT_COLORS = 8;
export const MV_PENLIGHT_MOVES = 8;
/** The slots of `_ColorArray` (`WEIGHT_TEX_SIZE`). */
export const MV_PENLIGHT_SLOTS = 128;
/** The angles of a movement are scaled by this as they are given to the shader (`ROTATION_MULTIPLIER`). */
const TURN = Math.fround(1.7);

const f = Math.fround;

const field = (name: string): number => MV_PENLIGHT_ANIMATION_KEY.index(name);
const ARM_PITCH = field("armPitch"), ARM_ROLL = field("armRoll"), HAND_PITCH = field("handPitch"), HAND_ROLL = field("handRoll");
const YAW_OFFSET = field("yawOffset"), YAW_RANDOMNESS = field("yawRandomness");
const ELBOW_Y = field("elbowPosition.y"), ELBOW_Z = field("elbowPosition.z"), CENTER_X = field("centerPosition.x"), CENTER_Y = field("centerPosition.y");
const ARM_LENGTH = field("armLength"), HAND_LENGTH = field("handLength");
const ARM_RANDOM_X = field("armRandomness.x"), ARM_RANDOM_Y = field("armRandomness.y");
const HAND_RANDOM_X = field("handRandomness.x"), HAND_RANDOM_Y = field("handRandomness.y");

function sum(weights: ArrayLike<number>, count: number): number {
    let total = 0;
    for (let i = 0; i < count; i++) total = f(total + weights[i]);
    return total;
}

/**
 * Fills `out` with the slots (`_ColorArray`, four numbers each): the colour of the sticks of the
 * slot, and the movement they make divided by 255. `colorWeights` and `moveWeights` hold the
 * weights of the eight colours and of the eight movements, `colors` the red, green and blue of
 * each colour one after another.
 *
 * A slot goes to the first colour whose share, added to those before it, reaches past where the
 * slot starts; the last colour takes what is left. Where no colour has any weight the first takes
 * the first slot and the last every other, as in the game.
 */
export function mvPenlightSlots(out: Float32Array, colorWeights: ArrayLike<number>, colors: ArrayLike<number>, moveWeights: ArrayLike<number>): Float32Array {
    const colorTotal = sum(colorWeights, MV_PENLIGHT_COLORS), moveTotal = sum(moveWeights, MV_PENLIGHT_MOVES);
    const colorScale = colorTotal <= 0 ? 1 : colorTotal, moveScale = moveTotal <= 0 ? 1 : moveTotal;
    let color = 0, colorEnd = f(colorWeights[0] / colorScale);
    let move = 0, moveEnd = f(moveWeights[0] / moveScale);
    for (let slot = 0; slot < MV_PENLIGHT_SLOTS; slot++) {
        const start = slot / MV_PENLIGHT_SLOTS;
        while (start > colorEnd && color + 1 < MV_PENLIGHT_COLORS) colorEnd = f(colorEnd + f(colorWeights[++color] / colorScale));
        while (start > moveEnd && move + 1 < MV_PENLIGHT_MOVES) moveEnd = f(moveEnd + f(moveWeights[++move] / moveScale));
        const at = slot * 4;
        out[at] = colors[color * 3];
        out[at + 1] = colors[color * 3 + 1];
        out[at + 2] = colors[color * 3 + 2];
        out[at + 3] = move / 255;
    }
    return out;
}

/**
 * Writes the movement whose values (those of a `PenlightAnimationKey`) are `key` into `out` at
 * `at`, as the shader reads it: the game's `AnimKeyToMatrix`, a column after another.
 *
 *     armPitch·1.7   armRoll·1.7   handPitch·1.7      handRoll·1.7
 *     yawOffset      elbow y       elbow z            yawRandomness
 *     armLength      handLength    center x           center y
 *     arm random x   arm random y  hand random x      hand random y
 */
export function mvPenlightMove(out: Float32Array, at: number, key: ArrayLike<number>): Float32Array {
    out[at] = f(key[ARM_PITCH]) * TURN;
    out[at + 1] = key[YAW_OFFSET];
    out[at + 2] = key[ARM_LENGTH];
    out[at + 3] = key[ARM_RANDOM_X];
    out[at + 4] = TURN * f(key[ARM_ROLL]);
    out[at + 5] = key[ELBOW_Y];
    out[at + 6] = key[HAND_LENGTH];
    out[at + 7] = key[ARM_RANDOM_Y];
    out[at + 8] = TURN * f(key[HAND_PITCH]);
    out[at + 9] = key[ELBOW_Z];
    out[at + 10] = key[CENTER_X];
    out[at + 11] = key[HAND_RANDOM_X];
    out[at + 12] = TURN * f(key[HAND_ROLL]);
    out[at + 13] = key[YAW_RANDOMNESS];
    out[at + 14] = key[CENTER_Y];
    out[at + 15] = key[HAND_RANDOM_Y];
    return out;
}
