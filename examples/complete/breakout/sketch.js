/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// Breakout. The ball bounces on the walls, the paddle and the bricks; where it hits
// the paddle sets its new angle. Collisions are circle against rectangle: circleRect() gives the normal and the overlap.
// Mouse or arrow keys move the paddle, click or space launches the ball.
import { Color, circleRect, clamp, createSketch, HALF_PI, Rect, random, toRadians, Vec2 } from "@noxfly/canvas";

const W = 640;
const H = 480;
const BRICK_ROWS = 6;
const BRICK_COLS = 10;
const BRICK_H = 18;
const PADDLE = { w: 90, h: 12, y: -H / 2 + 28 }; // y: bottom edge, the world Y goes up
const BALL_R = 7;
const SPEED = 380; // px per second

const paddle = { x: 0 };
const ball = { pos: new Vec2(), vel: new Vec2(), stuck: true };
let bricks = [];
let lives = 3;
let score = 0;
let lastPointerX = 0;

function resetBall() {
    ball.stuck = true;
    ball.vel.set(0, 0);
}

function restart() {
    const bw = W / BRICK_COLS;
    bricks = [];

    // rows from the top: a Rect goes from (x, y) to (x + width, y + height), so y is the bottom edge
    for (let r = 0; r < BRICK_ROWS; r++) {
        for (let c = 0; c < BRICK_COLS; c++) {
            const x = -W / 2 + c * bw + 2;
            const y = H / 2 - 50 - r * (BRICK_H + 4) - BRICK_H;

            bricks.push({
                x,
                y,
                width: bw - 4,
                height: BRICK_H,
                color: Color.hsl(r * 35, 0.7, 0.55),
                alive: true,
            });
        }
    }

    lives = 3;
    score = 0;
    resetBall();
}

function launch() {
    if (lives === 0 || bricks.every(b => !b.alive)) {
        return restart();
    }

    if (!ball.stuck) {
        return;
    }

    ball.stuck = false;
    const angle = HALF_PI + random(-0.4, 0.4);
    ball.vel.copy(Vec2.fromAngle(angle, SPEED));
}

// circle against rectangle: pushes the ball out and returns the hit normal, or null
function collide(r) {
    const contact = circleRect(ball.pos, BALL_R, r);

    if (!contact || contact.depth === 0) {
        return null;
    }

    ball.pos.add(contact.normal.x * contact.depth, contact.normal.y * contact.depth);
    return contact.normal;
}

function bounce(n) {
    // reflect: v - 2 (v · n) n, only when moving into the surface
    const dot = ball.vel.dot(n);

    if (dot < 0) {
        ball.vel.sub(n.x * 2 * dot, n.y * 2 * dot);
    }
}

restart();

createSketch({
    background: "#0d0f14",

    update(dt, s) {
        const { input } = s;

        if (input.justPressed("Mouse0") || input.justPressed("Space")) {
            launch();
        }

        // paddle: the mouse when it moves, else the keys
        if (input.pointer.x !== lastPointerX) {
            paddle.x = input.pointer.world.x;
            lastPointerX = input.pointer.x;
        }

        const paddleLimit = W / 2 - PADDLE.w / 2;
        paddle.x += input.axis("ArrowLeft", "ArrowRight") * 500 * dt;
        paddle.x = clamp(paddle.x, -paddleLimit, paddleLimit);

        if (ball.stuck) {
            const restY = PADDLE.y + PADDLE.h + BALL_R + 1;
            ball.pos.set(paddle.x, restY);
            return;
        }

        ball.pos.add(ball.vel.x * dt, ball.vel.y * dt);

        // walls
        const wallX = W / 2 - BALL_R;

        if (ball.pos.x < -wallX || ball.pos.x > wallX) {
            ball.pos.x = clamp(ball.pos.x, -wallX, wallX);
            ball.vel.x *= -1;
        }

        if (ball.pos.y > H / 2 - BALL_R) {
            ball.pos.y = H / 2 - BALL_R;
            ball.vel.y = -Math.abs(ball.vel.y);
        }

        if (ball.pos.y < -H / 2 - BALL_R) {
            lives--;
            resetBall();
            return;
        }

        // paddle: the hit position sets the angle, from -60° to +60° around the vertical
        const p = new Rect(paddle.x - PADDLE.w / 2, PADDLE.y, PADDLE.w, PADDLE.h);

        if (collide(p) && ball.vel.y < 0) {
            const hitX = (ball.pos.x - paddle.x) / (PADDLE.w / 2);
            const offset = clamp(hitX, -1, 1);
            const angle = HALF_PI - offset * toRadians(60);
            const speed = SPEED + score * 2;
            ball.vel.copy(Vec2.fromAngle(angle, speed));
        }

        // bricks: one per step
        for (const b of bricks) {
            if (!b.alive) {
                continue;
            }

            const n = collide(b);

            if (n) {
                bounce(n);
                b.alive = false;
                score++;
                break;
            }
        }
    },

    draw(g) {
        g.noFill()
            .stroke("#2a2f3a")
            .strokeWeight(2)
            .rect(-W / 2, -H / 2, W, H);

        g.noStroke();

        for (const b of bricks) {
            if (b.alive) {
                g.fill(b.color).rect(b.x, b.y, b.width, b.height, 3);
            }
        }

        g.fill("#eceff1").rect(paddle.x - PADDLE.w / 2, PADDLE.y, PADDLE.w, PADDLE.h, 6);
        g.fill("#fff176").circle(ball.pos.x, ball.pos.y, BALL_R);

        // above the frame
        g.fill("#aaa").textSize(15).textFont("monospace");
        g.textAlign("left", "alphabetic").text(`score ${score}`, -W / 2, H / 2 + 12);
        g.textAlign("right").text(`lives ${"●".repeat(lives)}`, W / 2, H / 2 + 12);

        const won = bricks.every(b => !b.alive);

        if (lives === 0 || won || ball.stuck) {
            let message = "click or space to launch";

            if (lives === 0) {
                message = "Game over · click";
            } else if (won) {
                message = "You win · click";
            }

            const messageSize = lives === 0 || won ? 30 : 16;

            g.fill("#eee").textSize(messageSize).textFont("sans-serif").textAlign("center").text(message, 0, -60);
        }
    },
});
