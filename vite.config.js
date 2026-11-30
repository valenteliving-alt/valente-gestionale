import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
// Il CRM (index.html). L'app Fatturazione ha un sito suo: vedi app-fatturazione/ e vite.fatturazione.config.js
export default defineConfig({
  plugins: [react()],
  build: { rollupOptions: { input: {
    main: fileURLToPath(new URL('./index.html', import.meta.url)),
  } } },
})
