/* bridge：占位 */
vec3 shade(vec3 ro, vec3 rd) { return mix(vec3(.10,.05,.05), vec3(.10,.05,.05) * .3, smoothstep(-.2, .6, rd.y)); }
