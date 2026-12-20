// A marble: fbm veins (veins.glsl, a file of ours) colored by the cosine palette of the library.
#include <fbm>
#include <palette>
#include "./veins.glsl"

vec4 paint(vec2 uv, vec2 world) {
    float v = veins(world / uScale + vec2(uTime * 0.05, 0.0));
    vec3 color = palette(v, vec3(0.5), vec3(0.5), vec3(1.0), vec3(0.0, 0.1, 0.2));
    return vec4(color, 1.0);
}
