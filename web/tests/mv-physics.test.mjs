/**
 * What follows the motion of a character (src/lib/mv/physics.ts): the nodes that are held to
 * others, and the hair and the clothes that swing. The scenes are made up, in the space of the
 * scene; the expected values follow the steps of the game's spring bones, worked out by hand.
 * Run with: node --experimental-strip-types --test tests/mv-physics.test.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { MV_SPRING_WARM_UP, MvPhysics } from "../src/lib/mv/physics.ts";

const MANAGER = "ThirdParty.SpringBone/UTJ.SpringManager";
const BONE = "Assembly-CSharp/Sekai.SekaiSpringBone";
const SPHERE = "ThirdParty.SpringBone/UTJ.SpringSphereCollider";
const CAPSULE = "ThirdParty.SpringBone/UTJ.SpringCapsuleCollider";
/** What one step adds to the place of a tip for each unit of force: half the square of a sixtieth of a second. */
const H = 1 / 7200;

/** A node at `position` with `children`. */
function node(name, position = [0, 0, 0], ...children) {
    const made = new THREE.Object3D();
    made.name = name;
    made.position.set(...position);
    for (const child of children) made.add(child);
    return made;
}

/** A scene of `children`, with its world matrices current. */
function scene(...children) {
    const made = node("scene", [0, 0, 0], ...children);
    made.updateMatrixWorld(true);
    return made;
}

const find = (root, path) => path.split("/").reduce((at, name) => at?.children.find(child => child.name === name) ?? null, root);
/** A document of components on the nodes of `root`. */
const source = (root, components) => ({ components, resolve: path => find(root, path) });
const ref = path => ({ $ref: { node: path } });
const component = index => ({ $ref: { component: index } });
const zero = { x: 0, y: 0, z: 0 };
/** A force of Unity's that pulls down. */
const DOWN = { x: 0, y: -10, z: 0 };

const manager = (path, fields = {}, enabled = true) => ({
    class: "MonoBehaviour", script: MANAGER, node: path, enabled,
    fields: {
        automaticUpdates: 1, isPaused: 0, simulationFrameRate: 60, gravity: zero, bounce: 0, friction: 1,
        enableAngleLimits: 1, enableCollision: 1, enableLengthLimits: 0, collideWithGround: 0, ...fields,
    },
});
/** A bone that nothing holds, unless `fields` says otherwise. */
const bone = (path, fields = {}, enabled = true) => ({
    class: "MonoBehaviour", script: BONE, node: path, enabled,
    fields: {
        stiffnessForce: 0, dragForce: 0, springForce: zero, SpringConstant: 0.5, angularStiffness: 0,
        yAngleLimits: { active: 0, min: 0, max: 0 }, zAngleLimits: { active: 0, min: 0, max: 0 },
        lengthLimitTargets: [], radius: 0.05, sphereColliders: [], capsuleColliders: [], panelColliders: [], colliderFlag: 0, ...fields,
    },
});
const sphere = (path, radius) => ({ class: "MonoBehaviour", script: SPHERE, node: path, enabled: true, fields: { radius } });
const capsule = (path, radius, height) => ({ class: "MonoBehaviour", script: CAPSULE, node: path, enabled: true, fields: { radius, height } });
const constraint = (kind, path, sources, fields = {}) => ({
    class: kind, script: null, node: path, enabled: true,
    fields: { m_Weight: 1, m_Active: true, m_Sources: sources.map(source => ({ sourceTransform: ref(source), weight: 1 })), ...fields },
});

const at = object => new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
const facing = object => object.getWorldQuaternion(new THREE.Quaternion());
const vector = (x, y, z) => new THREE.Vector3(x, y, z);
const near = (actual, expected, margin = 1e-9) => assert.ok(actual.distanceTo(expected) < margin, `(${actual.toArray()}) is not (${expected.toArray()})`);
/** Two rotations that are the same: a quaternion and its negative are one rotation. */
const turned = (actual, expected, margin = 1e-9) => {
    const sign = actual.dot(expected) < 0 ? -1 : 1;
    const apart = Math.hypot(actual.x - sign * expected.x, actual.y - sign * expected.y, actual.z - sign * expected.z, actual.w - sign * expected.w);
    assert.ok(apart < margin, `(${actual.toArray()}) is not (${expected.toArray()})`);
};

