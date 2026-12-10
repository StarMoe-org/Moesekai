/**
 * Reading a music video from a published exporter output: the documents of the forms
 * `music-video-data`, `music-video-timeline`, `music-video-effect` and `shader-program`, the clip
 * binaries of a timeline, the models and textures of a stage, of the effects and of what the
 * performers hold, and the shaders only the effects carry (sekai-exporter `docs/spec/music-video.md`,
 * `clip-binaries.md`, `shader-program.md`, `music-video-stage.md`, `music-video-effect.md`,
 * `music-video-item.md`).
 *
 * Assets are found through the reader of the costume pages (`Costume3dPublication`), which names
 * the version every file is read from, so a video and the models of its performers are of one
 * version. An asset that is not published reads as null: a video may lack a part, and a version
 * may lack a video. Anything else that keeps a document from being read is an error.
 */
import type { Costume3dAssetDocument, Costume3dComponent, Costume3dFile } from "@/types/costume3d";
import type { MvData, MvShaderDocument, MvTimelineDocument } from "@/types/mv";
import { fetchUnlessStalled } from "../costume3d/request.ts";
import { MvClip } from "./core/clipBinary.ts";
import { MV_FORMATS, MV_FORMS, MV_SCENE_COMPONENTS_VERSION, MvFormatError, mvDataAsset, mvEffectAsset, mvTimelineAsset } from "./core/config.ts";
import { mvMusicItemAsset, mvMusicItemDirectory } from "./core/musicItem.ts";

/**
 * What this reader needs of a published version; `Costume3dPublication` is one. `asset` rejects
 * with an error whose `reason` is `missing` for an asset that is not published.
 */
export interface MvAssetSource {
    asset(name: string): Promise<Costume3dAssetDocument>;
    file(asset: Costume3dAssetDocument, role: string): Costume3dFile | null;
    /** The names of the files in a directory of the version, a path ending in `/`; none for one that is not published. */
    files(directory: string): Promise<string[]>;
}

/** What an asset of a video cannot give: its conversion failed, it is of another form or version, or it lacks a file. */
export class MvDocumentError extends Error {
    readonly reason: "failed" | "format" | "missing";

    constructor(reason: "failed" | "format" | "missing", detail: string) {
        super(`mv_document:${reason}:${detail}`);
        this.reason = reason;
    }
}

export interface MvReadOptions {
    signal?: AbortSignal;
}

type Request = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

const MODEL_FORM = "costume-model";
/**
 * Where the assets of the game's client package are named: those it ships inside its package
 * instead of downloading them, such as the shaders of post-processing. They are published in the
 * client view of a server, apart from the versions of its downloads.
 */
export const MV_CLIENT_ASSETS = "player/";
/** The directory of the client view the shaders of post-processing are in, which names the version read. */
export const MV_CLIENT_SHADERS = "player/shaders/";
const ASSET_DOCUMENT = ".asset.json";
/** The members of an asset of the effects that hold the documents of the shaders only they carry, `shader/<n>`. */
const MV_OWN_SHADER = "shader/";

/** The music video documents of one published version. */
export class MvPublication {
    private readonly source: MvAssetSource;
    private readonly request: Request;
    private readonly openClient: () => Promise<MvAssetSource | null>;
    private client: Promise<MvAssetSource | null> | null = null;
    private readonly models = new Map<string, Promise<boolean>>();

    /**
     * Reads the assets of a version from `source`, and those of the client package (named under
     * `MV_CLIENT_ASSETS`) from the view `client` opens, once it is first needed; it gives null
     * where the client view is not published, and by default.
     */
    constructor(source: MvAssetSource, request: Request = (url, init) => fetchUnlessStalled(url, init), client: () => Promise<MvAssetSource | null> = async () => null) {
        this.source = source;
        this.request = request;
        this.openClient = client;
    }

    /** The view asset `name` is in; null for one of the client package where its view is not published. A failed open is tried again. */
    private view(name: string): Promise<MvAssetSource | null> {
        if (!name.startsWith(MV_CLIENT_ASSETS)) return Promise.resolve(this.source);
        if (!this.client) {
            const opening = this.openClient();
            opening.catch(() => {
                if (this.client === opening) this.client = null;
            });
            this.client = opening;
        }
        return this.client;
    }

