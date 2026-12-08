/**
 * The particle systems of an effect (`effect.ts`) in the scene: what each draws, as Unity's
 * `ParticleSystemRenderer` draws it, of the particles `core/particles.ts` works out.
 *
 * Every frame the particles of each system alive at the time its effect has played are worked
 * out anew (those of a system that steps them, on from where they were: the steps they have come
 * are kept while they live, through frames their renderer is not drawn in too, and taken anew from
 * their birth where time goes back), and drawn as one primitive with the first material of the
 * renderer (the second is that of the trails), made here in Unity's space (`MvDraw.unitySpace`).
 * The vertices carry the streams Unity gives a particle by default: the place, the colour, and
 * the texture's coordinates; and the normal, for a mesh. A renderer that asks for streams of its
 * own asks, in the game's videos, for normals and for more numbers after the texture's
 * coordinates (the frame of the sheet, or three of custom data): the shaders it draws with read
 * two of the texture's coordinates alone, but for the smoke's (`ColorMap-Smoke`), which takes those
 * of its colour map from the next set, where the third number of the custom data would go; the
 * game's custom data has one number, the others 0, as the default stream has them. So the default
 * streams stand for them all. How fast the system's node goes, which its particles may take a part
 * of, is told by where it was the last frame it was drawn (`emitterVelocity`).
 *
 * A particle drawn as a square faces the camera of the picture (`View`), lies along the axes of
 * the world or of the system (`World`, `Local`), faces the camera's place (`Facing`) or the way
 * it moves (`Velocity`), lies flat (`Horizontal`) or stands up facing the camera (`Vertical`);
 * no larger than the renderer's largest size, a part of the height of the picture. Its corners
 * come in the order Unity makes them. A stretched one runs back from the particle along the way
 * it moves, as long as its width and its speed say, and as wide as it is; its texture runs along
 * it. A particle drawn as a mesh is the mesh, scaled by its size, turned by its turn, and laid
 * along the axes its alignment says; a renderer of several meshes gives each particle one of
 * them. The screens' camera sees the particles as they face the picture's.
 *
 * The trails of the particles (`core/particles.ts`, `core/trail.ts`) are drawn after them with the
 * renderer's second material, as bands that face the camera, in one primitive of their own; a
 * renderer that draws no particles (`None`) may draw trails all the same. The places of the trail
 * of a particle worked out from its start are kept from frame to frame (`MvTrailCache`), so that a
 * frame played works out the few new ones alone.
 *
 * The renderer is put in order with the others by the box of its particles and their trails, at the distance from
 * the camera its sorting fudge adds (`MvDrawRenderer.fudge`); its particles are drawn in the order
 * its sort mode says, the earliest emitted first where it says none.
 */
import * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import { crc32 } from "./core/hash.ts";
import { particleMesh, type MvParticleMesh } from "./core/particleShape.ts";
import {
    MV_PARTICLE_BIRTH, MV_SCALING_HIERARCHY, MV_SCALING_LOCAL, particleAt, particleBirth, particleHasTrail, particleKey, particleList, particlePath, particleRandom,
    particleRibbons, particleRotation, particlesAlive, particleState, particleTrail, particleTrailCache, particleTrailRandom, particleTrailRoom, readParticleSystem,
    type MvParticleList, type MvTrailCache, type MvParticlePath, type MvParticleSystem,
} from "./core/particles.ts";
import { MV_TRAIL_COLOR, MV_TRAIL_POINT, MV_TRAIL_VIEW, MV_TRAIL_WIDTH, trailMesh, trailStrip, type MvTrailMesh } from "./core/trail.ts";
import { MV_VIEW_MAIN } from "./core/view.ts";
import { drawPlace, drawRenderer, MV_IDENTITY, rendererDrawn, type MvDraw, type MvDrawable, type MvDrawRenderer } from "./draw.ts";
import { engineMesh } from "./engineMesh.ts";
import { MvMeshBuffers } from "./gl/mesh.ts";
import type { MvRenderer } from "./renderer.ts";
import type { MvModelFile, MvScenery } from "./scenery.ts";
import { readChannel } from "./skinCpu.ts";

/** The kind of note of the particles. */
export const MV_NOTE_PARTICLES = "particles";

/** Unity's ways of drawing a particle (`m_RenderMode`) and of facing a square (`m_RenderAlignment`). */
const MODE_BILLBOARD = 0;
const MODE_STRETCH = 1;
const MODE_HORIZONTAL = 2;
const MODE_VERTICAL = 3;
const MODE_MESH = 4;
const ALIGN_VIEW = 0;
const ALIGN_WORLD = 1;
const ALIGN_LOCAL = 2;
const ALIGN_FACING = 3;
const ALIGN_VELOCITY = 4;
/** Unity's orders of the particles of a system (`m_SortMode`): none, by distance, the oldest in front, the youngest in front. */
const SORT_DISTANCE = 1;
const SORT_OLDEST_IN_FRONT = 3;
/** How a renderer of several meshes chooses one for a particle (`m_MeshDistribution`): each alike, or by their weights. */
const MESHES_BY_WEIGHT = 1;

/** The most particles one system draws, whatever it holds, and the most vertices of meshes. */
const MAX_DRAWN = 16000;
const MAX_MESH_VERTICES = 1 << 20;
/** What the random numbers of the renderer are for, beside the particles' own. */
const R_FLIP_X = 1000, R_FLIP_Y = 1001, R_MESH = 1002;

type StoredRef = { $ref?: { mesh?: number; material?: number; external?: string; id?: string } } | null;

/** The fields of a `ParticleSystemRenderer` the player reads. */
interface StoredRenderer {
    m_RenderMode?: number;
    m_RenderAlignment?: number;
    m_SortMode?: number;
    m_SortingFudge?: number;
    m_MaxParticleSize?: number;
    m_Pivot?: { x?: number; y?: number; z?: number };
    m_Flip?: { x?: number; y?: number; z?: number };
    m_Materials?: StoredRef[];
    m_SortingOrder?: number;
    m_MaskInteraction?: number;
    m_LengthScale?: number;
    m_VelocityScale?: number;
    m_CameraVelocityScale?: number;
    m_FreeformStretching?: boolean;
    m_Mesh?: StoredRef;
    m_Mesh1?: StoredRef;
    m_Mesh2?: StoredRef;
    m_Mesh3?: StoredRef;
    m_MeshDistribution?: number;
    m_MeshWeighting?: number;
    m_MeshWeighting1?: number;
    m_MeshWeighting2?: number;
    m_MeshWeighting3?: number;
}

/** What a particle alive was given as it was emitted, and the way it has come. */
interface Birth {
    readonly record: Float64Array;
    readonly path: MvParticlePath | null;
    /** The places of its trail worked out so far, for one that is not stepped (`MvTrailCache`); null until it has a trail. */
    trail: MvTrailCache | null;
    stamp: number;
}

