/**
 * The textures of a player: those of the models, read once each from the published files, and the
 * ones Unity puts where a material has none.
 *
 * The project works in gamma space: a texture is used as stored, without conversion from sRGB.
 * Rows are turned upside down as they are read, so that a texture coordinate means what it means
 * in Unity, where the first row is the bottom one.
 *
 * A texture has smaller copies of itself only where its sampler reads them. A device may be
 * spared the largest textures (`maxSize`): a stage has many, and each takes nine times and more
 * of what its compressed form takes in the game.
 */
import type { MvLut } from "../core/postEffect.ts";
import type { Costume3dFile } from "@/types/costume3d";
import { fetchUnlessStalled } from "../../costume3d/request.ts";

/** How a texture is sampled: a sampler of a glTF file, in GL's numbers. */
export interface MvSampler {
    wrapS?: number;
    wrapT?: number;
    minFilter?: number;
    magFilter?: number;
}

/** A texture and what it holds, for the accounts of memory. */
export interface MvTexture {
    handle: WebGLTexture;
    width: number;
    height: number;
    /** The memory it takes, in bytes, with its smaller copies. */
    bytes: number;
}

type Request = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

/** The pixels of the textures Unity uses by name where a material has none, and of one with nothing on it (`clear`), which is the player's own. */
const BUILT_IN: Readonly<Record<string, readonly [number, number, number, number]>> = {
    white: [255, 255, 255, 255],
    black: [0, 0, 0, 255],
    gray: [128, 128, 128, 255],
    bump: [128, 128, 255, 128],
    red: [255, 0, 0, 255],
    clear: [0, 0, 0, 0],
};

/** The first bytes of a PNG file, and where its header says how wide and high the image is. */
const PNG_SIGNATURE = 0x89504e47;
const PNG_WIDTH = 16, PNG_HEIGHT = 20, PNG_HEADER = 24;

/** A colour look-up as post-processing reads it (`core/postEffect.ts`): the cube's texture, `size` texels a side. */
export interface MvLutTexture extends MvLut {
    readonly handle: WebGLTexture;
}

/** The size of the image of a PNG file, read from its header; null for any other file. */
async function pngSize(file: Blob): Promise<{ width: number; height: number } | null> {
    if (file.size < PNG_HEADER) return null;
    const header = new DataView(await file.slice(0, PNG_HEADER).arrayBuffer());
    return header.getUint32(0) === PNG_SIGNATURE ? { width: header.getUint32(PNG_WIDTH), height: header.getUint32(PNG_HEIGHT) } : null;
}

/** The textures of one context. */
export class MvTextures {
    /**
     * The longest side a texture is kept at, in pixels: a larger image is made smaller as it is
     * read, in its proportions. Set before the textures are read; without a limit by default.
     */
    maxSize = Infinity;
    private readonly gl: WebGL2RenderingContext;
    private readonly request: Request;
    private readonly builtIn = new Map<string, WebGLTexture>();
    private readonly loaded = new Map<string, Promise<MvTexture>>();
    private bytes = 0;

    constructor(gl: WebGL2RenderingContext, request: Request = (url, init) => fetchUnlessStalled(url, init)) {
        this.gl = gl;
        this.request = request;
        // Made now and not when a draw first asks: making one binds it, in the middle of what that draw has bound.
        for (const name of Object.keys(BUILT_IN)) this.named(name);
    }

    /** The memory the textures read so far take, in bytes, with their smaller copies. */
    get size(): number {
        return this.bytes;
    }

