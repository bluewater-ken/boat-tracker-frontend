import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Two pages: B.O.S.S itself, and the office dashboard at /dashboard/.
  build: { rolldownOptions: { input: ['index.html', 'dashboard/index.html'] } },
})
