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
 * streams stand for them all. Where the node of a system whose particles take something of it has
 * been (`needsPath`) is kept each frame its instance is posed (`MvEmitterPath`), and after a seek
 * made again on the grid of a sixtieth of a second from the instance, and what it hangs from,
 * posed at the times before (`seek`).
 *
 * A particle drawn as a square faces the camera of the picture (`View`), lies along the axes of
 * the world or of the system (`World`, `Local`), faces the camera's place (`Facing`) or the way
 * it moves (`Velocity`), lies flat (`Horizontal`) or stands up facing the camera (`Vertical`);
 * no larger than the renderer's largest size, a part of the height of the picture. Its corners
 * come in the order Unity makes them. A stretched one runs back from the particle along the way
 * it moves, as long as its width and its speed say, and as wide as it is; its texture runs along
 * it. A particle drawn as a mesh is the mesh, scaled by its size, turned by its turn, and laid
 * along the axes its alignment says; a renderer of several meshes gives each particle one of
 * them. Unity builds these vertices for each camera that draws the system: the particles are worked
 * out once a frame, and where the camera of the screens draws the system too, the vertices that
 * depend on the camera (`facesCamera`) are written again facing it, into primitives of its own
 * (`System.sub`, `MvDraw.views`). What a stage's mirror shows is drawn from those of the camera it
 * is drawn for (`MvParticleSystems.draw`).
 *
 * The trails of the particles (`core/particles.ts`, `core/trail.ts`) are drawn after them with the
 * renderer's second material, as bands that face the camera, in one primitive of their own; a
 * renderer that draws no particles (`None`) may draw trails all the same. The places of the trail
 * of a particle worked out from its start are kept from frame to frame (`MvTrailCache`), so that a
 * frame played works out the few new ones alone.
 *
 * A system that is a sub emitter of another (`SubLink`) emits nothing on its own: for each event of
 * a particle of its parent (its birth, its death, a collision) it keeps the particles that event
 * emits (`SubSource`), worked out as those of a system that started at the event, from where the
 * parent was, the parent's own way being worked out again for one that emits over its life. The
 * systems are worked out parents first, and a parent that draws nothing itself is worked out for
 * its children's sake; its particles stay in its list after they die as long as what they emitted
 * may live. The planes a system's particles collide with are its collision module's nodes as they
 * stand each frame (`planesOf`); a plane of another scene of the file stands where that scene puts it
 * (`otherPlane`).
 *
 * The game's soft particles (`Soft-Transparent`, and the `SOFT` of `Uber-Transparent`) read no
 * depth of the picture: their programs fade them by the height of each point in the world, from
 * `_Soft`'s last two numbers, so they draw as they are with no depth texture.
 *
 * The renderer is put in order with the others by the box of its particles and their trails, at the distance from
 * the camera its sorting fudge adds (`MvDrawRenderer.fudge`); its particles are drawn in the order
 * its sort mode says, the earliest emitted first where it says none.
 */
import { mvHypot2, mvHypot3 } from "./core/hypot.ts";
import * as THREE from "three";
import type { Costume3dComponent } from "@/types/costume3d";
import { MvComponentClass, type MvComponent } from "./core/components.ts";
import { crc32 } from "./core/hash.ts";
import { MV_PARTICLE_CURVE_STEP, MV_PARTICLE_FIELDS, storedParticleField, type MvParticleCurves } from "./core/particleCurves.ts";
import { particleMesh, type MvParticleMesh } from "./core/particleShape.ts";
import { mvUnityBox } from "./core/sort.ts";
import {
    distanceEmission, forgetLiveParticleValues, MV_COLLISION, MV_INHERIT_COLOR, MV_INHERIT_DURATION, MV_INHERIT_LIFETIME, MV_INHERIT_ROTATION, MV_INHERIT_SIZE, MV_PARTICLE_BIRTH, MV_SCALING_HIERARCHY, MV_SCALING_LOCAL, MV_SUB_BIRTH, MV_SUB_DEATH,
    MV_OWN_SEEK_SECONDS, mvParticleNumbers, ownDistance, ownDistanceSeekTimes, particleAt, particleBirth, particleClipTime, particleHasTrail, particleKey, particleList, particlePath, particleRandom, particleRibbons,
    particleRotation, particlesAlive, particlesByDistance, particlesByOwnDistance, particlePlace, particleState, particleSystemTime, particleTrail,
    particleTrailCache, particleTrailRandom, particleTrailRoom, readParticleSystem, sheetSpriteObjects, subEmission,
    subEmits, subParent, subParticleBirth, subSeed, subSystem,
    type MvDistanceEmission, type MvEmitterMotion, type MvEmitterSpeed, type MvOwnDistance, type MvParticle, type MvParticleList, type MvParticleState, type MvParticlePath, type MvParticleSystem, type MvParticleTrail, type MvSubEmission,
    type MvSheetSprite, type MvSubEmitter, type MvSubParent, type MvTrailCache,
} from "./core/particles.ts";
import { MvEmitterPath } from "./core/emitterPath.ts";
import { MV_SPRITE_TIGHT, spriteMeshType, spriteTextureRect } from "./core/spriteMask.ts";
import { MV_TRAIL_COLOR, MV_TRAIL_POINT, MV_TRAIL_VIEW, MV_TRAIL_WIDTH, trailMesh, trailStrip, type MvTrailMesh } from "./core/trail.ts";
import { MV_VIEW_MAIN, MV_VIEW_SUB } from "./core/view.ts";
import { drawPlace, drawRenderer, insertDraw, MV_IDENTITY, rendererDrawn, type MvDraw, type MvDrawable, type MvDrawRenderer } from "./draw.ts";
import { engineMesh } from "./engineMesh.ts";
import { MvMeshBuffers } from "./gl/mesh.ts";
import type { MvTexture } from "./gl/texture.ts";
import { MvMaterialOverrides } from "./material.ts";
import type { MvRenderer } from "./renderer.ts";
import { mvNodePaths } from "./hierarchy.ts";
import type { MvModelFile, MvScenery } from "./scenery.ts";
import { readChannel } from "./skinCpu.ts";
import { spriteAt, spriteTexture, textureSampler, textureSize, type MvEffectObjects } from "./sprites.ts";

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
    /** The key of the particle it is of among its system's (`System.births`); NaN once it is let go of (`forget`). */
    key: number;
    readonly record: Float64Array;
    readonly path: MvParticlePath | null;
    /** The places of its trail worked out so far, for one that is not stepped (`MvTrailCache`); null until it has a trail. */
    trail: MvTrailCache | null;
    stamp: number;
    /** How many times the record has been taken for another particle: what refers to the particle it was of sees it gone. */
    generation: number;
    /**
     * For a stepped particle whose sub emitters emit over its life: paths of its own to the ages its
     * particles are born at, and to those its way is taken at for their emission over distance,
     * each going on from where it was, apart from the path it is drawn by.
     */
    emitPath: MvParticlePath | null;
    distancePath: MvParticlePath | null;
}

/** A sub emitter of one system (`MvSubEmitter`), from the parent to the system of the particles it emits. */
interface SubLink {
    readonly parent: System;
    readonly child: System;
    /** Its place among the parent's sub emitters. */
    readonly index: number;
    readonly emitter: MvSubEmitter;
    /** The child's system as the event starts it (`subSystem`). */
    spec: MvParticleSystem;
    /** The seconds of the parent's system in one of the child's. */
    ratio: number;
}

/** The particles a sub emitter emits at one event of one parent particle, kept from one frame to the next. */
interface SubSource {
    readonly link: SubLink;
    readonly seed: number;
    /** The effect's time of the event. */
    readonly start: number;
    readonly bounds: MvSubEmission;
    readonly list: MvParticleList;
    readonly distance: MvDistanceEmission | null;
    /** The parent as it was at the event; for a birth, as it was as the particle being given its record was born. */
    readonly parent: MvSubParent;
    /** For a birth, the parent's record while it is the parent's (`Birth.generation`); null for an event, which keeps the parent as it was. */
    readonly parentBirth: Birth | null;
    /** The parent's system's own time the parent was born at, for how its node stood as it went (`parentOf`). */
    readonly born: number;
    readonly generation: number;
    placeAt: ((time: number, out: Float64Array) => void) | null;
    /** How the sub emitter's system stood by the time since the event, where its node's path is kept (`SourceMotion`); made as it is first needed. */
    motion: SourceMotion | null;
}

/**
 * How a sub emitter's system stood at a time of its own since the event of a parent
 * (`MvParticleFrame.emitter`), from its node's path (`MvEmitterPath`), kept by the effect's time:
 * for where, and turned as, its particles start, and what turns them as they go. It gives no
 * velocity of its node: a particle of a sub emitter inherits its parent's (`subParticleBirth`), and
 * no system of the game's effects inherits its node's as it goes (an assumption, from the data).
 */
class SourceMotion implements MvEmitterMotion {
    private readonly path: MvEmitterPath;
    private readonly start: number;
    private readonly speed: number;

    constructor(path: MvEmitterPath, start: number, speed: number) {
        this.path = path;
        this.start = start;
        this.speed = speed > 0 ? speed : 1;
    }

    matrixAt(own: number, out: Float64Array): void {
        this.path.matrixAtTime(this.start + own / this.speed, out);
    }

    velocityAt(_own: number, out: Float64Array): void {
        out[0] = out[1] = out[2] = 0;
    }

    speedAt(): number {
        return 0;
    }
}

/** The class of component of a particle system as a clip animates it (`binding.ts`): the fields the player works out a clip animating (`MV_PARTICLE_FIELDS`). */
const PARTICLE_SYSTEM = new MvComponentClass(198, null, "ParticleSystem", Object.fromEntries(MV_PARTICLE_FIELDS.map(name => [name, 0])));

