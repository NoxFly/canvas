/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Snake. The snake moves one cell per tick; eating grows it and speeds it up.
// update(dt) adds up the time and moves the snake once per tick, whatever the frame rate.
// Arrow keys (or WASD by position: ZQSD on an AZERTY keyboard) turn, queued so that two quick
// presses are both played. Hitting a wall or yourself ends the game; space restarts.
import { Color, createSketch, randomInt } from "@noxfly/canvas";

const CELL = 22;
const COLS = 28;
const ROWS = 20;
// the grid is Y-up like the world: row 0 at the bottom
const KEYS = {
    ArrowUp: [0, 1],
    KeyW: [0, 1],
    ArrowDown: [0, -1],
    KeyS: [0, -1],
    ArrowLeft: [-1, 0],
    KeyA: [-1, 0],
    ArrowRight: [1, 0],
    KeyD: [1, 0],
};

let snake;
let dir;
let queue;
let food;
let tick;
let elapsed;
let over;
let score;
let best = 0;

function placeFood() {
    do {
        food = [randomInt(COLS - 1), randomInt(ROWS - 1)];
    } while (snake.some(([x, y]) => x === food[0] && y === food[1]));
}

function restart() {
    snake = [
        [6, 10],
        [5, 10],
        [4, 10],
    ];
    dir = [1, 0];
    queue = [];
    tick = 0.14; // seconds per move
    elapsed = 0;
    over = false;
    score = 0;
    placeFood();
}

function turn(next) {
    if (queue.length >= 3) {
        return;
    }

    // no half-turn: compare with the last queued direction
    const last = queue[queue.length - 1] ?? dir;

    if (next[0] !== -last[0] || next[1] !== -last[1]) {
        queue.push(next);
    }
}

function move() {
    if (queue.length > 0) {
        dir = queue.shift();
    }

    const [hx, hy] = snake[0];
    const head = [hx + dir[0], hy + dir[1]];

    const hitWall = head[0] < 0 || head[0] >= COLS || head[1] < 0 || head[1] >= ROWS;
    const hitSelf = snake.slice(0, -1).some(([x, y]) => x === head[0] && y === head[1]);

    if (hitWall || hitSelf) {
        over = true;
        best = Math.max(best, score);
        return;
    }

    snake.unshift(head);

    if (head[0] === food[0] && head[1] === food[1]) {
        score++;
        tick = Math.max(0.06, tick - 0.004);
        placeFood();
    } else {
        snake.pop();
    }
}

restart();

createSketch({
    background: "#101418",

    update(dt, { input }) {
        if (over) {
            if (input.justPressed("Space")) {
                restart();
            }

            return;
        }

        for (const [code, next] of Object.entries(KEYS)) {
            if (input.justPressed(code)) {
                turn(next);
            }
        }

        elapsed += dt;

        while (elapsed >= tick && !over) {
            elapsed -= tick;
            move();
        }
    },

    draw(g, _alpha, _camera, s) {
        const x0 = (-COLS * CELL) / 2;
        const y0 = (-ROWS * CELL) / 2;
        const top = -y0;

        // board
        g.noStroke()
            .fill("#161c22")
            .rect(x0, y0, COLS * CELL, ROWS * CELL);

        // food, pulsing
        const [fx, fy] = food;
        const pulse = CELL * (0.3 + 0.05 * Math.sin(s.time * 8));
        const foodX = x0 + (fx + 0.5) * CELL;
        const foodY = y0 + (fy + 0.5) * CELL;
        g.fill("#e57373").circle(foodX, foodY, pulse);

        // snake: the head is brighter, the tail fades
        snake.forEach(([x, y], i) => {
            const lightness = 0.6 - (i / snake.length) * 0.3;
            const left = x0 + x * CELL + 1;
            const bottom = y0 + y * CELL + 1;
            g.fill(Color.hsl(140, 0.6, lightness));
            g.rect(left, bottom, CELL - 2, CELL - 2, 5);
        });

        g.fill("#ddd").textFont("monospace").textSize(16).textAlign("left");
        g.text(`score ${score}   best ${best}`, x0, top + 12);

        if (over) {
            g.fill("#000000aa").rect(x0, y0, COLS * CELL, ROWS * CELL);
            g.textAlign("center").fill("#eee").textFont("sans-serif").textSize(32).text("Game over", 0, 10);
            g.fill("#aaa").textFont("monospace").textSize(16).text("space to restart", 0, -24);
        }
    },
});
