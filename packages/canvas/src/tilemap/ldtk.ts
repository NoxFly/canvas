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
import type { TileLayer } from "./layer";
import type { MapObject } from "./objects";
import { warnUnknownTilesets } from "./tiled";
import { Tilemap } from "./tilemap";
import { FLIP_H, FLIP_V, type TileProps, Tileset } from "./tileset";

// ── the parts of LDtk's JSON this reads ──────────────────────────────────────────────────────────────

export interface LdtkField {
    __identifier: string;
    __type: string;
    __value: unknown;
}

export interface LdtkEntityData {
    __identifier: string;
    __pivot?: [number, number];
    __tags?: string[];
    iid: string;
    px: [number, number];
    width: number;
    height: number;
    fieldInstances?: LdtkField[];
}

export interface LdtkTileData {
    /** Pixels of the tile in the layer. */
    px: [number, number];
    /** The tile's number in its tileset. */
    t: number;
    /** 0: as it is, 1: flipped horizontally, 2: vertically, 3: both. */
    f: number;
    /** Opacity, 0 to 1. */
    a?: number;
}

export interface LdtkLayerData {
    __identifier: string;
    __type: "IntGrid" | "Entities" | "Tiles" | "AutoLayer";
    __cWid: number;
    __cHei: number;
    __gridSize: number;
    __opacity?: number;
    __pxTotalOffsetX?: number;
    __pxTotalOffsetY?: number;
    __tilesetDefUid?: number | null;
    visible?: boolean;
    intGridCsv?: number[];
    gridTiles?: LdtkTileData[];
    autoLayerTiles?: LdtkTileData[];
    entityInstances?: LdtkEntityData[];
}

export interface LdtkLevelData {
    identifier: string;
    pxWid: number;
    pxHei: number;
    __bgColor?: string;
    externalRelPath?: string | null;
    /** `null` when the level is in its own file (`externalRelPath`). */
    layerInstances?: LdtkLayerData[] | null;
    fieldInstances?: LdtkField[];
}

export interface LdtkTilesetDef {
    uid: number;
    identifier: string;
    /** `null` for the tileset of LDtk's own icons. */
    relPath?: string | null;
    pxWid: number;
    pxHei: number;
    tileGridSize: number;
    spacing?: number;
    padding?: number;
    customData?: { tileId: number; data: string }[];
    enumTags?: { enumValueId: string; tileIds: number[] }[];
}

export interface LdtkProjectData {
    levels: LdtkLevelData[];
    defs: { tilesets: LdtkTilesetDef[] };
}

// ── what it makes ────────────────────────────────────────────────────────────────────────────────────

/** A level of an LDtk project, imported. */
export interface LdtkLevel {
    name: string;
    /**
     * The tile layers and the auto-layers, drawn as LDtk computed them, in LDtk's order. A cell that holds
     * several tiles uses `"name"`, then `"name (2)"` above it. An IntGrid layer is one more layer, hidden, whose
     * ids are the values of its cells: `tileColliders(level.tilemap.layer("Collisions"), { solid: id => id === 1 })`.
     */
    tilemap: Tilemap;
    tilesets: Tileset[];
    /** The entities of the entity layers, as data: see {@link spawnObjects}. */
    entities: MapObject[];
    /** The fields of the level. */
    properties: Record<string, unknown>;
    /** The size of the level, in world units. */
    width: number;
    height: number;
    /** The level's background color, as a CSS color. */
    background: string | undefined;
}

export interface LdtkTile {
    /** The enum tags LDtk gives the tile. */
    tags: string[];
    /** The tile's custom data. */
    data: string | undefined;
}

