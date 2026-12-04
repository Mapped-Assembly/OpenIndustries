import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    copyPublicDir: false,
    outDir: 'dist-sdk',
    lib: { entry: { 'rust-runtime': 'src/sdk/rust-runtime.ts', rust: 'src/sdk/rust.ts', runtime: 'src/sdk/runtime.ts', openforma: 'src/sdk/openforma.ts', renderer: 'src/sdk/renderer.ts', sensors: 'src/sdk/sensors.ts', scene: 'src/sdk/scene.ts', assets: 'src/sdk/assets.ts', 'space-ir': 'src/sdk/space-ir.ts' }, formats: ['es'] },
    rollupOptions: { external: id => id === 'three' || id.startsWith('three/') },
  },
});
