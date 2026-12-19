import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createBriefingHandler } from './api/ai/briefing';
import { createParseDisruptionHandler } from './api/ai/parse-disruption';
import { createSigninHandler } from './api/auth/signin';
import { createSignupHandler } from './api/auth/signup';
import { createHealthHandler } from './api/health';
import { createSyncPlansHandler } from './api/plans/sync';
import { createSolveHandler } from './api/solve';

function localApiParityPlugin(): Plugin {
  const healthHandler = createHealthHandler();
  const solveHandler = createSolveHandler();
  const parseHandler = createParseDisruptionHandler();
  const briefingHandler = createBriefingHandler();
  const signupHandler = createSignupHandler();
  const signinHandler = createSigninHandler();
  const syncPlansHandler = createSyncPlansHandler();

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
    if (pathname === '/api/ai/parse-disruption') {
      void parseHandler(req, res).catch(next);
      return;
    }
    if (pathname === '/api/ai/briefing') {
      void briefingHandler(req, res).catch(next);
      return;
    }
    if (pathname === '/api/auth/signup') {
      void signupHandler(req, res).catch(next);
      return;
    }
    if (pathname === '/api/auth/signin') {
      void signinHandler(req, res).catch(next);
      return;
    }
    if (pathname === '/api/plans/sync') {
      void syncPlansHandler(req, res).catch(next);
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
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/zod/')) {
            return 'zod-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