/** One system that draws, and what it draws with. */
interface System extends Picture {
    readonly node: THREE.Object3D;
    /** The path of its node in the instance's model. */
    readonly path: string;
    /** What its component document stores, from which `spec` is read again where the clips animate it (`MvParticleSystems.animate`). */
    readonly fields: Record<string, unknown>;
    /** What it does; where it emits the particles of sub emitters, its particles stay in its list as long as those may live (`MvParticleSystem.linger`). */
    spec: MvParticleSystem;
    /** Where it emits over the distance its own node goes, the particles it emits so; null otherwise. */
    own: MvOwnDistance | null;
    /** Where its node has been (`MvEmitterPath`), for one whose particles take something of it (`needsPath`); null otherwise. */
    emitterPath: MvEmitterPath | null;
    /** How fast its node went at a particle's birth, for a lifetime by its speed (`MvEmitterSpeed`): of its path, 0 without one. */
    speedAt: MvEmitterSpeed;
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
    /** The particles alive as they were last worked out. */
    readonly alive: MvParticleList;
    /** What each particle alive was given as it was emitted (`particleBirth`), and the way it has come where the system steps it, by its key; the frame it was last drawn in. */
    readonly births: Map<number, Birth>;
    /** Records of particles no longer alive, for those emitted next. */
    readonly free: Birth[];
    stamp: number;
    /** The time the particles were last worked out at. */
    time: number;
    /** How the system stood as its particles were last worked out. */
    readonly frame: Frame;
    /** The planes of its collision module, the nodes found, null for one not found. */
    readonly planes: (THREE.Object3D | null)[];
    /** The sub emitters of its particles, to the systems of those they emit. */
    readonly links: SubLink[];
    /** Where it is a sub emitter's system, the particles it emits for each event of a parent, by their key; null for one that emits on its own. */
    sources: Map<number, SubSource> | null;
    /**
     * The node of the renderer its shape is the mesh of, while it has not been seen apart from the
     * system's (`rendererShape`), to tell where a clip moves it apart; null otherwise.
     */
    shapeRenderer: THREE.Object3D | null;
    /** Whether its particles are worked out this frame: it draws, or emits the particles of one that does. */
    worked: boolean;
    /**
     * Its vertices as the camera of the screens draws them, where they face a camera
     * (`facesCamera`) and that camera has drawn it; null until then. Those of the system itself
     * are the picture's, and also the screens' for one whose vertices face no camera.
     */
    sub: Picture | null;
}

/**
 * The vertices of a system as one camera draws them: of its particles, drawn with the first material
 * of its renderer (null where it draws none), and of their trails, with the second (null for none);
 * each with the room its buffers hold. Unity builds them for each camera that draws the system.
 */
