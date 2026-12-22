// Thin veins: fbm of a point moved by fbm, made into bands.
float veins(vec2 p) {
    float n = fbm(p + fbm(p * 2.0));
    return 0.5 + 0.5 * sin(n * 9.0);
}
