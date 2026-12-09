/**
 * What moves on a character after its motion, as the game has it: Unity's constraints, and the
 * spring bones of its hair and clothes (the UTJ SpringBone the game builds on), read from the
 * component documents of its body and its face.
 *
 * The constraints (Aim, Rotation, Position, Parent) follow from the pose alone. Each keeps the
 * offset its node has from its sources in the rest pose, which is what the documents store, and
 * is blended with the rest pose by its weight.
 *
 * The springs have a past. A bone keeps the point its tip is at; a step moves the point towards
 * where the parent's pose would have it (Verlet integration over a sixtieth of a second, whatever
 * the frame rate), then holds it to its length limits, out of its colliders and inside its angle
 * limits, and turns the bone to it. What the game does, the springs do here, where it shows:
 *
 * - A manager steps every spring bone below its node. The body's manager is on the hip and the
 *   face's on the neck, so the hair is stepped by both: twice for each step of the clothes. Which
 *   limits and collisions apply to a bone, and how it slides on a collider, is for the nearest
 *   manager above it to say.
 * - A bone of the face takes the colliders of the body its flags name, by the names of their nodes.
 * - A sphere collider is larger by the scale of the character once more than its node says; a
 *   capsule is not.
 * - A bone without a child has a tip a tenth of a unit along its own axis.
 * - A manager a clip switches off leaves its bones as they are, and takes them up from where their
 *   tips were when it is switched on again.
 *
 * Not done: the wind, a ground to collide with and panel colliders (no model has either), and the
 * share of the motion in a bone's rotation (`dynamicRatio`), which the game sets to none.
 *
 * Everything runs in the space of the scene. A vector of Unity's (x, y, z) is (-x, y, z) there;
 * lengths, angles and dot products are the same, so the steps carry over as they are.
 */
import * as THREE from "three";
import type { Costume3dComponent, Costume3dRef } from "@/types/costume3d";
import type { PhysicsSource } from "../costume3d/physics.ts";
import type { MvComponent } from "./core/components.ts";
import { MV_SPRING_MANAGER } from "./core/scripts.ts";

type Vec = { x: number; y: number; z: number };

const SCRIPT_MANAGER = "UTJ.SpringManager";
const SCRIPT_BONES = ["Sekai.SekaiSpringBone", "UTJ.SpringBone"];
const SCRIPT_SPHERE = "UTJ.SpringSphereCollider";
const SCRIPT_CAPSULE = "UTJ.SpringCapsuleCollider";
const CONSTRAINTS = ["AimConstraint", "RotationConstraint", "PositionConstraint", "ParentConstraint"] as const;

/** How many steps the game gives the springs of a character before it is seen. */
export const MV_SPRING_WARM_UP = 60;
/** The nodes of the two managers the game's tracks address. */
const HIP = "Hip";
const NECK = "Neck";
/** The colliders of the body a bone's flags name, bit by bit, by the start of the names of their nodes. */
const COLLIDER_GROUPS = ["CL_Hip", "CL_Chest", "CL_Left_Arm", "CL_Right_Arm", "CL_Left_Elbow", "CL_Right_Elbow"];
/** The length of a bone without a child. */
const CHILDLESS_LENGTH = 0.1;
const DEGREES = 180 / Math.PI;

const isScript = (component: Costume3dComponent, name: string): boolean => {
    const script = component.script ?? "";
    return script === name || script.endsWith(`/${name}`);
};
/** The name a model file gives a node; the loader keeps it apart from the name it makes unique. */
const nameOf = (node: THREE.Object3D): string => (node.userData as { name?: string }).name ?? node.name;
const number = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const flag = (value: unknown, fallback: boolean): boolean => (value === undefined || value === null ? fallback : value !== 0 && value !== false);
const nodeRef = (value: unknown): string | undefined => (value as Costume3dRef)?.$ref?.node;
const componentRef = (value: unknown): number | undefined => (value as Costume3dRef)?.$ref?.component;

function depthOf(node: THREE.Object3D): number {
    let depth = 0;
    for (let at = node.parent; at; at = at.parent) depth++;
    return depth;
}

function isBelow(node: THREE.Object3D, above: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (at === above) return true;
    return false;
}

/** `out` = the rotation and scale of `matrix` on (x, y, z). */
function turn(out: THREE.Vector3, matrix: THREE.Matrix4, x: number, y: number, z: number): THREE.Vector3 {
    const e = matrix.elements;
    return out.set(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z);
}

/** `out` = (x, y, z) brought into the space of `matrix`, but for its scale: the transpose of its rotation and scale on the vector. */
function turnBack(out: THREE.Vector3, matrix: THREE.Matrix4, x: number, y: number, z: number): THREE.Vector3 {
    const e = matrix.elements;
    return out.set(e[0] * x + e[1] * y + e[2] * z, e[4] * x + e[5] * y + e[6] * z, e[8] * x + e[9] * y + e[10] * z);
}

const scratchPosition = new THREE.Vector3();
const scratchScale = new THREE.Vector3();

/** The rotation of a world matrix. */
function rotationOf(matrix: THREE.Matrix4, out: THREE.Quaternion): THREE.Quaternion {
    matrix.decompose(scratchPosition, out, scratchScale);
    return out;
}

// ---------------------------------------------------------------- constraints