/** A bone at the origin of a hip, a unit long along +x, with `fields`; `others` are more nodes of the hip. */
function single(fields = {}, others = [], managed = {}) {
    const root = scene(node("Hip", [0, 0, 0], node("bone", [0, 0, 0], node("tip", [1, 0, 0])), ...others));
    const physics = MvPhysics.build([source(root, [manager("Hip", managed), bone("Hip/bone", fields)])]);
    return { root, physics, bone: find(root, "Hip/bone"), tip: find(root, "Hip/bone/tip") };
}

test("a bone at rest stays at rest, and is drawn after what it hangs from", () => {
    const root = scene(node("Hip", [0, 0, 0], node("arm", [0, 1, 0], node("bone", [0.2, 0, 0], node("tip", [0.3, 0, 0])))));
    const physics = MvPhysics.build([source(root, [manager("Hip"), bone("Hip/arm/bone", { stiffnessForce: 300, dragForce: 0.4 })])]);
    const arm = find(root, "Hip/arm"), swung = find(root, "Hip/arm/bone"), tip = find(root, "Hip/arm/bone/tip");
    assert.equal(physics.springCount, 1);
    assert.equal(MV_SPRING_WARM_UP, 60);
    physics.settle();
    physics.step(10);
    turned(swung.quaternion, new THREE.Quaternion());
    near(at(tip), vector(0.5, 1, 0));

    // The arm turns up: the tip is drawn a part of the way to where the arm would have it, and the bone keeps its length.
    arm.rotation.z = Math.PI / 2;
    root.updateMatrixWorld(true);
    physics.step(1);
    const head = vector(0, 1.2, 0);
    const drawn = vector(0.5, 1, 0).add(vector(-0.5, 0.5, 0).multiplyScalar(300 * H));
    near(at(tip), head.clone().add(drawn.sub(head).setLength(0.3)));
    // In time it is where the arm has it.
    physics.step(300);
    near(at(tip), vector(0, 1.5, 0), 1e-6);
    turned(swung.quaternion, new THREE.Quaternion(), 1e-6);
});

test("a step moves a tip by the forces on it, and by what is left of the way it was going", () => {
    const free = single({ springForce: DOWN });
    free.physics.settle(0);
    free.physics.step(1);
    near(at(free.tip), vector(1, -10 * H, 0).normalize());
    // Nothing holds the tip back: the second step takes it as far again, and adds the force.
    free.physics.step(1);
    const first = vector(1, -10 * H, 0).normalize();
    near(at(free.tip), first.clone().add(first.clone().sub(vector(1, 0, 0))).add(vector(0, -10 * H, 0)).normalize());

    // The gravity of the manager is one more force, and a drag of 1 leaves nothing of the way the tip was going.
    const held = single({ dragForce: 1 }, [], { gravity: { x: 0, y: -4, z: 0 } });
    held.physics.settle(0);
    held.physics.step(2);
    near(at(held.tip), vector(1, -4 * H, 0).normalize().add(vector(0, -4 * H, 0)).normalize());
});