/** One system that draws, and what it draws with. */
interface System {
    readonly node: THREE.Object3D;
    readonly spec: MvParticleSystem;
    readonly seed: number;
    readonly mode: number;
    readonly alignment: number;
    readonly sortMode: number;
    readonly maxSize: number;
    readonly pivot: readonly [number, number, number];
    readonly flip: readonly [number, number];
    /** How long a stretched particle is for its width and for its speed, and whether it stays as wide seen along the way it moves. */
    readonly lengthScale: number;
    readonly velocityScale: number;
    readonly freeform: boolean;
    /** The meshes a particle is drawn as, and their weights added up, one after another. */
    readonly meshes: MvParticleMesh[];
    readonly meshWeights: number[];
    readonly renderer: MvDrawRenderer;
    draw: MvDraw | null;
    /** What draws the trails of the particles, with the renderer's second material, and their vertices; null for a system without trails. */
    trailDraw: MvDraw | null;
    readonly trailMesh: MvTrailMesh;
    /** How many vertices and indices the trails' buffers hold room for. */
    trailRoom: number;
    trailIndexRoom: number;
    /** The particles alive as they were last worked out. */
    readonly alive: MvParticleList;
    /** What each particle alive was given as it was emitted (`particleBirth`), and the way it has come where the system steps it, by its key; the frame it was last drawn in. */
    readonly births: Map<number, Birth>;
    /** Records of particles no longer alive, for those emitted next. */
    readonly free: Birth[];
    stamp: number;
    /** The time the particles were last worked out at. */
    time: number;
    /** Where the system's node was in Unity's world when they were, and how fast it went, in units a second of the system (`MvParticleFrame.velocity`). */
    readonly place: Float64Array;
    readonly velocity: Float64Array;
    /** How many vertices and indices the buffers hold room for. */
    vertexRoom: number;
    indexRoom: number;
    positions: Float32Array;
    normals: Float32Array;
    colors: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
}

/** What `MvParticleSystems.draw` needs of the camera, in Unity's world. */
interface Eye {
    right: Float64Array;
    up: Float64Array;
    forward: Float64Array;
    place: Float64Array;
    /** The tangent of half the camera's vertical field of view. */
    slope: number;
}

/** The frame a box of particles is given in: the world, which nothing moves. */
const WORLD = new THREE.Object3D();

/** The meshes of each model file read for particles, by what refers to them. */
const meshesRead = new WeakMap<MvModelFile, Map<string, Promise<MvParticleMesh | null>>>();

/**
 * The mesh a component document refers to, in Unity's space of the mesh: one of the model file
 * `file` (`{"$ref": {"mesh": i}}`), all its primitives as one, or one of the engine's own
 * (`{"$ref": {"external", "id"}}`). Null for none, and for one the player does not make.
 */
export function particleMeshOf(file: MvModelFile, stored: unknown): Promise<MvParticleMesh | null> {
    const ref = (stored as StoredRef)?.$ref;
    if (!ref || (ref.mesh === undefined && ref.external === undefined)) return Promise.resolve(null);
    const key = ref.mesh !== undefined ? `mesh ${ref.mesh}` : `${ref.external} ${ref.id}`;
    let read = meshesRead.get(file);
    if (!read) meshesRead.set(file, read = new Map());
    let found = read.get(key);
    if (!found) {
        found = (async () => {
            if (ref.mesh === undefined) {
                const geometry = engineMesh(ref.external ?? "", ref.id ?? "");
                return geometry ? meshOfGeometries([geometry]) : null;
            }
            const object = await file.gltf.parser.getDependency("mesh", ref.mesh) as THREE.Object3D;
            const geometries: THREE.BufferGeometry[] = [];
            object.traverse(child => { if ((child as THREE.Mesh).isMesh) geometries.push((child as THREE.Mesh).geometry); });
            return meshOfGeometries(geometries);
        })();
        read.set(key, found);
    }
    return found;
}

/** The primitives `geometries` of a model file as one mesh, back in Unity's space: x and the normals turned around, v upwards. */
function meshOfGeometries(geometries: readonly THREE.BufferGeometry[]): MvParticleMesh | null {
    let vertices = 0, indexCount = 0;
    for (const geometry of geometries) {
        const count = geometry.attributes.position?.count ?? 0;
        vertices += count;
        indexCount += geometry.index ? geometry.index.count : count;
    }
    if (vertices === 0) return null;
    const every = (name: string): boolean => geometries.every(geometry => geometry.attributes[name] !== undefined);
    const positions = new Float32Array(vertices * 3), indices = new Uint32Array(indexCount);
    const normals = every("normal") ? new Float32Array(vertices * 3) : null;
    const uvs = every("uv") ? new Float32Array(vertices * 2) : null;
    const colors = geometries.some(geometry => geometry.attributes.color !== undefined) ? new Float32Array(vertices * 4) : null;
    let base = 0, at = 0;
    for (const geometry of geometries) {
        const attributes = geometry.attributes;
        const count = attributes.position?.count ?? 0;
        if (count === 0) continue;
        positions.set(readChannel(attributes.position, count, 3, [0, 0, 0]), base * 3);
        normals?.set(readChannel(attributes.normal, count, 3, [0, 0, 1]), base * 3);
        uvs?.set(readChannel(attributes.uv, count, 2, [0, 0]), base * 2);
        colors?.set(readChannel(attributes.color, count, 4, [1, 1, 1, 1]), base * 4);
        const index = geometry.index;
        for (let i = 0; i < (index ? index.count : count); i++) indices[at++] = base + (index ? index.getX(i) : i);
        base += count;
    }
    for (let v = 0; v < vertices; v++) {
        positions[v * 3] = -positions[v * 3];
        if (normals) normals[v * 3] = -normals[v * 3];
        if (uvs) uvs[v * 2 + 1] = 1 - uvs[v * 2 + 1];
    }
    return particleMesh(positions, indices, normals, uvs, colors);
}

