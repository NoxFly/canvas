---
description: "Save and load a World or a Scene of @noxfly/canvas as JSON: saveWorld, loadWorld, saveScene, loadScene, prefabs as files, level files, versions and migrations, named values and codecs, save slots over localStorage, IndexedDB, files or a server."
---

# Save and load

`@noxfly/canvas/save` writes a [World](./world.md) or a [Scene](#scenes) as plain JSON and reads it back: a saved game, a level file, a copy and paste, a prefab. What it writes is data only (entities and the values of their components); the code (systems, plugins) is not saved: it makes itself again.

```js
import { loadWorld, saveWorld } from "@noxfly/canvas/save";

const text = JSON.stringify(saveWorld(world, { assets }));
// … later, or in another World
const { entities, byId, warnings } = loadWorld(world, JSON.parse(text), { assets });
```

`saveWorld` returns an object made of plain data: store it where you want (`localStorage`, a file, a server), after `JSON.stringify`, or let [save slots](#save-slots) do it. `loadWorld` replaces the entities of the World by those of the file (`mode: "add"` adds them instead), then the physics engine forgets its state (`world.physics.reset()`) and the [hooks after a load](#after-a-load) run.

## What is written

```json
{
    "format": "@noxfly/canvas/save",
    "version": 1,
    "kind": "world",
    "appVersion": 3,
    "components": { "Transform": 1, "Local": 1, "Health": 2 },
    "defaults": {
        "Transform": { "x": 0, "rotation": 0 },
        "Local": { "x": 0, "rotation": 0, "scaleX": 1, "scaleY": 1 }
    },
    "world": { "time": 12.5, "stepCount": 750 },
    "entities": [
        { "id": 1, "components": { "Transform": { "y": 40 }, "Health": { "hp": 7, "max": 10 } } },
        { "id": 2, "parent": 1, "components": { "Local": { "y": 24 } } }
    ]
}
```

- Every entity of the World, but the `Transient` ones: the walls of the physics `bounds`, the colliders made by `spawnTileColliders`, the billboards. The code that made them keeps them, and a load does not destroy them.
- The fields of its components, but the **transient** ones (caches, values of the previous step). A field at its default is left out of the entity, and its value written once in `defaults`: the file is read with these values, so a default changed later does not change the meaning of an old file. A file with every field written (and no `defaults`) loads the same.
- `id` is local to the file: the entities are numbered again at each save, and the references between them follow. A child has `parent` and its `Local` values; its world transform is computed again.
- Entities that are drawn come first, in the order they are drawn: a load keeps the order of drawing.
- Numbers of `f32` fields are written at their shortest (`0.1`, not `0.10000000149011612`); `NaN` and the infinities as strings.

| `saveWorld` option | What it does |
| --- | --- |
| `assets` | The result of `loadAssets`: an image, a sprite sheet or an animation of an atlas is written by its key |
| `entities` | Only these entities and their descendants (copy, duplicate) |
| `filter(entity)` | Leaves out the entities for which it returns `false` |
| `meta` | Free data, written as it is (title, level) |
| `version` | Version of your application, written in `appVersion` ([migrations](#versions-and-migrations)) |
| `onWarning`, `strict` | See [warnings](#warnings) |

| `loadWorld` option | What it does |
| --- | --- |
| `mode` | `"replace"` (default): the entities of the World go, the file comes in with its clock. `"add"`: added to the World |
| `offset`, `parent` | In `"add"` mode: moves the roots of the file, or makes them children of an entity |
| `assets` | For the keys of the file |
| `migrations` | Your [global migrations](#versions-and-migrations) |
| `onWarning`, `strict` | See [warnings](#warnings) |

## Values held in `"ref"` fields

A `"ref"` field holds any JS value: `loadWorld` must be able to make it again. Each value goes through the first rule that applies:

| Value | Written as |
| --- | --- |
| Number, string, boolean, `null`, array or plain object | itself (a key that starts with `$` is written `$$key`) |
| An `Entity` of the World | `{ "$entity": 7 }`, the `id` of the file |
| An object of the `assets` given (image, sprite sheet, animation of an atlas) | `{ "$asset": "hero" }`, `{ "$asset": "hero", "animation": "walk" }` |
| A value named with `registerRef` (or a behavior of `registerBehavior`) | `{ "$ref": "patrol" }` |
| An object with a codec: `Color`, `Gradient`, `Pattern`, `Vec2`, `SpriteAnimation`, typed arrays, `Shader`, and your own | `{ "$type": "Color", "value": "#ff8800" }` |
| Anything else: an anonymous function, an object of an unknown class | nothing: the field is left out and [reported](#warnings) |

An object used by several entities (one gradient for many shapes) is written once, in `shared`, and loaded as one object again.

**Functions are written by their name.** Give a name to what your components hold:

```js
import { registerCodec, registerRef } from "@noxfly/canvas/save";

const patrol = (entity, dt) => { /* … */ };
registerRef("patrol", patrol);           // a function or a shared value, written by its name
world.spawn({ onUpdate: patrol });       // saved as { "$ref": "patrol" }

registerCodec({                          // a class of data of your own
    name: "Inventory",
    type: Inventory,
    encode: inventory => inventory.items,
    decode: items => new Inventory(items),
});
```

Register them once, when your modules load, before any load: the registry is filled by code, like the components. A behavior named with `registerBehavior` (scenes) is already a named value.

**Shaders**: a paint of `@noxfly/canvas/shaders` is written by its name and its uniforms, and made again by its factory. The factory knows its name at its first call: to load a file before any call, name the paints and materials it uses with `registerShaders(stripes, fire, dissolve)`. An image held by a uniform (`dissolve({ image })`) is written as an asset: pass it in `assets`. A shader of your own (`shader({ fragment })`) is written with its fragment.

## Components of your own

The 4th argument of `defineComponent` says how a component is saved:

```js
const Health = defineComponent(
    "Health",
    { hp: "f32", max: "f32", target: "i32", path: "ref" },
    { max: 100, target: -1 },
    {
        version: 2,
        migrate: { 1: old => ({ hp: old.life, max: old.max }) },
        aliases: ["Life"],
        transient: ["path"],
        entities: ["target"],
    },
);
```

| Option | What it does |
| --- | --- |
| `version` | Version of the meaning of its fields, from 1. Raise it when a field changes meaning |
| `migrate` | `migrate[n]` turns the values of version `n` into those of `n + 1` (values as written in the file) |
| `aliases` | Former names, read in the files |
| `transient` | Fields never written (caches, a path computed again): they get their default when loaded |
| `entities` | Numeric fields that hold the slot of an entity (`-1`: none): numbered again with the entities |

**The name of a component is a file format**: keep it unique and stable. A component is found by its name when a file is loaded, with no other call; two components of the same name get a warning, and saving both in one file throws. Add a field with a default value and old files still load: a missing field gets its default, an unknown one is ignored (and reported).

## Versions and migrations

Two levels, for two kinds of change:

- **A component** (`version` and `migrate` above): the change concerns one component, and its migration lives with it.
- **Your application** (`migrations`): the change concerns the whole file (merge two components, remove entities, move a value of `meta`). Each step gets the whole file (a copy) and changes it in place, or returns a new one.

```js
const migrations = {
    1: data => { data.meta.title ??= "Untitled"; },                                    // version 1 → 2
    2: data => { data.entities = data.entities.filter(e => !e.components.Ghost); },   // version 2 → 3
};

const text = JSON.stringify(saveWorld(world, { version: 3 }));
loadWorld(world, JSON.parse(text), { migrations });
```

The version of the file is its `appVersion` (`saveWorld({ version })`); a file without one is version 1. `loadWorld` runs `migrations[n]` from the version of the file up to the largest key: a key missing in between is a step without change, and a file already up to date runs none. Write the version you are at in each new file, or the next load migrates it again.

On load, in this order: the fields left out get the values of `defaults` (every migration sees every field), the migrations of the format (the library), yours, then for each component its aliases and its `migrate` steps, then the default values of the missing fields. The data given is never changed. `migrateSave(data, { migrations })` does the same without loading anything, and returns the file up to date (a batch converter, a "migrate" button).

## Warnings

What cannot be written or read is not lost in silence: a function without a name, an object without a codec, a missing asset, an unknown component or field. Each one is reported with where it is (`entity 12 › Shape.draw: an anonymous function`):

- by default, one `console.warn` per call, with every line;
- `onWarning(warning)` to handle them yourself (no `console.warn` then); `loadWorld` also returns them in `warnings`;
- `strict: true` throws at the first one.

## Persistent ids

The `id` of a file changes at each save. For an id that stays (an editor, references kept across saves), add `EntityId` (`{ value: "u32" }`) to the entities: it is saved like any component. Loaded in `"add"` mode, a value already taken gets a new one (reported).

## After a load

`loadWorld` calls `world.physics.reset()`: the engine forgets its contacts and rebuilds what it derives from the components; the next step does not report `collisionStart` for the contacts already there. Then the hooks of `registerAfterLoad` run, in the order they were registered: a module that derives a state from the components (agents, spatial indexes, caches) builds it again there.

```js
import { registerAfterLoad } from "@noxfly/canvas/save";

const stop = registerAfterLoad((world, { kind, entities }) => {
    // kind: "replace" or "add"; entities: the slots loaded
});
```

## Scenes

`saveScene(scene, options)` writes a [Scene](./scene.md) (`kind: "scene"`): its World, as `saveWorld` does, and what makes it a scene. `loadScene(scene, data, options)` reads it back.

```js
import { loadScene, saveScene } from "@noxfly/canvas/save";
import { registerPrefab } from "@noxfly/canvas/scene";

registerPrefab("knight", knight);                  // the actors of this prefab are saved with its name
const text = JSON.stringify(saveScene(scene, { assets, meta: { level: 2 } }));
// … later
const { actors, warnings } = loadScene(scene, JSON.parse(text), { assets });
scene.find("hero").part("head").skin = "golden";   // names, parts, tags and skins work again
```

| Written | Read back |
| --- | --- |
| The actors: on the entity of a root, `actor` (`name`, `prefab`, `skin`, `tags`, `skins`); on a part, `part` and its `tags` | Each actor again, with its name (taken already: `hero-2`, reported), `actor.prefab`, its skins |
| The cameras of the sketch, by name: `x`, `y`, `zoom`, `rotation`, `viewport`, `background`, `bounds` | On the camera of the same name, else a new one (`scene.addCamera`); `"replace"` mode only |
| `world.physics.toJSON()`: gravity, iterations and the other settings of the engine | `world.physics.configure(...)`; `"replace"` mode only |
| The ambient and every field of each light of `scene.lights` | In place of the lights of the scene; in `"add"` mode, after them, moved by `offset` |

- **Skins**: an actor of a named prefab is written with its name only, its skins come back from the prefab; any other actor writes its skins.
- **An actor of a prefab that is not named** is saved as its parts and components, without `prefab`: it loads as a plain actor. Name the prefabs with `registerPrefab(name, prefab)` once, when the modules load, like the components.
- **`"replace"`** (default) first destroys the actors and entities the scene made, then loads the file, its cameras and its physics settings. **`"add"`** adds the actors and the lights: a room added to a level.
- A World file loads into the World of the scene (no actor), and `loadWorld` reads the World of a scene file (reported). `loadScene` refuses a prefab file.
- The options are those of `saveWorld` and `loadWorld`; `saveScene` adds `manifest`, for [level files](#level-files).

## Prefabs as files

A prefab can live in a file of its own, read by the game and later by an editor:

```js
import { loadPrefab, prefabOf, savePrefab } from "@noxfly/canvas/save";

const text = JSON.stringify(savePrefab(knight, { assets }));   // kind: "prefab"
const copy = loadPrefab(JSON.parse(text), { assets });          // a Prefab, as definePrefab makes it
registerPrefab("knight", copy);                                  // loadPrefab does not name it
scene.spawn(copy, { x: 100 });

const variant = prefabOf(scene.find("hero"));                    // an actor as it is now, as a prefab
```

- The values of the spec go through the [rules of the `"ref"` fields](#values-held-in-ref-fields): functions by their name, assets by their key, colors and gradients by their codec. The components are written with their version and migrated on load.
- `prefabOf(actor)` reads an actor and its parts as they are (placement, shapes, paints, components, behavior, tags, skins, current skin). The actor made from it puts its skin on again: a look changed by hand over a skin gives way to the skin.

## Level files

A level is a scene saved to a file, loaded by the [scene manager](./scene.md#scene-manager) with its own files. `saveScene({ manifest })` writes in the file the entries of the manifest that the scene uses (by their `$asset` keys); `sceneLoader` loads the file, then these files, relative to it, with the progress of the loading screen:

```js
import { registerLoader } from "@noxfly/canvas/assets";
import { loadScene, saveScene, sceneLoader } from "@noxfly/canvas/save";

// writing the level (a tool, a script, an editor)
const data = saveScene(scene, { assets, manifest: { hills: "hills.json", hero: "hero.png" } });

// in the game
registerLoader("scene", [], sceneLoader);
const level = defineScene({
    preload: { level: { url: "levels/1.json", type: "scene" } },
    create(scene, assets) {
        loadScene(scene, assets.level);   // its assets are found without the assets option
    },
});
```

An asset used by the scene and missing from the manifest is reported: `sceneLoader` would not load it. A custom loader loads the files a file lists with `context.loadEntry(entry)` (see [assets](./assets.md)).

## Save slots

`saveSlots` keeps the saves for you: say once where they go, the version of your application and its migrations, then save and load by slot name.

```js
import { localStore, saveSlots } from "@noxfly/canvas/save";

const saves = saveSlots({
    store: localStore("my-game"),           // or indexedDbStore("my-game"), fileStore(), a store of your own
    version: 3,                             // the version of your application
    migrations: { 1: v1ToV2, 2: v2ToV3 },   // optional
    assets,                                 // optional: given to each save and load
});

await saves.save("slot-1", world, { meta: { title: "Chapter 2" } });
const result = await saves.load("slot-1", world);   // what loadWorld returns, or null when the slot is empty
const slots = await saves.list();   // [{ slot: "slot-1", date: 1766220000000, size: 5321, meta: { title: "Chapter 2" } }]
await saves.remove("slot-1");
```

- **Version**: `save` writes `version` in `appVersion` (default 1). `load` throws when a save comes from a newer version of the application (a page left open on an old build, a rollback), and otherwise runs `migrations` from the version of the save. You never repeat the version in `save` or `load`.
- **Options**: `save` takes those of `saveWorld` and `saveScene` (`meta`, `entities`, `filter`, `manifest`, `onWarning`, `strict`), `load` those of `loadWorld` and `loadScene` (`mode`, `offset`, `parent`, `onWarning`, `strict`). `assets` given to a call takes the place of those of `saveSlots` (the assets of a level, known once it is loaded).
- **List**: `list()` gives the info of each slot (`slot`, `date`, `size` in bytes, `meta`), sorted by slot name. This info is kept apart and **in clear**: listing never reads nor decodes a save, so a "Load a game" menu stays fast, even with encrypted saves. Never put a secret in `meta`.
- **Scenes**: give a [scene](#scenes) in place of a World: `save` calls `saveScene` and `load` calls `loadScene` (actors, cameras, physics settings and lights come back), with their options (`manifest`; `actors` in the result). A World file loads into the World of the scene; a scene file loaded into a bare World loads its World (reported).

### Stores

| Store | Where | Notes |
| --- | --- | --- |
| `localStore(prefix)` | `localStorage`, keys `prefix/slot` and `prefix/slot#info` | About 5 MB per origin. Bytes from `encode` are written in base64. A slot name cannot hold `#` |
| `indexedDbStore(name)` | IndexedDB: a database `name`, tables `saves` and `info` | For big worlds: far more room, bytes kept as they are |
| `fileStore({ extension, binary })` | The files of the user | `save` downloads `slot.json`; `load` opens the file picker and reads the file chosen, whatever the slot (`null` when the picker is closed); `list` is empty, `remove` does nothing. Call `load` from a click or a key press: the browser opens the picker only after a gesture. `binary: true` reads the file as bytes |

Two sets of slots can live side by side: `localStore` for the slots of the game, `fileStore` for an "Export" and "Import" button.

### Encode and decode

`encode(json)` turns the JSON text into what is stored (a string or a `Uint8Array`), `decode(stored)` gives the text back. Compressed saves, with the streams of the browser:

```js
async function gzip(json) {
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(stream).text();
}

const saves = saveSlots({ store: indexedDbStore("my-game"), version: 3, encode: gzip, decode: gunzip });
```

### A store of your own: a server, encrypted

A store is any object with four asynchronous methods: `get(slot)` (a `{ info, value }`, or `undefined` when empty), `set(slot, { info, value })`, `delete(slot)` and `list()` (the `info` of each slot). Here the saves go to a server, encrypted in the browser with Web Crypto (AES-GCM): the server keeps `{ info, value }` as it gets it, answers `GET /api/saves` with the `info` of each slot, and never sees a save in clear.

```js
// a key of 32 bytes, given by your server after the player logs in: never written in the page itself
const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt", "decrypt"]);

const toBase64 = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
const fromBase64 = text => Uint8Array.from(atob(text), char => char.charCodeAt(0));

const saves = saveSlots({
    version: 3,
    store: {
        async get(slot) {
            const response = await fetch(`/api/saves/${slot}`);
            return response.ok ? response.json() : undefined;
        },
        async set(slot, save) {
            const body = JSON.stringify(save);
            await fetch(`/api/saves/${slot}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body });
        },
        async delete(slot) {
            await fetch(`/api/saves/${slot}`, { method: "DELETE" });
        },
        async list() {
            const response = await fetch("/api/saves");
            return response.json();
        },
    },
    async encode(json) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const plain = new TextEncoder().encode(json);
        const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
        return `${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
    },
    async decode(stored) {
        const [iv, data] = stored.split(".").map(fromBase64);
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
        return new TextDecoder().decode(plain);
    },
});
```

The value is text here (base64): `JSON.stringify` cannot carry a `Uint8Array` to the server. AES-GCM also checks the data: a save changed by hand fails to decrypt (`load` throws) instead of loading something wrong.

## What is not saved

- Systems, draw systems, plugins, debug overlays, the settings of the sketch: code, made again by the code.
- The internal state of the physics engine (contacts, broadphase): rebuilt by `reset()`.
- `Transient` entities.
- Running tweens and camera animations, input edges, the state of action maps (which have their own `toJSON()`).
- The code of a scene: its systems, its `update` and `create` of the scene manager, the scenes of the manager.

Examples: [Save and load](https://noxfly.github.io/canvas/examples/#save), [Save slots](https://noxfly.github.io/canvas/examples/#save-slots), [Level files](https://noxfly.github.io/canvas/examples/#level-files). The full API is in the [reference](https://noxfly.github.io/canvas/api/).