test("the tip of a bone at rest is its child, between its children, or a set length along its own axis", () => {
    const root = scene(node("Hip", [0, 0, 0], node("bare", [0, 2, 0]), node("forked", [0, 4, 0], node("a", [1, 1, 0]), node("b", [1, -1, 0])), node("off", [0, 6, 0])));
    const physics = MvPhysics.build([source(root, [
        manager("Hip"), bone("Hip/bare", { springForce: DOWN }), bone("Hip/forked", { springForce: DOWN }), bone("Hip/off", { springForce: DOWN }, false),
    ])]);
    physics.settle(0);
    physics.step(1);
    const axis = name => vector(1, 0, 0).applyQuaternion(find(root, name).quaternion);
    // A tenth of a unit along +x: the force turns the bone ten times as far as one a unit long.
    near(axis("Hip/bare"), vector(0.1, -10 * H, 0).normalize());
    // Between the two children, as far from the bone as they are on average.
    near(axis("Hip/forked"), vector(Math.SQRT2, -10 * H, 0).normalize());
    // A bone that is switched off is not stepped.
    near(axis("Hip/off"), vector(1, 0, 0));
});

test("the hair is stepped by the manager of the body and by its own, and its own says what holds it", () => {
    const limits = { springForce: DOWN, yAngleLimits: { active: 1, min: 0, max: 0 }, zAngleLimits: { active: 1, min: 0, max: 0 } };
    const made = () => scene(node("Hip", [0, 0, 0], node("skirt", [0, 0, 0], node("tip", [1, 0, 0])), node("Neck", [0, 1, 0], node("hair", [0, 0, 0], node("tip", [1, 0, 0])))));
    const both = made();
    const physics = MvPhysics.build([
        source(both, [manager("Hip"), bone("Hip/skirt", limits)]),
        source(both, [manager("Hip/Neck", { enableAngleLimits: 0 }), bone("Hip/Neck/hair", limits)]),
    ]);
    assert.deepEqual(physics.managers.map(each => each.node.name), ["Hip", "Neck"]);
    physics.settle(0);
    physics.step(1);

    // The same hair with one manager, stepped twice.
    const alone = made();
    const reference = MvPhysics.build([source(alone, [manager("Hip/Neck", { enableAngleLimits: 0 }), bone("Hip/Neck/hair", limits)])]);
    reference.settle(0);
    reference.step(1);
    const once = find(alone, "Hip/Neck/hair").quaternion.clone();
    reference.step(1);
    turned(find(both, "Hip/Neck/hair").quaternion, find(alone, "Hip/Neck/hair").quaternion, 1e-12);
    assert.ok(find(both, "Hip/Neck/hair").quaternion.angleTo(once) > 1e-4);
    // The skirt is held by the limits the body's manager applies; the hair, whose manager applies none, is not.
    turned(find(both, "Hip/skirt").quaternion, new THREE.Quaternion());
});

/** The point nearest `tip` where a sphere about `head` through `tip` meets one of radius `reach` about `center`. */
function onCircle(head, tip, center, reach) {
    const up = center.clone().sub(head), distance = up.length(), radius = tip.distanceTo(head);
    up.normalize();
    const term = distance * distance - reach * reach + radius * radius;
    const origin = head.clone().addScaledVector(up, term / (2 * distance));
    const flat = tip.clone().addScaledVector(up, -up.dot(tip.clone().sub(origin))).sub(origin);
    return origin.add(flat.setLength(Math.sqrt(4 * distance * distance * radius * radius - term * term) / (2 * distance)));
}

/** A bone by a ball at the origin of a hip of scale `scale`: it hangs at `arm`, and its tip is `tip` from there. */
function balled(scale, radius, arm = [0, 0.5, 0], fields = {}, managed = {}, tip = [0.05, -0.3, 0]) {
    const root = scene(node("Hip", [0, 0, 0], node("ball"), node("arm", arm, node("bone", [0, 0, 0], node("tip", tip)))));
    find(root, "Hip").scale.setScalar(scale);
    root.updateMatrixWorld(true);
    const physics = MvPhysics.build([source(root, [manager("Hip", managed), sphere("Hip/ball", radius), bone("Hip/arm/bone", { sphereColliders: [component(1)], ...fields })])]);
    physics.settle(0);
    return { root, physics, tip: find(root, "Hip/arm/bone/tip") };
}

