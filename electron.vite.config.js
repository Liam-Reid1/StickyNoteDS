import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          'main-global/index': resolve(__dirname, 'src/main/main-global/index.js'),
          'main-lan': resolve(__dirname, 'src/main/main-lan/index.js')
        }
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          notePreload: resolve(__dirname, 'src/preload/notePreload.js'),
          terminalPreload: resolve(__dirname, 'src/preload/terminalPreload.js')
        }
      }
    }
  },
  renderer: {
    build: {
      rollupOptions: {
        input: {
          note: resolve(__dirname, 'src/renderer/note/note.html'),
          terminal: resolve(__dirname, 'src/renderer/terminal/index.html')
        }
      }
    }
  }
});
