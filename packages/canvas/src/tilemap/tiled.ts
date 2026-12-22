/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import { type AssetBundle, loadAssets } from "../assets/bundle";
import { siblingUrl } from "../assets/url";
import type { ImageSource } from "../render/image-source";
import type { NormalsSource } from "../render/normal-map";
import { warnOnce } from "../render/paint";
import { fromBase64, inflate, toUint32 } from "./inflate";
import type { TileLayerOptions } from "./layer";
import type { MapObject } from "./objects";
import { Tilemap } from "./tilemap";
import { type TileProps, Tileset } from "./tileset";

// ── the parts of Tiled's JSON this reads ─────────────────────────────────────────────────────────────

/** A custom property of Tiled. */
export interface TiledProperty {
    name: string;
    type?: string;
    value: unknown;
}

export interface TiledObjectData {
    id: number;
    name?: string;
    type?: string;
    class?: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
    rotation?: number;
    visible?: boolean;
    gid?: number;
    point?: boolean;
    ellipse?: boolean;
    polygon?: { x: number; y: number }[];
    polyline?: { x: number; y: number }[];
    text?: unknown;
    properties?: TiledProperty[];
}

export interface TiledChunkData {
    x: number;
    y: number;
    width: number;
    height: number;
    data: number[] | string;
}

export interface TiledLayerData {
    type: "tilelayer" | "objectgroup" | "group" | "imagelayer";
    name: string;
    visible?: boolean;
    opacity?: number;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    offsetx?: number;
    offsety?: number;
    parallaxx?: number;
    parallaxy?: number;
    tintcolor?: string;
    data?: number[] | string;
    encoding?: "csv" | "base64";
    compression?: "" | "gzip" | "zlib" | "zstd";
    chunks?: TiledChunkData[];
    objects?: TiledObjectData[];
    layers?: TiledLayerData[];
    properties?: TiledProperty[];
}

export interface TiledTileData {
    id: number;
    type?: string;
    class?: string;
    animation?: { tileid: number; duration: number }[];
    objectgroup?: { objects?: TiledObjectData[] };
    properties?: TiledProperty[];
}

/** A tileset, embedded in the map or in a `.tsj` file. */
export interface TiledTilesetData {
    name?: string;
    image?: string;
    tilewidth: number;
    tileheight: number;
    tilecount?: number;
    columns?: number;
    margin?: number;
    spacing?: number;
    tiles?: TiledTileData[];
    properties?: TiledProperty[];
}

export interface TiledMapData {
    type?: string;
    orientation?: string;
    width: number;
    height: number;
    tilewidth: number;
    tileheight: number;
    infinite?: boolean;
    layers: TiledLayerData[];
    tilesets: (TiledTilesetData & { firstgid: number; source?: string })[];
    properties?: TiledProperty[];
}

// ── what it makes ────────────────────────────────────────────────────────────────────────────────────

/** A Tiled map, imported. */
export interface TiledResult {
    /** The tile layers, in Tiled's order (the groups flattened: `"group/layer"`). */
    tilemap: Tilemap;
    tilesets: Tileset[];
    /** What the object layers hold, as data: see {@link spawnObjects}. */
    objects: MapObject[];
    /** The custom properties of the map. */
    properties: Record<string, unknown>;
    /** The cells that hold tiles, in the map's own tile units: the map's size, or what an infinite map filled. */
    bounds: { column: number; row: number; width: number; height: number };
}

export interface ParseTiledOptions {
    /** Where the map is, so that the paths in it can be found beside it. Default: none, the paths are used as written. */
    url?: string;
    /** The `.tsj` files the map names in `source`, by their address (`siblingUrl(url, source)`). */
    tilesets?: Readonly<Record<string, TiledTilesetData>>;
    /** The pictures of the tilesets, by their address (`siblingUrl(file, image)`, `file` being the map or the `.tsj`). */
    images: Readonly<Record<string, ImageSource>>;
    /** Passed to {@link Tileset.grid}. */
    extrude?: number;
    /**
     * The normal maps of the tilesets, by the tileset's name: they replace the tileset's property `normals`, which
     * is otherwise looked up in `images` (`siblingUrl(file, value)`).
     */
    normals?: Readonly<Record<string, ImageSource>>;
}