    /** The document of asset `name`, or null when it is not published. */
    private async find(name: string): Promise<Costume3dAssetDocument | null> {
        const source = await this.view(name);
        if (!source) return null;
        try {
            return await source.asset(name);
        } catch (error) {
            if (error instanceof Error && (error as { reason?: unknown }).reason === "missing") return null;
            throw error;
        }
    }

    /** The document of asset `name` of `form`, or null when it is not published; refuses one that was not converted or is not of the form as this reader knows it. */
    private async document(name: string, form: string): Promise<Costume3dAssetDocument | null> {
        const asset = await this.find(name);
        if (!asset) return null;
        if (asset.error) throw new MvDocumentError("failed", `${name} ${asset.error.code}`);
        if (asset.form !== form || !MV_FORMS[form]?.includes(asset.form_version)) {
            throw new MvDocumentError("format", `${name} ${asset.form} ${asset.form_version}`);
        }
        return asset;
    }

    private async read(asset: Costume3dAssetDocument, role: string, options: MvReadOptions): Promise<Response> {
        const file = (await this.view(asset.name))?.file(asset, role) ?? null;
        if (!file) throw new MvDocumentError("missing", `${asset.name}#${role}`);
        const response = await this.request(file.url, { signal: options.signal });
        if (!response.ok) throw new Error(`${response.status} ${asset.name}#${role}`);
        return response;
    }

    /** A member that is a document of `format`, in the version this reader knows, or in `version`. */
    private async readDocument<T extends { format?: string; version?: number }>(
        asset: Costume3dAssetDocument, role: string, format: string, options: MvReadOptions, version = MV_FORMATS[format],
    ): Promise<T> {
        const document = await (await this.read(asset, role, options)).json() as T | null;
        if (!document || document.format !== format || document.version !== version) {
            throw new MvDocumentError("format", `${asset.name}#${role} ${document?.format} ${document?.version}`);
        }
        return document;
    }

    /** The size in bytes of a member, for a progress display; 0 when the asset has none of that role. */
    size(asset: Costume3dAssetDocument, role: string): number {
        return asset.members.find(member => member.role === role)?.size ?? 0;
    }

    /**
     * Whether `name` is a published model. A model whose conversion failed is not one; a model in
     * a version this site does not read is an error, as it is for the costume pages.
     */
    hasModel(name: string): Promise<boolean> {
        let pending = this.models.get(name);
        if (!pending) {
            pending = this.find(name).then(asset => asset !== null && !asset.error && asset.form === MODEL_FORM);
            pending.catch(() => this.models.delete(name));
            this.models.set(name, pending);
        }
        return pending;
    }

    /** Who performs video `mvId` and on which stage; null when the video is not published. */
    async data(mvId: number, options: MvReadOptions = {}): Promise<MvData | null> {
        const asset = await this.document(mvDataAsset(mvId), "music-video-data");
        if (!asset) return null;
        const data = await (await this.read(asset, "data", options)).json() as MvData | null;
        if (!data || typeof data !== "object" || !Array.isArray(data.characterInfos)) throw new MvFormatError("data", `${asset.name} has no characterInfos`);
        return data;
    }

    /** The asset of one part of video `mvId`; null when the video has no such part. */
    timelineAsset(mvId: number, part: string): Promise<Costume3dAssetDocument | null> {
        return this.document(mvTimelineAsset(mvId, part), "music-video-timeline");
    }

    /** The document of a timeline asset. */
    timeline(asset: Costume3dAssetDocument, options: MvReadOptions = {}): Promise<MvTimelineDocument> {
        return this.readDocument<MvTimelineDocument>(asset, "timeline", "music-video-timeline", options);
    }

    /** The asset of the effects of video `mvId`; null when the video has none, or they are not published. */
    effectAsset(mvId: number): Promise<Costume3dAssetDocument | null> {
        return this.document(mvEffectAsset(mvId), "music-video-effect");
    }

    /** The document of the effects' asset: a timeline. */
    effectTimeline(asset: Costume3dAssetDocument, options: MvReadOptions = {}): Promise<MvTimelineDocument> {
        return this.readDocument<MvTimelineDocument>(asset, "timeline", "music-video-effect", options);
    }

    /**
     * The scripts and other components of scene `scene` of the effects' model file
     * (`components/<scene>`); none for a scene without the member.
     */
    async sceneComponents(asset: Costume3dAssetDocument, scene: number, options: MvReadOptions = {}): Promise<Costume3dComponent[]> {
        const role = `components/${scene}`;
        if (!this.source.file(asset, role)) return [];
        type Document = { format?: string; version?: number; components: Costume3dComponent[] };
        return (await this.readDocument<Document>(asset, role, "components", options, MV_SCENE_COMPONENTS_VERSION)).components;
    }

