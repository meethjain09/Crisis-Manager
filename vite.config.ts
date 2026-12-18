import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createHealthHandler } from './api/health';
import { createSolveHandler } from './api/solve';

function localApiParityPlugin(): Plugin {
  const healthHandler = createHealthHandler();
  const solveHandler = createSolveHandler();

  const middleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: (err?: unknown) => void,
  ): void => {
    const pathname = (req.url ?? '').split('?').at(0) ?? '';
    if (pathname === '/api/health') {
      void healthHandler(req, res).catch(next);
      return;
    }
    if (pathname === '/api/solve') {
      void solveHandler(req, res).catch(next);
      return;
    }
    next();
  };

  return {
    name: 'crisis-manager-local-api',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiParityPlugin()],
  build: {
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