test("a tip is kept out of a sphere, which is larger by the scale of its node once more", () => {
    // The bone reaches into the sphere from outside: its tip goes to the nearest point of the sphere it can reach.
    const plain = balled(1, 0.2);
    plain.physics.step(1);
    assert.ok(Math.abs(at(plain.tip).length() - 0.25) < 1e-9);
    near(at(plain.tip), onCircle(vector(0, 0.5, 0), vector(0.05, 0.2, 0), vector(0, 0, 0), 0.25));
    plain.physics.step(5);
    assert.ok(Math.abs(at(plain.tip).length() - 0.25) < 1e-9);

    // A sphere half the size on a node twice the size keeps the tip as far off, in the measure of the node: twice as far in the scene.
    const scaled = balled(2, 0.1);
    scaled.physics.step(1);
    assert.ok(Math.abs(at(scaled.tip).length() - 0.5) < 1e-9);
    // The same sphere on a node of the size it was made for does not reach the tip.
    const small = balled(1, 0.1);
    small.physics.step(1);
    near(at(small.tip), vector(0.05, 0.2, 0));

    // A bone that starts inside the sphere has its tip pushed straight out.
    const inside = balled(1, 0.25, [0, 0.05, 0]);
    inside.physics.step(1);
    const head = vector(0, 0.05, 0), pushed = vector(0.05, -0.25, 0).setLength(0.3);
    near(at(inside.tip), head.clone().add(pushed.sub(head).setLength(Math.hypot(0.05, 0.3))));

    // A manager that applies no collisions leaves the tip where it is.
    const off = balled(1, 0.2, [0, 0.5, 0], {}, { enableCollision: 0 });
    off.physics.step(1);
    near(at(off.tip), vector(0.05, 0.2, 0));
});

test("a tip that meets a collider loses the way it was going, as far as the manager has it slide", () => {
    // The tip falls onto a sphere beside and below it, and is drawn along it sideways.
    const fall = { springForce: { x: 0, y: -400, z: -40 } };
    const rough = balled(1, 0.2, [0.5, 0.45, 0], fall, { friction: 1 }, [-0.47, 0, 0]);
    const smooth = balled(1, 0.2, [0.5, 0.45, 0], fall, { friction: 0 }, [-0.47, 0, 0]);
    rough.physics.step(2);
    smooth.physics.step(2);
    assert.ok(at(rough.tip).length() > 0.29 && at(smooth.tip).length() > 0.29);
    // With all the friction there is, the tip starts every step on the sphere from a standstill, and creeps round it.
    for (let frame = 2; frame < 6; frame++) {
        rough.physics.step(1);
        assert.ok(Math.abs(at(rough.tip).length() - 0.25) < 1e-9, `off the sphere at frame ${frame}`);
    }
    // With none, it keeps what it had of the way along the sphere, and is past it by then.
    smooth.physics.step(4);
    assert.ok(at(smooth.tip).length() > 0.5);
});

test("a capsule is a cylinder along +y with a half sphere at either end, and no larger for the scale of its node", () => {
    const made = (scale, tipAt) => {
        // The bone reaches the pole from the side, along -z.
        const root = scene(node("Hip", [0, 0, 0], node("pole"), node("arm", [tipAt[0], tipAt[1], 1], node("bone", [0, 0, 0], node("tip", [0, 0, -1])))));
        find(root, "Hip").scale.setScalar(scale);
        root.updateMatrixWorld(true);
        const physics = MvPhysics.build([source(root, [manager("Hip"), capsule("Hip/pole", 0.1, 1), bone("Hip/arm/bone", { capsuleColliders: [component(1)] })])]);
        physics.settle(0);
        physics.step(1);
        return at(find(root, "Hip/arm/bone/tip")).divideScalar(scale);
    };
    // Beside the pole the tip is pushed away from its axis, to the radius of the pole and its own.
    const head = vector(0.05, 0.5, 1);
    near(made(1, [0.05, 0.5]), head.clone().add(vector(0.15, 0.5, 0).sub(head).setLength(1)));
    near(made(2, [0.05, 0.5]), head.clone().add(vector(0.15, 0.5, 0).sub(head).setLength(1)));
    // Past its end the tip meets a sphere of the same radius about the end.
    const below = vector(0.05, -0.05, 1);
    near(made(1, [0.05, -0.05]), onCircle(below, vector(0.05, -0.05, 0), vector(0, 0, 0), 0.15));
    const above = vector(0.05, 1.05, 1);
    near(made(1, [0.05, 1.05]), onCircle(above, vector(0.05, 1.05, 0), vector(0, 1, 0), 0.15));
    // Further off it meets nothing.
    near(made(1, [0.2, 0.5]), vector(0.2, 0.5, 0));
});

