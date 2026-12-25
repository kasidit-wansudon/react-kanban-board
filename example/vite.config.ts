import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { boardApi } from './api.ts'
import { cards, lanes } from './data.ts'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'board-api',
      configureServer: (server) => void server.middlewares.use('/api', boardApi({ lanes, cards }, 400)),
    },
  ],
})
