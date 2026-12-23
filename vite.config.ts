import { defineConfig, type Plugin } from 'vite';

/** 着色器以源码形式进包：构建时去掉注释与缩进。预处理指令要独占一行，所以保留换行 */
const slimShaders: Plugin = {
  name: 'slim-shaders', apply: 'build', enforce: 'pre',
  transform(code, id) {
    if (!/\.(frag|glsl)\?raw$/.test(id)) return;
    const src: string = JSON.parse(code.slice(code.indexOf('"'), code.lastIndexOf('"') + 1));
    const slim = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/^\s+|[ \t]+$/gm, '').replace(/ *([=+\-*/<>?:,;(){}]) */g, (m, op: string, at: number, all: string) => (all.lastIndexOf('#', at) > all.lastIndexOf('\n', at) ? m : op));
    return { code: `export default ${JSON.stringify(slim)}`, map: null };
  },
};

export default defineConfig({
  plugins: [slimShaders],
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1' },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
