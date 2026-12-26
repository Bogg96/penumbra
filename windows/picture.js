// Maps the settings onto mpv options. Pure function, so it can be tested on its own.
const path = require('path')
const A = 'Anime4K_'; const DS = [A + 'AutoDownscalePre_x2', A + 'AutoDownscalePre_x4']; const CL = A + 'Clamp_Highlights'
const { filters } = require('./bars')
const ENHANCE = {
  off: [],
  film: ['FSRCNNX_x2_8-0-4-1', 'adaptive-sharpen'],
  artcnn: ['ArtCNN_C4F16'], artcnnds: ['ArtCNN_C4F16_DS'],
  animeA: [CL, A + 'Restore_CNN_VL', A + 'Upscale_CNN_x2_VL', ...DS, A + 'Upscale_CNN_x2_M'],
  animeB: [CL, A + 'Restore_CNN_Soft_VL', A + 'Upscale_CNN_x2_VL', ...DS, A + 'Upscale_CNN_x2_M'],
  animeC: [CL, A + 'Upscale_Denoise_CNN_x2_VL', ...DS, A + 'Upscale_CNN_x2_M'],
  animeAA: [CL, A + 'Restore_CNN_VL', A + 'Upscale_CNN_x2_VL', A + 'Restore_CNN_M', ...DS, A + 'Upscale_CNN_x2_M'],
  animeBB: [CL, A + 'Restore_CNN_Soft_VL', A + 'Upscale_CNN_x2_VL', ...DS, A + 'Restore_CNN_Soft_M', A + 'Upscale_CNN_x2_M'],
  animeCA: [CL, A + 'Upscale_Denoise_CNN_x2_VL', ...DS, A + 'Restore_CNN_M', A + 'Upscale_CNN_x2_M'],
  rtx: []
}
const HDR_TRC = new Set(['pq', 'hlg', 'st2084'])
function build (s, c, shaderDir) {
  const P = s.picture; const o = {}
  const srcHdr = HDR_TRC.has(c.gamma)
  const rtxOk = s.decode.hwdec && !c.noRtx
  const rtxHdr = P.rtxHdr && rtxOk && !srcHdr && P.hdr && c.displayHdr !== false
  const out = P.hdr && c.displayHdr !== false
  o['target-colorspace-hint'] = out ? (c.displayHdr == null ? 'auto' : 'yes') : 'no'
  o['target-colorspace-hint-mode'] = P.toneMapBy === 'monitor' ? 'source' : 'target'
  // With HDR off on a screen that is still in HDR mode, 203 nits gives a normal SDR picture.
  o['target-peak'] = out ? (P.toneMapBy === 'monitor' || !P.peak ? 'auto' : String(P.peak)) : (c.displayHdr ? '203' : 'auto')
  o['target-contrast'] = P.oled ? 'inf' : 'auto'
  o['target-gamut'] = out && P.gamut !== 'auto' ? P.gamut : 'auto'
  o['inverse-tone-mapping'] = out && !rtxHdr && (srcHdr ? P.boostHdrToo : P.sdrBoost) ? 'yes' : 'no'
  o['tone-mapping'] = P.toneMapping; o['gamut-mapping-mode'] = P.gamutMode
  o['hdr-compute-peak'] = 'yes'; o['hdr-peak-percentile'] = 99.995
  o['hdr-contrast-recovery'] = P.contrastRecovery; o['tone-mapping-exposure'] = P.exposure
  for (const k of ['saturation', 'contrast', 'brightness', 'gamma']) o[k] = P[k]
  o.deband = P.deband ? 'yes' : 'no'
  o.scale = P.scale; o.dscale = P.dscale; o['correct-downscaling'] = 'yes'; o['linear-downscaling'] = 'yes'
  const sh = []
  if (P.denoise) sh.push('nlmeans')
  sh.push(...(ENHANCE[P.enhance] || []))
  if (P.vibrance > 0) sh.push('vibrance')
  if (P.sharpness > 0) sh.push('sharpen')
  if (P.blackLevel > 0) sh.push('levels')
  // The engine strengthens colour together with brightness; this keeps the film's own colour, as mpv 0.40 did.
  if (o['inverse-tone-mapping'] === 'yes') sh.push('boost-colour')
  o['glsl-shaders'] = sh.map(f => path.join(shaderDir, f + '.glsl')).concat(c.userShaders || [])
  o['glsl-shader-opts'] = { vibrance: String(P.vibrance), sharpness: String(P.sharpness), black_level: String(P.blackLevel), src_wide: c.primaries === 'bt.2020' ? '1' : '0' }
  // NVIDIA RTX: super resolution and SDR to HDR run in the driver, as one filter.
  const vsr = P.enhance === 'rtx' && rtxOk; let rtx = null
  if (vsr || rtxHdr) {
    const scale = vsr && c.w && c.outW ? Math.min(c.outW / c.w, c.outH / c.h) : 1
    const parts = []
    if (vsr && scale > 1.05) parts.push('scaling-mode=nvidia', 'scale=' + (Math.min(scale, 4)).toFixed(3))
    if (rtxHdr) parts.push('nvidia-true-hdr=yes')
    if (parts.length) rtx = 'd3d11vpp=' + parts.join(':')
  }
  const dyn = c.cropDynamic && !rtx
  o.hwdec = !s.decode.hwdec ? 'no' : dyn ? 'auto-copy-safe' : rtx ? 'd3d11va' : 'auto-safe'
  const vf = []; if (rtx) vf.push('@rtx:' + rtx); if (dyn) vf.push(...filters(['crop', 'edge'], c.bars))
  o.vf = vf.join(',')
  o.deinterlace = s.frame.deinterlace
  o['video-sync'] = s.frame.smooth ? 'display-resample' : 'audio'; o.interpolation = s.frame.smooth ? 'yes' : 'no'; o.tscale = 'oversample'
  return { props: o, info: { srcHdr, out, rtxHdr, noRtx: !!c.noRtx, boost: o['inverse-tone-mapping'] === 'yes', vsr: !!(vsr && rtx && rtx.includes('scaling-mode')), rtx: !!rtx, dyn } }
}
function buildSubs (s) {
  const S = s.subs
  return { 'sub-font-size': S.size, 'sub-color': S.color, 'sub-pos': S.pos, 'sub-font': S.font || 'sans-serif', 'sub-bold': S.bold ? 'yes' : 'no', 'sub-border-style': S.style === 'box' ? 'background-box' : 'outline-and-shadow', 'sub-back-color': S.style === 'box' ? '#B0000000' : '#80000000', 'sub-ass-override': S.overrideAss ? 'force' : 'scale', 'sub-hdr-peak': String(S.hdrBrightness), 'image-subs-hdr-peak': String(Math.max(S.hdrBrightness, 100)) }
}
function buildAudio (s) {
  const A = s.audio; const af = []
  if (A.night) af.push('@night:lavfi=[dynaudnorm=f=300:g=21:p=0.85:m=6:s=12]')
  return { 'audio-device': A.device || 'auto', 'audio-exclusive': A.exclusive ? 'yes' : 'no', 'audio-spdif': A.passthrough ? 'ac3,eac3,dts-hd,truehd' : '', af: af.join(','), 'audio-swresample-o': { center_mix_level: (0.7071 * Math.pow(10, A.dialogue / 20)).toFixed(3) } }
}
module.exports = { build, buildSubs, buildAudio, ENHANCE, HDR_TRC }
