import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    // Simulates a browser environment in Node.js
    environment: 'jsdom',
    // Automatically cleans up DOM elements after each test
    globals: true,
  },
  resolve: {
    alias: {
      // Matches the default Next.js path alias (adjust if using a different prefix)
      '@': path.resolve(__dirname, './src'),
    },
  },
})