/** The particle systems of one instance of an effect. */
export class MvParticleSystems implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** The renderers of the systems, each of its node, for clips to animate. */
    readonly renderers: readonly MvDrawRenderer[];
    private readonly systems: System[];
    private readonly group: THREE.Object3D;
    private readonly gl: WebGL2RenderingContext;
    private readonly state = particleState();

    private constructor(gl: WebGL2RenderingContext, group: THREE.Object3D, systems: System[]) {
        this.gl = gl;
        this.group = group;
        this.systems = systems;
        this.renderers = systems.map(system => system.renderer);
    }

    /**
     * The systems of `model`, the instance of an effect clip `label` places, that `components`
     * list on the nodes the game collects (`collected`): each with its renderer, which draws with
     * the materials and the meshes of the model file `file`.
     */
    static async build(
        renderer: MvRenderer, file: MvModelFile, model: MvScenery, components: readonly Costume3dComponent[], collected: ReadonlySet<THREE.Object3D>, label: string,
    ): Promise<MvParticleSystems> {
        const stats = renderer.stats;
        const note = (what: string): void => stats.note(MV_NOTE_PARTICLES, `${model.name}: ${what}`);
        const meshOf = (stored: unknown): Promise<MvParticleMesh | null> => particleMeshOf(file, stored).catch(() => {
            note("a mesh that could not be read");
            return null;
        });
        const nodeAt = (path: string): THREE.Object3D | undefined => (path === "" ? model.root : model.paths.get(path));
        const renderers = new Map<string, StoredRenderer>();
        for (const component of components) if (component.class === "ParticleSystemRenderer") renderers.set(component.node, component.fields as StoredRenderer);
        const systems: System[] = [];
        const pending: Array<Promise<void>> = [];
        components.forEach((component, index) => {
            if (component.class !== "ParticleSystem") return;
            const node = nodeAt(component.node);
            const stored = renderers.get(component.node);
            if (!node || !stored || !collected.has(node)) return;
            const spec = readParticleSystem(component.fields as Record<string, unknown>, note);
            const mode = stored.m_RenderMode ?? MODE_BILLBOARD;
            if (mode === MODE_STRETCH && (stored.m_CameraVelocityScale ?? 0) !== 0) note("stretched by the camera's velocity");
            if (stored.m_MaskInteraction) note("masked by sprites");
            const drawn = drawRenderer(node, false, true);
            drawn.frame = WORLD;
            drawn.bounds = null;
            drawn.order = stored.m_SortingOrder ?? 0;
            drawn.fudge = stored.m_SortingFudge ?? 0;
            // The renderer's own place in the scene, under its node, for whether it is drawn.
            const anchor = new THREE.Object3D();
            node.add(anchor);
            drawn.meshes.push(anchor as THREE.Mesh);
            const system: System = {
                node, spec,
                // A system that takes a new seed each time it plays takes one of its own here, the same each time.
                seed: spec.seed ?? particleKey(crc32(label), index),
                mode,
                alignment: stored.m_RenderAlignment ?? ALIGN_VIEW,
                sortMode: stored.m_SortMode ?? 0,
                maxSize: stored.m_MaxParticleSize ?? 0.5,
                pivot: [stored.m_Pivot?.x ?? 0, stored.m_Pivot?.y ?? 0, stored.m_Pivot?.z ?? 0],
                flip: [stored.m_Flip?.x ?? 0, stored.m_Flip?.y ?? 0],
                lengthScale: stored.m_LengthScale ?? 2,
                velocityScale: stored.m_VelocityScale ?? 0,
                freeform: stored.m_FreeformStretching === true,
                meshes: [], meshWeights: [],
                renderer: drawn, draw: null, trailDraw: null, trailMesh: trailMesh(0, 0), trailRoom: 0, trailIndexRoom: 0, alive: particleList(), births: new Map(), free: [], stamp: 0, time: 0, place: new Float64Array(3), velocity: new Float64Array(3), vertexRoom: 0, indexRoom: 0,
                positions: new Float32Array(0), normals: new Float32Array(0), colors: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0),
            };
            systems.push(system);
            // A shape of a mesh starts its particles on it once it is read.
            const shape = spec.shape;
            if (shape?.meshRef) {
                pending.push(meshOf(shape.meshRef).then(found => {
                    shape.mesh = found;
                    if (!found) note("a shape of a mesh not read");
                }));
            }
            // The trails draw with the second material, whatever the particles draw as, after them.
            const trailMaterial = spec.trail ? stored.m_Materials?.[1]?.$ref?.material : undefined;
            if (spec.trail && trailMaterial === undefined) note("trails of no material");
            if (trailMaterial !== undefined) {
                pending.push(model.material(trailMaterial).then(found => {
                    if (!found) return;
                    drawn.materials.push(found);
                    system.trailDraw = {
                        mesh: anchor as THREE.Mesh, renderer: drawn, material: found, skin: null, buffers: null as unknown as MvMeshBuffers, gpu: null,
                        objectToWorld: MV_IDENTITY, worldToObject: MV_IDENTITY, mirrored: false, unitySpace: true, place: drawPlace(),
                    };
                }));
            }
            // A renderer that draws in no way the player knows is there all the same, for clips to animate.
            const material = stored.m_Materials?.[0]?.$ref?.material;
            if (mode > MODE_MESH || material === undefined) return;
            const meshes = mode === MODE_MESH ? meshesOf(stored, meshOf) : null;
            pending.push(Promise.all([model.material(material), meshes]).then(([found, chosen]) => {
                if (!found) return;
                if (chosen) {
                    // Without a mesh, nothing is drawn.
                    if (chosen.meshes.length === 0) {
                        if (chosen.named) note("meshes not read");
                        return;
                    }
                    system.meshes.push(...chosen.meshes);
                    system.meshWeights.push(...chosen.weights);
                }
                drawn.materials.push(found);
                system.draw = {
                    mesh: anchor as THREE.Mesh, renderer: drawn, material: found, skin: null, buffers: null as unknown as MvMeshBuffers, gpu: null,
                    objectToWorld: MV_IDENTITY, worldToObject: MV_IDENTITY, mirrored: false, unitySpace: true, place: drawPlace(),
                };
            }));
        });
        await Promise.all(pending);
        const made = new MvParticleSystems(renderer.gl, model.group, systems);
        for (const system of systems) {
            if (system.draw) {
                if (system.mode === MODE_MESH) made.growMeshes(system, 256, 384);
                else made.growQuads(system, 64);
            }
            if (system.trailDraw) made.growTrails(system, 1024, 1536);
        }
        return made;
    }

    /** Whether any of the systems may be drawn by the cameras `views`. */
    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible && this.draws.length > 0;
    }

    /** Gives the buffers of a system of squares room for `count` particles. */
    private growQuads(system: System, count: number): void {
        const draw = system.draw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        system.vertexRoom = count * 4;
        system.indexRoom = count * 6;
        system.positions = new Float32Array(count * 12);
        system.colors = new Float32Array(count * 16);
        system.uvs = new Float32Array(count * 8);
        const index = count * 4 > 65536 ? new Uint32Array(count * 6) : new Uint16Array(count * 6);
        for (let i = 0; i < count; i++) {
            // Each square as two triangles that face the camera here, as Unity's face it there.
            const v = i * 4;
            index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
        }
        draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: system.positions, size: 3, changes: true },
            { name: "in_COLOR0", data: system.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: system.uvs, size: 2, changes: true },
        ], index);
        if (!old) this.draws.push(draw);
    }

    /** Gives the buffers of the trails of a system room for `vertices` vertices and `indices` indices. */
    private growTrails(system: System, vertices: number, indices: number): void {
        const draw = system.trailDraw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        system.trailRoom = vertices;
        system.trailIndexRoom = indices;
        const mesh = system.trailMesh;
        const room = trailMesh(vertices, indices);
        mesh.positions = room.positions;
        mesh.colors = room.colors;
        mesh.uvs = room.uvs;
        mesh.indices = room.indices;
        draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: mesh.positions, size: 3, changes: true },
            { name: "in_COLOR0", data: mesh.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: mesh.uvs, size: 2, changes: true },
        ], mesh.indices, true);
        draw.buffers.drawnTriangles = 0;
        if (!old) this.draws.push(draw);
    }

    /** Gives the buffers of a system of meshes room for `vertices` vertices and `indices` indices. */
    private growMeshes(system: System, vertices: number, indices: number): void {
        const draw = system.draw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        system.vertexRoom = vertices;
        system.indexRoom = indices;
        system.positions = new Float32Array(vertices * 3);
        system.normals = new Float32Array(vertices * 3);
        system.colors = new Float32Array(vertices * 4);
        system.uvs = new Float32Array(vertices * 2);
        system.indices = new Uint32Array(indices);
        draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: system.positions, size: 3, changes: true },
            { name: "in_NORMAL0", data: system.normals, size: 3, changes: true },
            { name: "in_COLOR0", data: system.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: system.uvs, size: 2, changes: true },
        ], system.indices, true);
        if (!old) this.draws.push(draw);
    }

    /**
     * Works out and writes the particles of every system that the cameras `views` draw, at `time`
     * seconds since the effect started playing, facing `camera`. The world matrices of the scene
     * must be current.
     */
    draw(time: number, camera: THREE.PerspectiveCamera, views = MV_VIEW_MAIN): void {
        const eye = eyeOf(camera);
        for (const system of this.systems) {
            const { draw, trailDraw } = system;
            if (!draw && !trailDraw) continue;
            // One not drawn keeps its particles, and the way stepped ones have come, for when it is drawn again.
            if (!rendererDrawn(system.renderer, views)) {
                if (draw) draw.buffers.drawnTriangles = 0;
                if (trailDraw) trailDraw.buffers.drawnTriangles = 0;
                continue;
            }
            this.write(system, time, eye);
        }
    }

    private write(system: System, time: number, eye: Eye): void {
        const { spec, seed, draw, trailDraw } = system;
        // What the particles were given as they were emitted is kept while they live, and forgotten where time goes back.
        if (time < system.time) forgetAll(system);
        const frame = frameOf(system.node, spec.scalingMode);
        emitterVelocity(system, time, frame);
        system.time = time;
        const v = system.velocity;
        // Those listed may include the dead whose trails outlast them; of the living the system shows as many as it holds.
        const listed = particlesAlive(spec, seed, time, system.alive, Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]));
        const particles = system.alive.all;
        const stamp = ++system.stamp;
        const trail = trailDraw ? spec.trail : null;
        const ribbon = trail?.ribbon === true;
        const room = trail && !ribbon ? particleTrailRoom(spec) : 0;
        const most = Math.min(spec.maxParticles, MAX_DRAWN);
        if (worked.length < Math.min(listed, most) * STRIDE) worked = new Float64Array(Math.min(listed, most) * STRIDE * 2);
        trailStrips.length = 0;
        let count = 0, living = 0, points = 0, ribbonCount = 0;

        // Each particle as it is now, in Unity's world.
        const state = this.state;
        const weights = system.meshWeights;
        for (let n = 0; n < listed; n++) {
            const particle = particles[n];
            const dead = !(particle.age < particle.lifetime);
            if (dead ? !trail || ribbon : living++ >= most) continue;
            let birth = system.births.get(particle.key);
            if (!birth) {
                birth = system.free.pop() ?? { record: new Float64Array(MV_PARTICLE_BIRTH), path: spec.stepped ? particlePath(spec) : null, trail: null, stamp };
                particleBirth(spec, seed, particle, frame, birth.record);
                // A path, and the places of a trail, kept for another particle start again.
                if (birth.path) birth.path.steps = -1;
                if (birth.trail) birth.trail.low = birth.trail.high = -1;
                system.births.set(particle.key, birth);
            }
            birth.stamp = stamp;
            // One dead is where it died, for its trail.
            particleAt(spec, birth.record, dead ? particle.lifetime : particle.age, frame, state, birth.path);
            const size = Math.abs(state.size[0] * frame.scale[0]);
            if (trail && !ribbon && particleHasTrail(birth.record)) {
                growPoints(points + room);
                if (!spec.stepped) birth.trail ??= particleTrailCache();
                const made = particleTrail(spec, birth.record, particle.age, frame, birth.path, state, size, trailPoints, points, birth.trail);
                if (made > 0) {
                    trailStrips.push(points, made);
                    points += made;
                }
            }
            if (dead) continue;
            const at = count * STRIDE;
            if (!spec.worldSpace) {
                transform(frame.matrix, state.position, true);
                transform(frame.matrix, state.velocity, false);
            }
            if (ribbon && particleHasTrail(birth.record)) {
                growRibbon(ribbonCount + 1);
                const r = ribbonCount * MV_TRAIL_POINT;
                ribbonPlaces.set(state.position, r);
                ribbonPlaces[r + MV_TRAIL_WIDTH] = size;
                ribbonPlaces.set(state.color, r + MV_TRAIL_COLOR);
                ribbonAges[ribbonCount] = particle.lifetime > 0 ? particle.age / particle.lifetime : 0;
                ribbonRandoms[ribbonCount++] = particleTrailRandom(birth.record);
            }
            if (!draw) continue;
            worked.set(state.position, at + W_CENTER);
            worked.set(state.velocity, at + W_VELOCITY);
            for (let i = 0; i < 3; i++) worked[at + W_SIZE + i] = state.size[i] * frame.scale[i];
            worked.set(state.rotation, at + W_ROTATION);
            worked.set(state.color, at + W_COLOR);
            worked.set(state.uv, at + W_UV);
            worked[at + W_FLIP_X] = system.flip[0] > 0 && particleRandom(seed, particle.key, R_FLIP_X) < system.flip[0] ? 1 : 0;
            worked[at + W_FLIP_Y] = system.flip[1] > 0 && particleRandom(seed, particle.key, R_FLIP_Y) < system.flip[1] ? 1 : 0;
            let mesh = 0;
            if (weights.length > 1) {
                const pick = particleRandom(seed, particle.key, R_MESH) * weights[weights.length - 1];
                while (mesh < weights.length - 1 && weights[mesh] <= pick) mesh++;
            }
            worked[at + W_MESH] = mesh;
            count++;
        }
        forget(system, stamp);
        bounds.low.fill(Infinity);
        bounds.high.fill(-Infinity);
        if (draw) {
            if (count === 0) {
                draw.buffers.drawnTriangles = 0;
            } else {
                const order = orderOf(system.sortMode, count, eye);
                if (system.mode === MODE_MESH) this.writeMeshes(system, count, order, eye, frame);
                else this.writeQuads(system, count, order, eye, frame);
            }
        }
        if (trail) {
            if (ribbon && ribbonCount > 1) {
                growPoints(ribbonCount);
                points = particleRibbons(trail, ribbonPlaces, ribbonCount, ribbonAges, ribbonRandoms, trailPoints, 0, trailStrips);
            }
            this.writeTrails(system, eye, trail.textureScale[1]);
        }
        // The box of the particles and their trails in Unity's world, in the scene's.
        const { low, high } = bounds;
        if (!(low[0] <= high[0])) return;
        system.renderer.bounds = {
            center: [-(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2],
            extent: [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2],
        };
    }

    /** Writes the bands of the trails whose places `trailPoints` holds, as `trailStrips` says, facing the camera. */
    private writeTrails(system: System, eye: Eye, scaleV: number): void {
        const mesh = system.trailMesh;
        mesh.vertices = 0;
        mesh.indexCount = 0;
        for (let i = 0; i < trailStrips.length; i += 2) trailStrip(trailPoints, trailStrips[i], trailStrips[i + 1], MV_TRAIL_VIEW, eye.place, scaleV, mesh, widen);
        // The mesh grows as it is written; the buffers then grow with it.
        if (mesh.vertices > system.trailRoom || mesh.indexCount > system.trailIndexRoom || mesh.positions.length > system.trailRoom * 3) {
            const { positions, colors, uvs, indices, vertices, indexCount } = mesh;
            this.growTrails(system, Math.max(positions.length / 3, vertices), Math.max(indices.length, indexCount));
            mesh.positions.set(positions.subarray(0, vertices * 3));
            mesh.colors.set(colors.subarray(0, vertices * 4));
            mesh.uvs.set(uvs.subarray(0, vertices * 2));
            mesh.indices.set(indices.subarray(0, indexCount));
            mesh.vertices = vertices;
            mesh.indexCount = indexCount;
        }
        const buffers = system.trailDraw!.buffers;
        if (mesh.indexCount === 0) {
            buffers.drawnTriangles = 0;
            return;
        }
        buffers.update("in_POSITION0", mesh.positions, mesh.vertices * 3);
        buffers.update("in_COLOR0", mesh.colors, mesh.vertices * 4);
        buffers.update("in_TEXCOORD0", mesh.uvs, mesh.vertices * 2);
        buffers.updateIndex(mesh.indices, mesh.indexCount);
    }

    /** Writes the squares of `count` particles worked out, in the order `order`. */
    private writeQuads(system: System, count: number, order: readonly number[], eye: Eye, frame: Frame): void {
        const { spec } = system;
        if (count * 4 > system.vertexRoom) this.growQuads(system, Math.min(Math.max(count, system.vertexRoom / 2), MAX_DRAWN));
        const { positions, colors, uvs } = system;
        const stretched = system.mode === MODE_STRETCH;
        for (let n = 0; n < count; n++) {
            const at = order[n] * STRIDE;
            const cx0 = worked[at + W_CENTER], cy0 = worked[at + W_CENTER + 1], cz0 = worked[at + W_CENTER + 2];
            center[0] = cx0;
            center[1] = cy0;
            center[2] = cz0;
            for (let i = 0; i < 3; i++) velocity[i] = worked[at + W_VELOCITY + i];
            let width = worked[at + W_SIZE], height = worked[at + W_SIZE + 1];
            // No larger than the renderer allows, as a part of the height of the picture.
            const depth = (cx0 - eye.place[0]) * eye.forward[0] + (cy0 - eye.place[1]) * eye.forward[1] + (cz0 - eye.place[2]) * eye.forward[2];
            const largest = system.maxSize * 2 * depth * eye.slope;
            const size = Math.max(Math.abs(width), Math.abs(height));
            if (depth > 0 && size > largest) {
                width *= largest / size;
                height *= largest / size;
            }
            let x0: number, x1: number, y0: number, y1: number;
            let cos = 1, sin = 0;
            let rotation: [number, number, number, number] | null = null;
            let axes: Axes;
            if (stretched) {
                // From the tail to the particle along the way it moves, as wide as the particle.
                axes = stretchAxes(system, eye, center, velocity);
                let length = width * system.lengthScale + stretchSpeed * system.velocityScale;
                if (system.freeform) length = Math.sign(length) * Math.max(Math.abs(length) * stretchSeen, Math.abs(width));
                if (length < 0) {
                    // Ahead of the particle instead: the square turned half round about the way it faces.
                    for (let i = 0; i < 3; i++) {
                        axes.right[i] = -axes.right[i];
                        axes.up[i] = -axes.up[i];
                    }
                    length = -length;
                }
                x0 = -length;
                x1 = 0;
                y0 = -width / 2;
                y1 = width / 2;
            } else {
                axes = axesOf(system, frame, eye, center, velocity);
                x0 = (-0.5 + system.pivot[0]) * width;
                x1 = (0.5 + system.pivot[0]) * width;
                y0 = (-0.5 + system.pivot[1]) * height;
                y1 = (0.5 + system.pivot[1]) * height;
                // About the axis that faces the camera Unity turns a square the other way.
                const rx = worked[at + W_ROTATION], ry = worked[at + W_ROTATION + 1], rz = worked[at + W_ROTATION + 2];
                if (spec.rotation3D) rotation = particleRotation([rx, ry, -rz]);
                cos = Math.cos(-rz);
                sin = Math.sin(-rz);
            }
            const flipX = worked[at + W_FLIP_X] !== 0, flipY = worked[at + W_FLIP_Y] !== 0;
            const u0 = worked[at + W_UV], v0 = worked[at + W_UV + 1], u1 = worked[at + W_UV + 2], v1 = worked[at + W_UV + 3];
            const { right: r, up: u, forward: f } = axes;
            for (let corner = 0; corner < 4; corner++) {
                const right = corner === 1 || corner === 2, top = corner >= 2;
                corners[0] = right ? x1 : x0;
                corners[1] = top ? y1 : y0;
                corners[2] = 0;
                if (rotation) {
                    rotateQuaternion(rotation, corners);
                } else {
                    const x = corners[0], y = corners[1];
                    corners[0] = x * cos - y * sin;
                    corners[1] = x * sin + y * cos;
                }
                const v = (n * 4 + corner) * 3;
                const x = cx0 + r[0] * corners[0] + u[0] * corners[1] + f[0] * corners[2];
                const y = cy0 + r[1] * corners[0] + u[1] * corners[1] + f[1] * corners[2];
                const z = cz0 + r[2] * corners[0] + u[2] * corners[1] + f[2] * corners[2];
                positions[v] = x;
                positions[v + 1] = y;
                positions[v + 2] = z;
                widen(x, y, z);
                const c = (n * 4 + corner) * 4;
                // Unity gives a particle its colour in bytes.
                for (let i = 0; i < 4; i++) colors[c + i] = Math.min(Math.max(worked[at + W_COLOR + i], 0), 1);
                const t = (n * 4 + corner) * 2;
                uvs[t] = right !== flipX ? u1 : u0;
                uvs[t + 1] = top !== flipY ? v1 : v0;
            }
        }
        const buffers = system.draw!.buffers;
        buffers.update("in_POSITION0", positions, count * 12);
        buffers.update("in_COLOR0", colors, count * 16);
        buffers.update("in_TEXCOORD0", uvs, count * 8);
        buffers.drawnTriangles = count * 2;
    }

    /** Writes the meshes of `count` particles worked out, in the order `order`. */
    private writeMeshes(system: System, count: number, order: readonly number[], eye: Eye, frame: Frame): void {
        const meshes = system.meshes;
        let vertices = 0, indexCount = 0, drawn = 0;
        for (; drawn < count; drawn++) {
            const mesh = meshes[worked[order[drawn] * STRIDE + W_MESH]];
            if (vertices + mesh.positions.length / 3 > MAX_MESH_VERTICES) break;
            vertices += mesh.positions.length / 3;
            indexCount += mesh.indices.length;
        }
        if (vertices > system.vertexRoom || indexCount > system.indexRoom) {
            const room = (needed: number, now: number, most: number): number => Math.max(needed, Math.min(now * 2, most));
            this.growMeshes(system, room(vertices, system.vertexRoom, MAX_MESH_VERTICES), room(indexCount, system.indexRoom, MAX_MESH_VERTICES * 3));
        }
        const { positions, normals, colors, uvs, indices } = system;
        const pivot = system.pivot;
        let base = 0, next = 0;
        for (let n = 0; n < drawn; n++) {
            const at = order[n] * STRIDE;
            const mesh = meshes[worked[at + W_MESH]];
            for (let i = 0; i < 3; i++) {
                center[i] = worked[at + W_CENTER + i];
                velocity[i] = worked[at + W_VELOCITY + i];
            }
            const { right: r, up: u, forward: f } = axesOf(system, frame, eye, center, velocity);
            // The mesh scaled, turned, and laid along the axes: one matrix, its columns one after another, and that of its normals.
            const q = particleRotation([worked[at + W_ROTATION], worked[at + W_ROTATION + 1], -worked[at + W_ROTATION + 2]]);
            quaternionMatrix(q, turned);
            for (let column = 0; column < 3; column++) {
                const scale = worked[at + W_SIZE + column];
                for (let row = 0; row < 3; row++) {
                    const along = r[row] * turned[column * 3] + u[row] * turned[column * 3 + 1] + f[row] * turned[column * 3 + 2];
                    normalMatrix[column * 3 + row] = along;
                    meshMatrix[column * 3 + row] = along * scale;
                }
            }
            const source = mesh.positions, sourceNormals = mesh.normals, sourceUvs = mesh.uvs, sourceColors = mesh.colors;
            const count = source.length / 3;
            const cr = Math.min(Math.max(worked[at + W_COLOR], 0), 1), cg = Math.min(Math.max(worked[at + W_COLOR + 1], 0), 1);
            const cb = Math.min(Math.max(worked[at + W_COLOR + 2], 0), 1), ca = Math.min(Math.max(worked[at + W_COLOR + 3], 0), 1);
            const u0 = worked[at + W_UV], v0 = worked[at + W_UV + 1], du = worked[at + W_UV + 2] - u0, dv = worked[at + W_UV + 3] - v0;
            for (let i = 0; i < count; i++) {
                const px = source[i * 3] + pivot[0], py = source[i * 3 + 1] + pivot[1], pz = source[i * 3 + 2] + pivot[2];
                const v = (base + i) * 3;
                const x = center[0] + meshMatrix[0] * px + meshMatrix[3] * py + meshMatrix[6] * pz;
                const y = center[1] + meshMatrix[1] * px + meshMatrix[4] * py + meshMatrix[7] * pz;
                const z = center[2] + meshMatrix[2] * px + meshMatrix[5] * py + meshMatrix[8] * pz;
                positions[v] = x;
                positions[v + 1] = y;
                positions[v + 2] = z;
                widen(x, y, z);
                if (sourceNormals) {
                    const nx = sourceNormals[i * 3], ny = sourceNormals[i * 3 + 1], nz = sourceNormals[i * 3 + 2];
                    for (let row = 0; row < 3; row++) normals[v + row] = normalMatrix[row] * nx + normalMatrix[3 + row] * ny + normalMatrix[6 + row] * nz;
                } else {
                    normals[v] = -f[0];
                    normals[v + 1] = -f[1];
                    normals[v + 2] = -f[2];
                }
                const c = (base + i) * 4;
                colors[c] = cr * (sourceColors ? sourceColors[i * 4] : 1);
                colors[c + 1] = cg * (sourceColors ? sourceColors[i * 4 + 1] : 1);
                colors[c + 2] = cb * (sourceColors ? sourceColors[i * 4 + 2] : 1);
                colors[c + 3] = ca * (sourceColors ? sourceColors[i * 4 + 3] : 1);
                // The mesh's texture coordinates within the frame of the texture sheet.
                const t = (base + i) * 2;
                uvs[t] = u0 + (sourceUvs ? sourceUvs[i * 2] : 0) * du;
                uvs[t + 1] = v0 + (sourceUvs ? sourceUvs[i * 2 + 1] : 0) * dv;
            }
            const source3 = mesh.indices;
            for (let i = 0; i < source3.length; i++) indices[next + i] = base + source3[i];
            next += source3.length;
            base += count;
        }
        const buffers = system.draw!.buffers;
        buffers.update("in_POSITION0", positions, base * 3);
        buffers.update("in_NORMAL0", normals, base * 3);
        buffers.update("in_COLOR0", colors, base * 4);
        buffers.update("in_TEXCOORD0", uvs, base * 2);
        buffers.updateIndex(indices, next);
    }

    /** Releases the buffers. */
    dispose(): void {
        for (const draw of this.draws) draw.buffers.dispose();
        this.draws.length = 0;
    }
}