/** A tile is solid for `spawnTileColliders` when its property `solid` is true, or when its collision shape is the whole tile. */
function isSolid(tile: TiledTileData, props: Record<string, unknown>, width: number, height: number): boolean {
    if (props.solid !== undefined) {
        return props.solid === true;
    }

    const shapes = tile.objectgroup?.objects ?? [];

    if (shapes.length === 0) {
        return false;
    }

    const whole = shapes.some(
        o =>
            !o.polygon
            && !o.polyline
            && !o.ellipse
            && !o.point
            && o.x <= 0.5
            && o.y <= 0.5
            && (o.width ?? 0) >= width - 0.5
            && (o.height ?? 0) >= height - 0.5,
    );

    if (!whole) {
        warnOnce(
            "tiled:shape",
            "a tile has a collision shape that is not the whole tile (a slope, a ledge): it is not solid. Set its property solid to say otherwise.",
        );
    }

    return whole;
}

/** Tiled's list of properties, as an object. */
export function propertiesOf(list: readonly TiledProperty[] | undefined): Record<string, unknown> {
    const out: Record<string, unknown> = {};

    for (const property of list ?? []) {
        out[property.name] = property.value;
    }

    return out;
}

function tilesetOf(data: TiledTilesetData & { firstgid: number }, file: string, options: ParseTiledOptions): Tileset {
    if (!data.image) {
        throw new Error(
            `parseTiled: the tileset "${data.name ?? "?"}" is a collection of images, which is not supported: export it as one picture`,
        );
    }

    const address = siblingUrl(file, data.image);
    const image = options.images[address];

    if (!image) {
        throw new Error(`parseTiled: the picture ${address} of the tileset "${data.name ?? "?"}" was not given`);
    }

    const tiles: Record<number, TileProps> = {};
    const normals = normalsOf(data, file, options);

    for (const tile of data.tiles ?? []) {
        const properties = propertiesOf(tile.properties);
        const kind = tile.class ?? tile.type;

        if (kind) {
            properties.class = kind;
        }

        const props: TileProps = { properties };

        if (isSolid(tile, properties, data.tilewidth, data.tileheight)) {
            props.solid = true;
        }

        if (tile.animation && tile.animation.length > 0) {
            props.animation = tile.animation.map(frame => ({ tile: frame.tileid, duration: frame.duration / 1000 }));
        }

        tiles[tile.id] = props;
    }

    return Tileset.grid(image, {
        tileWidth: data.tilewidth,
        tileHeight: data.tileheight,
        firstGid: data.firstgid,
        ...(data.margin ? { margin: data.margin } : {}),
        ...(data.spacing ? { spacing: data.spacing } : {}),
        ...(data.tilecount ? { count: data.tilecount } : {}),
        ...(options.extrude ? { extrude: options.extrude } : {}),
        ...(normals ? { normals } : {}),
        tiles,
    });
}

/** The property `normals` of a tileset (a file, relative to the file of the tileset), if it has one. */
function normalsProperty(data: TiledTilesetData): string | undefined {
    const value = data.properties?.find(property => property.name === "normals")?.value;
    return typeof value === "string" && value !== "" ? value : undefined;
}

/** The normal map of a tileset: the one given by its name, or the picture its property `normals` names. */
function normalsOf(data: TiledTilesetData, file: string, options: ParseTiledOptions): ImageSource | undefined {
    const given = options.normals?.[data.name ?? ""];

    if (given) {
        return given;
    }

    const property = normalsProperty(data);

    if (property === undefined) {
        return undefined;
    }

    const address = siblingUrl(file, property);
    const image = options.images[address];

    if (!image) {
        warnOnce(
            `tiled:normals:${address}`,
            `parseTiled: the normal map ${address} of the tileset "${data.name ?? "?"}" was not given: drawn without it.`,
        );
    }

    return image;
}

