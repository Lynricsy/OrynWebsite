/* stage：占位 */
vec3 shade(vec3 ro, vec3 rd) { return mix(vec3(.05,.008,.008), vec3(.05,.008,.008) * .3, smoothstep(-.2, .6, rd.y)); }