/** The meshes a renderer draws its particles as, of those it refers to that are read, and their weights added up; and whether it names any. */
async function meshesOf(
    stored: StoredRenderer, meshOf: (stored: unknown) => Promise<MvParticleMesh | null>,
): Promise<{ meshes: MvParticleMesh[]; weights: number[]; named: boolean }> {
    const refs = [stored.m_Mesh, stored.m_Mesh1, stored.m_Mesh2, stored.m_Mesh3];
    const weighed = [stored.m_MeshWeighting, stored.m_MeshWeighting1, stored.m_MeshWeighting2, stored.m_MeshWeighting3];
    const found = await Promise.all(refs.map(ref => (ref ? meshOf(ref) : Promise.resolve(null))));
    const meshes: MvParticleMesh[] = [], weights: number[] = [];
    let sum = 0;
    found.forEach((mesh, i) => {
        if (!mesh) return;
        const weight = stored.m_MeshDistribution === MESHES_BY_WEIGHT ? Math.max(weighed[i] ?? 1, 0) : 1;
        meshes.push(mesh);
        weights.push(sum += weight);
    });
    // Where every weight is 0 the meshes are alike.
    if (sum <= 0) weights.forEach((_, i) => { weights[i] = i + 1; });
    return { meshes, weights, named: refs.some(ref => ref?.$ref) };
}