/** The ids of a layer's `data`: an array, or base64 (compressed or not). */
async function idsOf(data: number[] | string, layer: TiledLayerData): Promise<ArrayLike<number>> {
    if (Array.isArray(data)) {
        return data;
    }

    let bytes = fromBase64(data);

    if (layer.compression === "zstd") {
        throw new Error(
            `parseTiled: the layer "${layer.name}" is compressed with zstd, which the browser cannot read: in Tiled, set the map's Tile Layer Format to "Base64 (zlib)", "Base64 (gzip)" or "CSV"`,
        );
    }

    if (layer.compression === "gzip" || layer.compression === "zlib") {
        bytes = await inflate(bytes, layer.compression);
    }

    return toUint32(bytes);
}

/** `#aarrggbb` or `#rrggbb` of Tiled, as a CSS color (the alpha is dropped). */
function tintOf(color: string | undefined): string | undefined {
    if (!color) {
        return undefined;
    }

    const hex = color.replace("#", "");
    return `#${hex.length === 8 ? hex.slice(2) : hex}`;
}

/** An object of Tiled, as data in world units. */
function objectOf(o: TiledObjectData, layer: string): MapObject {
    const turn = ((o.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const width = o.width ?? 0;
    const height = o.height ?? 0;
    const properties = propertiesOf(o.properties);
    const base = {
        id: o.id,
        name: o.name ?? "",
        type: o.class ?? o.type ?? "",
        rotation: -turn,
        visible: o.visible ?? true,
        layer,
        properties,
    };

    if (o.point || o.polygon || o.polyline) {
        const points = (o.polygon ?? o.polyline)?.map(p => ({ x: p.x, y: -p.y }));
        let shape: MapObject["shape"] = "polyline";

        if (o.point) {
            shape = "point";
        } else if (o.polygon) {
            shape = "polygon";
        }

        return { ...base, x: o.x, y: -o.y, width: 0, height: 0, shape, ...(points ? { points } : {}) };
    }

    // a tile object turns around its bottom-left corner, any other around its top-left one
    const tile = o.gid !== undefined;
    const dx = width / 2;
    const dy = tile ? -height / 2 : height / 2;
    const cx = o.x + dx * cos - dy * sin;
    const cy = o.y + dx * sin + dy * cos;
    let shape: MapObject["shape"] = "rect";

    if (tile) {
        shape = "tile";
    } else if (o.ellipse) {
        shape = "ellipse";
    } else if (o.text) {
        shape = "text";
    }

    return { ...base, x: cx, y: -cy, width, height, shape, ...(o.gid === undefined ? {} : { tile: o.gid >>> 0 }) };
}

/** The layers a group holds, flat, with the group's opacity, visibility and parallax folded in. */
function flatten(
    layers: readonly TiledLayerData[],
    prefix = "",
    inherit = { opacity: 1, visible: true, px: 1, py: 1 },
): TiledLayerData[] {
    const out: TiledLayerData[] = [];

    for (const layer of layers) {
        const name = prefix + layer.name;
        const state = {
            opacity: inherit.opacity * (layer.opacity ?? 1),
            visible: inherit.visible && (layer.visible ?? true),
            px: inherit.px * (layer.parallaxx ?? 1),
            py: inherit.py * (layer.parallaxy ?? 1),
        };

        if (layer.type === "group") {
            out.push(...flatten(layer.layers ?? [], `${name}/`, state));
        } else {
            out.push({
                ...layer,
                name,
                opacity: state.opacity,
                visible: state.visible,
                parallaxx: state.px,
                parallaxy: state.py,
            });
        }
    }

    return out;
}

/**
 * Makes a {@link Tilemap} of a Tiled map (the JSON export, `.tmj`): orthogonal maps, finite or infinite, tile
 * layers (CSV, or base64 with gzip or zlib), object layers, groups, animated tiles, custom properties,
 * embedded or external (`.tsj`) tilesets. Everything it needs is given: see {@link loadTiled} to read it from files.
 */
export async function parseTiled(map: TiledMapData, options: ParseTiledOptions): Promise<TiledResult> {
    const orientation = map.orientation ?? "orthogonal";

    if (orientation !== "orthogonal") {
        throw new Error(`parseTiled: ${orientation} maps are not supported, only orthogonal ones`);
    }

    const url = options.url ?? "";
    const tilesets = map.tilesets.map(entry => {
        if (!entry.source) {
            return tilesetOf(entry, url, options);
        }

        const file = siblingUrl(url, entry.source);
        const data = options.tilesets?.[file];

        if (!data) {
            throw new Error(`parseTiled: the tileset ${file} was not given`);
        }

        return tilesetOf({ ...data, firstgid: entry.firstgid }, file, options);
    });
    const tilemap = new Tilemap({ tileWidth: map.tilewidth, tileHeight: map.tileheight, tilesets });
    const objects: MapObject[] = [];
    const bounds = { minColumn: Infinity, minRow: Infinity, maxColumn: -Infinity, maxRow: -Infinity };
    const used = new Set<string>();
    let order = 0;

    for (const layer of flatten(map.layers)) {
        if (layer.type === "imagelayer") {
            warnOnce(
                "tiled:image-layer",
                "image layers of Tiled are not drawn: bake the picture into a tile layer or draw it yourself.",
            );
            continue;
        }

        if (layer.type === "objectgroup") {
            for (const object of layer.objects ?? []) {
                objects.push(objectOf(object, layer.name));
            }

            continue;
        }

        if (layer.offsetx || layer.offsety) {
            warnOnce("tiled:offset", "the offset of a Tiled layer is not supported: it is drawn without it.");
        }

        let name = layer.name;

        for (let n = 2; used.has(name); n++) {
            name = `${layer.name} ${n}`;
        }

        used.add(name);
        const tint = tintOf(layer.tintcolor);
        const options2: TileLayerOptions = {
            opacity: layer.opacity ?? 1,
            visible: layer.visible ?? true,
            parallax: { x: layer.parallaxx ?? 1, y: layer.parallaxy ?? 1 },
            order: order++,
            ...(tint ? { tint } : {}),
        };
        const target = tilemap.layer(name, options2);
        const regions = layer.chunks
            ? layer.chunks.map(chunk => ({ column: chunk.x, row: chunk.y, width: chunk.width, data: chunk.data }))
            : [{ column: layer.x ?? 0, row: layer.y ?? 0, width: layer.width ?? map.width, data: layer.data ?? [] }];

        for (const region of regions) {
            const ids = await idsOf(region.data, layer);

            for (let i = 0; i < ids.length; i++) {
                const id = (ids[i] as number) >>> 0;

                if (id === 0) {
                    continue;
                }

                const column = region.column + (i % region.width);
                const row = region.row + Math.floor(i / region.width);
                target.set(column, row, id);
                bounds.minColumn = Math.min(bounds.minColumn, column);
                bounds.minRow = Math.min(bounds.minRow, row);
                bounds.maxColumn = Math.max(bounds.maxColumn, column);
                bounds.maxRow = Math.max(bounds.maxRow, row);
            }
        }
    }

    let area = { column: 0, row: 0, width: map.width, height: map.height };

    if (map.infinite && bounds.minColumn <= bounds.maxColumn) {
        area = {
            column: bounds.minColumn,
            row: bounds.minRow,
            width: bounds.maxColumn - bounds.minColumn + 1,
            height: bounds.maxRow - bounds.minRow + 1,
        };
    }

    return { tilemap, tilesets, objects, properties: propertiesOf(map.properties), bounds: area };
}

/** Warns once for each name given to `normals` that no tileset has: a typo would leave the tiles flat. */
export function warnUnknownTilesets(caller: string, given: readonly string[], names: readonly string[]): void {
    for (const name of given) {
        if (!names.includes(name)) {
            warnOnce(
                `${caller}:normals:${name}`,
                `${caller}: normals are given for the tileset "${name}", which the map does not have (${names.join(", ")}).`,
            );
        }
    }
}

export interface LoadTiledOptions {
    /** Passed to {@link Tileset.grid}: an edge copied around each tile, against seams at a fractional zoom. */
    extrude?: number;
    /**
     * Normal maps by the tileset's name, in place of its property `normals`: a file (relative to the map), or a
     * function that makes it from the tileset's picture, given the size of its tiles:
     * `{ meadow: (image, tile) => normalFromAlphaAsync(image, { bevel: 2, cells: tile }) }`.
     */
    normals?: Readonly<Record<string, NormalsSource>>;
}

async function fetchJson<T>(url: string): Promise<T> {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`loadTiled: ${url} failed: ${response.status} ${response.statusText}`);
    }

    return (await response.json()) as T;
}

