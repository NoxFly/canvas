/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// A human made of parts, and four classes that extend it: the model of the examples of actors and prefabs. Everything is
// data (`definePrefab`): the human has a head (hair, ears, eyes with pupils and brows, nose, mouth), a neck, a torso (belt
// and buckle), arms (sleeve, forearm, hand) and legs (pant, boot), and three skin tones. A class adds its gear to the
// parts of the human, by name: a helmet to the head, a sword to the right hand, a robe to the torso. Seen from the front,
// feet at y = -35, top of the head at y = 38. Arms and legs hang from their pivots (shoulders, hips, elbows).
import { definePrefab } from "@noxfly/canvas/scene";

export const rect = (width, height) => ({ type: "rect", width, height });
export const circle = radius => ({ type: "circle", radius });
export const polygon = (...points) => ({ type: "polygon", points: points.map(([x, y]) => ({ x, y })) });

const SKIN = "#f1c27d";
const HAIR = "#6f4e37";
const SHIRT = "#98c1d9";
const PANTS = "#3d5a80";

// an arm: a sleeve from the shoulder, a forearm from the elbow, a hand
const arm = side => ({
    shape: rect(7.5, 15),
    x: side * 16.5,
    y: 11,
    pivot: { x: 0, y: 7 },
    layer: 2,
    fill: SHIRT,
    parts: {
        forearm: {
            shape: rect(6, 13),
            y: -14,
            pivot: { x: 0, y: 6 },
            layer: 1,
            fill: SKIN,
            parts: { hand: { shape: circle(3.6), y: -14, layer: 1, fill: SKIN } },
        },
    },
});

const leg = side => ({
    shape: rect(9, 18),
    x: side * 6,
    y: -12,
    pivot: { x: 0, y: 9 },
    fill: PANTS,
    parts: { boot: { shape: rect(12, 7), x: 1.5, y: -17, layer: 1, fill: "#2b2d42" } },
});

// an eye: an almond of white, an iris (the pupil part, that the code can move) with a shine, a lash line on the upper lid and a calm
// brow, its inner end a bit lower. The iris stays inside the almond when it moves by about 1.2 sideways and 0.3 vertically.
const eye = side => ({
    shape: polygon([-3.5, 0], [-1.8, 1.5], [1.8, 1.5], [3.5, 0], [1.8, -1.3], [-1.8, -1.3]),
    x: side * 4.4,
    y: 1.2,
    layer: 1,
    fill: "#ffffff",
    parts: {
        pupil: {
            shape: circle(1.35),
            layer: 1,
            fill: "#3a5a40",
            parts: {
                dot: { shape: circle(0.65), layer: 1, fill: "#14213d" },
                shine: { shape: circle(0.38), x: 0.5, y: 0.5, layer: 2, fill: "#ffffff" },
            },
        },
        lid: {
            shape: polygon([-3.7, -0.2], [-1.8, 1.7], [1.8, 1.7], [3.7, -0.2], [1.8, 1.0], [-1.8, 1.0]),
            layer: 3,
            fill: "#3b2a20",
        },
        brow: { shape: rect(5.6, 1.2), x: side * 0.3, y: 4, rotation: side * 0.1, layer: 1, fill: HAIR },
    },
});

