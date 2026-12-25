// Penumbra sharpen: contrast-adaptive sharpening at the final display size,
// so it works on every video, whether it is scaled up, down or not at all.

//!PARAM sharpness
//!TYPE float
//!MINIMUM 0.0
//!MAXIMUM 2.0
0.0

//!HOOK OUTPUT
//!BIND HOOKED
//!DESC Penumbra sharpen

float luma(vec3 c) { return dot(clamp(c, 0.0, 1.0), vec3(0.2627, 0.6780, 0.0593)); }

vec4 hook() {
    vec4 e4 = HOOKED_texOff(vec2(0.0));
    float e = luma(e4.rgb);
    float a = luma(HOOKED_texOff(vec2(-1.0, -1.0)).rgb);
    float b = luma(HOOKED_texOff(vec2( 0.0, -1.0)).rgb);
    float c = luma(HOOKED_texOff(vec2( 1.0, -1.0)).rgb);
    float d = luma(HOOKED_texOff(vec2(-1.0,  0.0)).rgb);
    float f = luma(HOOKED_texOff(vec2( 1.0,  0.0)).rgb);
    float g = luma(HOOKED_texOff(vec2(-1.0,  1.0)).rgb);
    float h = luma(HOOKED_texOff(vec2( 0.0,  1.0)).rgb);
    float i = luma(HOOKED_texOff(vec2( 1.0,  1.0)).rgb);

    float mn = min(e, min(min(b, d), min(f, h)));
    float mx = max(e, max(max(b, d), max(f, h)));
    float mnd = min(mn, min(min(a, c), min(g, i)));
    float mxd = max(mx, max(max(a, c), max(g, i)));

    // less sharpening where contrast is already high (no halos) and near black (no noise)
    float amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
    amp *= smoothstep(0.015, 0.08, e);

    float blur = (2.0 * (b + d + f + h) + (a + c + g + i)) / 12.0;
    float delta = (e - blur) * amp * sharpness * 1.8;

    // stay close to the brightness range of the neighbourhood
    float room = 0.012 + 0.10 * (mxd - mnd);
    delta = clamp(delta, mnd - e - room, mxd - e + room);
    e4.rgb = max(e4.rgb + vec3(delta), 0.0);
    return e4;
}
