/* gorge：占位 */
vec3 shade(vec3 ro, vec3 rd) { return mix(vec3(.03,.05,.035), vec3(.03,.05,.035) * .3, smoothstep(-.2, .6, rd.y)); }
