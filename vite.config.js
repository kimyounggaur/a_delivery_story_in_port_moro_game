import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // 기본 게임이 쓰는 three 본체와 애드온 둘만 'three' 조각에 둔다. 그 밖의 애드온은 정하지 않아서,
          // 그것을 부르는 조각(필요할 때만 받는 gfx)을 따라가게 한다. 안 그러면 모든 사람이 시험판의 애드온까지 받는다.
          if (id.includes('/node_modules/three/examples/jsm/')) return /GLTFLoader|BufferGeometryUtils/.test(id) ? 'three' : undefined;
          if (id.includes('/node_modules/three/')) return 'three';
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
        },
      },
    },
  },
});
