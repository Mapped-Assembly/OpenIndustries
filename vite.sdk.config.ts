import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-sdk',
    lib: { entry: { renderer: 'src/sdk/renderer.ts', sensors: 'src/sdk/sensors.ts' }, formats: ['es'] },
    rollupOptions: { external: id => id === 'three' || id.startsWith('three/') },
  },
});
