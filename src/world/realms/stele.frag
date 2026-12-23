/* stele：占位 */
vec3 shade(vec3 ro, vec3 rd) { return mix(vec3(.03,.03,.03), vec3(.03,.03,.03) * .3, smoothstep(-.2, .6, rd.y)); }
