// Penumbra: natural colour while the brightness boost is on.
// libplacebo 7.360 and later scales colour up together with brightness when it expands
// a picture. Earlier versions kept the colour strength of the film. This restores that:
// it remembers the picture before the boost and limits the colour afterwards.

//!PARAM src_wide
//!DESC 1 when the film uses BT.2020 primaries
//!TYPE DYNAMIC float
//!MINIMUM 0
//!MAXIMUM 1
0.0

//!HOOK MAIN
//!BIND HOOKED
//!SAVE PRE_BOOST
//!COMPONENTS 4
//!DESC boost colour (remember)
vec4 hook() {
    // Stored in PQ so that a low precision texture still holds dark detail.
    vec3 c = max(linearize(HOOKED_texOff(0)).rgb, 0.0) * 203.0 / 10000.0;
    vec3 y = pow(c, vec3(0.1593017578125));
    return vec4(pow((0.8359375 + 18.8515625 * y) / (1.0 + 18.6875 * y), vec3(78.84375)), 1.0);
}

//!HOOK OUTPUT
//!BIND HOOKED
//!BIND PRE_BOOST
//!DESC boost colour (natural)
const mat3 RGB2020_XYZ = mat3(0.636958, 0.262700, 0.0, 0.144617, 0.677998, 0.028073, 0.168881, 0.059302, 1.060985);
const mat3 RGB709_XYZ = mat3(0.412391, 0.212639, 0.019331, 0.357584, 0.715169, 0.119195, 0.180481, 0.072192, 0.950532);
const mat3 HPE = mat3(0.40024, -0.22630, 0.0, 0.70760, 1.16532, 0.0, -0.08081, 0.04570, 0.91822);
const mat3 XTALK = mat3(0.92, 0.04, 0.04, 0.04, 0.92, 0.04, 0.04, 0.04, 0.92);
const mat3 LMS_IPT = mat3(0.4, 4.4550, 0.8056, 0.4, -4.8510, 0.3572, 0.2, 0.3960, -1.1628);
const mat3 IPT_LMS = mat3(1.0000000, 1.0000000, 1.0000000, 0.0975689, -0.1138765, 0.0326151, 0.2052264, 0.1332172, -0.6768872);
const mat3 LMS_RGB2020 = mat3(3.4368149, -0.7910573, -0.0257266, -2.5067740, 1.9836013, -0.0991423, 0.0699520, -0.1925453, 1.1248743);

vec3 pq_enc(vec3 c) { vec3 y = pow(max(c, 0.0), vec3(0.1593017578125)); return pow((0.8359375 + 18.8515625 * y) / (1.0 + 18.6875 * y), vec3(78.84375)); }
vec3 pq_dec(vec3 c) { vec3 p = pow(max(c, 0.0), vec3(1.0 / 78.84375)); return pow(max(p - 0.8359375, 0.0) / (18.8515625 - 18.6875 * p), vec3(1.0 / 0.1593017578125)); }

vec4 hook() {
    // While the boost runs the output is always BT.2020 PQ. linearize() here would use the film's own curve.
    vec4 col = HOOKED_texOff(0);
    // Average over the area of one screen pixel, so fine detail and grain stay calm.
    vec2 d = 0.25 * PRE_BOOST_size / HOOKED_size;
    vec3 src = 0.25 * (pq_dec(PRE_BOOST_texOff(vec2(-d.x, -d.y)).rgb) + pq_dec(PRE_BOOST_texOff(vec2(d.x, -d.y)).rgb) + pq_dec(PRE_BOOST_texOff(vec2(-d.x, d.y)).rgb) + pq_dec(PRE_BOOST_texOff(vec2(d.x, d.y)).rgb));
    mat3 to_lms = XTALK * HPE;
    vec3 a = LMS_IPT * pq_enc(to_lms * ((src_wide > 0.5 ? RGB2020_XYZ : RGB709_XYZ) * src));
    mat3 out_ipt = to_lms * RGB2020_XYZ;
    vec3 b = LMS_IPT * pq_enc(out_ipt * pq_dec(col.rgb));
    if (b.x <= a.x || b.x < 1e-4) return col;
    float have = length(b.yz);
    vec2 hull = vec2(a.x, b.x);
    hull = ((hull - 6.0) * hull + 9.0) * hull;
    float want = length(a.yz) * min(a.x / b.x, hull.y / hull.x);
    if (have < 1e-5 || want >= have) return col;
    b.yz *= want / have;
    vec3 rgb = LMS_RGB2020 * pq_dec(IPT_LMS * b);
    col.rgb = pq_enc(rgb);
    return col;
}
