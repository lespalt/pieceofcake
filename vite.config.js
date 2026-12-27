// Builds both browser variants and connects the local development and preview servers to the Node API.
import { join } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import { recipeRoute } from './backend/node/recipe-route.js'
import { createDevStats } from './backend/node/dev-stats.js'

const project = import.meta.dirname
const frontend = join(project, 'frontend')

export default defineConfig(({ mode }) => {
  const hosted = mode === 'hosted'
  const { PIECE_OF_CAKE_OPENAI_KEY } = loadEnv(mode, project, 'PIECE_OF_CAKE_')
  function configure(server) {
    const stats = createDevStats()
    server.middlewares.use('/api/stats', stats.route)
    server.middlewares.use('/api/recipe', recipeRoute(PIECE_OF_CAKE_OPENAI_KEY?.trim(), { stats }))
  }
  return {
    root: frontend,
    envDir: project,
    base: './',
    server: {
      fs: { allow: [frontend, join(project, 'shared'), join(project, 'node_modules')] }
    },
    build: {
      outDir: hosted ? join(project, 'dist', 'hosted') : join(project, 'dist'),
      // The standalone build shares its parent directory with the hosted output.
      emptyOutDir: hosted
    },
    plugins: [{ name: 'recipe-import', configureServer: configure, configurePreviewServer: configure }]
  }
})