    /** The clip a timeline's document names as `member` (`clip/<n>`). */
    async clip(asset: Costume3dAssetDocument, member: string, options: MvReadOptions = {}): Promise<MvClip> {
        return MvClip.parse(await (await this.read(asset, member, options)).arrayBuffer());
    }

    /** The bytes a timeline's document names as `member` (`bytes/<hash>`): what an object of the timeline holds that is not written out in the document. */
    async bytes(asset: Costume3dAssetDocument, member: string, options: MvReadOptions = {}): Promise<ArrayBuffer> {
        return (await this.read(asset, member, options)).arrayBuffer();
    }

    /** The `music-video-stage` asset `name`, a stage or a decoration; null when it is not published. */
    stageModel(name: string): Promise<Costume3dAssetDocument | null> {
        return this.document(name, "music-video-stage");
    }

    /** The `music-video-penlight` asset `name`, the penlights of a video; null when it is not published. */
    penlightModel(name: string): Promise<Costume3dAssetDocument | null> {
        return this.document(name, "music-video-penlight");
    }

    /** The `music-video-camera-decoration` asset `name`, what a video hangs before its camera; null when it is not published. */
    cameraDecorationModel(name: string): Promise<Costume3dAssetDocument | null> {
        return this.document(name, "music-video-camera-decoration");
    }

    /**
     * The `music-video-item` asset of item `id`, what a performer holds; null when it is not
     * published. The listing of the item's directory is asked first, which a version publishes
     * where it has the item's textures, so an item without its model costs no request that fails.
     */
    async musicItemModel(id: number): Promise<Costume3dAssetDocument | null> {
        const name = mvMusicItemAsset(id);
        const files = await this.source.files(mvMusicItemDirectory(id));
        if (!files.includes(`${name.slice(name.lastIndexOf("/") + 1)}${ASSET_DOCUMENT}`)) return null;
        return this.document(name, "music-video-item");
    }

    /** The file of the member `role` of an asset; null when it has none. */
    file(asset: Costume3dAssetDocument, role: string): Costume3dFile | null {
        return this.source.file(asset, role);
    }

    /** The scripts of a model its asset lists (`components`); none for a model without the member. */
    async components(asset: Costume3dAssetDocument, options: MvReadOptions = {}): Promise<Costume3dComponent[]> {
        if (!this.source.file(asset, "components")) return [];
        return (await this.readDocument<{ format?: string; version?: number; components: Costume3dComponent[] }>(asset, "components", "components", options)).components;
    }

    /**
     * The assets of a directory by the names of their files in lower case: the textures a video
     * replaces those of its stage by are found so, by the names of the textures they replace.
     */
    async assets(directory: string): Promise<Map<string, string>> {
        const found = new Map<string, string>();
        for (const file of await this.source.files(directory)) {
            if (file.endsWith(ASSET_DOCUMENT)) found.set(file.slice(0, -ASSET_DOCUMENT.length).toLowerCase(), `${directory}${file.slice(0, -ASSET_DOCUMENT.length)}`);
        }
        return found;
    }

    /** The image of the `texture` asset `name`; null when it is not published. */
    async image(name: string): Promise<Costume3dFile | null> {
        const asset = await this.document(name, "texture");
        return asset && ((await this.view(asset.name))?.file(asset, "image") ?? null);
    }

    /**
     * The `shader-program` document asset `asset` holds as its member `shader/<n>`: that of a
     * shader only the effects carry, which their materials name in `shaderProgram` (form
     * `music-video-effect` of version 2). Null for an asset without that member.
     */
    async ownShader(asset: Costume3dAssetDocument, n: number, options: MvReadOptions = {}): Promise<MvShaderDocument | null> {
        const role = `${MV_OWN_SHADER}${n}`;
        if (!(await this.view(asset.name))?.file(asset, role)) return null;
        return this.readDocument<MvShaderDocument>(asset, role, "shader-program", options);
    }

    /** The document of the `shader-program` asset `name`; null when it is not published. */
    async shader(name: string, options: MvReadOptions = {}): Promise<MvShaderDocument | null> {
        const asset = await this.document(name, "shader-program");
        return asset ? this.readDocument<MvShaderDocument>(asset, "shader", "shader-program", options) : null;
    }
}