interface Source {
    node: THREE.Object3D;
    weight: number;
    /** For a parent constraint: the node in the space of the source, in the rest pose. */
    rest: THREE.Matrix4 | null;
}

interface Aim {
    axis: THREE.Vector3;
    up: THREE.Vector3;
    /** Unity's `WorldUpType`: 0 the scene's up, 1 towards an object, 2 an object's own up, 3 a vector, 4 none. */
    upType: number;
    upObject: THREE.Object3D | null;
    upVector: THREE.Vector3;
}

interface Constraint {
    kind: typeof CONSTRAINTS[number];
    node: THREE.Object3D;
    parent: THREE.Object3D;
    depth: number;
    weight: number;
    sources: Source[];
    restPosition: THREE.Vector3;
    restQuaternion: THREE.Quaternion;
    /** A position constraint's offset, in the space of the node's parent. */
    offset: THREE.Vector3;
    /** A rotation or aim constraint's offset: the node's rotation after that of its sources, or of its aim. */
    turn: THREE.Quaternion;
    aim: Aim | null;
}

const c = {
    position: new THREE.Vector3(),
    point: new THREE.Vector3(),
    direction: new THREE.Vector3(),
    up: new THREE.Vector3(),
    x: new THREE.Vector3(),
    y: new THREE.Vector3(),
    z: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    other: new THREE.Quaternion(),
    parent: new THREE.Quaternion(),
    scale: new THREE.Vector3(),
    matrix: new THREE.Matrix4(),
    basis: new THREE.Matrix4(),
    local: new THREE.Matrix4(),
};
const SCENE_UP = new THREE.Vector3(0, 1, 0);
const SCENE_X = new THREE.Vector3(1, 0, 0);

/** The middle of the sources, by their weights. */
function middle(sources: readonly Source[], out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    let total = 0;
    for (const source of sources) {
        out.addScaledVector(c.point.setFromMatrixPosition(source.node.matrixWorld), source.weight);
        total += source.weight;
    }
    return total > 0 ? out.divideScalar(total) : out;
}

/** The rotation of the sources, by their weights. */
function heading(sources: readonly Source[], out: THREE.Quaternion): THREE.Quaternion {
    let total = 0;
    for (const source of sources) {
        rotationOf(source.node.matrixWorld, c.other);
        if (total === 0) out.copy(c.other);
        else out.slerp(c.other, source.weight / (total + source.weight));
        total += source.weight;
    }
    return out;
}

/** The axes of a frame whose x is along `axis` and whose y leans to `up`, as the columns of `out`. */
function frame(axis: THREE.Vector3, up: THREE.Vector3, out: THREE.Matrix4): THREE.Matrix4 {
    const x = c.x.copy(axis).normalize();
    const z = c.z.crossVectors(x, up);
    if (z.lengthSq() < 1e-10) z.crossVectors(x, Math.abs(x.y) < 0.9 ? SCENE_UP : SCENE_X);
    z.normalize();
    return out.makeBasis(x, c.y.crossVectors(z, x), z);
}

/** The rotation that turns the node's `axis` along `direction` and its `up` towards `towards`; without `towards`, the shortest one. */
function aimRotation(aim: Aim, direction: THREE.Vector3, towards: THREE.Vector3 | null, out: THREE.Quaternion): THREE.Quaternion {
    if (!towards) return out.setFromUnitVectors(aim.axis, direction);
    frame(aim.axis, aim.up, c.local).transpose();
    return out.setFromRotationMatrix(frame(direction, towards, c.basis).multiply(c.local));
}

/** Where a constraint aims its node, as a rotation of the scene; null while the node is on its target. */
function aimOf(constraint: Constraint, out: THREE.Quaternion): THREE.Quaternion | null {
    const aim = constraint.aim!;
    const from = c.position.setFromMatrixPosition(constraint.node.matrixWorld);
    const direction = middle(constraint.sources, c.direction).sub(from);
    if (direction.lengthSq() < 1e-12) return null;
    direction.normalize();
    let towards: THREE.Vector3 | null = null;
    if (aim.upType === 0) towards = c.up.copy(SCENE_UP);
    else if (aim.upType === 1) towards = aim.upObject ? c.up.setFromMatrixPosition(aim.upObject.matrixWorld).sub(from).normalize() : c.up.copy(SCENE_UP);
    else if (aim.upType === 2) towards = aim.upObject ? c.up.copy(aim.upVector).applyQuaternion(rotationOf(aim.upObject.matrixWorld, c.other)) : c.up.copy(aim.upVector);
    else if (aim.upType === 3) towards = c.up.copy(aim.upVector);
    return aimRotation(aim, direction, towards, out);
}

/** Gives the node the rotation `world` of the scene, as far as the weight of the constraint goes. */
function setRotation(constraint: Constraint, world: THREE.Quaternion): void {
    const local = rotationOf(constraint.parent.matrixWorld, c.parent).invert().multiply(world);
    constraint.node.quaternion.copy(constraint.restQuaternion).slerp(local, constraint.weight);
}