const corners = new Float64Array(3);
const center = new Float64Array(3);
const velocity = new Float64Array(3);
const turned = new Float64Array(9), meshMatrix = new Float64Array(9), normalMatrix = new Float64Array(9);

/** The box of the vertices written, in Unity's world. */
const bounds = { low: new Float64Array(3), high: new Float64Array(3) };

function widen(x: number, y: number, z: number): void {
    const { low, high } = bounds;
    if (x < low[0]) low[0] = x;
    if (x > high[0]) high[0] = x;
    if (y < low[1]) low[1] = y;
    if (y > high[1]) high[1] = y;
    if (z < low[2]) low[2] = z;
    if (z > high[2]) high[2] = z;
}

/** The rotation of the quaternion `q` (x, y, z, w) as a matrix of 9 numbers, a column after another. */
function quaternionMatrix(q: readonly number[], out: Float64Array): void {
    const [x, y, z, w] = q;
    out[0] = 1 - 2 * (y * y + z * z);
    out[1] = 2 * (x * y + z * w);
    out[2] = 2 * (x * z - y * w);
    out[3] = 2 * (x * y - z * w);
    out[4] = 1 - 2 * (x * x + z * z);
    out[5] = 2 * (y * z + x * w);
    out[6] = 2 * (x * z + y * w);
    out[7] = 2 * (y * z - x * w);
    out[8] = 1 - 2 * (x * x + y * y);
}

