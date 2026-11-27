import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Dev-only: serve api/chat.ts under `npm run dev` so the Gemini path can be tried locally
// (reads GEMINI_API_KEY from the shell env or from .env / .env.local). On Vercel, api/chat.ts is a serverless function.
function devApi(): Plugin {
  return {
    name: 'dev-api-chat',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req, res) => {
        try {
          const mod = await server.ssrLoadModule('/api/chat.ts');
          let body = '';
          for await (const chunk of req) body += chunk;
          const shim = Object.assign(req, { body: body ? JSON.parse(body) : undefined });
          const r = Object.assign(res, {
            status(code: number) {
              res.statusCode = code;
              return r;
            },
            json(obj: unknown) {
              res.setHeader('content-type', 'application/json');
              res.end(JSON.stringify(obj));
              return r;
            },
          });
          await mod.default(shim, r);
        } catch (e) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Load server-only GEMINI_* vars from .env files into process.env for the dev API route.
  // Only GEMINI_* keys are read here; the browser bundle still only sees VITE_* vars.
  const env = loadEnv(mode, process.cwd(), 'GEMINI_');
  // A value set in the shell wins; values we loaded from .env are refreshed when the config reloads.
  const g = globalThis as { __gcEnvFromFile?: Set<string> };
  g.__gcEnvFromFile ??= new Set();
  for (const [k, v] of Object.entries(env)) {
    if (process.env[k] === undefined || g.__gcEnvFromFile.has(k)) {
      process.env[k] = v;
      g.__gcEnvFromFile.add(k);
    }
  }
  return {
  plugins: [react(), devApi()],
  build: {
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('/src/data/') && id.endsWith('.json')) return 'datasets';
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-') || id.includes('node_modules/victory')) return 'charts';
          if (id.includes('node_modules/react')) return 'react';
        },
      },
    },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  };
}) as never;