function applyConstraint(constraint: Constraint): void {
    const { node, sources } = constraint;
    switch (constraint.kind) {
        case "RotationConstraint":
            setRotation(constraint, heading(sources, c.quaternion).multiply(constraint.turn));
            break;
        case "PositionConstraint": {
            // The middle of the sources in the space of the node's parent, and the offset in that space.
            const local = middle(sources, c.position).applyMatrix4(c.matrix.copy(constraint.parent.matrixWorld).invert()).add(constraint.offset);
            node.position.copy(constraint.restPosition).lerp(local, constraint.weight);
            break;
        }
        case "ParentConstraint": {
            // Where each source carries the node, as it carried it in the rest pose.
            let total = 0;
            const position = c.position.set(0, 0, 0), quaternion = c.quaternion;
            for (const source of sources) {
                c.matrix.multiplyMatrices(source.node.matrixWorld, source.rest!).decompose(c.point, c.other, c.scale);
                position.addScaledVector(c.point, source.weight);
                if (total === 0) quaternion.copy(c.other);
                else quaternion.slerp(c.other, source.weight / (total + source.weight));
                total += source.weight;
            }
            position.divideScalar(total).applyMatrix4(c.matrix.copy(constraint.parent.matrixWorld).invert());
            node.position.copy(constraint.restPosition).lerp(position, constraint.weight);
            setRotation(constraint, quaternion);
            break;
        }
        case "AimConstraint": {
            const aim = aimOf(constraint, c.quaternion);
            if (aim) setRotation(constraint, aim.multiply(constraint.turn));
            break;
        }
    }
    node.updateMatrixWorld(true);
}

const unityVector = (value: unknown, x: number, y: number, z: number): THREE.Vector3 => {
    const v = value as Vec | undefined;
    return v && typeof v.x === "number" ? new THREE.Vector3(-v.x, v.y, v.z) : new THREE.Vector3(x, y, z);
};

/** Reads a constraint in the rest pose; null for one that is switched off or has nothing to follow. */
function readConstraint(component: Costume3dComponent, node: THREE.Object3D, resolve: PhysicsSource["resolve"]): Constraint | null {
    const fields = component.fields;
    const kind = CONSTRAINTS.find(name => name === component.class);
    const parent = node.parent;
    if (!kind || !parent || !component.enabled || fields.m_Active === false) return null;
    const sources: Source[] = [];
    for (const entry of (fields.m_Sources as Array<{ sourceTransform?: unknown; weight?: unknown }> | undefined) ?? []) {
        const path = nodeRef(entry.sourceTransform);
        const source = path === undefined ? null : resolve(path);
        const weight = number(entry.weight, 0);
        if (!source || !(weight > 0)) continue;
        sources.push({ node: source, weight, rest: kind === "ParentConstraint" ? new THREE.Matrix4().copy(source.matrixWorld).invert().multiply(node.matrixWorld) : null });
    }
    if (sources.length === 0) return null;
    const constraint: Constraint = {
        kind, node, parent, depth: depthOf(node), weight: number(fields.m_Weight, 1), sources,
        restPosition: node.position.clone(), restQuaternion: node.quaternion.clone(),
        offset: new THREE.Vector3(), turn: new THREE.Quaternion(), aim: null,
    };
    const rotation = rotationOf(node.matrixWorld, new THREE.Quaternion());
    if (kind === "RotationConstraint") {
        constraint.turn.copy(heading(sources, new THREE.Quaternion()).invert().multiply(rotation));
    } else if (kind === "PositionConstraint") {
        constraint.offset.copy(node.position).sub(middle(sources, new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert()));
    } else if (kind === "AimConstraint") {
        const upPath = nodeRef(fields.m_WorldUpObject);
        constraint.aim = {
            axis: unityVector(fields.m_AimVector, 0, 0, 1).normalize(),
            up: unityVector(fields.m_UpVector, 0, 1, 0).normalize(),
            upType: number(fields.m_UpType, 0),
            upObject: upPath === undefined ? null : resolve(upPath),
            upVector: unityVector(fields.m_WorldUpVector, 0, 1, 0).normalize(),
        };
        const aim = aimOf(constraint, new THREE.Quaternion());
        if (!aim) return null;
        constraint.turn.copy(aim.invert().multiply(rotation));
    }
    return constraint;
}

// ---------------------------------------------------------------- spring bones

interface Collider {
    node: THREE.Object3D;
    enabled: boolean;
    capsule: boolean;
    radius: number;
    /** A capsule runs this far along the +y of its node. */
    height: number;
    /** As a step sees it: the scene in the space of the node, that space in the scene, and the scale of the node in the scene. */
    toLocal: THREE.Matrix4;
    toWorld: THREE.Matrix4;
    scale: number;
}

interface Bone {
    node: THREE.Object3D;
    parent: THREE.Object3D;
    /** The node its angles are limited about. */
    pivot: THREE.Object3D;
    depth: number;
    enabled: boolean;
    /** The manager whose limits and collisions apply to the bone, and every manager that steps it. */
    owner: MvSpringManager | null;
    managers: MvSpringManager[];
    stiffness: number;
    drag: number;
    /** What the document gives the two, for a track that sets others for a while. */
    ownStiffness: number;
    ownDrag: number;
    /** A force of its own, in the scene. */
    force: THREE.Vector3;
    lengthSpring: number;
    angleSpring: number;
    radius: number;
    yLimit: readonly [number, number] | null;
    zLimit: readonly [number, number] | null;
    targets: THREE.Object3D[];
    targetLengths: number[];
    capsules: Collider[];
    spheres: Collider[];
    /** Towards the tip in the bone's own space, and in its parent's with the bone at rest. */
    axis: THREE.Vector3;
    restAxis: THREE.Vector3;
    /** The bone's rotation at rest, and the one its tip gives it. */
    restQuaternion: THREE.Quaternion;
    rotation: THREE.Quaternion;
    length: number;
    /** The measure its lengths were last scaled by (`MvPhysics.stretch`). */
    stretched: number;
    tip: THREE.Vector3;
    previous: THREE.Vector3;
}

