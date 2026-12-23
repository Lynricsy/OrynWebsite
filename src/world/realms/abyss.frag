/* abyss：占位 */
vec3 shade(vec3 ro, vec3 rd) { return mix(vec3(.004,.02,.03), vec3(.004,.02,.03) * .3, smoothstep(-.2, .6, rd.y)); }
