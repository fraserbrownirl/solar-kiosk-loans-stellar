import fastifyCors from "@fastify/cors";
import fastifyJwt from "@fastify/jwt";
import fastifyRateLimit from "@fastify/rate-limit";
import fastifySwagger from "@fastify/swagger";
import fastifySwaggerUi from "@fastify/swagger-ui";
import type { PublicConfig } from "@solar/shared";
import Fastify, { type FastifyError } from "fastify";

import type { StellarService } from "./chain.js";
import type { Database } from "./db.js";
import type { ReporterQueue } from "./queue.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerPublicRoutes } from "./routes/public.js";
import { sharedSchemas } from "./schemas.js";
import type { VrmClient } from "./vrm.js";

export interface AppOptions {
  config: PublicConfig;
  db: Database;
  chain: StellarService;
  vrm: VrmClient;
  /** Absent when jobs are disabled, which makes the API read-only. */
  queue?: ReporterQueue | undefined;
  allowedOrigin: string;
  jwtSecret: string;
  trustProxy?: boolean;
  /** Whether the first index after startup has finished. */
  isReady: () => boolean;
}

export async function buildApp(options: AppOptions) {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? "info" },
    trustProxy: options.trustProxy ?? false,
  });
  await app.register(fastifyCors, {
    origin: options.allowedOrigin === "*" ? true : options.allowedOrigin,
  });
  await app.register(fastifyJwt, { secret: options.jwtSecret });
  await app.register(fastifyRateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: "Solar kiosk loans API",
        version: "1.0.0",
        description: "VRM-driven solar kiosk loans on Stellar",
      },
      components: {
        securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      },
    },
    refResolver: {
      buildLocalReference: (json, _baseUri, _fragment, index) =>
        typeof json.$id === "string" ? json.$id : `schema-${index}`,
    },
  });
  await app.register(fastifySwaggerUi, { routePrefix: "/docs" });
  for (const schema of sharedSchemas) app.addSchema(schema);

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    // Only HttpError and Fastify's own errors carry a status, and their messages are public.
    if (error.statusCode === undefined) request.log.error(error);
    const message = error.statusCode === undefined ? "Internal server error" : error.message;
    return reply.code(statusCode).send({ error: message });
  });

  registerPublicRoutes(app, options);
  registerAuthRoutes(app, options);
  registerAdminRoutes(app, options);
  return app;
}
