/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { ComponentType } from "../world/component";
import { componentNamed } from "../world/registry";
import {
    FORMAT_MIGRATIONS,
    FORMAT_VERSION,
    type Migrations,
    SAVE_FORMAT,
    type SaveData,
    type WarningOptions,
    Warnings,
} from "./format";

/** Settings of {@link migrateSave}. */
export interface MigrateOptions extends WarningOptions {
    /**
     * Global migrations of the application, by the version they start from (`{ 1: v1ToV2, 2: v2ToV3 }`): run from the
     * version of the file (`appVersion`, 1 when absent) up to the largest key; a key missing in between is a step
     * without change.
     */
    migrations?: Migrations;
}

/** The largest key of `migrations`, or 0. */
function lastStep(migrations: Migrations | undefined): number {
    let last = 0;

    for (const key of Object.keys(migrations ?? {})) {
        const step = Number(key);

        if (Number.isInteger(step) && step > last) {
            last = step;
        }
    }

    return last;
}

/** Throws for data that is not a file of this library, or a file of a newer one. @internal */
export function checkFormat(data: SaveData, label: string): void {
    if (data === null || typeof data !== "object" || data.format !== SAVE_FORMAT) {
        throw new Error(`${label}: not a file of @noxfly/canvas/save`);
    }

    if (!(data.version <= FORMAT_VERSION)) {
        throw new Error(
            `${label}: the file is of format version ${data.version}, made by a newer @noxfly/canvas (this one reads up to ${FORMAT_VERSION})`,
        );
    }
}

/** Whether a component of the file must be renamed or migrated (or is newer than here: reported). */
function componentIsOld(name: string, version: number): boolean {
    const type = componentNamed(name);
    return type !== undefined && (type.name !== name || version !== type.version);
}

/** The values of a component taken from the version of the file to the current one. @internal */
export function migrateValues(
    type: ComponentType,
    from: number,
    values: Record<string, unknown>,
    warnings: Warnings,
    path: string,
): Record<string, unknown> {
    let current = values;

    for (let version = from; version < type.version; version++) {
        const step = type.options.migrate?.[version];

        if (step) {
            current = step(current);
        }
    }

    if (from > type.version) {
        warnings.add({ path, message: `version ${from} in the file, ${type.version} here: read as it is` });
    }

    return current;
}

/** Writes back in each entity the fields left out at their default (`defaults` of the file), then drops the table. */
function expandDefaults(data: SaveData): void {
    const defaults = data.defaults;

    if (!defaults) {
        return;
    }

    for (const entity of data.entities) {
        for (const [name, values] of Object.entries(entity.components)) {
            const written = defaults[name];

            if (written) {
                entity.components[name] = { ...written, ...values };
            }
        }
    }

    delete data.defaults;
}

/** Renames and migrates the components of every entity (aliases, then `migrate`). */
function migrateComponents(data: SaveData, warnings: Warnings): void {
    const versions: Record<string, number> = {};

    for (const [name, version] of Object.entries(data.components)) {
        const type = componentNamed(name);
        const current = type ? type.name : name;
        versions[current] = type ? Math.max(type.version, version) : version;
    }

    for (const entity of data.entities) {
        const components: Record<string, Record<string, unknown>> = {};

        for (const [name, values] of Object.entries(entity.components)) {
            const type = componentNamed(name);

            if (!type) {
                components[name] = values;
                continue;
            }

            const from = data.components[name] ?? 1;
            const path = `entity ${entity.id} › ${type.name}`;
            const migrated = migrateValues(type, from, values, warnings, path);
            // a file with both names: the current one wins
            components[type.name] = name === type.name ? migrated : { ...migrated, ...components[type.name] };
        }

        entity.components = components;
    }

    data.components = versions;
}

/**
 * The file brought up to date, without loading anything: the migrations of the format, then the global migrations of
 * the application (`options.migrations`), then for each component its aliases and its `migrate` steps. Returns `data`
 * itself when there is nothing to do, a migrated copy otherwise: `data` is never changed.
 * ```
 * const upToDate = migrateSave(JSON.parse(text), { migrations: { 1: v1ToV2 } });
 * ```
 */
export function migrateSave(data: SaveData, options: MigrateOptions = {}): SaveData {
    checkFormat(data, "migrateSave");
    const warnings = new Warnings("migrateSave", options);
    const migrated = migrateWith(data, options.migrations, warnings);
    warnings.flush();
    return migrated;
}

/** {@link migrateSave} with the warnings of the caller. @internal */
export function migrateWith(data: SaveData, migrations: Migrations | undefined, warnings: Warnings): SaveData {
    const last = lastStep(migrations);
    const appVersion = data.appVersion ?? 1;
    const formatIsOld = data.version < FORMAT_VERSION;
    const appIsOld = last > 0 && appVersion <= last;
    const componentsAreOld = Object.entries(data.components ?? {}).some(([name, version]: [string, number]): boolean =>
        componentIsOld(name, version),
    );

    if (!formatIsOld && !appIsOld && !componentsAreOld) {
        return data;
    }

    let current = structuredClone(data);
    // every migration (of the format, of the application, of a component) sees every field, as the file means it
    expandDefaults(current);

    for (let version = current.version; version < FORMAT_VERSION; version++) {
        current = FORMAT_MIGRATIONS[version]?.(current) ?? current;
        current.version = version + 1;
    }

    if (appIsOld) {
        for (let version = appVersion; version <= last; version++) {
            current = migrations?.[version]?.(current) ?? current;
        }

        current.appVersion = last + 1;
    }

    migrateComponents(current, warnings);
    return current;
}