/** One of the game's `SpringManager`s: it steps the bones below its node. */
export class MvSpringManager {
    readonly node: THREE.Object3D;
    /** The component a clip addresses: one that is not enabled does not step. */
    readonly component: MvComponent = MV_SPRING_MANAGER.create();
    /** By how much a step is longer than the manager's own: a track slows the springs of a character, or speeds them up. */
    timeScale = 1;
    /** @internal */ readonly bones: Bone[] = [];
    /** @internal */ readonly colliders: Collider[] = [];
    /** @internal */ readonly depth: number;
    /** @internal */ readonly step: number;
    /** @internal */ readonly automatic: boolean;
    /** @internal */ readonly paused: boolean;
    /** @internal */ readonly gravity: THREE.Vector3;
    /** @internal */ readonly bounce: number;
    /** @internal */ readonly friction: number;
    /** @internal */ readonly angleLimits: boolean;
    /** @internal */ readonly collisions: boolean;
    /** @internal */ readonly lengthLimits: boolean;

    /** @internal */
    constructor(component: Costume3dComponent, node: THREE.Object3D) {
        const fields = component.fields;
        const rate = number(fields.simulationFrameRate, 60);
        this.node = node;
        this.component.enabled = component.enabled;
        this.depth = depthOf(node);
        this.step = rate > 0 ? 1 / rate : 1 / 60;
        this.automatic = flag(fields.automaticUpdates, true);
        this.paused = flag(fields.isPaused, false);
        this.gravity = unityVector(fields.gravity, 0, -10, 0);
        this.bounce = number(fields.bounce, 0);
        this.friction = number(fields.friction, 1);
        this.angleLimits = flag(fields.enableAngleLimits, true);
        this.collisions = flag(fields.enableCollision, true);
        this.lengthLimits = flag(fields.enableLengthLimits, true);
    }
}

const s = {
    head: new THREE.Vector3(),
    rest: new THREE.Vector3(),
    vector: new THREE.Vector3(),
    desired: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    incident: new THREE.Vector3(),
    bounce: new THREE.Vector3(),
    movement: new THREE.Vector3(),
    point: new THREE.Vector3(),
    forward: new THREE.Vector3(),
    down: new THREE.Vector3(),
    back: new THREE.Vector3(),
    localHead: new THREE.Vector3(),
    localTip: new THREE.Vector3(),
    center: new THREE.Vector3(),
    circleOrigin: new THREE.Vector3(),
    circleUp: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
};
let circleRadius = 0;

/** Where the parent's pose would have the tip of a bone at rest. */
function restTip(bone: Bone, head: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const axis = bone.restAxis;
    return turn(out, bone.parent.matrixWorld, axis.x, axis.y, axis.z).normalize().multiplyScalar(bone.length).add(head);
}

/** Puts a bone at rest in the pose its parent has. */
function rest(bone: Bone): void {
    bone.node.quaternion.copy(bone.restQuaternion);
    bone.rotation.copy(bone.restQuaternion);
    bone.node.updateMatrixWorld(true);
    restTip(bone, s.head.setFromMatrixPosition(bone.node.matrixWorld), bone.tip);
    bone.previous.copy(bone.tip);
}

/** The circle two spheres meet in: of radius `radiusA` about `a`, and of `radiusB` about `b`. False for two with one centre. */
function meet(a: THREE.Vector3, radiusA: number, b: THREE.Vector3, radiusB: number): boolean {
    const up = s.circleUp.subVectors(b, a);
    const distance = up.length();
    if (distance <= 0) return false;
    up.divideScalar(distance);
    const term = distance * distance - radiusB * radiusB + radiusA * radiusA;
    s.circleOrigin.copy(a).addScaledVector(up, term * 0.5 / distance);
    // Not a number when one sphere holds the other: the bone then goes back to rest (`settle`).
    circleRadius = Math.sqrt(4 * distance * distance * radiusA * radiusA - term * term) * 0.5 / distance;
    return true;
}

/** Moves `point` to the nearest point of the circle last found. */
function toCircle(point: THREE.Vector3): void {
    const origin = s.circleOrigin, up = s.circleUp;
    const along = up.x * (point.x - origin.x) + up.y * (point.y - origin.y) + up.z * (point.z - origin.z);
    point.addScaledVector(up, -along).sub(origin);
    point.multiplyScalar(circleRadius / point.length()).add(origin);
}