export const human = definePrefab({
    parts: {
        legL: leg(-1),
        legR: leg(1),
        torso: {
            shape: rect(26, 26),
            y: 1,
            layer: 1,
            fill: SHIRT,
            parts: {
                belt: {
                    shape: rect(26, 4),
                    y: -9,
                    layer: 1,
                    fill: "#6b4423",
                    parts: { buckle: { shape: rect(5, 4), layer: 1, fill: "#e0b84c" } },
                },
            },
        },
        neck: { shape: rect(7, 5), y: 15, fill: SKIN },
        armL: arm(-1),
        armR: arm(1),
        head: {
            shape: circle(11),
            y: 27,
            layer: 3,
            fill: SKIN,
            parts: {
                earL: { shape: circle(2.6), x: -11, y: -1, layer: -1, fill: SKIN },
                earR: { shape: circle(2.6), x: 11, y: -1, layer: -1, fill: SKIN },
                hair: {
                    shape: polygon(
                        [-11.5, 2],
                        [-10.5, 8],
                        [-5, 12.5],
                        [0, 14],
                        [5, 12.5],
                        [10.5, 8],
                        [11.5, 2],
                        [8, 6],
                        [0, 8],
                        [-8, 6],
                    ),
                    layer: 1,
                    fill: HAIR,
                },
                eyeL: eye(-1),
                eyeR: eye(1),
                nose: { shape: circle(1.6), y: -2.5, layer: 1, fill: "#d9a566" },
                mouth: { shape: rect(6, 1.6), y: -6.5, layer: 1, fill: "#9d4e3a" },
            },
        },
    },
    // the skin tones: the parts that show skin, and only them
    skins: Object.fromEntries(
        [
            ["pale", "#ffdbac", "#f0c08a"],
            ["tan", "#c68642", "#a8692f"],
            ["dark", "#8d5524", "#74421a"],
        ].map(([name, tone, shade]) => [
            name,
            {
                head: { fill: tone },
                neck: { fill: tone },
                "head/earL": { fill: tone },
                "head/earR": { fill: tone },
                "head/nose": { fill: shade },
                "armL/forearm": { fill: tone },
                "armR/forearm": { fill: tone },
                "armL/forearm/hand": { fill: tone },
                "armR/forearm/hand": { fill: tone },
            },
        ]),
    ),
});

const STEEL = "#adb5bd";
const DARK_STEEL = "#6c757d";

