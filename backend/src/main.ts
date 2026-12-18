import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { setupApp } from './app.setup.js';
import { createProductionDependencies } from './infrastructure/composition.js';
import { loadConfig } from './infrastructure/config.js';

/** Local server. Configuration comes from the environment (`node --env-file=.env`, see README). */
async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  const deps = await createProductionDependencies(config, 5);
  const app = setupApp(await NestFactory.create(AppModule.forRoot(deps)), {
    corsOrigins: config.corsOrigins,
  });
  await app.listen(process.env.PORT ?? 3000);
}

await bootstrap();