/** Pushes the tip of a bone out of a sphere. Whether it was in it; then `normal` is the way out. */
function hitSphere(collider: Collider, head: THREE.Vector3, tip: THREE.Vector3, tipRadius: number, normal: THREE.Vector3): boolean {
    const localHead = s.localHead.copy(head).applyMatrix4(collider.toLocal);
    const localTip = s.localTip.copy(tip).applyMatrix4(collider.toLocal);
    // The game measures the sphere by the scale of its node in a space that has that scale already.
    const radius = collider.scale * collider.radius, reach = tipRadius + radius;
    if (localTip.lengthSq() >= reach * reach) return false;
    if (localHead.lengthSq() <= radius * radius) {
        // The head is inside: the tip goes straight out.
        localTip.multiplyScalar(reach / localTip.length());
    } else if (meet(localHead, localTip.distanceTo(localHead), s.center.set(0, 0, 0), reach)) {
        // The tip stays as far from the head as it is, on the sphere it must keep out of.
        toCircle(localTip);
    }
    tip.copy(localTip).applyMatrix4(collider.toWorld);
    localTip.normalize();
    turn(normal, collider.toWorld, localTip.x, localTip.y, localTip.z).normalize();
    return true;
}

/** The same for a capsule: a cylinder along +y, with a half sphere at either end. */
function hitCapsule(collider: Collider, head: THREE.Vector3, tip: THREE.Vector3, tipRadius: number, normal: THREE.Vector3): boolean {
    const radius = collider.radius;
    if (radius <= 0.0001) return false;
    const localHead = s.localHead.copy(head).applyMatrix4(collider.toLocal);
    const localTip = s.localTip.copy(tip).applyMatrix4(collider.toLocal);
    const reach = radius + tipRadius;
    if (localTip.y > 0 && localTip.y < collider.height) {
        const flat = Math.hypot(localTip.x, localTip.z);
        if (!(flat <= reach)) return false;
        const x = flat > 1e-5 ? localTip.x / flat : 0, z = flat > 1e-5 ? localTip.z / flat : 0;
        tip.set(reach * x, localTip.y, reach * z).applyMatrix4(collider.toWorld);
        turn(normal, collider.toWorld, x, 0, z).normalize();
        return true;
    }
    const end = localTip.y >= collider.height ? collider.height : 0;
    const center = s.center.set(0, end, 0);
    if (localTip.distanceToSquared(center) >= reach * reach) return false;
    const inside = collider.scale * radius;
    if (!(localHead.distanceToSquared(center) <= inside * inside)) {
        if (!meet(localHead, localTip.distanceTo(localHead), center, reach)) return true;
        toCircle(localTip);
        tip.copy(localTip).applyMatrix4(collider.toWorld);
    } else {
        const distance = localTip.distanceTo(center);
        if (distance > 1e-5) localTip.sub(center).multiplyScalar(reach / distance).add(center);
        else localTip.copy(center);
        tip.copy(localTip).applyMatrix4(collider.toWorld);
    }
    localTip.sub(center);
    const distance = localTip.length();
    if (distance > 1e-5) localTip.divideScalar(distance);
    else localTip.set(0, 0, 0);
    turn(normal, collider.toWorld, localTip.x, localTip.y, localTip.z).normalize();
    return true;
}

/**
 * Holds `vector` to a limit: the angle between its part across `up` and `forward`, measured
 * towards `side`, is drawn to zero by `spring` and kept within the limit (degrees).
 */
function limitAngle(vector: THREE.Vector3, side: THREE.Vector3, up: THREE.Vector3, forward: THREE.Vector3, limit: readonly [number, number], spring: number, dt: number): void {
    const along = vector.dot(up);
    const ax = up.x * along, ay = up.y * along, az = up.z * along;
    const px = vector.x - ax, py = vector.y - ay, pz = vector.z - az;
    const across = Math.hypot(px, py, pz);
    const sine = (px * side.x + py * side.y + pz * side.z) / across;
    const angle = Math.asin(sine <= -1 ? -1 : Math.min(sine, 1)) * DEGREES;
    const sprung = angle - angle * spring * dt * dt;
    const held = sprung < limit[0] ? limit[0] : sprung > limit[1] ? limit[1] : sprung;
    // The limit on the side the angle is on gives the angle back; none on that side, and the angle is zero.
    const range = held < 0 ? limit[0] : limit[1];
    let share = 0;
    if (range > 0.0001 || range < -0.0001) share = held / range < 0 ? 0 : Math.min(held / range, 1);
    const kept = range * share / DEGREES;
    const sin = Math.sin(kept) * across, cos = Math.cos(kept) * across;
    vector.set(ax + side.x * sin + forward.x * cos, ay + side.y * sin + forward.y * cos, az + side.z * sin + forward.z * cos);
}