interface Picture {
    draw: MvDraw | null;
    /** How many vertices and indices the buffers hold room for. */
    vertexRoom: number;
    indexRoom: number;
    positions: Float32Array;
    normals: Float32Array;
    colors: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    trailDraw: MvDraw | null;
    readonly trailMesh: MvTrailMesh;
    /** How many vertices and indices the trails' buffers hold room for. */
    trailRoom: number;
    trailIndexRoom: number;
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

/**
 * The mesh of the renderer of `rendererNode`, for a shape of a mesh renderer of the system of
 * `systemNode` (`MvParticleShape.rendererRef`): all its primitives as one, in Unity's space of the
 * mesh; null where the node has no mesh that does not follow a skeleton. The renderer need not draw
 * (that of 0141 has no material the player draws): its mesh is all the shape takes of it.
 *
 * Unity starts the particles on the renderer's mesh where the renderer is. The player takes the
 * mesh in the system's space instead, as though the renderer stood where the system does: in the
 * game's effects it does (the four systems of 0141 and the renderer they name are of one place,
 * turn and scale, and no clip moves them apart). One that stands apart from it here is noted, and
 * one a clip moves apart from it is noted at the first frame it is worked out apart (`write`, by
 * `System.shapeRenderer`); the shape is not moved with it.
 */
function rendererShape(rendererNode: THREE.Object3D | undefined, systemNode: THREE.Object3D, note: (what: string) => void): MvParticleMesh | null {
    if (!rendererNode) return null;
    // The node's mesh: the node itself where it has one primitive, those of its own that hang from it where it has more.
    const own = (object: THREE.Object3D): object is THREE.Mesh => (object as THREE.Mesh).isMesh === true && (object as THREE.SkinnedMesh).isSkinnedMesh !== true;
    const meshes = own(rendererNode) ? [rendererNode] : rendererNode.children.filter(child => own(child) && child.userData.name === undefined) as THREE.Mesh[];
    if (meshes.length === 0) return null;
    rendererNode.updateWorldMatrix(true, false);
    systemNode.updateWorldMatrix(true, false);
    if (rendererApart(rendererNode, systemNode)) note(RENDERER_APART);
    return meshOfGeometries(meshes.map(mesh => mesh.geometry));
}

const RENDERER_APART = "a shape of a renderer away from its system";
const apartScratch = new THREE.Matrix4();

/** Whether `rendererNode` stands apart from `systemNode` in the world (place, turn or scale), as their world matrices are now. */
function rendererApart(rendererNode: THREE.Object3D, systemNode: THREE.Object3D): boolean {
    const relative = apartScratch.copy(systemNode.matrixWorld).invert().multiply(rendererNode.matrixWorld).elements;
    for (let i = 0; i < 16; i++) if (Math.abs(relative[i] - (i % 5 === 0 ? 1 : 0)) > 1e-5) return true;
    return false;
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

/**
 * The frames of the texture sheet of sprites of the system of the stored fields `fields`, each the
 * part of the sprites' texture it covers, and that texture, as it is read (`core/particles.ts`
 * `sheetSpriteObjects` says how Unity draws them); null for a system whose sheet is not of sprites,
 * or whose sprites or their texture the effects' document does not have, which is noted (and the
 * system's sheet drawn as one frame of its material's texture).
 */
function sheetSprites(
    renderer: MvRenderer, effects: MvEffectObjects, fields: Record<string, unknown>, note: (what: string) => void,
): { sprites: MvSheetSprite[]; texture: Promise<MvTexture | null> } | null {
    const listed = sheetSpriteObjects(fields);
    if (!listed) return null;
    const sprites: MvSheetSprite[] = [];
    let shared: ReturnType<typeof spriteTexture> = null;
    for (const at of listed) {
        const sprite = spriteAt(effects.objects, at);
        const found = sprite ? spriteTexture(effects, sprite) : null;
        if (!sprite || !found) return null;
        // Unity's sprites of a sheet must share a texture; one of another is drawn of the first's.
        if (shared && found.at !== shared.at) note("sprites of a sheet of more than one texture");
        shared ??= found;
        if (spriteMeshType(sprite.fields!) !== MV_SPRITE_TIGHT) note("the pivot and the size of a sprite of a full rect in a sheet");
        const { width, height } = textureSize(shared.texture);
        sprites.push(spriteTextureRect(sprite.fields!, width, height));
    }
    if (!shared) return null;
    const texture = renderer.textures.load(shared.image, textureSampler(shared.texture), effects.signal).catch(() => {
        note("the texture of a sheet of sprites not read");
        return null;
    });
    return { sprites, texture };
}

/** The particle systems of one instance of an effect. */
export class MvParticleSystems implements MvDrawable {
    readonly draws: MvDraw[] = [];
    /** The renderers of the systems, each of its node, for clips to animate. */
    readonly renderers: readonly MvDrawRenderer[];
    /**
     * A component of each particle system of the scene on a node of the model, drawn or not, by the
     * path of its node, for the clips to bind their curves of its fields to (`binding.ts`); what
     * the clips give the systems drawn is read from the clips themselves (`animate`).
     */
    readonly attached: ReadonlyArray<{ readonly path: string; readonly component: MvComponent }>;
    private readonly systems: System[];
    /** The systems in the order they are worked out: each after those that emit its particles. */
    private readonly order: System[];
    private readonly group: THREE.Object3D;
    private readonly gl: WebGL2RenderingContext;
    private readonly state = particleState();

    private readonly note: (what: string) => void;

    private constructor(
        gl: WebGL2RenderingContext, group: THREE.Object3D, systems: System[], attached: Array<{ path: string; component: MvComponent }>, note: (what: string) => void,
    ) {
        this.gl = gl;
        this.group = group;
        this.systems = systems;
        this.order = workOrder(systems);
        this.renderers = systems.map(system => system.renderer);
        this.attached = attached;
        this.note = note;
        for (const system of systems) pathOf(system);
    }

    /** The paths of the nodes of the systems drawn, for the clips that animate them (`animate`). */
    get paths(): string[] {
        return this.systems.map(system => system.path);
    }

    /**
     * Gives each system drawn the values the clips give its fields (`MvParticleAnimation`):
     * `curvesOf` says what they are for the system of the node at a path, null for one no clip
     * animates. Call before the first frame.
     */
    animate(curvesOf: (path: string) => MvParticleCurves | null): void {
        let changed = false;
        for (const system of this.systems) {
            const curves = curvesOf(system.path);
            if (!curves) continue;
            // A sub emitter's system emits, and draws, for its parents what it would without the clips (`subSystem`). No clip of the
            // game's effects that plays on an instance animates one (checked over every jp effect, 2026-12-10: the clips of 0431
            // that animate the colour of systems of that name play on other instances), so this is noted rather than worked out.
            if (system.sources) {
                this.note("fields a clip animates of the system of a sub emitter");
                continue;
            }
            const old = system.spec;
            // Read again with what the clips animate; the notes were made as it was read the first time.
            const spec = readParticleSystem(system.fields, () => {}, curves, old.sheet?.sprites ?? null);
            if (spec.shape && old.shape) spec.shape.mesh = old.shape.mesh;
            system.spec = spec;
            forgetAll(system);
            changed = true;
        }
        if (!changed) return;
        settleLinks(this.systems);
        for (const system of this.systems) pathOf(system);
    }

    /**
     * The systems of `model`, the instance of an effect clip `label` places, that `components`
     * list on the nodes the game collects (`collected`): each with its renderer, which draws with
     * the materials and the meshes of the model file `file`, and the sprites of its texture sheets
     * of the objects of `effects` (`sheetSprites`); without them, a sheet of sprites is drawn as
     * one frame of its material's texture, as before the player read them.
     */
    static async build(
        renderer: MvRenderer, file: MvModelFile, model: MvScenery, components: readonly Costume3dComponent[], collected: ReadonlySet<THREE.Object3D>, label: string,
        effects: MvEffectObjects | null = null,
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
        const attached: Array<{ path: string; component: MvComponent }> = [];
        /** The systems by the place of their component, for the sub emitters that name them. */
        const byComponent = new Map<number, System>();
        const pending: Array<Promise<void>> = [];
        components.forEach((component, index) => {
            if (component.class !== "ParticleSystem") return;
            const node = nodeAt(component.node);
            if (node) attached.push({ path: component.node, component: mvParticleSystemComponent(component.fields) });
            const stored = renderers.get(component.node);
            if (!node || !stored || !collected.has(node)) return;
            const sheet = effects ? sheetSprites(renderer, effects, component.fields as Record<string, unknown>, note) : null;
            const spec = readParticleSystem(component.fields as Record<string, unknown>, note, null, sheet?.sprites ?? null);
            const mode = stored.m_RenderMode ?? MODE_BILLBOARD;
            // How Unity stretches a particle by the camera's velocity is not published (its manual says no more than that a faster
            // camera stretches it more), nor is the camera's velocity at hand (it would be told from frame to frame, which a seek
            // does not have). The six renderers of the game that ask for it (0368, the clip `eff_0368_01_m 4` at 141.47 s) are
            // seen only while the camera stands still, up to its cut at about 142.37 s, after which they are out of the picture:
            // without it they look as they would in the game, but at the frame of that cut.
            if (mode === MODE_STRETCH && (stored.m_CameraVelocityScale ?? 0) !== 0) note("stretched by the camera's velocity");
            const drawn = drawRenderer(node, false, true);
            // Drawn inside or outside the sprite masks (`core/spriteMask.ts`), its trails with it.
            drawn.mask = stored.m_MaskInteraction ?? 0;
            drawn.frame = WORLD;
            drawn.bounds = null;
            drawn.order = stored.m_SortingOrder ?? 0;
            drawn.fudge = stored.m_SortingFudge ?? 0;
            if (sheet) {
                // The sprites' texture in place of the material's `_MainTex`, through the renderer's property block, so for its
                // trails as well; none of the game's systems of sprites has trails, and that Unity gives them the sprites' texture too is an assumption.
                const overrides = drawn.overrides ??= new MvMaterialOverrides();
                pending.push(sheet.texture.then(read => {
                    if (read) overrides.setTexture("_MainTex", () => read.handle);
                }));
            }
            // The renderer's own place in the scene, under its node, for whether it is drawn.
            const anchor = new THREE.Object3D();
            node.add(anchor);
            drawn.meshes.push(anchor as THREE.Mesh);
            const system: System = {
                node, path: component.node, fields: component.fields as Record<string, unknown>, spec, own: null, emitterPath: null, speedAt: 0,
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
                renderer: drawn, draw: null, trailDraw: null, trailMesh: trailMesh(0, 0), trailRoom: 0, trailIndexRoom: 0, alive: particleList(), births: new Map(), free: [], stamp: 0, time: 0, vertexRoom: 0, indexRoom: 0,
                positions: new Float32Array(0), normals: new Float32Array(0), colors: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0),
                frame: { clipTime: 0, matrix: new Float64Array(16), rotation: new Float64Array(9), scale: new Float64Array(3), planes: undefined, emitter: undefined },
                planes: (spec.collision?.planes ?? []).map(plane => {
                    const found = plane === null ? null : plane.scene === null ? nodeAt(plane.node) ?? null : otherPlane(file, plane.scene, plane.node);
                    if (plane !== null && !found) note("collision planes not found");
                    return found;
                }),
                links: [], sources: null, worked: false, shapeRenderer: null, sub: null,
            };
            systems.push(system);
            byComponent.set(index, system);
            // A shape of a mesh starts its particles on it once it is read.
            const shape = spec.shape;
            if (shape?.meshRef) {
                pending.push(meshOf(shape.meshRef).then(found => {
                    shape.mesh = found;
                    if (!found) note("a shape of a mesh not read");
                }));
            }
            // A shape of a mesh renderer starts them on that renderer's mesh (`rendererShape`).
            if (shape?.rendererRef !== null && shape?.rendererRef !== undefined) {
                const rendererNode = nodeAt(shape.rendererRef);
                shape.mesh = rendererShape(rendererNode, node, note);
                if (!shape.mesh) note("a shape of a renderer not found");
                else if (rendererNode && !rendererApart(rendererNode, node)) system.shapeRenderer = rendererNode;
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
        linkSubEmitters(systems, byComponent, note);
        const made = new MvParticleSystems(renderer.gl, model.group, systems, attached, note);
        for (const system of systems) {
            if (system.draw) {
                if (system.mode === MODE_MESH) made.growMeshes(system, 256, 384);
                else made.growQuads(system, 64);
            }
            if (system.trailDraw) made.growTrails(system, 1024, 1536);
        }
        return made;
    }

    /** Whether a system that keeps where its node has been (`System.emitterPath`) does not go on to `time`, the time since the effect's clip started, and must be sought (`seek`). */
    stale(time: number): boolean {
        return this.systems.some(system => system.emitterPath !== null && system.emitterPath.stale(time));
    }

    /**
     * Finds again where the nodes of the systems that keep where they have been (`needsPath`) have
     * been, for `time`, and what those that emit over the distance they go emitted: `poseAt` poses
     * the instance, and what it hangs from, at each earlier time of its clip
     * (`ownDistanceSeekTimes`), and the emission is worked out at each as it is played, so that
     * its particles are those played into the same moment; the caller poses it at `time` again
     * after. Where the last frame was not long before (a frame that came late), it goes on from
     * there; otherwise from the start of the clip, or from as long before as the particles may live
     * (`MV_OWN_SEEK_SECONDS` for one that emits over its distance, with what was emitted before
     * counted anew), what the particles were given forgotten. Where `poseAt` leaves what the instance
     * hangs from as it stands, a node that goes with something outside the effect (a performer's
     * hand) is found standing still before.
     */
    seek(time: number, poseAt: (time: number) => void): void {
        const sought = this.systems.filter(system => system.emitterPath !== null);
        if (sought.length === 0) return;
        // Every path is kept at the same frames (`draw`): one that may go on, all do.
        const after = sought.every(system => (!system.own || system.own.frames >= 0) && system.emitterPath!.time < time)
            ? Math.min(...sought.map(system => system.emitterPath!.time)) : NaN;
        // Back as far as any of them needs its node's way: the emission over distance, from the start or 10 seconds, the others as long as they keep it for.
        const back = Math.max(...sought.map(system => (system.own ? MV_OWN_SEEK_SECONDS : system.emitterPath!.seconds)));
        const times = ownDistanceSeekTimes(time, after, back);
        if (!(time - after <= back)) {
            for (const system of sought) {
                const own = system.own;
                // What its particles were given goes with them: those it emits over distance are counted anew, the others take their emitter's way anew.
                forgetAll(system);
                if (own) {
                    own.count = 0;
                    own.frames = -1;
                }
                system.emitterPath!.clear();
            }
        }
        for (const at of times) {
            poseAt(at);
            for (const system of sought) {
                system.node.updateWorldMatrix(true, false);
                recordPath(system, at);
                const path = system.emitterPath!;
                if (system.own) particlesByOwnDistance(system.spec, system.seed, at, system.own, (place, out) => path.placeAt(place, out), system.speedAt);
            }
        }
    }

    /** Whether any of the systems may be drawn by the cameras `views`. */
    shownIn(views: number): boolean {
        return views !== 0 && this.group.visible && this.draws.length > 0;
    }

    /** Gives the buffers of a system of squares room for `count` particles. */
    private growQuads(picture: Picture, count: number, after: MvDraw | null = null): void {
        const draw = picture.draw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        picture.vertexRoom = count * 4;
        picture.indexRoom = count * 6;
        picture.positions = new Float32Array(count * 12);
        picture.colors = new Float32Array(count * 16);
        picture.uvs = new Float32Array(count * 8);
        const index = count * 4 > 65536 ? new Uint32Array(count * 6) : new Uint16Array(count * 6);
        for (let i = 0; i < count; i++) {
            // Each square as two triangles that face the camera here, as Unity's face it there.
            const v = i * 4;
            index.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
        }
        draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: picture.positions, size: 3, changes: true },
            { name: "in_COLOR0", data: picture.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: picture.uvs, size: 2, changes: true },
        ], index);
        if (!old) insertDraw(this.draws, draw, after);
    }

    /** Gives the buffers of the trails of a system room for `vertices` vertices and `indices` indices. */
    private growTrails(picture: Picture, vertices: number, indices: number, after: MvDraw | null = null): void {
        const draw = picture.trailDraw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        picture.trailRoom = vertices;
        picture.trailIndexRoom = indices;
        const mesh = picture.trailMesh;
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
        if (!old) insertDraw(this.draws, draw, after);
    }

    /** Gives the buffers of a system of meshes room for `vertices` vertices and `indices` indices. */
    private growMeshes(picture: Picture, vertices: number, indices: number, after: MvDraw | null = null): void {
        const draw = picture.draw!;
        const old = draw.buffers as MvMeshBuffers | null;
        old?.dispose();
        picture.vertexRoom = vertices;
        picture.indexRoom = indices;
        picture.positions = new Float32Array(vertices * 3);
        picture.normals = new Float32Array(vertices * 3);
        picture.colors = new Float32Array(vertices * 4);
        picture.uvs = new Float32Array(vertices * 2);
        picture.indices = new Uint32Array(indices);
        draw.buffers = new MvMeshBuffers(this.gl, [
            { name: "in_POSITION0", data: picture.positions, size: 3, changes: true },
            { name: "in_NORMAL0", data: picture.normals, size: 3, changes: true },
            { name: "in_COLOR0", data: picture.colors, size: 4, changes: true },
            { name: "in_TEXCOORD0", data: picture.uvs, size: 2, changes: true },
        ], picture.indices, true);
        if (!old) insertDraw(this.draws, draw, after);
    }

    /**
     * Works out and writes the particles of every system that the cameras `views` draw, at `time`
     * seconds since the effect started playing, facing `camera`, the camera of the picture; and,
     * where `views` has the camera of the screens draw and `sub` is that camera, facing it too, for
     * the systems it draws whose vertices face a camera (`facesCamera`). Unity builds the vertices
     * of a particle system for each camera that draws it; the particles are worked out once, and
     * only their vertices written again for the other camera. The world matrices of the scene must
     * be current.
     *
     * What a stage's mirror shows of them is drawn from the vertices of the camera it is drawn for
     * (`renderer.ts`): the game's mirror is a pass of that camera (`PlanarReflectionPass`), which
     * culls anew with a matrix turned over about the mirror but draws the renderers as that camera
     * has them, so a square in the mirror faces the camera turned over, as it faces the camera.
     */
    draw(time: number, camera: THREE.PerspectiveCamera, views = MV_VIEW_MAIN, sub: THREE.PerspectiveCamera | null = null): void {
        const eye = eyeOf(camera);
        const subEye = sub && (views & MV_VIEW_SUB) !== 0 ? eyeOf(sub) : null;
        // Where the nodes of those that keep their way are (`needsPath`), drawn or not.
        for (const system of this.systems) if (system.emitterPath) recordPath(system, time);
        // Those that draw, and those that emit the particles of one that does, from the last emitted up.
        const order = this.order;
        for (let i = order.length - 1; i >= 0; i--) {
            const system = order[i];
            const shown = (system.draw !== null || system.trailDraw !== null) && rendererDrawn(system.renderer, views);
            system.worked = shown || (system.links.some(link => link.child.worked) && nodeShown(system.node));
        }
        // Where time went back, the events a child was told of are forgotten before its parents tell it of those of now.
        for (const system of order) if (system.sources && time < system.time) system.sources.clear();
        for (const system of order) {
            const { draw, trailDraw } = system;
            const shown = (draw !== null || trailDraw !== null) && rendererDrawn(system.renderer, views);
            // One not drawn keeps its particles, and the way stepped ones have come, for when it is drawn again.
            if (!shown) {
                clearPicture(system);
                if (system.sub) clearPicture(system.sub);
            }
            // The picture's vertices also stand for the screens' where they face no camera.
            const toSub = shown && subEye !== null && rendererDrawn(system.renderer, MV_VIEW_SUB);
            const own = toSub && facesCamera(system);
            const toMain = shown && (rendererDrawn(system.renderer, views & MV_VIEW_MAIN) || (toSub && !own));
            if (system.worked) this.write(system, time, toMain ? eye : null, own ? subEye : null, shown);
        }
    }

    /**
     * The vertices of `system` for the camera of the screens (`System.sub`), made as it first draws
     * the system: primitives of their own beside those of the picture, which that camera no longer
     * draws (`MvDraw.views`), each put among the draws right after the picture's.
     */
    private subPicture(system: System): Picture {
        const twin = (draw: MvDraw | null): MvDraw | null => draw && { ...draw, buffers: null as unknown as MvMeshBuffers, place: drawPlace(), views: MV_VIEW_SUB };
        const picture: Picture = {
            draw: twin(system.draw), trailDraw: twin(system.trailDraw), vertexRoom: 0, indexRoom: 0,
            positions: new Float32Array(0), normals: new Float32Array(0), colors: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0),
            trailMesh: trailMesh(0, 0), trailRoom: 0, trailIndexRoom: 0,
        };
        if (system.draw) system.draw.views = MV_VIEW_MAIN;
        if (system.trailDraw) system.trailDraw.views = MV_VIEW_MAIN;
        if (picture.draw) {
            if (system.mode === MODE_MESH) this.growMeshes(picture, 256, 384, system.draw);
            else this.growQuads(picture, 64, system.draw);
        }
        if (picture.trailDraw) this.growTrails(picture, 1024, 1536, system.trailDraw);
        system.sub = picture;
        return picture;
    }