export const knight = definePrefab({
    extends: human,
    parts: {
        legL: {
            parts: { greave: { shape: rect(9.5, 9), y: -3, layer: 1, fill: STEEL, stroke: DARK_STEEL, lineWidth: 1 } },
        },
        legR: {
            parts: { greave: { shape: rect(9.5, 9), y: -3, layer: 1, fill: STEEL, stroke: DARK_STEEL, lineWidth: 1 } },
        },
        torso: {
            fill: "#6c8ea4",
            parts: {
                armor: {
                    shape: rect(27, 21),
                    y: 3,
                    layer: 2,
                    fill: STEEL,
                    stroke: DARK_STEEL,
                    lineWidth: 1,
                    parts: {
                        crossV: { shape: rect(3, 13), layer: 1, fill: "#c1121f" },
                        crossH: { shape: rect(10, 3), y: 2, layer: 1, fill: "#c1121f" },
                    },
                },
            },
        },
        armL: {
            fill: "#6c8ea4",
            parts: {
                pauldron: { shape: circle(6.8), y: 5, layer: 3, fill: STEEL, stroke: DARK_STEEL, lineWidth: 1 },
                // the shield is held on the forearm, not in the hand: its center is about the middle of the forearm
                forearm: {
                    parts: {
                        shield: {
                            shape: circle(14.5),
                            x: -5,
                            y: -4,
                            layer: 4,
                            fill: "#3a5a8c",
                            stroke: STEEL,
                            lineWidth: 3,
                            parts: {
                                rim: { shape: circle(10.5), layer: 1, fill: "#2f4a74" },
                                boss: {
                                    shape: circle(4.4),
                                    layer: 2,
                                    fill: "#ffd166",
                                    stroke: DARK_STEEL,
                                    lineWidth: 1,
                                },
                            },
                        },
                    },
                },
            },
        },
        armR: {
            fill: "#6c8ea4",
            parts: {
                pauldron: { shape: circle(6.8), y: 5, layer: 3, fill: STEEL, stroke: DARK_STEEL, lineWidth: 1 },
                forearm: {
                    parts: {
                        hand: {
                            parts: {
                                // held in the fist, the blade leans away from the body
                                sword: {
                                    rotation: -0.45,
                                    layer: 2,
                                    parts: {
                                        grip: { shape: rect(3, 8), y: 1, fill: "#6b4423" },
                                        guard: { shape: rect(13, 3), y: 6, layer: 1, fill: "#e0b84c" },
                                        blade: {
                                            shape: rect(4.4, 30),
                                            y: 22,
                                            fill: "#e9ecef",
                                            stroke: "#adb5bd",
                                            lineWidth: 0.8,
                                        },
                                        tip: { shape: polygon([-2.2, 0], [2.2, 0], [0, 6]), y: 37, fill: "#e9ecef" },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
        head: {
            parts: {
                helmet: {
                    shape: polygon(
                        [-12, -2],
                        [-12.5, 6],
                        [-8, 12.5],
                        [0, 15],
                        [8, 12.5],
                        [12.5, 6],
                        [12, -2],
                        [8, -2],
                        [8, 3],
                        [-8, 3],
                        [-8, -2],
                    ),
                    layer: 2,
                    fill: STEEL,
                    stroke: DARK_STEEL,
                    lineWidth: 1,
                    parts: {
                        visor: { shape: rect(13, 2.4), y: 1.5, layer: 1, fill: "#212529" },
                        plume: {
                            shape: polygon([-2.5, 0], [3, 0], [12, 15], [5, 11], [-2, 9]),
                            x: -3,
                            y: 14,
                            layer: -1,
                            fill: "#c1121f",
                        },
                    },
                },
            },
        },
    },
});

export const archer = definePrefab({
    extends: human,
    parts: {
        legL: { fill: "#7f5539", parts: { boot: { fill: "#432818" } } },
        legR: { fill: "#7f5539", parts: { boot: { fill: "#432818" } } },
        torso: {
            fill: "#588157",
            parts: {
                belt: { fill: "#432818" },
                quiver: {
                    shape: rect(8, 24),
                    x: 9,
                    y: 7,
                    rotation: -0.3,
                    layer: -3,
                    fill: "#7f5539",
                    stroke: "#432818",
                    lineWidth: 1,
                    parts: {
                        fletchA: {
                            shape: polygon([-3.2, 0], [0, 7], [0.4, 0]),
                            x: -1.4,
                            y: 12,
                            layer: 1,
                            fill: "#e5e5e5",
                        },
                        fletchB: {
                            shape: polygon([-3.2, 0], [0, 7], [0.4, 0]),
                            x: 1.8,
                            y: 12,
                            layer: 1,
                            fill: "#e63946",
                        },
                        fletchC: {
                            shape: polygon([-3.2, 0], [0, 7], [0.4, 0]),
                            x: 5,
                            y: 12,
                            layer: 1,
                            fill: "#e5e5e5",
                        },
                    },
                },
            },
        },
        armL: {
            fill: "#588157",
            parts: {
                forearm: {
                    parts: {
                        bracer: { shape: rect(7, 6), y: -3, layer: 1, fill: "#7f5539" },
                        hand: {
                            parts: {
                                bow: {
                                    shape: polygon([0, -19], [8, -10], [10.5, 0], [8, 10], [0, 19], [2.6, 0]),
                                    x: 4,
                                    layer: 4,
                                    fill: "#8d5524",
                                    parts: { string: { shape: rect(0.9, 38), x: -1.4, layer: -1, fill: "#e5e5e5" } },
                                },
                            },
                        },
                    },
                },
            },
        },
        armR: {
            fill: "#588157",
            parts: { forearm: { parts: { bracer: { shape: rect(7, 6), y: -3, layer: 1, fill: "#7f5539" } } } },
        },
        head: {
            parts: {
                hood: {
                    shape: polygon(
                        [-13, -6],
                        [-13.5, 6],
                        [-8, 13.5],
                        [0, 17],
                        [8, 13.5],
                        [13.5, 6],
                        [13, -6],
                        [10, -1],
                        [8, 6],
                        [0, 9],
                        [-8, 6],
                        [-10, -1],
                    ),
                    layer: 2,
                    fill: "#3a5a40",
                    parts: {
                        feather: {
                            shape: polygon([0, 0], [7, 2], [18, 14], [6, 9]),
                            x: 4,
                            y: 12,
                            layer: -3,
                            fill: "#e63946",
                        },
                    },
                },
            },
        },
    },
});

export const assassin = definePrefab({
    extends: human,
    parts: {
        legL: { fill: "#1d1e2c", parts: { boot: { fill: "#0b0c10" } } },
        legR: { fill: "#1d1e2c", parts: { boot: { fill: "#0b0c10" } } },
        torso: {
            fill: "#2b2d42",
            parts: {
                belt: {
                    fill: "#9d0208",
                    parts: {
                        pouchL: { shape: rect(5, 6.5), x: -9, y: -4, layer: 1, fill: "#6b4423" },
                        pouchR: { shape: rect(5, 6.5), x: 9, y: -4, layer: 1, fill: "#6b4423" },
                    },
                },
                cloak: { shape: polygon([-14, 13], [14, 13], [19, -18], [-19, -18]), y: 1, layer: -4, fill: "#14213d" },
                scarf: {
                    shape: polygon([-6, 0], [6, 0], [14, -12], [11, -14], [4, -7], [-3, -10]),
                    x: -4,
                    y: 15,
                    layer: 3,
                    fill: "#9d0208",
                },
            },
        },
        armL: {
            fill: "#2b2d42",
            parts: {
                forearm: {
                    parts: {
                        sleeve: { shape: rect(6.6, 10), y: 1, layer: 1, fill: "#22223b" },
                        hand: {
                            parts: {
                                dagger: {
                                    layer: 2,
                                    parts: {
                                        grip: { shape: rect(2.6, 6), y: 1, fill: "#212529" },
                                        guard: { shape: rect(8, 2), y: 5, layer: 1, fill: "#9d0208" },
                                        blade: { shape: rect(3, 13), y: 12, fill: "#dee2e6" },
                                        tip: { shape: polygon([-1.5, 0], [1.5, 0], [0, 4]), y: 18.5, fill: "#dee2e6" },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
        armR: {
            fill: "#2b2d42",
            parts: {
                forearm: {
                    parts: {
                        sleeve: { shape: rect(6.6, 10), y: 1, layer: 1, fill: "#22223b" },
                        hand: {
                            parts: {
                                dagger: {
                                    layer: 2,
                                    parts: {
                                        grip: { shape: rect(2.6, 6), y: 1, fill: "#212529" },
                                        guard: { shape: rect(8, 2), y: 5, layer: 1, fill: "#9d0208" },
                                        blade: { shape: rect(3, 13), y: 12, fill: "#dee2e6" },
                                        tip: { shape: polygon([-1.5, 0], [1.5, 0], [0, 4]), y: 18.5, fill: "#dee2e6" },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
        head: {
            parts: {
                eyeL: { parts: { pupil: { fill: "#ff595e" } } },
                eyeR: { parts: { pupil: { fill: "#ff595e" } } },
                hood: {
                    shape: polygon(
                        [-13, -9],
                        [-13.5, 7],
                        [-8, 14.5],
                        [0, 18],
                        [8, 14.5],
                        [13.5, 7],
                        [13, -9],
                        [10, -2],
                        [8, 5.2],
                        [0, 7],
                        [-8, 5.2],
                        [-10, -2],
                    ),
                    layer: 3,
                    fill: "#22223b",
                },
                mask: { shape: rect(19, 8.5), y: -5.2, layer: 2, fill: "#22223b" },
            },
        },
    },
});

export const mage = definePrefab({
    extends: human,
    parts: {
        torso: {
            fill: "#7b2cbf",
            parts: {
                belt: { fill: "#e0b84c", parts: { buckle: { fill: "#7b2cbf" } } },
                // the robe covers the torso and the top of the legs
                robe: {
                    shape: polygon([-13.5, 13], [13.5, 13], [19, -27], [-19, -27]),
                    layer: 1,
                    fill: "#5a189a",
                    parts: {
                        hem: { shape: rect(38, 3.2), y: -25.6, layer: 1, fill: "#e0b84c" },
                        sash: { shape: rect(26, 4), y: -10, layer: 1, fill: "#e0b84c" },
                    },
                },
            },
        },
        armL: { fill: "#7b2cbf" },
        armR: {
            fill: "#7b2cbf",
            parts: {
                forearm: {
                    parts: {
                        hand: {
                            parts: {
                                staff: {
                                    layer: 4,
                                    parts: {
                                        shaft: { shape: rect(3.2, 62), y: 14, fill: "#6b4423" },
                                        claw: {
                                            shape: polygon([-4, 0], [-1.4, 0], [-2.5, 9], [-6, 8]),
                                            x: 0,
                                            y: 40,
                                            fill: "#6b4423",
                                        },
                                        orb: {
                                            shape: circle(5.2),
                                            y: 49,
                                            layer: 1,
                                            fill: "#80ffdb",
                                            stroke: "#b8ffe9",
                                            lineWidth: 1.5,
                                            parts: {
                                                spark: {
                                                    shape: circle(1.6),
                                                    x: -1.6,
                                                    y: 1.6,
                                                    layer: 1,
                                                    fill: "#ffffff",
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        },
        head: {
            parts: {
                hair: { fill: "#e5e5e5" },
                beard: {
                    shape: polygon([-8, -3], [8, -3], [5, -14], [0, -21], [-5, -14]),
                    y: -4.5,
                    layer: 2,
                    fill: "#f1f1f1",
                    stroke: "#d0d0d0",
                    lineWidth: 1,
                },
                hat: {
                    shape: rect(32, 3.6),
                    y: 10,
                    layer: 3,
                    fill: "#3c096c",
                    parts: {
                        cone: {
                            shape: polygon([-10, 0], [10, 0], [5, 17], [9, 30], [-1, 23], [-5, 12]),
                            y: 1.4,
                            layer: 1,
                            fill: "#5a189a",
                            parts: { band: { shape: rect(20, 3), y: 3, layer: 1, fill: "#e0b84c" } },
                        },
                        star: { shape: circle(2.2), x: 2, y: 13, layer: 2, fill: "#ffd166" },
                    },
                },
            },
        },
    },
});

/** The classes by name, in the order of the examples. */
export const CLASSES = { knight, archer, assassin, mage };

/**
 * The names of the parts that a class adds to the human, for the cards of the prefab example (the paths of the new parts).
 */
export const GEAR = {
    knight: ["helmet + visor + plume", "armor + cross", "pauldrons, greaves", "shield, sword"],
    archer: ["hood + feather", "quiver + arrows", "bracers", "bow + string"],
    assassin: ["hood, mask", "cloak, scarf", "belt pouches", "two daggers"],
    mage: ["hat + band + star", "beard", "robe + hem + sash", "staff + orb"],
};

/**
 * A seen-from-the-side stance for the walks: the arm of the weapon (armR) goes behind the whole body (its forearm, hand and weapon too, the layers of the parts add up) and closer to the torso, the other one
 * stays in front. Spread it in the options of scene.spawn(); the facing (a negative scale on the root) flips both.
 */
export const SIDE_VIEW = { parts: { armR: { x: 10, layer: -8 }, armL: { x: -10 } } };

/**
 * The angle of a limb in a walk, from 1 (forward) to -1 (back), at a phase in radians. The foot on the ground goes back during
 * 60% of the cycle, then the limb swings forward quickly. The other limb of the pair is at phase + π, the arm of a side goes
 * with the leg of the other side (its angle is the opposite of the leg of its own side).
 */
export function gait(phase) {
    const u = (((phase / (2 * Math.PI)) % 1) + 1) % 1;

    if (u < 0.6) {
        return 1 - (2 * u) / 0.6;
    }

    const k = (u - 0.6) / 0.4;
    return -1 + 2 * k * k * (3 - 2 * k);
}
