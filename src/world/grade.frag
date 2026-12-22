#version 300 es
precision highp float;
/* HDR → 显示：泛光、光晕、曝光、白闪、暗角、色调曲线。alpha 存亮度给 FXAA。 */
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec2 uOut;
uniform vec4 uPost;    // x 曝光 y 泛光 z 暗角 w 白闪
uniform float uBlack;
uniform float uBloomNorm;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 q = (uv - .5) * vec2(uOut.x / uOut.y, 1.);
  vec3 b = texture(uBloom, uv).rgb * uBloomNorm;
  vec3 c = mix(texture(uScene, uv).rgb, b, uPost.y);
  c += b * vec3(1., .42, .22) * uPost.y * .18;            // 胶片光晕：高光外缘偏暖
  c *= 1. - uPost.z * smoothstep(.25, 1.25, length(q));
  c = c * uPost.x + vec3(1., .97, .92) * uPost.w * uPost.w * 12.;
  c *= 1. - uBlack;
  c = (c * (2.51 * c + .03)) / (c * (2.43 * c + .59) + .14);
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  o = vec4(c, dot(c, vec3(.299, .587, .114)));
}