export interface ParseLdtkOptions {
    /** Where the project is, so that its pictures are found beside it. */
    url?: string;
    /** The pictures of the tilesets, by their address (`siblingUrl(url, relPath)`). */
    images: Readonly<Record<string, ImageSource>>;
    /** Reads a level kept in its own file (`externalRelPath`), when it is asked for. */
    loadLevel?: (path: string) => Promise<LdtkLevelData>;
    /** Which tiles are solid. Default: the tiles that carry the enum tag `solid` (any case), or the custom data `solid`. */
    solid?: (tile: LdtkTile) => boolean;
    /** Passed to {@link Tileset.grid}. */
    extrude?: number;
    /** The normal maps of the tilesets, by the tileset's identifier: LDtk has no property on a tileset to name one. */
    normals?: Readonly<Record<string, ImageSource>>;
}

/** An LDtk project: its tilesets are read at once, its levels when they are asked for. */
export interface LdtkProject {
    /** The names of the levels, in the project's order. */
    readonly levels: readonly string[];
    readonly tilesets: readonly Tileset[];
    /** A level, made anew at each call (an external one is read the first time). */
    level(name: string): Promise<LdtkLevel>;
}

function defaultSolid(tile: LdtkTile): boolean {
    return tile.data === "solid" || tile.tags.some(tag => tag.toLowerCase() === "solid");
}

function fieldsOf(fields: readonly LdtkField[] | undefined, grid: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};

    const point = (value: unknown): unknown => {
        const p = value as { cx: number; cy: number } | null;
        return p ? { x: (p.cx + 0.5) * grid, y: -(p.cy + 0.5) * grid } : null;
    };

    for (const field of fields ?? []) {
        if (field.__type === "Point") {
            out[field.__identifier] = point(field.__value);
        } else if (field.__type === "Array<Point>") {
            out[field.__identifier] = ((field.__value as unknown[]) ?? []).map(point);
        } else {
            out[field.__identifier] = field.__value;
        }
    }

    return out;
}

function entityOf(entity: LdtkEntityData, layer: string, grid: number): MapObject {
    const pivot = entity.__pivot ?? [0, 0];
    const properties = fieldsOf(entity.fieldInstances, grid);
    const name = properties.name;
    return {
        id: entity.iid,
        name: typeof name === "string" ? name : entity.__identifier,
        type: entity.__identifier,
        x: entity.px[0] + (0.5 - pivot[0]) * entity.width,
        y: -(entity.px[1] + (0.5 - pivot[1]) * entity.height),
        width: entity.width,
        height: entity.height,
        rotation: 0,
        shape: "rect",
        visible: true,
        layer,
        properties,
    };
}

/** The ids of a layer's tiles, one list per level of stacking: LDtk may put several tiles in a cell. */
function stacks(
    tiles: readonly LdtkTileData[],
    grid: number,
): Map<number, { column: number; row: number; tile: LdtkTileData }[]> {
    const seen = new Map<string, number>();
    const out = new Map<number, { column: number; row: number; tile: LdtkTileData }[]>();

    for (const tile of tiles) {
        const column = Math.floor(tile.px[0] / grid);
        const row = Math.floor(tile.px[1] / grid);
        const key = `${column},${row}`;
        const depth = seen.get(key) ?? 0;
        seen.set(key, depth + 1);
        const list = out.get(depth) ?? [];
        list.push({ column, row, tile });
        out.set(depth, list);
    }

    return out;
}

/**
 * Reads an LDtk project (`.ldtk`). The tilesets are made now; `level(name)` makes the {@link LdtkLevel}, reading
 * an external level (`.ldtkl`) through `loadLevel` the first time. See {@link loadLdtk} to read it from files.
 */