test("a bone takes the colliders of the body its flags name, by the names of their nodes", () => {
    const made = flags => {
        const root = scene(node("Hip", [0, 0, 0], node("CL_Chest_ball"), node("CL_Hip_ball", [5, 0, 0]), node("Neck", [0, 0.5, 0], node("hair", [0, 0, 0], node("tip", [0.05, -0.3, 0])))));
        const physics = MvPhysics.build([
            source(root, [manager("Hip"), sphere("Hip/CL_Chest_ball", 0.2), sphere("Hip/CL_Hip_ball", 0.2)]),
            source(root, [manager("Hip/Neck"), bone("Hip/Neck/hair", { colliderFlag: flags })]),
        ]);
        physics.settle(0);
        physics.step(1);
        return at(find(root, "Hip/Neck/hair/tip"));
    };
    assert.ok(Math.abs(made(2).length() - 0.25) < 1e-9);
    assert.ok(Math.abs(made(-1).length() - 0.25) < 1e-9);
    near(made(1), vector(0.05, 0.2, 0));
    near(made(0), vector(0.05, 0.2, 0));
});

test("a bone is held within its angles about the node it turns on", () => {
    const limited = (force, y, z) => {
        const made = single({ springForce: force, yAngleLimits: { active: 1, min: y[0], max: y[1] }, zAngleLimits: { active: 1, min: z[0], max: z[1] } });
        made.physics.settle(0);
        made.physics.step(60);
        return at(made.tip);
    };
    const degrees = Math.PI / 180;
    const strong = 2000;
    // Downwards is the positive way of the first angle, backwards (-z) that of the second.
    near(limited({ x: 0, y: -strong, z: 0 }, [-30, 10], [-20, 20]), vector(Math.cos(10 * degrees), -Math.sin(10 * degrees), 0), 1e-6);
    near(limited({ x: 0, y: strong, z: 0 }, [-30, 10], [-20, 20]), vector(Math.cos(30 * degrees), Math.sin(30 * degrees), 0), 1e-6);
    near(limited({ x: 0, y: 0, z: -strong }, [-30, 10], [-20, 25]), vector(Math.cos(25 * degrees), 0, -Math.sin(25 * degrees)), 1e-6);
    near(limited({ x: 0, y: 0, z: strong }, [-30, 10], [-20, 25]), vector(Math.cos(20 * degrees), 0, Math.sin(20 * degrees)), 1e-6);
    // A limit that leaves no room on a side holds the bone at the middle.
    near(limited({ x: 0, y: -strong, z: 0 }, [-30, 0], [-20, 20]), vector(1, 0, 0), 1e-6);

    // The stiffness of the angles draws the bone to the middle before the limits hold it: of 30 degrees, one step takes a tenth.
    const sprung = single({ dragForce: 1, angularStiffness: 360, yAngleLimits: { active: 1, min: -90, max: 90 } });
    sprung.physics.settle(0);
    find(sprung.root, "Hip").rotation.z = 30 * degrees;
    sprung.root.updateMatrixWorld(true);
    sprung.physics.step(1);
    near(at(sprung.tip), vector(Math.cos(3 * degrees), Math.sin(3 * degrees), 0));
});