/**
 * Loads a Tiled map (`.tmj`) with what it names: the external tilesets (`.tsj`) and the pictures, found beside
 * the file that names them. The pictures go through the cache of {@link loadAssets}. A tileset whose custom property
 * `normals` (a file) names its normal map gets it, for the lights of `lighting()`: see `normalMap()`.
 * ```
 * const { tilemap, objects } = await loadTiled("./levels/one.tmj");
 * ```
 */
export async function loadTiled(url: string, options: LoadTiledOptions = {}): Promise<TiledResult> {
    const map = await fetchJson<TiledMapData>(url);
    const external: Record<string, TiledTilesetData> = {};
    const files: { tileset: TiledTilesetData; file: string }[] = [];

    await Promise.all(
        map.tilesets.map(async entry => {
            if (entry.source) {
                const file = siblingUrl(url, entry.source);
                const data = await fetchJson<TiledTilesetData>(file);
                external[file] = data;
                files.push({ tileset: data, file });
            } else {
                files.push({ tileset: entry, file: url });
            }
        }),
    );

    const manifest: Record<string, { url: string; type: "image" }> = {};
    /** The address of the normal maps given as files, by tileset name. */
    const normalFiles: Record<string, string> = {};

    const add = (address: string): void => {
        manifest[address] = { url: address, type: "image" };
    };

    for (const { tileset, file } of files) {
        if (tileset.image) {
            add(siblingUrl(file, tileset.image));
        }

        const name = tileset.name ?? "";
        const given = options.normals?.[name];
        const property = normalsProperty(tileset);

        if (typeof given === "string") {
            const address = siblingUrl(url, given);
            normalFiles[name] = address;
            add(address);
        } else if (given === undefined && property !== undefined) {
            add(siblingUrl(file, property));
        }
    }

    const loaded = (await (loadAssets(manifest) as AssetBundle<Record<string, ImageSource>>)) as Record<
        string,
        ImageSource
    >;
    const normals: Record<string, ImageSource> = {};
    warnUnknownTilesets(
        "loadTiled",
        Object.keys(options.normals ?? {}),
        files.map(({ tileset }) => tileset.name ?? ""),
    );

    for (const { tileset, file } of files) {
        const name = tileset.name ?? "";
        const given = options.normals?.[name];

        if (typeof given === "string") {
            normals[name] = loaded[normalFiles[name] as string] as ImageSource;
        } else if (given !== undefined && tileset.image) {
            const image = loaded[siblingUrl(file, tileset.image)] as ImageSource;
            normals[name] = await given(image, { width: tileset.tilewidth, height: tileset.tileheight });
        }
    }

    return parseTiled(map, {
        url,
        tilesets: external,
        images: loaded,
        ...(options.extrude ? { extrude: options.extrude } : {}),
        normals,
    });
}