export function parseLdtk(project: LdtkProjectData, options: ParseLdtkOptions): LdtkProject {
    const url = options.url ?? "";
    const solid = options.solid ?? defaultSolid;
    const byUid = new Map<number, Tileset>();
    const tilesets: Tileset[] = [];
    let firstGid = 1;

    for (const def of project.defs.tilesets) {
        if (!def.relPath) {
            continue;
        }

        const address = siblingUrl(url, def.relPath);
        const image = options.images[address];

        if (!image) {
            throw new Error(`parseLdtk: the picture ${address} of the tileset "${def.identifier}" was not given`);
        }

        const tiles: Record<number, TileProps> = {};
        const info = new Map<number, LdtkTile>();
        const normals = options.normals?.[def.identifier];

        for (const { enumValueId, tileIds } of def.enumTags ?? []) {
            for (const id of tileIds) {
                const entry = info.get(id) ?? { tags: [], data: undefined };
                entry.tags.push(enumValueId);
                info.set(id, entry);
            }
        }

        for (const { tileId, data } of def.customData ?? []) {
            const entry = info.get(tileId) ?? { tags: [], data: undefined };
            entry.data = data;
            info.set(tileId, entry);
        }

        for (const [id, entry] of info) {
            const props: TileProps = {
                properties: { tags: entry.tags, ...(entry.data === undefined ? {} : { data: entry.data }) },
            };

            if (solid(entry)) {
                props.solid = true;
            }

            tiles[id] = props;
        }

        const tileset = Tileset.grid(image, {
            tileWidth: def.tileGridSize,
            tileHeight: def.tileGridSize,
            firstGid,
            ...(def.padding ? { margin: def.padding } : {}),
            ...(def.spacing ? { spacing: def.spacing } : {}),
            ...(options.extrude ? { extrude: options.extrude } : {}),
            ...(normals ? { normals } : {}),
            tiles,
        });
        firstGid += tileset.count;
        byUid.set(def.uid, tileset);
        tilesets.push(tileset);
    }

    const build = (data: LdtkLevelData): LdtkLevel => {
        const layers = [...(data.layerInstances ?? [])].reverse();
        const first = layers.find(layer => layer.__type !== "Entities");
        const grid = first?.__gridSize ?? 16;
        const tilemap = new Tilemap({ tileWidth: grid, tileHeight: grid, tilesets });
        const entities: MapObject[] = [];
        let order = 0;

        for (const layer of layers) {
            const name = layer.__identifier;

            if (layer.__type === "Entities") {
                for (const entity of layer.entityInstances ?? []) {
                    entities.push(entityOf(entity, name, layer.__gridSize));
                }

                continue;
            }

            if (layer.__gridSize !== grid) {
                warnOnce(
                    "ldtk:grid",
                    `a level mixes grid sizes: the layer "${name}" (${layer.__gridSize} px) is skipped, the map has one cell size.`,
                );
                continue;
            }

            if (layer.__pxTotalOffsetX || layer.__pxTotalOffsetY) {
                warnOnce("ldtk:offset", "the offset of an LDtk layer is not supported: it is drawn without it.");
            }

            const tileset =
                layer.__tilesetDefUid === null || layer.__tilesetDefUid === undefined
                    ? undefined
                    : byUid.get(layer.__tilesetDefUid);
            const tiles = [...(layer.gridTiles ?? []), ...(layer.autoLayerTiles ?? [])];
            const options2 = { opacity: layer.__opacity ?? 1, visible: layer.visible ?? true };
            const hasTiles = tileset !== undefined && tiles.length > 0;

            if (hasTiles) {
                for (const [depth, list] of stacks(tiles, grid)) {
                    const target = tilemap.layer(depth === 0 ? name : `${name} (${depth + 1})`, {
                        ...options2,
                        order: order + depth / 100,
                    });

                    for (const { column, row, tile } of list) {
                        const flips = (tile.f & 1 ? FLIP_H : 0) | (tile.f & 2 ? FLIP_V : 0);
                        target.set(column, row, (tileset.gid(tile.t) | flips) >>> 0);
                    }
                }
            }

            if (layer.__type === "IntGrid" && layer.intGridCsv) {
                const target: TileLayer = tilemap.layer(hasTiles ? `${name}.grid` : name, { visible: false, order });

                layer.intGridCsv.forEach((value, i) => {
                    if (value !== 0) {
                        target.set(i % layer.__cWid, Math.floor(i / layer.__cWid), value);
                    }
                });
            }

            order++;
        }

        return {
            name: data.identifier,
            tilemap,
            tilesets,
            entities,
            properties: fieldsOf(data.fieldInstances, grid),
            width: data.pxWid,
            height: data.pxHei,
            background: data.__bgColor,
        };
    };

    return {
        levels: project.levels.map(level => level.identifier),
        tilesets,
        async level(name: string): Promise<LdtkLevel> {
            const data = project.levels.find(level => level.identifier === name);

            if (!data) {
                throw new Error(
                    `LDtk: there is no level "${name}" (${project.levels.map(level => level.identifier).join(", ")})`,
                );
            }

            if (data.layerInstances) {
                return build(data);
            }

            if (!data.externalRelPath || !options.loadLevel) {
                throw new Error(`LDtk: the level "${name}" is in its own file, which was not given`);
            }

            return build(await options.loadLevel(data.externalRelPath));
        },
    };
}