test("a tip is drawn to the distance it had from its targets, where the manager applies it", () => {
    const made = applied => {
        const each = single({ lengthLimitTargets: [ref("Hip/anchor")], SpringConstant: 0.5 }, [node("anchor", [1, 1, 0])], { enableLengthLimits: applied });
        each.physics.settle(0);
        find(each.root, "Hip/anchor").position.set(1, 2, 0);
        each.root.updateMatrixWorld(true);
        each.physics.step(1);
        return at(each.tip);
    };
    // The target is one unit further than it was: the tip goes after it by the spring of the bone.
    near(made(1), vector(1, 0.5 * 2 * H, 0).normalize());
    near(made(0), vector(1, 0, 0));
});

test("a manager that is switched off leaves its bones as they are, and a frame without a step keeps the last", () => {
    const made = single({ stiffnessForce: 300, dragForce: 0.4 });
    const [hip] = made.physics.managers;
    made.physics.settle();
    const animated = new THREE.Quaternion().setFromAxisAngle(vector(0, 0, 1), 0.5);
    // Off: what the motion writes stays.
    hip.component.enabled = false;
    made.bone.quaternion.copy(animated);
    made.root.updateMatrixWorld(true);
    made.physics.step(1);
    turned(made.bone.quaternion, animated);
    made.physics.step(0);
    turned(made.bone.quaternion, animated);
    // On again: the bone is where its tip was when the manager was switched off.
    hip.component.enabled = true;
    made.physics.step(1);
    turned(made.bone.quaternion, new THREE.Quaternion());
    // The motion writes over the bone; a frame in which the springs do not step puts it back.
    made.bone.quaternion.copy(animated);
    made.root.updateMatrixWorld(true);
    made.physics.step(0);
    turned(made.bone.quaternion, new THREE.Quaternion());
    near(at(made.tip), vector(1, 0, 0));
});

test("what swings is as much longer as the character is made taller, and starts from rest", () => {
    const made = single({ springForce: DOWN });
    const hip = find(made.root, "Hip");
    made.physics.settle(0);
    made.physics.step(30);
    assert.ok(at(made.tip).y < -0.1);
    hip.scale.setScalar(1.5);
    made.root.updateMatrixWorld(true);
    made.physics.stretch(1.5);
    // The step that finds the new measure starts from rest: one step of a bone one and a half units long.
    made.physics.step(1);
    near(at(made.tip), vector(1.5, -10 * H, 0).setLength(1.5));
    // Back at its own height.
    hip.scale.setScalar(1);
    made.root.updateMatrixWorld(true);
    made.physics.stretch(1);
    made.physics.step(1);
    near(at(made.tip), vector(1, -10 * H, 0).normalize());
});

test("settling puts what swings at rest in the pose it finds", () => {
    const made = single({ stiffnessForce: 300, dragForce: 0.4 });
    made.physics.settle(0);
    assert.equal(made.physics.asleep, false);
    find(made.root, "Hip").position.set(40, 0, 0);
    made.root.updateMatrixWorld(true);
    // Stepped on, the tip is still on its way from where the character was.
    made.physics.step(1);
    assert.ok(made.bone.quaternion.angleTo(new THREE.Quaternion()) > 1);
    made.physics.asleep = true;
    made.physics.settle();
    turned(made.bone.quaternion, new THREE.Quaternion());
    near(at(made.tip), vector(41, 0, 0));
});

