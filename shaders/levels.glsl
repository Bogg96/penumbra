// Penumbra levels, after LevelsPlus by CeeJay.dk. Works on the values sent to the screen.

//!PARAM black_level
//!TYPE float
//!MINIMUM 0.0
//!MAXIMUM 0.1
0.0

//!PARAM mid_gamma
//!TYPE float
//!MINIMUM 0.7
//!MAXIMUM 1.4
1.0

//!HOOK OUTPUT
//!BIND HOOKED
//!DESC Penumbra levels

vec4 hook() {
    vec4 c = HOOKED_texOff(vec2(0.0));
    vec3 v = max((c.rgb - vec3(black_level)) / (1.0 - black_level), 0.0);
    c.rgb = pow(v, vec3(mid_gamma));
    return c;
}
