import { createServerApp } from './server';

async function startDevelopmentServer() {
  const app = await createServerApp();
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });

  app.use(vite.middlewares);

  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Meridian development server running on http://0.0.0.0:${port}`);
  });
}

void startDevelopmentServer().catch((error) => {
  console.error('Meridian development server failed to start:', error);
  process.exitCode = 1;
});
