import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    copyPublicDir: false,
    outDir: 'dist-sdk',
    lib: { entry: { rust: 'src/sdk/rust.ts', runtime: 'src/sdk/runtime.ts', renderer: 'src/sdk/renderer.ts', sensors: 'src/sdk/sensors.ts', scene: 'src/sdk/scene.ts', assets: 'src/sdk/assets.ts', 'space-ir': 'src/sdk/space-ir.ts' }, formats: ['es'] },
    rollupOptions: { external: id => id === '@forma/runtime' || id.startsWith('@forma/runtime/') || id === 'three' || id.startsWith('three/') },
  },
});