/** One step of a bone: `dt` seconds on, under `external` and the forces of its own. */
function stepBone(bone: Bone, dt: number, external: THREE.Vector3): void {
    const owner = bone.owner!;
    const { tip, previous, length } = bone;
    const head = s.head.setFromMatrixPosition(bone.node.matrixWorld);
    const target = restTip(bone, head, s.rest);

    // Towards where the parent's pose has the tip, with what is left of the way the tip was going.
    const half = 0.5 * dt * dt, keep = 1 - bone.drag, stiffness = bone.stiffness, force = bone.force;
    const x = tip.x + ((target.x - tip.x) * stiffness + force.x + external.x) * half + (tip.x - previous.x) * keep;
    const y = tip.y + ((target.y - tip.y) * stiffness + force.y + external.y) * half + (tip.y - previous.y) * keep;
    const z = tip.z + ((target.z - tip.z) * stiffness + force.z + external.z) * half + (tip.z - previous.z) * keep;
    previous.copy(tip);
    // The bone keeps its length.
    const reach = Math.hypot(x - head.x, y - head.y, z - head.z);
    if (reach <= 0.001) turn(tip, bone.node.matrixWorld, bone.axis.x, bone.axis.y, bone.axis.z).normalize().multiplyScalar(length).add(head);
    else tip.set(head.x + (x - head.x) * length / reach, head.y + (y - head.y) * length / reach, head.z + (z - head.z) * length / reach);

    if (owner.lengthLimits && bone.targets.length > 0) {
        // Each target draws the tip to the distance it had from it at rest.
        const movement = s.movement.set(0, 0, 0), spring = bone.lengthSpring * dt * dt;
        for (let i = 0; i < bone.targets.length; i++) {
            const away = s.vector.copy(tip).sub(s.point.setFromMatrixPosition(bone.targets[i].matrixWorld));
            const distance = away.length();
            if (distance > 0) movement.addScaledVector(away, -spring * (distance - bone.targetLengths[i]) / distance);
        }
        tip.add(movement);
    }

    if (owner.collisions && (bone.capsules.length > 0 || bone.spheres.length > 0)) {
        const desired = s.desired.copy(tip), normal = s.normal.set(0, 0, 1);
        let hit = false;
        for (const collider of bone.capsules) if (collider.enabled && hitCapsule(collider, head, tip, bone.radius, normal)) hit = true;
        for (const collider of bone.spheres) if (collider.enabled && hitSphere(collider, head, tip, bone.radius, normal)) hit = true;
        if (hit) {
            // The way the tip was going, thrown back off the collider: what of it leaves the surface, and what slides along it.
            const incident = s.incident.subVectors(desired, previous);
            incident.addScaledVector(normal, -2 * incident.dot(normal));
            const leaving = incident.dot(normal);
            const bounce = s.bounce.copy(incident).addScaledVector(normal, -leaving).multiplyScalar(1 - owner.friction).addScaledVector(normal, leaving * owner.bounce);
            const speed = bounce.length();
            if (speed * speed > 0.0001) {
                const travelled = tip.distanceTo(previous);
                previous.copy(tip).sub(bounce);
                tip.addScaledVector(bounce, Math.max(0, speed - travelled) / speed);
            } else {
                previous.copy(tip);
            }
        }
    }

    if (owner.angleLimits && (bone.yLimit || bone.zLimit)) {
        const pivot = bone.pivot.matrixWorld;
        const forward = turn(s.forward, pivot, 1, 0, 0).normalize();
        const down = turn(s.down, pivot, 0, -1, 0).normalize();
        const back = turn(s.back, pivot, 0, 0, -1).normalize();
        const vector = s.vector.subVectors(tip, head);
        if (bone.yLimit) limitAngle(vector, down, back, forward, bone.yLimit, bone.angleSpring, dt);
        if (bone.zLimit) limitAngle(vector, back, down, forward, bone.zLimit, bone.angleSpring, dt);
        tip.copy(head).add(vector);
    }

    // A tip that is nowhere (a collision without a way out, a limit about its own axis) is back at rest.
    if (!(Number.isFinite(tip.x) && Number.isFinite(tip.y) && Number.isFinite(tip.z))) {
        tip.copy(target);
        previous.copy(target);
    }
    turnToTip(bone, head);
}

/** Turns a bone to its tip. */
function turnToTip(bone: Bone, head: THREE.Vector3): void {
    const { tip, node } = bone;
    const towards = turnBack(s.vector, bone.parent.matrixWorld, tip.x - head.x, tip.y - head.y, tip.z - head.z).normalize();
    bone.rotation.copy(s.quaternion.setFromUnitVectors(bone.restAxis, towards).multiply(bone.restQuaternion));
    node.quaternion.copy(bone.rotation);
    node.updateMatrixWorld(true);
}

/** Has a collider as the pose of this moment has it. */
function prepare(collider: Collider): void {
    const world = collider.node.matrixWorld, e = world.elements;
    collider.toWorld.copy(world);
    collider.toLocal.copy(world).invert();
    collider.scale = Math.hypot(e[0], e[1], e[2]);
}

/** Whether a manager steps its bones at all. */
const stepping = (manager: MvSpringManager): boolean => manager.component.enabled && manager.automatic;

/** One step of a manager, if it is one that steps: every bone below it, those nearer the root first. */
function stepManager(manager: MvSpringManager): void {
    if (!stepping(manager)) return;
    if (manager.paused) {
        for (const bone of manager.bones) if (bone.enabled && bone.owner) turnToTip(bone, s.head.setFromMatrixPosition(bone.node.matrixWorld));
        return;
    }
    const dt = manager.step * manager.timeScale;
    for (const collider of manager.colliders) prepare(collider);
    for (const bone of manager.bones) if (bone.enabled && bone.owner) stepBone(bone, dt, manager.gravity);
}

// ---------------------------------------------------------------- the whole

export class MvPhysics {
    /** The managers, those nearer the root first: the order they step in. */
    readonly managers: readonly MvSpringManager[];
    /** Whether the springs have to be put at rest before they step again: the character was not stepped for a while, or the video went elsewhere. */
    asleep = true;
    private readonly constraints: Constraint[];
    private readonly bones: Bone[];
    private readonly hip: MvSpringManager | null;
    private readonly neck: MvSpringManager | null;
    /** The bones of the two groups a track addresses: those of the hip's manager alone, and those of the neck's. */
    private readonly hipBones: Bone[];
    private readonly neckBones: Bone[];
    private measure = 1;