    /**
     * The texture Unity uses for a property whose default is `name`: `white`, `black`, `gray`,
     * `bump` or `red`; `clear` is one with nothing on it. Any other name, the empty one
     * included, is `gray`.
     */
    named(name: string): WebGLTexture {
        const key = name in BUILT_IN ? name : "gray";
        let texture = this.builtIn.get(key);
        if (!texture) {
            const gl = this.gl;
            texture = gl.createTexture() as WebGLTexture;
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(BUILT_IN[key]));
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            this.builtIn.set(key, texture);
        }
        return texture;
    }

    /**
     * The texture of an image file, sampled as `sampler` says. A file is read once for each way it
     * is sampled, whichever models name it; one that failed is read again on the next call.
     */
    load(file: Costume3dFile, sampler: MvSampler = {}, signal?: AbortSignal): Promise<MvTexture> {
        const key = `${file.sha256} ${sampler.wrapS ?? ""} ${sampler.wrapT ?? ""} ${sampler.minFilter ?? ""} ${sampler.magFilter ?? ""}`;
        let pending = this.loaded.get(key);
        if (!pending) {
            pending = this.read(file.url, sampler, signal);
            pending.catch(() => this.loaded.delete(key));
            this.loaded.set(key, pending);
        }
        return pending;
    }

    private async read(url: string, sampler: MvSampler, signal?: AbortSignal): Promise<MvTexture> {
        const response = await this.request(url, { signal });
        if (!response.ok) throw new Error(`${response.status} ${url}`);
        const file = await response.blob();
        const options: ImageBitmapOptions = { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" };
        const size = Number.isFinite(this.maxSize) ? await pngSize(file) : null;
        if (size && Math.max(size.width, size.height) > this.maxSize) {
            const scale = this.maxSize / Math.max(size.width, size.height);
            options.resizeWidth = Math.max(1, Math.round(size.width * scale));
            options.resizeHeight = Math.max(1, Math.round(size.height * scale));
            options.resizeQuality = "high";
        }
        const bitmap = await createImageBitmap(file, options);
        const gl = this.gl;
        const handle = gl.createTexture() as WebGLTexture;
        gl.bindTexture(gl.TEXTURE_2D, handle);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        const minFilter = sampler.minFilter ?? gl.LINEAR_MIPMAP_LINEAR;
        // The smaller copies are made only for a sampler that reads them.
        const copies = minFilter !== gl.NEAREST && minFilter !== gl.LINEAR;
        if (copies) gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, sampler.wrapS ?? gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, sampler.wrapT ?? gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, sampler.magFilter ?? gl.LINEAR);
        // Four bytes a pixel, and a third more for the smaller copies.
        const texture = { handle, width: bitmap.width, height: bitmap.height, bytes: Math.ceil(bitmap.width * bitmap.height * 4 * (copies ? 4 / 3 : 1)) };
        bitmap.close();
        this.bytes += texture.bytes;
        return texture;
    }

    /**
     * The texture of a colour look-up: a cube of `size` texels a side, four channels each, a
     * channel a half float where `half` and a byte otherwise. Its texels are asked for once for
     * each `key`, whoever names it; a read that failed is tried again on the next call. It is
     * released with the textures read from files.
     */
    cube(key: string, size: number, half: boolean, nearest: boolean, texels: () => Promise<ArrayBuffer>): Promise<MvTexture> {
        const name = `cube ${key} ${nearest ? "nearest" : ""}`;
        let pending = this.loaded.get(name);
        if (!pending) {
            pending = texels().then(data => {
                const gl = this.gl;
                const bytes = size ** 3 * (half ? 8 : 4);
                if (data.byteLength !== bytes) throw new Error(`mv_texture:cube ${key} has ${data.byteLength} bytes for ${bytes}`);
                const handle = gl.createTexture() as WebGLTexture;
                gl.bindTexture(gl.TEXTURE_3D, handle);
                if (half) gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, size, 0, gl.RGBA, gl.HALF_FLOAT, new Uint16Array(data));
                else gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data));
                const filter = nearest ? gl.NEAREST : gl.LINEAR;
                gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, filter);
                gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, filter);
                for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, side, gl.CLAMP_TO_EDGE);
                this.bytes += bytes;
                return { handle, width: size, height: size, bytes };
            });
            pending.catch(() => this.loaded.delete(name));
            this.loaded.set(name, pending);
        }
        return pending;
    }

    /**
     * Releases the textures read from files, each as soon as it is there; the ones Unity has by
     * name stay. Nothing may draw with them any more: a video that is taken off its stage leaves
     * its textures behind, and those of a stage are large.
     */
    release(): void {
        const forget = (texture: MvTexture): void => {
            this.gl.deleteTexture(texture.handle);
            this.bytes -= texture.bytes;
        };
        for (const pending of this.loaded.values()) pending.then(forget, () => undefined);
        this.loaded.clear();
    }

    /** Releases every texture. */
    dispose(): void {
        for (const texture of this.builtIn.values()) this.gl.deleteTexture(texture);
        this.builtIn.clear();
        for (const pending of this.loaded.values()) pending.then(texture => this.gl.deleteTexture(texture.handle), () => undefined);
        this.loaded.clear();
        this.bytes = 0;
    }
}