/** `v` (3 numbers) turned by the quaternion `q`. */
function rotateQuaternion(q: readonly number[], v: Float64Array): void {
    quaternionMatrix(q, turned);
    const x = v[0], y = v[1], z = v[2];
    for (let row = 0; row < 3; row++) v[row] = turned[row] * x + turned[3 + row] * y + turned[6 + row] * z;
}

/**
 * What is worked out of each particle before it is drawn, `STRIDE` numbers each: where it is,
 * its velocity, size, turn, colour, frame of the texture sheet, flips, and the mesh it is drawn as.
 */
const STRIDE = 23;
const W_CENTER = 0, W_VELOCITY = 3, W_SIZE = 6, W_ROTATION = 9, W_COLOR = 12, W_UV = 16, W_FLIP_X = 20, W_FLIP_Y = 21, W_MESH = 22;
let worked = new Float64Array(1024 * STRIDE);

/** The places of the trails of a system as they are written (`MV_TRAIL_POINT` numbers each), and where each trail starts and how many places it has. */
let trailPoints = new Float64Array(4096 * MV_TRAIL_POINT);
const trailStrips: number[] = [];
/** The particles a ribbon joins, as places of a trail, with each one's part of its lifetime gone and its random number. */
let ribbonPlaces = new Float64Array(256 * MV_TRAIL_POINT), ribbonAges = new Float64Array(256), ribbonRandoms = new Float64Array(256);