    /**
     * Works out the particles of `system` at `time`, and writes them, where it is `shown`: facing
     * `eye`, the camera of the picture, where it is given, and `subEye`, that of the screens, where
     * it is. Those of a sub emitter's system are those of each event of its parents (`SubSource`); a
     * parent's tell its children of their events as they are worked out (`feed`).
     */
    private write(system: System, time: number, eye: Eye | null, subEye: Eye | null, shown: boolean): void {
        const { spec, draw: drawn, trailDraw: trailDrawn } = system;
        const draw = shown ? drawn : null, trailDraw = shown ? trailDrawn : null;
        // What the particles were given as they were emitted is kept while they live, and forgotten where time goes back.
        if (time < system.time) forgetAll(system);
        const frame = frameOf(system.node, spec.scalingMode, system.frame);
        frame.clipTime = time;
        // A clip that moves the renderer of its shape apart from it (none in the game's effects) is noted, once.
        if (system.shapeRenderer && rendererApart(system.shapeRenderer, system.node)) {
            this.note(RENDERER_APART);
            system.shapeRenderer = null;
        }
        planesOf(system, frame);
        // How its node stood and went before now, where its particles take something of it; a sub emitter's system, by each event (`SourceMotion`).
        frame.emitter = (!system.sources && system.emitterPath) || undefined;
        system.time = time;
        // The particles to work out, each with the seed of its random numbers, its key among the system's, and the effect's time its system's time starts at.
        let listed = 0;
        if (system.sources) {
            for (const [key, source] of system.sources) {
                const since = time - source.start;
                const link = source.link, sub = link.spec;
                // Done with: none of its particles can be alive.
                if (subDone(link, source.start, source.bounds.until, time)) {
                    system.sources.delete(key);
                    continue;
                }
                const count = particlesAlive(sub, source.seed, since, source.list, 0, source.bounds);
                for (let i = 0; i < count; i++) listed = enlist(listed, source.list.all[i], source.seed, particleKey(key, source.list.all[i].key), source);
                if (source.distance && source.placeAt) {
                    const byDistance = particlesByDistance(sub, source.seed, since, source.distance, source.bounds, source.placeAt);
                    for (let i = 0; i < byDistance; i++) listed = enlist(listed, source.distance.all[i], source.seed, particleKey(key, ~source.distance.all[i].key), source);
                }
            }
        } else {
            const count = particlesAlive(spec, system.seed, time, system.alive, system.speedAt);
            for (let i = 0; i < count; i++) listed = enlist(listed, system.alive.all[i], system.seed, system.alive.all[i].key, null);
            // And those it emits over the distance its node has gone, along the places it has been at.
            const { own, emitterPath } = system;
            if (own && emitterPath) {
                const byDistance = particlesByOwnDistance(spec, system.seed, time, own, (at, out) => emitterPath.placeAt(at, out), system.speedAt);
                for (let i = 0; i < byDistance; i++) listed = enlist(listed, own.all[i], system.seed, own.all[i].key, null);
            }
        }
        // The effect's time of the start of the system's own time, for the events of its particles.
        const stamp = ++system.stamp;
        const trail = trailDraw ? spec.trail : null;
        const ribbon = trail?.ribbon === true;
        const outlasts = trail !== null && !ribbon && !trail.dieWithParticles;
        const room = trail && !ribbon ? particleTrailRoom(spec) : 0;
        const parents = system.links.length > 0;
        // Whether a dead particle is done with but for what it emitted over its life: no trail outlasts it, nothing emits at its death, no collision ended it sooner.
        const settled = !outlasts && !spec.collision && !system.links.some(link => link.emitter.type === MV_SUB_DEATH);
        const most = Math.min(spec.maxParticles, MAX_DRAWN);
        if (worked.length < Math.min(listed, most) * STRIDE) worked = new Float64Array(Math.min(listed, most) * STRIDE * 2);
        trailStrips.length = 0;
        let count = 0, living = 0, points = 0, ribbonCount = 0, stamped = 0;

        // Each particle as it is now, in Unity's world.
        const state = this.state;
        const weights = system.meshWeights;
        for (let n = 0; n < listed; n++) {
            const particle = enlisted[n], seed = enlistedSeeds[n], key = enlistedKeys[n], source = enlistedSources[n];
            // A sub emitter's particle takes how its system stood by the time since its parent's event.
            if (source && system.emitterPath) frame.emitter = source.motion ??= new SourceMotion(system.emitterPath, source.start, spec.simulationSpeed);
            const over = !(particle.age < particle.lifetime);
            // The dead are worked out for the trails that outlast them, and for the sub emitters of their death.
            if (over ? !outlasts && !parents : living++ >= most) continue;
            // The particle's object keeps its record (`MvParticle.memo`) while it is the particle's own: the same key, not let go of.
            const memo = particle.memo as Birth | null;
            let birth = memo !== null && memo.key === key ? memo : system.births.get(key);
            if (!birth) {
                birth = system.free.pop() ?? { key: NaN, record: mvParticleNumbers(MV_PARTICLE_BIRTH), path: spec.stepped ? particlePath(spec) : null, trail: null, stamp: NaN, generation: 0, emitPath: null, distancePath: null };
                if (source) {
                    // Gone with its parent: what it emitted no longer is.
                    if (!sourceParent(source, particle.birth)) {
                        system.free.push(birth);
                        continue;
                    }
                    subParticleBirth(source.link.spec, seed, particle, frame, source.parent, source.link.emitter.inherit, birth.record);
                } else {
                    // One of a system in the world starts where its node was as it was born (`MvParticleFrame.emitter`), and stays there.
                    particleBirth(spec, seed, particle, frame, birth.record);
                }
                birth.generation++;
                // A path, and the places of a trail, kept for another particle start again.
                if (birth.path) birth.path.steps = -1;
                if (birth.emitPath) birth.emitPath.steps = -1;
                if (birth.distancePath) birth.distancePath.steps = -1;
                if (birth.trail) birth.trail.low = birth.trail.high = -1;
                birth.key = key;
                system.births.set(key, birth);
            }
            particle.memo = birth;
            if (birth.stamp !== stamp) stamped++;
            birth.stamp = stamp;
            // One dead whose trail is gone, and whose death nothing emits at nor a collision may have come before, is kept for what it emitted alone.
            if (over && settled) {
                if (parents) this.feed(system, particle, key, birth, particle.lifetime, true, state, source);
                continue;
            }
            // One dead is where it died, for its trail; one a collision killed died then.
            particleAt(spec, birth.record, over ? particle.lifetime : particle.age, frame, state, birth.path);
            const end = birth.path ? Math.min(birth.path.end, particle.lifetime) : particle.lifetime;
            const dead = !(particle.age < end);
            if (parents) this.feed(system, particle, key, birth, end, dead, state, source);
            const size = Math.abs(state.size[0] * frame.scale[0]);
            if (trail && !ribbon && (!dead || outlasts) && particleHasTrail(birth.record)) {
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
            // Number by number: a typed array's `set` costs more than the copy for so few.
            const { position, velocity, size: sized, rotation, color, uv } = state;
            for (let i = 0; i < 3; i++) {
                worked[at + W_CENTER + i] = position[i];
                worked[at + W_VELOCITY + i] = velocity[i];
                worked[at + W_SIZE + i] = sized[i] * frame.scale[i];
                worked[at + W_ROTATION + i] = rotation[i];
            }
            for (let i = 0; i < 4; i++) {
                worked[at + W_COLOR + i] = color[i];
                worked[at + W_UV + i] = uv[i];
            }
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
        // The lists of particles hold on to nothing they no longer list.
        enlisted.fill(null as unknown as MvParticle, 0, listed);
        enlistedSources.fill(null, 0, listed);
        // Where every record kept was of a particle of now, none is let go of.
        if (system.births.size > stamped) forget(system, stamp);
        if (!shown) return;
        bounds.low.fill(Infinity);
        bounds.high.fill(-Infinity);
        if (trail && ribbon) {
            // Ribbons that hang from the node start at its place in the world, and one particle is enough for them.
            const attached = trail.attachToTransform;
            if (ribbonCount > (attached ? 0 : 1)) {
                growPoints(ribbonCount + (attached ? trail.ribbonCount : 0));
                const m = frame.matrix;
                ribbonOrigin[0] = m[12];
                ribbonOrigin[1] = m[13];
                ribbonOrigin[2] = m[14];
                points = particleRibbons(trail, ribbonPlaces, ribbonCount, ribbonAges, ribbonRandoms, trailPoints, 0, trailStrips, attached ? ribbonOrigin : null);
            }
        }
        // For each camera that draws them, the same particles; the box holds both.
        if (eye) this.writePicture(system, system, count, eye, frame, trail);
        else clearPicture(system);
        if (subEye) this.writePicture(system, system.sub ?? this.subPicture(system), count, subEye, frame, trail);
        else if (system.sub) clearPicture(system.sub);
        // The box of the particles and their trails in Unity's world, in the scene's.
        const { low, high } = bounds;
        if (!(low[0] <= high[0])) return;
        system.renderer.bounds = mvUnityBox(low, high, system.renderer.bounds);
    }

    /**
     * Tells the systems the sub emitters of `system` emit the particles of of the events of its
     * particle `particle` (of key `key` among the system's, given `birth`, alive until the age
     * `end`, and `dead` or not; drawn as `state`, in the space it is simulated in): its birth, its
     * death and each of its collisions, as they come, each emitting where the sub emitter's
     * probability says, from the effect's time it was at. `start` is the effect's time its system's
     * time starts at.
     */
    private feed(system: System, particle: MvParticle, key: number, birth: Birth, end: number, dead: boolean, state: MvParticleState, from: SubSource | null): void {
        const spec = system.spec, frame = system.frame;
        const path = birth.path;
        for (const link of system.links) {
            // A child not worked out this frame is told of the events still going on once it is again.
            if (!link.child.worked) continue;
            const sources = link.child.sources!;
            const { type, probability } = link.emitter;
            if (type === MV_SUB_BIRTH) {
                const at = particleKey(link.index, key, -1);
                const found = sources.get(at);
                // Its emission ends with the parent, which a collision may end the sooner.
                if (found) {
                    if (found.parentBirth === birth && found.generation === birth.generation) found.bounds.until = end / link.ratio;
                    continue;
                }
                // One done with is not made again for as long as its parent stays in the list.
                if (subDone(link, eventTime(system, from, particle.birth), end / link.ratio, system.time) || !subEmits(link.child.seed, key, link.index, -1, probability)) continue;
                sources.set(at, newSource(link, key, -1, eventTime(system, from, particle.birth), 0, particle, end, birth));
            } else if (type === MV_SUB_DEATH) {
                if (!dead) continue;
                const at = particleKey(link.index, key, -2);
                if (sources.has(at) || subDone(link, eventTime(system, from, particle.birth + end), link.spec.duration, system.time) || !subEmits(link.child.seed, key, link.index, -2, probability)) continue;
                const source = newSource(link, key, -2, eventTime(system, from, particle.birth + end), end, particle, end, null);
                parentOf(spec, frame, state.position, state.velocity, state, source.parent, particle.birth + end);
                sources.set(at, source);
            } else if (path) {
                for (let c = 0; c < path.collisions; c++) {
                    const at = particleKey(link.index, key, c);
                    const age = path.collided[c * MV_COLLISION];
                    if (sources.has(at) || subDone(link, eventTime(system, from, particle.birth + age), link.spec.duration, system.time) || !subEmits(link.child.seed, key, link.index, c, probability)) continue;
                    const source = newSource(link, key, c, eventTime(system, from, particle.birth + age), age, particle, end, null);
                    parentOf(
                        spec, frame, path.collided.subarray(c * MV_COLLISION + 1, c * MV_COLLISION + 4), path.collided.subarray(c * MV_COLLISION + 4, c * MV_COLLISION + 7), state,
                        source.parent, particle.birth + age,
                    );
                    sources.set(at, source);
                }
            }
        }
    }

    /** Writes into `picture` the `count` particles of `system` worked out (`worked`), and the trails `trailStrips` says, facing `eye`. */
    private writePicture(system: System, picture: Picture, count: number, eye: Eye, frame: Frame, trail: MvParticleTrail | null): void {
        const draw = picture.draw;
        if (draw) {
            if (count === 0) {
                draw.buffers.drawnTriangles = 0;
            } else {
                const order = orderOf(system.sortMode, count, eye);
                if (system.mode === MODE_MESH) this.writeMeshes(system, picture, count, order, eye, frame);
                else this.writeQuads(system, picture, count, order, eye, frame);
            }
        }
        if (trail) this.writeTrails(picture, eye, trail.textureScale[1]);
    }

    /** Writes the bands of the trails whose places `trailPoints` holds, as `trailStrips` says, facing the camera. */
    private writeTrails(picture: Picture, eye: Eye, scaleV: number): void {
        const mesh = picture.trailMesh;
        mesh.vertices = 0;
        mesh.indexCount = 0;
        for (let i = 0; i < trailStrips.length; i += 2) trailStrip(trailPoints, trailStrips[i], trailStrips[i + 1], MV_TRAIL_VIEW, eye.place, scaleV, mesh, widen);
        // The mesh grows as it is written; the buffers then grow with it.
        if (mesh.vertices > picture.trailRoom || mesh.indexCount > picture.trailIndexRoom || mesh.positions.length > picture.trailRoom * 3) {
            const { positions, colors, uvs, indices, vertices, indexCount } = mesh;
            this.growTrails(picture, Math.max(positions.length / 3, vertices), Math.max(indices.length, indexCount));
            mesh.positions.set(positions.subarray(0, vertices * 3));
            mesh.colors.set(colors.subarray(0, vertices * 4));
            mesh.uvs.set(uvs.subarray(0, vertices * 2));
            mesh.indices.set(indices.subarray(0, indexCount));
            mesh.vertices = vertices;
            mesh.indexCount = indexCount;
        }
        const buffers = picture.trailDraw!.buffers;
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
    private writeQuads(system: System, picture: Picture, count: number, order: readonly number[], eye: Eye, frame: Frame): void {
        const { spec } = system;
        if (count * 4 > picture.vertexRoom) this.growQuads(picture, Math.min(Math.max(count, picture.vertexRoom / 2), MAX_DRAWN));
        const { positions, colors, uvs } = picture;
        const stretched = system.mode === MODE_STRETCH;
        const turns = spec.rotation3D || spec.aligned;
        // Axes that are the same for every particle (all but those facing the camera's place or the way they move, and the
        // stretched) are laid out once.
        const fixed = !stretched && (system.mode === MODE_HORIZONTAL || system.mode === MODE_VERTICAL || (system.alignment !== ALIGN_FACING && system.alignment !== ALIGN_VELOCITY));
        let axes: Axes = fixed ? axesOf(system, frame, eye, center, velocity) : axesScratch;
        const [px, py, pz] = eye.place, [fx, fy, fz] = eye.forward;
        const slope = eye.slope, maxSize = system.maxSize, pivotX = system.pivot[0], pivotY = system.pivot[1];
        for (let n = 0; n < count; n++) {
            const at = order[n] * STRIDE;
            const cx0 = worked[at + W_CENTER], cy0 = worked[at + W_CENTER + 1], cz0 = worked[at + W_CENTER + 2];
            let width = worked[at + W_SIZE], height = worked[at + W_SIZE + 1];
            // No larger than the renderer allows, as a part of the height of the picture.
            const depth = (cx0 - px) * fx + (cy0 - py) * fy + (cz0 - pz) * fz;
            const largest = maxSize * 2 * depth * slope;
            const size = Math.max(Math.abs(width), Math.abs(height));
            if (depth > 0 && size > largest) {
                width *= largest / size;
                height *= largest / size;
            }
            let x0: number, x1: number, y0: number, y1: number;
            let cos = 1, sin = 0;
            let rotated = false;
            if (stretched) {
                center[0] = cx0;
                center[1] = cy0;
                center[2] = cz0;
                for (let i = 0; i < 3; i++) velocity[i] = worked[at + W_VELOCITY + i];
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
                if (!fixed) {
                    center[0] = cx0;
                    center[1] = cy0;
                    center[2] = cz0;
                    for (let i = 0; i < 3; i++) velocity[i] = worked[at + W_VELOCITY + i];
                    axes = axesOf(system, frame, eye, center, velocity);
                }
                x0 = (-0.5 + pivotX) * width;
                x1 = (0.5 + pivotX) * width;
                y0 = (-0.5 + pivotY) * height;
                y1 = (0.5 + pivotY) * height;
                // About the axis that faces the camera Unity turns a square the other way.
                const rx = worked[at + W_ROTATION], ry = worked[at + W_ROTATION + 1], rz = worked[at + W_ROTATION + 2];
                if (turns) {
                    // The turn's matrix once for the four corners (`rotateQuaternion`).
                    quaternionMatrix(particleRotation([rx, ry, -rz]), turned);
                    rotated = true;
                } else {
                    cos = Math.cos(-rz);
                    sin = Math.sin(-rz);
                }
            }
            const flipX = worked[at + W_FLIP_X] !== 0, flipY = worked[at + W_FLIP_Y] !== 0;
            const u0 = worked[at + W_UV], v0 = worked[at + W_UV + 1], u1 = worked[at + W_UV + 2], v1 = worked[at + W_UV + 3];
            const { right: r, up: u, forward: f } = axes;
            const r0 = r[0], r1 = r[1], r2 = r[2], up0 = u[0], up1 = u[1], up2 = u[2], f0 = f[0], f1 = f[1], f2 = f[2];
            // Unity gives a particle its colour in bytes.
            const red = Math.min(Math.max(worked[at + W_COLOR], 0), 1), green = Math.min(Math.max(worked[at + W_COLOR + 1], 0), 1);
            const blue = Math.min(Math.max(worked[at + W_COLOR + 2], 0), 1), alpha = Math.min(Math.max(worked[at + W_COLOR + 3], 0), 1);
            for (let corner = 0; corner < 4; corner++) {
                const right = corner === 1 || corner === 2, top = corner >= 2;
                const x = right ? x1 : x0, y = top ? y1 : y0;
                let c0: number, c1: number, c2 = 0;
                if (rotated) {
                    c0 = turned[0] * x + turned[3] * y + turned[6] * 0;
                    c1 = turned[1] * x + turned[4] * y + turned[7] * 0;
                    c2 = turned[2] * x + turned[5] * y + turned[8] * 0;
                } else {
                    c0 = x * cos - y * sin;
                    c1 = x * sin + y * cos;
                }
                const vertex = n * 4 + corner;
                const v = vertex * 3;
                const wx = cx0 + r0 * c0 + up0 * c1 + f0 * c2;
                const wy = cy0 + r1 * c0 + up1 * c1 + f1 * c2;
                const wz = cz0 + r2 * c0 + up2 * c1 + f2 * c2;
                positions[v] = wx;
                positions[v + 1] = wy;
                positions[v + 2] = wz;
                widen(wx, wy, wz);
                const c = vertex * 4;
                colors[c] = red;
                colors[c + 1] = green;
                colors[c + 2] = blue;
                colors[c + 3] = alpha;
                const t = vertex * 2;
                uvs[t] = right !== flipX ? u1 : u0;
                uvs[t + 1] = top !== flipY ? v1 : v0;
            }
        }
        const buffers = picture.draw!.buffers;
        buffers.update("in_POSITION0", positions, count * 12);
        buffers.update("in_COLOR0", colors, count * 16);
        buffers.update("in_TEXCOORD0", uvs, count * 8);
        buffers.drawnTriangles = count * 2;
    }

    /** Writes the meshes of `count` particles worked out, in the order `order`. */
    private writeMeshes(system: System, picture: Picture, count: number, order: readonly number[], eye: Eye, frame: Frame): void {
        const meshes = system.meshes;
        let vertices = 0, indexCount = 0, drawn = 0;
        for (; drawn < count; drawn++) {
            const mesh = meshes[worked[order[drawn] * STRIDE + W_MESH]];
            if (vertices + mesh.positions.length / 3 > MAX_MESH_VERTICES) break;
            vertices += mesh.positions.length / 3;
            indexCount += mesh.indices.length;
        }
        if (vertices > picture.vertexRoom || indexCount > picture.indexRoom) {
            const room = (needed: number, now: number, most: number): number => Math.max(needed, Math.min(now * 2, most));
            this.growMeshes(picture, room(vertices, picture.vertexRoom, MAX_MESH_VERTICES), room(indexCount, picture.indexRoom, MAX_MESH_VERTICES * 3));
        }
        const { positions, normals, colors, uvs, indices } = picture;
        const [pivotX, pivotY, pivotZ] = system.pivot;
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
            const m0 = meshMatrix[0], m1 = meshMatrix[1], m2 = meshMatrix[2], m3 = meshMatrix[3], m4 = meshMatrix[4], m5 = meshMatrix[5];
            const m6 = meshMatrix[6], m7 = meshMatrix[7], m8 = meshMatrix[8];
            const n0 = normalMatrix[0], n1 = normalMatrix[1], n2 = normalMatrix[2], n3 = normalMatrix[3], n4 = normalMatrix[4], n5 = normalMatrix[5];
            const n6 = normalMatrix[6], n7 = normalMatrix[7], n8 = normalMatrix[8];
            const cx = center[0], cy = center[1], cz = center[2], bx = -f[0], by = -f[1], bz = -f[2];
            for (let i = 0; i < count; i++) {
                const px = source[i * 3] + pivotX, py = source[i * 3 + 1] + pivotY, pz = source[i * 3 + 2] + pivotZ;
                const v = (base + i) * 3;
                const x = cx + m0 * px + m3 * py + m6 * pz;
                const y = cy + m1 * px + m4 * py + m7 * pz;
                const z = cz + m2 * px + m5 * py + m8 * pz;
                positions[v] = x;
                positions[v + 1] = y;
                positions[v + 2] = z;
                widen(x, y, z);
                if (sourceNormals) {
                    const nx = sourceNormals[i * 3], ny = sourceNormals[i * 3 + 1], nz = sourceNormals[i * 3 + 2];
                    normals[v] = n0 * nx + n3 * ny + n6 * nz;
                    normals[v + 1] = n1 * nx + n4 * ny + n7 * nz;
                    normals[v + 2] = n2 * nx + n5 * ny + n8 * nz;
                } else {
                    normals[v] = bx;
                    normals[v + 1] = by;
                    normals[v + 2] = bz;
                }
                const c = (base + i) * 4;
                if (sourceColors) {
                    colors[c] = cr * sourceColors[i * 4];
                    colors[c + 1] = cg * sourceColors[i * 4 + 1];
                    colors[c + 2] = cb * sourceColors[i * 4 + 2];
                    colors[c + 3] = ca * sourceColors[i * 4 + 3];
                } else {
                    colors[c] = cr;
                    colors[c + 1] = cg;
                    colors[c + 2] = cb;
                    colors[c + 3] = ca;
                }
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
        const buffers = picture.draw!.buffers;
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
        // What the clips give the last system worked out, whichever it was, is read again before it is used.
        forgetLiveParticleValues();
    }
}

/**
 * Joins each of `systems` to the systems its sub emitters name (`SubLink`), by the place of their
 * components (`byComponent`): those emit no particles on their own, as Unity has a sub emitter, but
 * those of the events of their parents' particles. A sub emitter that would make a loop is left out.
 * A parent's particles stay in its list after they die as long as what they emitted may live, so
 * that a frame sought to finds them (`MvParticleSystem.linger`).
 */
function linkSubEmitters(systems: readonly System[], byComponent: ReadonlyMap<number, System>, note: (what: string) => void): void {
    for (const parent of systems) {
        parent.spec.subEmitters.forEach((emitter, index) => {
            const child = byComponent.get(emitter.component);
            if (!child) {
                note("sub emitters of a system not drawn");
                return;
            }
            // Not into a loop: the child may not emit, below it, the parent.
            const below = (system: System): boolean => system === parent || system.links.some(link => below(link.child));
            if (below(child)) return;
            // Ribbons of each parent's particles apart are not made (`MvParticleTrail.splitByParent`): they join all of the child's.
            if (child.spec.trail?.splitByParent && !child.sources) note("ribbons split by their parents");
            child.sources ??= new Map();
            parent.links.push({ parent, child, index, emitter, spec: child.spec, ratio: 1 });
        });
    }
    settleLinks(systems);
}

/**
 * Gives each sub emitter its child's system as its events start it, and the seconds of its parent
 * in one of the child's, and each parent a linger as long as its children's particles may live, from
 * those emitted last up: after the systems are joined, and again where they are read anew.
 */
function settleLinks(systems: readonly System[]): void {
    const order = workOrder(systems);
    for (let i = order.length - 1; i >= 0; i--) {
        const parent = order[i];
        let linger = parent.spec.linger;
        for (const link of parent.links) {
            const child = link.child.spec;
            link.ratio = child.simulationSpeed > 0 ? parent.spec.simulationSpeed / child.simulationSpeed : 1;
            link.spec = subSystem(child, link.emitter.type);
            // One of a death or a collision bursts over its duration after the event.
            const after = (link.emitter.type === MV_SUB_BIRTH ? 0 : child.duration) + child.maxLifetime + child.linger;
            linger = Math.max(linger, after * link.ratio);
        }
        if (linger !== parent.spec.linger) parent.spec = { ...parent.spec, linger };
    }
}

/**
 * Whether the particles of a system take something of where its node has been, which a system
 * keeps (`System.emitterPath`): its particles stay in the world where it emitted them (and so
 * inherit its velocity, the only space Unity gives that in), its particles' sub emitters emit
 * where they were in the world at their events, it emits over the distance its node goes, its
 * particles live by its speed, or the trails of a system of its own space stay in the world. A sub
 * emitter's system keeps one for how it stood as each of its particles went (`SourceMotion`); the
 * rest it takes of its parent's particles.
 */
function needsPath(system: System): boolean {
    const spec = system.spec;
    if (system.sources !== null) return true;
    return spec.worldSpace || system.links.length > 0 || spec.rateOverDistance !== null || spec.lifetimeBySpeed !== null || spec.trail?.leftInWorld === true;
}

/**
 * Makes what a system keeps of where its node has been (`System.own`, `System.emitterPath`): its
 * node's poses for as long as its particles may live, at the slowest the clips play it, and, for
 * one that emits on its own at a rate over distance, what it emits so.
 */
function pathOf(system: System): void {
    const spec = system.spec;
    if (!needsPath(system)) {
        system.own = null;
        system.emitterPath = null;
        system.speedAt = 0;
        return;
    }
    // A sub emitter's system emits over the distance of its parents', not its own node's.
    system.own = system.sources === null && spec.rateOverDistance ? ownDistance() : null;
    const speed = spec.animation?.speed;
    let slowest = spec.simulationSpeed;
    if (speed) for (const value of speed) slowest = Math.min(slowest, value);
    const path = new MvEmitterPath(Math.min((spec.maxLifetime + spec.linger) / Math.max(slowest, 0.05), OWN_PATH_SECONDS) + MV_PARTICLE_CURVE_STEP * 2);
    system.emitterPath = path;
    system.speedAt = spec.lifetimeBySpeed ? (birth: number) => path.speedAt(birth) : 0;
}

/** How a system stands, for its path (`recordPath`). */
const pathFrame: Frame = { clipTime: 0, matrix: new Float64Array(16), rotation: new Float64Array(9), scale: new Float64Array(3), planes: undefined, emitter: undefined };

/** Keeps how the node of `system` stands now in Unity's world, at `time` since the clip started, in its path. The world matrices must be current. */
function recordPath(system: System, time: number): void {
    const { spec, seed } = system;
    frameOf(system.node, spec.scalingMode, pathFrame);
    system.emitterPath!.record(time, particleSystemTime(spec, seed, time), pathFrame.matrix);
}

/** The longest a node's places are kept for, and sought back over (`MvEmitterPath`). */
const OWN_PATH_SECONDS = 10;

/** The component a clip animates the fields of a particle system through, with the values `fields` stores. */
export function mvParticleSystemComponent(fields: unknown): MvComponent {
    const component = PARTICLE_SYSTEM.create();
    PARTICLE_SYSTEM.fields.forEach((name, i) => {
        const value = storedParticleField(fields, name);
        if (value !== undefined) component.values[i] = value;
    });
    return component;
}

/** `systems` in the order they are worked out: each after those that emit its particles, otherwise as they are. */
function workOrder(systems: readonly System[]): System[] {
    const parents = new Map<System, number>();
    for (const system of systems) for (const link of system.links) parents.set(link.child, (parents.get(link.child) ?? 0) + 1);
    const order = systems.filter(system => !parents.has(system));
    for (let i = 0; i < order.length; i++) {
        for (const link of order[i].links) {
            const left = parents.get(link.child)! - 1;
            parents.set(link.child, left);
            if (left === 0) order.push(link.child);
        }
    }
    return order;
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
/** The place of the node of a system whose ribbons hang from it, in Unity's world. */
const ribbonOrigin = new Float64Array(3);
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

/**
 * Forgets every particle of a system, for it to be worked out anew: time went back. The events of
 * its parents it was told of are forgotten before (`MvParticleSystems.draw`), as its parents tell it
 * of those of now before it is worked out.
 */
function forgetAll(system: System): void {
    system.alive.time = NaN;
    system.alive.count = 0;
    forget(system, NaN);
}

/** The particles a system works out in a frame (`MvParticleSystems.write`), with the seed of each one's random numbers, its key among the system's, and the event of a parent it was emitted at. */
const enlisted: MvParticle[] = [], enlistedSeeds: number[] = [], enlistedKeys: number[] = [], enlistedSources: (SubSource | null)[] = [];

/** Adds a particle to those of the frame, the `n`th; says how many there are then. */
function enlist(n: number, particle: MvParticle, seed: number, key: number, source: SubSource | null): number {
    enlisted[n] = particle;
    enlistedSeeds[n] = seed;
    enlistedKeys[n] = key;
    enlistedSources[n] = source;
    return n + 1;
}

/**
 * The effect's time at which the system of `system` is at its own time `time`: that since the
 * event of a parent `source` it emits for, or since it started playing, at the speeds the clips
 * give it, for one that emits on its own.
 */
function eventTime(system: System, source: SubSource | null, time: number): number {
    if (!source) return particleClipTime(system.spec, system.seed, time);
    const speed = system.spec.simulationSpeed;
    return source.start + time / (speed > 0 ? speed : 1);
}

/**
 * Whether none of the particles the sub emitter `link` emits from an event at the effect's time
 * `start`, its emission bound by `until` (`MvSubEmission.until`), can be alive at the effect's time
 * `time`: a particle lives no longer than its system's longest lifetime, its trail no longer than
 * its linger.
 */
function subDone(link: SubLink, start: number, until: number, time: number): boolean {
    const sub = link.spec;
    return (time - start) * sub.simulationSpeed > until + sub.maxLifetime + sub.linger + 1e-6;
}

/**
 * The particles the sub emitter `link` emits at the event `event` (-1 a birth, -2 a death, a
 * collision by its number) of the parent `particle` of key `parent`, at the effect's time `start`,
 * the parent `age` old then and alive until the age `end`; `birth` is the parent's record, for
 * one that emits over its life.
 */
function newSource(link: SubLink, parent: number, event: number, start: number, age: number, particle: MvParticle, end: number, birth: Birth | null): SubSource {
    const sub = link.spec, inherit = link.emitter.inherit;
    const over = link.emitter.type === MV_SUB_BIRTH;
    const bounds = subEmission();
    bounds.until = over ? end / link.ratio : sub.duration;
    bounds.ratio = link.ratio;
    bounds.age = age;
    bounds.lifetime = particle.lifetime;
    bounds.inheritLifetime = (inherit & MV_INHERIT_LIFETIME) !== 0;
    bounds.inheritDuration = (inherit & MV_INHERIT_DURATION) !== 0;
    bounds.loopAt = particle.loopTime * link.parent.spec.duration + age;
    bounds.loopLength = link.parent.spec.duration;
    const source: SubSource = {
        link, seed: subSeed(link.child.seed, parent, link.index, event), start, bounds, list: particleList(),
        distance: over && sub.rateOverDistance ? distanceEmission() : null, parent: subParent(), parentBirth: birth, born: particle.birth, generation: birth?.generation ?? 0, placeAt: null, motion: null,
    };
    if (source.distance) source.placeAt = (time, out) => { if (sourceParent(source, time, true)) out.set(source.parent.place); };
    return source;
}

const parentState = particleState();
const parentMatrix = new Float64Array(16);

/**
 * Brings the parent of `source` to how it was `time` seconds of the sub emitter's system after the
 * event (`MvSubSource.parent`): for one that emits over its parent's life, the parent worked out
 * at that age, a stepped one along a path of its own (`Birth.emitPath`, or `distancePath` for the
 * way it goes); for the others it stays as it was at the event. False where the parent is gone.
 */
function sourceParent(source: SubSource, time: number, distance = false): boolean {
    const birth = source.parentBirth;
    if (!birth) return true;
    if (birth.generation !== source.generation) return false;
    const parent = source.link.parent, spec = parent.spec;
    const path = spec.stepped ? (distance ? (birth.distancePath ??= particlePath(spec)) : (birth.emitPath ??= particlePath(spec))) : null;
    // Its colour, size and turn are worked out where its particles take them on; its place and velocity alone otherwise.
    const whole = !distance && (source.link.emitter.inherit & (MV_INHERIT_COLOR | MV_INHERIT_SIZE | MV_INHERIT_ROTATION)) !== 0;
    if (whole) particleAt(spec, birth.record, time * source.link.ratio, parent.frame, parentState, path);
    else particlePlace(spec, birth.record, time * source.link.ratio, parent.frame, parentState, path);
    // A parent that is itself a sub emitter's particle is taken as its system stands now: what its frame holds of its node's path is that of another event.
    parentOf(spec, parent.frame, parentState.position, parentState.velocity, parentState, source.parent, parent.sources ? null : source.born + time * source.link.ratio);
    return true;
}

/**
 * A parent particle of `spec` at `position` going at `velocity` in the space it is simulated in,
 * and otherwise as `state`, into `out`, in Unity's world. One of the system's own space is taken
 * to the world by how the system stood at its own time `own`, the time of the event, where its
 * node's path is kept (`MvParticleFrame.emitter`), so that what it emits is where it was then,
 * played or sought; otherwise (or for `own` null) as `frame` stands now.
 */
function parentOf(
    spec: MvParticleSystem, frame: Frame, position: ArrayLike<number>, velocity: ArrayLike<number>, state: MvParticleState, out: MvSubParent, own: number | null,
): void {
    for (let i = 0; i < 3; i++) {
        out.place[i] = position[i];
        out.velocity[i] = velocity[i];
    }
    if (!spec.worldSpace) {
        let m = frame.matrix;
        if (frame.emitter && own !== null) {
            frame.emitter.matrixAt(own, parentMatrix);
            m = parentMatrix;
        }
        transform(m, out.place, true);
        transform(m, out.velocity, false);
    }
    out.color.set(state.color);
    out.size.set(state.size);
    out.rotation.set(state.rotation);
}

/** Whether `node` and all above it are shown. */
function nodeShown(node: THREE.Object3D): boolean {
    for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return false;
    return true;
}

/**
 * A collision plane of the scene `scene` of `file` other than the system's (`MvCollisionPlane`):
 * its node of the path `path` where it stands in that scene, which nothing moves, as a node of
 * its own that hangs from nothing. Null where the file has no such node.
 */
function otherPlane(file: MvModelFile, scene: number, path: string): THREE.Object3D | null {
    const source = file.gltf.scenes[scene];
    if (!source) return null;
    const root = source.children[0] ?? source;
    const node = path === "" ? root : mvNodePaths(root).get(path);
    if (!node) return null;
    const plane = new THREE.Object3D();
    plane.matrixAutoUpdate = false;
    plane.matrixWorldAutoUpdate = false;
    // The scene as the file puts it together, without moving anything of it.
    const local = new THREE.Matrix4();
    for (let at: THREE.Object3D | null = node; at; at = at.parent) plane.matrixWorld.premultiply(local.compose(at.position, at.quaternion, at.scale));
    return plane;
}

/**
 * The planes of the collision module of `system` as they stand now, into `frame`
 * (`MvParticleFrame.planes`): each node's place and up, in Unity's world, taken into the space the
 * particles are simulated in. A plane not found keeps nothing out. A particle stepped on during
 * play meets the planes as they stood in each frame it was stepped in, and one stepped again from
 * its birth after a seek meets them as they stand in the frame sought to all the way: played and
 * sought, the particles collide alike only where the planes stand still in the space they are
 * simulated in.
 */
function planesOf(system: System, frame: Frame): void {
    const nodes = system.planes;
    if (nodes.length === 0) return;
    if (!frame.planes) frame.planes = new Float64Array(nodes.length * 4);
    const planes = frame.planes, m = frame.matrix;
    nodes.forEach((node, i) => {
        const at = i * 4;
        if (!node) {
            planes.set([0, 0, 0, -Infinity], at);
            return;
        }
        const e = node.matrixWorld.elements;
        // In Unity's world: x turned around.
        const px = -e[12], py = e[13], pz = e[14], ux = -e[4], uy = e[5], uz = e[6];
        let nx = ux, ny = uy, nz = uz, d = ux * px + uy * py + uz * pz;
        if (!system.spec.worldSpace) {
            // The normal into the system's space is the transpose of its matrix's, and the distance is from its origin.
            nx = m[0] * ux + m[1] * uy + m[2] * uz;
            ny = m[4] * ux + m[5] * uy + m[6] * uz;
            nz = m[8] * ux + m[9] * uy + m[10] * uz;
            d = ux * (px - m[12]) + uy * (py - m[13]) + uz * (pz - m[14]);
        }
        const length = mvHypot3(nx, ny, nz) || 1;
        planes[at] = nx / length;
        planes[at + 1] = ny / length;
        planes[at + 2] = nz / length;
        planes[at + 3] = d / length;
    });
}

/** Forgets what the particles a system no longer has were given, keeping the records for those it emits next. */
function forget(system: System, stamp: number): void {
    for (const [key, birth] of system.births) {
        if (birth.stamp === stamp) continue;
        system.births.delete(key);
        birth.key = NaN;
        system.free.push(birth);
    }
}

/** How a system stands in Unity's world as its scaling mode has it: the matrix of its space, its rotation, the scale of its particles' sizes, and where its node has been. */
interface Frame {
    /** The time since the effect's clip started, for what the clips animate of the system (`MvParticleFrame.clipTime`). */
    clipTime: number;
    matrix: Float64Array;
    rotation: Float64Array;
    scale: Float64Array;
    /** The planes of its collision module (`MvParticleFrame.planes`); undefined for none. */
    planes: Float64Array | undefined;
    /** Where its node has been (`MvParticleFrame.emitter`); undefined for one that keeps none. */
    emitter: MvEmitterMotion | undefined;
}

/** `v` (3 numbers) taken by the matrix `m` (16 numbers), in place: a place, or a direction, which does not move. */
function transform(m: Float64Array, v: Float64Array, place: boolean): void {
    const x = v[0], y = v[1], z = v[2];
    for (let row = 0; row < 3; row++) v[row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + (place ? m[12 + row] : 0);
}

/**
 * How the system of `node` stands in Unity's world. By the whole hierarchy its space is its
 * node's; by its own scale alone, that of its node with no scale but its own; by its shape alone,
 * that of its node unscaled.
 */
function frameOf(node: THREE.Object3D, scalingMode: number, out: Frame): Frame {
    const { matrix, rotation, scale } = out;
    const e = node.matrixWorld.elements;
    // The scene's matrix in Unity's world: x turned around on both sides.
    for (let i = 0; i < 16; i++) matrix[i] = e[i];
    for (let i = 1; i < 4; i++) {
        matrix[i] = -e[i];
        matrix[i * 4] = -e[i * 4];
    }
    for (let column = 0; column < 3; column++) {
        const length = mvHypot3(matrix[column * 4], matrix[column * 4 + 1], matrix[column * 4 + 2]) || 1;
        for (let row = 0; row < 3; row++) rotation[column * 3 + row] = matrix[column * 4 + row] / length;
        const own = scalingMode === MV_SCALING_HIERARCHY ? length : scalingMode === MV_SCALING_LOCAL ? Math.abs(node.scale.getComponent(column)) : 1;
        scale[column] = own;
        for (let row = 0; row < 3; row++) matrix[column * 4 + row] = rotation[column * 3 + row] * own;
    }
    return out;
}

/** Takes away what `picture` draws this frame. */
function clearPicture(picture: Picture): void {
    if (picture.draw) picture.draw.buffers.drawnTriangles = 0;
    if (picture.trailDraw) picture.trailDraw.buffers.drawnTriangles = 0;
}

/**
 * Whether the vertices of `system` are not the same for every camera that draws it: those of
 * squares, which face the camera or the way it looks, and are no larger than a part of the height
 * of its picture; those of trails, whose bands face it; and those of meshes that face it, or are
 * put in order by their distance from it. Meshes laid along the world, the system or the way they
 * move, in another order, are the same for all.
 */
function facesCamera(system: System): boolean {
    if (system.trailDraw || system.mode !== MODE_MESH) return true;
    return system.sortMode === SORT_DISTANCE || system.alignment === ALIGN_VIEW || system.alignment === ALIGN_FACING;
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
    const length = mvHypot3(x, y, z) || 1;
    out[0] = x / length;
    out[1] = y / length;
    out[2] = z / length;
    return out;
}

/** The axes of one that looks along `forward`, upright as far as it can be: Unity's `LookRotation`. */
function lookAlong(forward: ArrayLike<number>, out: Axes): Axes {
    const length = mvHypot3(forward[0], forward[1], forward[2]);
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
        const flat = mvHypot2(eye.forward[0], eye.forward[2]) > 1e-6;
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
            const length = mvHypot3(out.forward[0], out.forward[1], out.forward[2]) || 1;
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
    stretchSpeed = mvHypot3(velocity[0], velocity[1], velocity[2]);
    stretchSeen = 1;
    if (system.freeform) {
        const f = eye.forward;
        const along = velocity[0] * f[0] + velocity[1] * f[1] + velocity[2] * f[2];
        for (let i = 0; i < 3; i++) out.right[i] = velocity[i] - along * f[i];
        const across = mvHypot3(out.right[0], out.right[1], out.right[2]);
        stretchSeen = stretchSpeed > 1e-9 ? across / stretchSpeed : 0;
        out.forward.set(f);
    } else {
        out.right.set(velocity);
        for (let i = 0; i < 3; i++) out.forward[i] = center[i] - eye.place[i];
    }
    const length = mvHypot3(out.right[0], out.right[1], out.right[2]);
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