test("a track sets the stiffness and the drag of the clothes and of the hair apart, and the pace of the clothes' manager", () => {
    const pull = { x: 0, y: -100, z: 0 };
    const made = () => {
        const root = scene(node("Hip", [0, 0, 0], node("skirt", [0, 0, 0], node("tip", [1, 0, 0])), node("Neck", [0, 1, 0], node("hair", [0, 0, 0], node("tip", [1, 0, 0])))));
        const physics = MvPhysics.build([
            source(root, [manager("Hip"), bone("Hip/skirt", { springForce: pull, dragForce: 0.4 })]),
            source(root, [manager("Hip/Neck"), bone("Hip/Neck/hair", { springForce: pull, dragForce: 0.4 })]),
        ]);
        physics.settle(0);
        const fallen = name => -vector(1, 0, 0).applyQuaternion(find(root, name).quaternion).y;
        return { physics, skirt: () => fallen("Hip/skirt"), hair: () => fallen("Hip/Neck/hair") };
    };
    // Stiff clothes stay up while the hair falls, and the other way round.
    const clothes = made();
    clothes.physics.control(5000, 0.8, null, null);
    clothes.physics.step(60);
    assert.ok(clothes.skirt() < 0.05 && clothes.hair() > 0.5, `${clothes.skirt()}, ${clothes.hair()}`);
    const hair = made();
    hair.physics.control(null, null, 5000, 0.8);
    hair.physics.step(60);
    assert.ok(hair.hair() < 0.05 && hair.skirt() > 0.5, `${hair.hair()}, ${hair.skirt()}`);
    // Given back their own, the clothes fall as well.
    clothes.physics.control(null, null, null, null);
    clothes.physics.step(60);
    assert.ok(clothes.skirt() > 0.5);

    // Twice the pace: a step of the clothes' manager is twice as long, and moves a tip four times as far.
    const paced = made();
    paced.physics.slow(2);
    paced.physics.step(1);
    assert.ok(Math.abs(paced.skirt() + vector(1, -400 * H, 0).normalize().y) < 1e-12);
});

test("a node follows the rotation of its source, as far as the weight of its constraint goes", () => {
    const made = weight => {
        const root = scene(node("source"), node("holder", [0, 1, 0], node("held", [0.5, 0, 0])));
        find(root, "holder").rotation.y = Math.PI / 2;
        find(root, "holder/held").rotation.set(0.2, 0.3, 0.4);
        root.updateMatrixWorld(true);
        const physics = MvPhysics.build([source(root, [constraint("RotationConstraint", "holder/held", ["source"], { m_Weight: weight })])]);
        return { root, physics, held: find(root, "holder/held") };
    };
    const full = made(1);
    assert.equal(full.physics.constraintCount, 1);
    const rest = facing(full.held), local = full.held.quaternion.clone();
    full.physics.constrain();
    turned(full.held.quaternion, local);
    const turn = new THREE.Quaternion().setFromAxisAngle(vector(1, 2, 3).normalize(), 0.8);
    find(full.root, "source").quaternion.copy(turn);
    full.root.updateMatrixWorld(true);
    full.physics.constrain();
    turned(facing(full.held), turn.clone().multiply(rest));
    // Half the weight: half the way from where the node is at rest.
    const half = made(0.5);
    find(half.root, "source").quaternion.copy(turn);
    half.root.updateMatrixWorld(true);
    half.physics.constrain();
    turned(half.held.quaternion, local.clone().slerp(full.held.quaternion, 0.5));
});

test("a node keeps its offset from the middle of its sources, in the space of what it hangs from", () => {
    const root = scene(node("a", [1, 0, 0]), node("b", [-1, 0, 0]), node("holder", [0, 1, 0], node("held", [0.5, 0.25, 0])));
    const holder = find(root, "holder"), held = find(root, "holder/held");
    holder.rotation.x = 0.3;
    holder.scale.setScalar(2);
    root.updateMatrixWorld(true);
    const physics = MvPhysics.build([source(root, [constraint("PositionConstraint", "holder/held", ["a", "b"])])]);
    const rest = at(held);
    physics.constrain();
    near(at(held), rest);
    // The sources move: the node moves as their middle does.
    find(root, "a").position.set(1.2, 0, 0);
    find(root, "b").position.set(-1, 0.4, 0);
    root.updateMatrixWorld(true);
    physics.constrain();
    near(at(held), rest.clone().add(vector(0.1, 0.2, 0)));
    // What it hangs from turns: the offset turns with it, about the middle of the sources.
    const middle = vector(0.1, 0.2, 0);
    const offset = at(held).sub(middle);
    holder.rotation.x = 0.3 + Math.PI / 2;
    root.updateMatrixWorld(true);
    physics.constrain();
    near(at(held), middle.clone().add(offset.applyAxisAngle(vector(1, 0, 0), Math.PI / 2)));
});

