/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

// update(dt) runs at a fixed step with dt in seconds (1/60 by default): scale the motion by it
// (velocity × dt). draw() only draws the current state, whatever the display rate.
// time gives the seconds since the start, for motion that is a function of time. Y goes up.
import "@noxfly/canvas/global";

const ball = { pos: new Vec2(-200, 80), vel: new Vec2(260, 0) }; // px, px per second
const GRAVITY = -900; // px per second², downwards
const FLOOR = -100; // lowest y of the ball's center
let angle = 0;

window.setup = () => {
    createCanvas(null, null, { background: "#111" });
};

window.update = dt => {
    // velocity integrates the acceleration, position integrates the velocity
    ball.vel.y += GRAVITY * dt;
    ball.pos.add(ball.vel.x * dt, ball.vel.y * dt);

    if (ball.pos.y < FLOOR) {
        ball.pos.y = FLOOR;
        ball.vel.y = abs(ball.vel.y) * 0.9;
    }

    if (abs(ball.pos.x) > 250) {
        ball.pos.x = clamp(ball.pos.x, -250, 250);
        ball.vel.x *= -1;
    }

    if (abs(ball.vel.y) < 60 && ball.pos.y <= FLOOR + 1) {
        ball.vel.y = 700; // bounce forever
    }

    angle += TAU * 0.25 * dt; // a quarter turn per second, anticlockwise
};

window.draw = () => {
    // floor
    stroke("#333")
        .strokeWeight(2)
        .line(-270, FLOOR - 16, 270, FLOOR - 16);

    noStroke().fill("#4fc3f7").circle(ball.pos.x, ball.pos.y, 16);

    // a hand turning at a constant angular speed
    const handX = 50 * cos(angle);
    const handY = 160 + 50 * sin(angle);
    stroke("#81c784").strokeWeight(4);
    line(0, 160, handX, handY);

    // motion as a function of time
    const radius = 20 + 10 * sin(time * TAU);
    noStroke().fill(Color.hsl(time * 90, 0.7, 0.6));
    circle(-200, 160, radius);

    fill("#888").textSize(14).textFont("monospace").textAlign("center");
    text("velocity × dt", 0, -150);
    text("angle += speed × dt", 0, 90);
    text("radius = f(time)", -200, 110);
    text(`${fps.toFixed(0)} fps, ${floor(time)} s`, 200, 160);
};