export interface LoadLdtkOptions {
    solid?: (tile: LdtkTile) => boolean;
    /** Passed to {@link Tileset.grid}: an edge copied around each tile, against seams at a fractional zoom. */
    extrude?: number;
    /**
     * Normal maps by the tileset's identifier, for the lights of `lighting()`: a file (relative to the project), or
     * a function that makes it from the tileset's picture, given the size of its tiles:
     * `{ Cave: "cave_n.png" }`, `{ Cave: (image, tile) => normalFromAlphaAsync(image, { bevel: 2, cells: tile }) }`.
     */
    normals?: Readonly<Record<string, NormalsSource>>;
}

/**
 * Loads an LDtk project (`.ldtk`) and the pictures of its tilesets, found beside it, through the cache of
 * {@link loadAssets}. The levels kept in their own files (`.ldtkl`) are read when asked for.
 * ```
 * const project = await loadLdtk("./world.ldtk");
 * const { tilemap, entities } = await project.level("Level_0");
 * ```
 */
export async function loadLdtk(url: string, options: LoadLdtkOptions = {}): Promise<LdtkProject> {
    const response = await fetch(url);

    if (!response.ok) {
        throw new Error(`loadLdtk: ${url} failed: ${response.status} ${response.statusText}`);
    }

    const project = (await response.json()) as LdtkProjectData;
    const manifest: Record<string, { url: string; type: "image" }> = {};

    const add = (address: string): void => {
        manifest[address] = { url: address, type: "image" };
    };

    for (const def of project.defs.tilesets) {
        const given = options.normals?.[def.identifier];

        if (def.relPath) {
            add(siblingUrl(url, def.relPath));
        }

        if (typeof given === "string") {
            add(siblingUrl(url, given));
        }
    }

    const images = (await (loadAssets(manifest) as AssetBundle<Record<string, ImageSource>>)) as Record<
        string,
        ImageSource
    >;
    const normals: Record<string, ImageSource> = {};
    const usable = project.defs.tilesets.filter(def => def.relPath);
    warnUnknownTilesets(
        "loadLdtk",
        Object.keys(options.normals ?? {}),
        usable.map(def => def.identifier),
    );

    for (const def of usable) {
        const given = options.normals?.[def.identifier];

        if (typeof given === "string") {
            normals[def.identifier] = images[siblingUrl(url, given)] as ImageSource;
        } else if (given !== undefined) {
            const image = images[siblingUrl(url, def.relPath as string)] as ImageSource;
            normals[def.identifier] = await given(image, { width: def.tileGridSize, height: def.tileGridSize });
        }
    }

    return parseLdtk(project, {
        url,
        images,
        ...(options.solid ? { solid: options.solid } : {}),
        ...(options.extrude ? { extrude: options.extrude } : {}),
        normals,
        async loadLevel(path: string): Promise<LdtkLevelData> {
            const file = siblingUrl(url, path);
            const reply = await fetch(file);

            if (!reply.ok) {
                throw new Error(`loadLdtk: ${file} failed: ${reply.status} ${reply.statusText}`);
            }

            return (await reply.json()) as LdtkLevelData;
        },
    });
}
