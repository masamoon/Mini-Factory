import { defineConfig } from 'vite'

export default defineConfig({
  // GitHub project Pages is served below /Mini-Factory/. Keep local development
  // at the origin root so the existing dev and Playwright URLs remain simple.
  base: process.env.GITHUB_ACTIONS ? '/Mini-Factory/' : '/',
  server: { port: 4173 },
  build: { target: 'es2022' }
})