    private constructor(constraints: Constraint[], managers: MvSpringManager[], bones: Bone[]) {
        this.constraints = constraints.sort((a, b) => a.depth - b.depth);
        this.managers = managers;
        this.bones = bones;
        this.hip = managers.find(manager => nameOf(manager.node) === HIP) ?? null;
        this.neck = managers.find(manager => nameOf(manager.node) === NECK) ?? null;
        this.neckBones = this.neck ? [...this.neck.bones] : [];
        this.hipBones = this.hip ? this.hip.bones.filter(bone => !this.neckBones.includes(bone)) : [];
    }

    get constraintCount(): number {
        return this.constraints.length;
    }

    get springCount(): number {
        return this.bones.length;
    }

    /**
     * Reads the components of the models of a character, put together and of the size it has on
     * the stage, in the rest pose with the world matrices current. `note` is told of what the
     * documents ask for that is not done.
     */
    static build(sources: readonly PhysicsSource[], note: (detail: string) => void = () => {}): MvPhysics {
        const constraints: Constraint[] = [];
        const managers: MvSpringManager[] = [];
        const bones: Bone[] = [];
        const colliders: Collider[] = [];
        const flags = new Map<Bone, number>();
        for (const { components, resolve } of sources) {
            const collidersOf = new Map<number, Collider>();
            components.forEach((component, index) => {
                const capsule = isScript(component, SCRIPT_CAPSULE);
                if (!capsule && !isScript(component, SCRIPT_SPHERE)) return;
                const node = resolve(component.node);
                if (!node) return;
                const collider: Collider = {
                    node, enabled: component.enabled, capsule,
                    radius: number(component.fields.radius, 0), height: capsule ? number(component.fields.height, 0) : 0,
                    toLocal: new THREE.Matrix4(), toWorld: new THREE.Matrix4(), scale: 1,
                };
                collidersOf.set(index, collider);
                colliders.push(collider);
            });
            const listed = (value: unknown): Collider[] => ((value as unknown[] | undefined) ?? []).flatMap(ref => {
                const collider = collidersOf.get(componentRef(ref) ?? -1);
                return collider ? [collider] : [];
            });
            for (const component of components) {
                const node = resolve(component.node);
                if (!node) continue;
                if ((CONSTRAINTS as readonly string[]).includes(component.class)) {
                    const constraint = readConstraint(component, node, resolve);
                    if (constraint) constraints.push(constraint);
                } else if (isScript(component, SCRIPT_MANAGER)) {
                    const manager = new MvSpringManager(component, node);
                    if (flag(component.fields.collideWithGround, false)) note(`${nameOf(node)}: a ground to collide with`);
                    managers.push(manager);
                } else if (SCRIPT_BONES.some(name => isScript(component, name)) && node.parent) {
                    const fields = component.fields;
                    const limit = (value: unknown): readonly [number, number] | null => {
                        const v = value as { active?: unknown; min?: unknown; max?: unknown } | undefined;
                        return v && flag(v.active, false) ? [number(v.min, 0), number(v.max, 0)] : null;
                    };
                    const pivotPath = nodeRef(fields.pivotNode);
                    const stiffness = number(fields.stiffnessForce, 0.01), drag = number(fields.dragForce, 0.4);
                    if (((fields.panelColliders as unknown[] | undefined) ?? []).length > 0) note(`${nameOf(node)}: panel colliders`);
                    const bone: Bone = {
                        node, parent: node.parent, pivot: (pivotPath === undefined ? null : resolve(pivotPath)) ?? node.parent,
                        depth: depthOf(node), enabled: component.enabled, owner: null, managers: [],
                        stiffness, drag, ownStiffness: stiffness, ownDrag: drag,
                        force: unityVector(fields.springForce, 0, -0.0001, 0),
                        lengthSpring: number(fields.SpringConstant, 0.5), angleSpring: number(fields.angularStiffness, 100), radius: number(fields.radius, 0.05),
                        yLimit: limit(fields.yAngleLimits), zLimit: limit(fields.zAngleLimits),
                        targets: ((fields.lengthLimitTargets as unknown[] | undefined) ?? []).flatMap(ref => {
                            const path = nodeRef(ref);
                            const target = path === undefined ? null : resolve(path);
                            return target ? [target] : [];
                        }),
                        targetLengths: [],
                        capsules: listed(fields.capsuleColliders), spheres: listed(fields.sphereColliders),
                        axis: new THREE.Vector3(), restAxis: new THREE.Vector3(),
                        restQuaternion: node.quaternion.clone(), rotation: node.quaternion.clone(),
                        length: 0, stretched: 1, tip: new THREE.Vector3(), previous: new THREE.Vector3(),
                    };
                    bones.push(bone);
                    flags.set(bone, number(fields.colliderFlag, 0));
                }
            }
        }

        // A bone takes the colliders of the body its flags name, after its own.
        const groups = COLLIDER_GROUPS.map(prefix => colliders.filter(collider => nameOf(collider.node).startsWith(prefix)));
        for (const bone of bones) {
            const bits = flags.get(bone) ?? 0;
            groups.forEach((group, bit) => {
                if (!(bits & (1 << bit))) return;
                for (const collider of group) (collider.capsule ? bone.capsules : bone.spheres).push(collider);
            });
        }

        // The tip of a bone at rest: its child; between its children, as far as they are on average; or a set length along its own axis.
        const head = new THREE.Vector3(), tip = new THREE.Vector3(), point = new THREE.Vector3(), inverse = new THREE.Matrix4();
        for (const bone of bones) {
            const node = bone.node;
            const children = node.children.filter(child => (child.userData as { name?: string }).name !== undefined || !(child as THREE.Mesh).isMesh);
            head.setFromMatrixPosition(node.matrixWorld);
            if (children.length === 0) {
                turn(tip, node.matrixWorld, 1, 0, 0).normalize().multiplyScalar(CHILDLESS_LENGTH).add(head);
            } else if (children.length === 1) {
                tip.setFromMatrixPosition(children[0].matrixWorld);
            } else {
                let distance = 0;
                tip.set(0, 0, 0);
                for (const child of children) {
                    tip.add(point.setFromMatrixPosition(child.matrixWorld));
                    distance += point.distanceTo(head);
                }
                tip.divideScalar(children.length).sub(head);
                if (tip.length() > 1e-5) tip.normalize();
                else tip.set(0, 0, 0);
                tip.multiplyScalar(distance / children.length).add(head);
            }
            bone.axis.copy(tip).applyMatrix4(inverse.copy(node.matrixWorld).invert());
            if (bone.axis.length() > 1e-5) bone.axis.normalize();
            else bone.axis.set(0, 0, 0);
            bone.restAxis.copy(bone.axis).applyQuaternion(bone.restQuaternion);
            bone.length = tip.distanceTo(head);
            bone.targetLengths = bone.targets.map(target => point.setFromMatrixPosition(target.matrixWorld).distanceTo(tip));
            bone.tip.copy(tip);
            bone.previous.copy(tip);
        }

        // A manager has every bone below its node, and the last of the managers to take a bone up is the one it answers to.
        managers.sort((a, b) => a.depth - b.depth);
        bones.sort((a, b) => a.depth - b.depth);
        for (const manager of managers) {
            for (const bone of bones) {
                if (!isBelow(bone.node, manager.node)) continue;
                manager.bones.push(bone);
                bone.managers.push(manager);
                bone.owner = manager;
                for (const collider of [...bone.capsules, ...bone.spheres]) if (!manager.colliders.includes(collider)) manager.colliders.push(collider);
            }
        }
        return new MvPhysics(constraints, managers, bones);
    }