function growPoints(count: number): void {
    if (trailPoints.length >= count * MV_TRAIL_POINT) return;
    const next = new Float64Array(count * MV_TRAIL_POINT * 2);
    next.set(trailPoints);
    trailPoints = next;
}

function growRibbon(count: number): void {
    if (ribbonAges.length >= count) return;
    const places = new Float64Array(count * MV_TRAIL_POINT * 2), ages = new Float64Array(count * 2), randoms = new Float64Array(count * 2);
    places.set(ribbonPlaces);
    ages.set(ribbonAges);
    randoms.set(ribbonRandoms);
    ribbonPlaces = places;
    ribbonAges = ages;
    ribbonRandoms = randoms;
}

/** Forgets every particle of a system, for it to be worked out anew: time went back. */
function forgetAll(system: System): void {
    system.alive.time = NaN;
    system.alive.count = 0;
    forget(system, NaN);
}

/** Forgets what the particles a system no longer has were given, keeping the records for those it emits next. */
function forget(system: System, stamp: number): void {
    for (const [key, birth] of system.births) {
        if (birth.stamp === stamp) continue;
        system.births.delete(key);
        system.free.push(birth);
    }
}

/** How a system stands in Unity's world as its scaling mode has it: the matrix of its space, its rotation, the scale of its particles' sizes, and how fast its node goes. */
interface Frame {
    matrix: Float64Array;
    rotation: Float64Array;
    scale: Float64Array;
    velocity: Float64Array;
}

const frameScratch: Frame = { matrix: new Float64Array(16), rotation: new Float64Array(9), scale: new Float64Array(3), velocity: new Float64Array(3) };

/** The longest time between two frames a system is drawn in over which how fast its node went is told by where it was in each. */
const EMITTER_GAP = 0.25;

/**
 * Works out how fast the node of `system` goes, now at `time`, standing as `frame` says, into the
 * system and the frame: from where it was the last time the system was drawn, where that was a
 * moment before. After a seek, the first frame, and a frame long after the last, the node is taken
 * to stand still until the next frame tells; the game knows its emitter's velocity from frame to
 * frame, as this does in play. So what a particle takes of it as it is born (`InheritVelocityModule`
 * once, and a lifetime by its emitter's speed) is what the frame it was first drawn in told: every
 * particle a seek finds alive was born of a node standing still, and keeps that while it lives,
 * where in play each had the velocity of the frame it came in, over that frame's time. Those systems
 * are not the same played and sought to over a lifetime of their particles; telling the node's
 * velocity at each particle's birth would take posing the whole scene at that time.
 */
function emitterVelocity(system: System, time: number, frame: Frame): void {
    const { place, velocity } = system;
    const m = frame.matrix;
    const gap = time - system.time;
    const seconds = gap * system.spec.simulationSpeed;
    if (gap > 0 && gap <= EMITTER_GAP && seconds > 0 && !Number.isNaN(system.alive.time)) {
        for (let i = 0; i < 3; i++) velocity[i] = (m[12 + i] - place[i]) / seconds;
    } else if (gap !== 0) {
        velocity.fill(0);
    }
    for (let i = 0; i < 3; i++) place[i] = m[12 + i];
    frame.velocity.set(velocity);
}

