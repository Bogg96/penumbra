// Vibrance for mpv (vo=gpu-next)
// Boosts dull colours a lot and already-saturated colours very little,
// so skin and neon highlights don't get pushed into clipping.
// Strength: set in mpv.conf with  glsl-shader-opts=vibrance=0.6
// v2: ignores sub-black noise and fades out near black (fixes coloured specks in black bars)

//!PARAM vibrance
//!TYPE float
//!MINIMUM 0.0
//!MAXIMUM 2.0
0.6

//!HOOK MAIN
//!BIND HOOKED
//!DESC Vibrance (adaptive saturation)

vec4 hook() {
    vec4 c = HOOKED_texOff(0);

    // drop below-black noise from compression/YCbCr conversion
    vec3 rgb = max(c.rgb, 0.0);

    float mx = max(rgb.r, max(rgb.g, rgb.b));
    float mn = min(rgb.r, min(rgb.g, rgb.b));

    // relative saturation, safely limited to 0..1
    float sat = clamp((mx - mn) / max(mx, 1e-3), 0.0, 1.0);

    // don't touch near-black pixels (noise lives there)
    float fade = smoothstep(0.02, 0.10, mx);

    // BT.2020 luma weights (HDR); close enough for SDR too
    float luma = dot(rgb, vec3(0.2627, 0.6780, 0.0593));

    // the less saturated a pixel already is, the more it gets boosted
    float amt = vibrance * (1.0 - sat) * (1.0 - sat) * fade;

    c.rgb = max(mix(vec3(luma), rgb, 1.0 + amt), 0.0);
    return c;
}