    /** Has every constrained node follow its sources. The world matrices of the scene must be current; they are again after. */
    constrain(): void {
        for (const constraint of this.constraints) applyConstraint(constraint);
    }

    /**
     * Scales the lengths of the springs by `ratio` of what they were read at, as a track does that
     * gives a character another height: the springs are at rest again when they next step.
     */
    stretch(ratio: number): void {
        this.measure = ratio;
    }

    /**
     * Sets the stiffness and the drag of the springs of the clothes (those the hip's manager has
     * alone) and of the hair (those of the neck's), as a track does for a while; null gives a
     * bone back its own.
     */
    control(hipStiffness: number | null, hipDrag: number | null, neckStiffness: number | null, neckDrag: number | null): void {
        for (const bone of this.hipBones) {
            bone.stiffness = hipStiffness ?? bone.ownStiffness;
            bone.drag = hipDrag ?? bone.ownDrag;
        }
        for (const bone of this.neckBones) {
            bone.stiffness = neckStiffness ?? bone.ownStiffness;
            bone.drag = neckDrag ?? bone.ownDrag;
        }
    }

    /** Makes the steps of the manager of the clothes `scale` times as long; it steps the hair as well. */
    slow(scale: number): void {
        if (this.hip) this.hip.timeScale = scale;
    }

    /** Brings the lengths of the springs to the measure asked for. Whether they changed: the springs are at rest then. */
    private measured(): boolean {
        let changed = false;
        for (const bone of this.bones) {
            const by = this.measure / bone.stretched;
            if (Math.abs(1 - by) < 1e-6) continue;
            bone.stretched = this.measure;
            bone.length *= by;
            for (let i = 0; i < bone.targetLengths.length; i++) bone.targetLengths[i] *= by;
            changed = true;
        }
        if (changed) for (const bone of this.bones) rest(bone);
        return changed;
    }

    /**
     * Steps every manager `frames` times: once for each frame of the game that has passed. With
     * none, the bones keep the rotations of the last step over what the motion wrote. Call after
     * the constraints.
     */
    step(frames: number): void {
        this.measured();
        if (frames <= 0) {
            // The motion may have written over a bone it has curves for.
            for (const bone of this.bones) {
                if (!bone.enabled || bone.node.quaternion.equals(bone.rotation) || !bone.managers.some(stepping)) continue;
                bone.node.quaternion.copy(bone.rotation);
                bone.node.updateMatrixWorld(true);
            }
            return;
        }
        for (let frame = 0; frame < frames; frame++) for (const manager of this.managers) stepManager(manager);
    }

    /**
     * Puts the springs at rest in the pose of this moment and lets them find their balance in it,
     * for as many frames as the game gives a character before it is seen. Call after the constraints.
     */
    settle(frames = MV_SPRING_WARM_UP): void {
        if (!this.measured()) for (const bone of this.bones) rest(bone);
        for (let frame = 0; frame < frames; frame++) for (const manager of this.managers) stepManager(manager);
        this.asleep = false;
    }
}
