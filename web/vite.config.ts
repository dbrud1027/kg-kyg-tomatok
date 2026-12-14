import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Firebase SDK 청크(약 210kB gzip)는 데모 모드에서는 내려받지 않는다
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      // desktop-player.html: 데스크톱 앱의 토마토 뮤직 패널 (유튜브는 웹 주소가 있는 페이지에서만 재생돼서 웹앱과 같이 배포)
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        player: fileURLToPath(new URL('./desktop-player.html', import.meta.url)),
      },
      output: {
        // Vite 8(Rolldown)은 함수형 manualChunks만 지원한다
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/]node_modules[\\/](firebase|@firebase)[\\/]/.test(id)) return 'firebase';
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'react';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
