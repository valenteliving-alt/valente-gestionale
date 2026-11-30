import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
// Build del sito separato dell'app Fatturazione (cartella app-fatturazione, vedi il suo netlify.toml)
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'app-fatturazione/dist', emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL('./fatturazione.html', import.meta.url)) } },
})