test("a node is carried by its source as if it hung from it, at any height of the character", () => {
    const root = scene(node("Position", [0, 0, 0], node("source", [0, 1, 0]), node("held", [0.3, 1.2, 0.1])));
    const position = find(root, "Position"), carrier = find(root, "Position/source"), held = find(root, "Position/held");
    position.scale.setScalar(1.5);
    held.rotation.set(0.1, 0.2, 0.3);
    root.updateMatrixWorld(true);
    const physics = MvPhysics.build([source(root, [constraint("ParentConstraint", "Position/held", ["Position/source"])])]);
    const relative = carrier.matrixWorld.clone().invert().multiply(held.matrixWorld);
    const expected = () => {
        const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
        carrier.matrixWorld.clone().multiply(relative).decompose(position, quaternion, new THREE.Vector3());
        return { position, quaternion };
    };
    carrier.position.set(0.4, 0.8, -0.2);
    carrier.rotation.set(0.5, -0.4, 0.3);
    root.updateMatrixWorld(true);
    physics.constrain();
    near(at(held), expected().position);
    turned(facing(held), expected().quaternion);
    // Taller: the node is as much further from its source.
    const before = at(held).sub(at(carrier)).length();
    position.scale.setScalar(1.8);
    root.updateMatrixWorld(true);
    physics.constrain();
    near(at(held), expected().position);
    assert.ok(Math.abs(at(held).sub(at(carrier)).length() - before * 1.2) < 1e-9);
});

test("a node aims at the middle of its sources, with the up of the node that is named for it", () => {
    const root = scene(node("target", [-2, 0, 0]), node("upper"), node("held"));
    const held = find(root, "held");
    // Unity's +x is the scene's -x: at rest the node aims at its target already.
    const physics = MvPhysics.build([source(root, [constraint("AimConstraint", "held", ["target"], {
        m_AimVector: { x: 1, y: 0, z: 0 }, m_UpVector: { x: 0, y: 1, z: 0 }, m_WorldUpVector: { x: 0, y: 1, z: 0 }, m_UpType: 2, m_WorldUpObject: ref("upper"),
    })])]);
    physics.constrain();
    turned(held.quaternion, new THREE.Quaternion());
    find(root, "target").position.set(0, 0, -2);
    root.updateMatrixWorld(true);
    physics.constrain();
    near(vector(-1, 0, 0).applyQuaternion(held.quaternion), vector(0, 0, -1));
    near(vector(0, 1, 0).applyQuaternion(held.quaternion), vector(0, 1, 0));
    // The node that gives the up leans over: so does the node that aims.
    find(root, "upper").rotation.z = 0.5;
    root.updateMatrixWorld(true);
    physics.constrain();
    near(vector(-1, 0, 0).applyQuaternion(held.quaternion), vector(0, 0, -1));
    near(vector(0, 1, 0).applyQuaternion(held.quaternion), vector(-Math.sin(0.5), Math.cos(0.5), 0));
});

test("what the documents ask for that is not done is told", () => {
    const root = scene(node("Hip", [0, 0, 0], node("bone", [0, 0, 0], node("tip", [1, 0, 0]))));
    const notes = [];
    MvPhysics.build([source(root, [manager("Hip", { collideWithGround: 1 }), bone("Hip/bone", { panelColliders: [component(0)] })])], note => notes.push(note));
    assert.deepEqual(notes, ["Hip: a ground to collide with", "bone: panel colliders"]);
});
