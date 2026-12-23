/* cinema：占位 */
vec3 shade(vec3 ro, vec3 rd) { return mix(vec3(.01,.02,.05), vec3(.01,.02,.05) * .3, smoothstep(-.2, .6, rd.y)); }