/** `v` (3 numbers) taken by the matrix `m` (16 numbers), in place: a place, or a direction, which does not move. */
function transform(m: Float64Array, v: Float64Array, place: boolean): void {
    const [x, y, z] = v;
    for (let row = 0; row < 3; row++) v[row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + (place ? m[12 + row] : 0);
}

/**
 * How the system of `node` stands in Unity's world. By the whole hierarchy its space is its
 * node's; by its own scale alone, that of its node with no scale but its own; by its shape alone,
 * that of its node unscaled.
 */
function frameOf(node: THREE.Object3D, scalingMode: number): Frame {
    const { matrix, rotation, scale } = frameScratch;
    const e = node.matrixWorld.elements;
    // The scene's matrix in Unity's world: x turned around on both sides.
    for (let i = 0; i < 16; i++) matrix[i] = e[i];
    for (let i = 1; i < 4; i++) {
        matrix[i] = -e[i];
        matrix[i * 4] = -e[i * 4];
    }
    for (let column = 0; column < 3; column++) {
        const length = Math.hypot(matrix[column * 4], matrix[column * 4 + 1], matrix[column * 4 + 2]) || 1;
        for (let row = 0; row < 3; row++) rotation[column * 3 + row] = matrix[column * 4 + row] / length;
        const own = scalingMode === MV_SCALING_HIERARCHY ? length : scalingMode === MV_SCALING_LOCAL ? Math.abs(node.scale.getComponent(column)) : 1;
        scale[column] = own;
        for (let row = 0; row < 3; row++) matrix[column * 4 + row] = rotation[column * 3 + row] * own;
    }
    return frameScratch;
}

/** The camera in Unity's world. */
function eyeOf(camera: THREE.PerspectiveCamera): Eye {
    const e = camera.matrixWorld.elements;
    // The scene's camera looks along its -z.
    return {
        right: new Float64Array([-e[0], e[1], e[2]]),
        up: new Float64Array([-e[4], e[5], e[6]]),
        forward: new Float64Array([e[8], -e[9], -e[10]]),
        place: new Float64Array([-e[12], e[13], e[14]]),
        slope: Math.tan(camera.fov * Math.PI / 360),
    };
}

/** The axes a particle is laid along: right, up, and forward, away from whoever it faces. */
interface Axes {
    right: Float64Array;
    up: Float64Array;
    forward: Float64Array;
}

const X = new Float64Array([1, 0, 0]), Y = new Float64Array([0, 1, 0]), Z = new Float64Array([0, 0, 1]), DOWN = new Float64Array([0, -1, 0]);
const axesScratch: Axes = { right: new Float64Array(3), up: new Float64Array(3), forward: new Float64Array(3) };

function cross(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array): Float64Array {
    const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
    const length = Math.hypot(x, y, z) || 1;
    out[0] = x / length;
    out[1] = y / length;
    out[2] = z / length;
    return out;
}

/** The axes of one that looks along `forward`, upright as far as it can be: Unity's `LookRotation`. */
function lookAlong(forward: ArrayLike<number>, out: Axes): Axes {
    const length = Math.hypot(forward[0], forward[1], forward[2]);
    if (length < 1e-9) {
        out.right.set(X);
        out.up.set(Y);
        out.forward.set(Z);
        return out;
    }
    for (let i = 0; i < 3; i++) out.forward[i] = forward[i] / length;
    cross(Math.abs(out.forward[1]) > 0.999999 ? Z : Y, out.forward, out.right);
    cross(out.forward, out.right, out.up);
    return out;
}

/** The axes the particles of `system` are laid along, for one at `center` moving at `velocity`, in Unity's world. */
function axesOf(system: System, frame: Frame, eye: Eye, center: Float64Array, velocity: Float64Array): Axes {
    const out = axesScratch;
    if (system.mode === MODE_HORIZONTAL) {
        out.right.set(X);
        out.up.set(Z);
        out.forward.set(DOWN);
        return out;
    }
    if (system.mode === MODE_VERTICAL) {
        // Upright, facing the way the camera looks across the floor.
        out.up.set(Y);
        const flat = Math.hypot(eye.forward[0], eye.forward[2]) > 1e-6;
        out.forward[0] = flat ? eye.forward[0] : 0;
        out.forward[1] = 0;
        out.forward[2] = flat ? eye.forward[2] : 1;
        cross(Y, out.forward, out.right);
        cross(out.right, Y, out.forward);
        return out;
    }
    switch (system.alignment) {
        case ALIGN_WORLD:
            out.right.set(X);
            out.up.set(Y);
            out.forward.set(Z);
            return out;
        case ALIGN_LOCAL: {
            const r = frame.rotation;
            out.right.set(r.subarray(0, 3));
            out.up.set(r.subarray(3, 6));
            out.forward.set(r.subarray(6, 9));
            return out;
        }
        case ALIGN_FACING: {
            for (let i = 0; i < 3; i++) out.forward[i] = center[i] - eye.place[i];
            cross(eye.up, out.forward, out.right);
            cross(out.forward, out.right, out.up);
            const length = Math.hypot(out.forward[0], out.forward[1], out.forward[2]) || 1;
            for (let i = 0; i < 3; i++) out.forward[i] /= length;
            return out;
        }
        case ALIGN_VELOCITY:
            return lookAlong(velocity, out);
        default:
            out.right.set(eye.right);
            out.up.set(eye.up);
            out.forward.set(eye.forward);
            return out;
    }
}

/** The speed of the particle `stretchAxes` last laid out, and how much of its velocity the camera sees across its view, from 0 to 1. */
let stretchSpeed = 0, stretchSeen = 1;

/**
 * The axes a stretched particle at `center` moving at `velocity` is laid along: right along the
 * way it moves, up across it, and forward away from the camera. One stretched freely lies across
 * the view, along the way the camera sees it move.
 */
function stretchAxes(system: System, eye: Eye, center: Float64Array, velocity: Float64Array): Axes {
    const out = axesScratch;
    stretchSpeed = Math.hypot(velocity[0], velocity[1], velocity[2]);
    stretchSeen = 1;
    if (system.freeform) {
        const f = eye.forward;
        const along = velocity[0] * f[0] + velocity[1] * f[1] + velocity[2] * f[2];
        for (let i = 0; i < 3; i++) out.right[i] = velocity[i] - along * f[i];
        const across = Math.hypot(out.right[0], out.right[1], out.right[2]);
        stretchSeen = stretchSpeed > 1e-9 ? across / stretchSpeed : 0;
        out.forward.set(f);
    } else {
        out.right.set(velocity);
        for (let i = 0; i < 3; i++) out.forward[i] = center[i] - eye.place[i];
    }
    const length = Math.hypot(out.right[0], out.right[1], out.right[2]);
    // One that does not move is stretched along the camera's up.
    if (length < 1e-9) out.right.set(eye.up);
    else for (let i = 0; i < 3; i++) out.right[i] /= length;
    cross(out.forward, out.right, out.up);
    cross(out.right, out.up, out.forward);
    return out;
}

const sortScratch: number[] = [];
const distanceScratch: number[] = [];

/** The order the particles are drawn in, as their places among those worked out (`worked`): the first drawn first. */
function orderOf(sortMode: number, count: number, eye: Eye): number[] {
    const order = sortScratch;
    order.length = count;
    for (let i = 0; i < count; i++) order[i] = i;
    if (sortMode === SORT_OLDEST_IN_FRONT) {
        order.reverse();
    } else if (sortMode === SORT_DISTANCE) {
        // From the farthest.
        distanceScratch.length = count;
        for (let i = 0; i < count; i++) {
            const at = i * STRIDE + W_CENTER;
            distanceScratch[i] = (worked[at] - eye.place[0]) ** 2 + (worked[at + 1] - eye.place[1]) ** 2 + (worked[at + 2] - eye.place[2]) ** 2;
        }
        order.sort((a, b) => distanceScratch[b] - distanceScratch[a]);
    }
    return order;
}
