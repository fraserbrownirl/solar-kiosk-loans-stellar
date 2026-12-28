import type { FastifyInstance } from "fastify";

import type { AppOptions } from "../app.js";
import { mapConcurrent } from "../concurrency.js";
import { HttpError } from "../errors.js";
import {
  getLoan,
  lenderPositions,
  listLoans,
  loanReports,
  loanWeeks,
  operatorLoans,
} from "../repository.js";
import { routes } from "../schemas.js";

const MAX_ENERGY_RANGE_SECONDS = 366 * 86_400;
const CLAIMABLE_CONCURRENCY = 5;

type LoanParams = { Params: { id: string } };
type AddressParams = { Params: { address: string } };

export function registerPublicRoutes(app: FastifyInstance, options: AppOptions): void {
  const { config, db, chain, vrm } = options;

  app.get("/openapi.json", { schema: { hide: true } }, () => app.swagger());
  app.get("/config", { schema: routes.config }, () => config);

  app.get("/health", { schema: routes.health }, async (_request, reply) => {
    const status = (healthy: boolean) => (healthy ? "healthy" : "unavailable");
    const [database, rpc, vrmHealthy] = await Promise.all([
      db.healthy(),
      chain.rpc.getHealth().then(
        () => true,
        () => false,
      ),
      vrm.healthy(),
    ]);
    return reply.code(database ? 200 : 503).send({
      service: "solar-kiosk-api",
      database: status(database),
      rpc: status(rpc),
      vrm: status(vrmHealthy),
      network: config.network,
      token: config.token.code,
    });
  });

  app.get("/ready", { schema: routes.ready }, () => {
    if (!options.isReady()) throw new HttpError(503, "The first index is still running");
    return { ready: true };
  });

  app.get("/loans", { schema: routes.loans }, () => listLoans(db));

  app.get<LoanParams>("/loans/:id", { schema: routes.loan }, async (request) => {
    const loan = await getLoan(db, request.params.id);
    if (!loan) throw new HttpError(404, "Loan not found");
    return loan;
  });

  app.get<LoanParams>("/loans/:id/reports", { schema: routes.reports }, (request) =>
    loanReports(db, request.params.id),
  );

  app.get<LoanParams>("/loans/:id/weeks", { schema: routes.weeks }, (request) =>
    loanWeeks(db, request.params.id),
  );

  app.get<LoanParams & { Querystring: { from: number; to: number } }>(
    "/loans/:id/energy",
    { schema: routes.energy, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request) => {
      const { from, to } = request.query;
      if (from >= to || to - from > MAX_ENERGY_RANGE_SECONDS) {
        throw new HttpError(400, "A valid from/to range of at most one year is required");
      }
      const loan = await getLoan(db, request.params.id);
      if (!loan) throw new HttpError(404, "Loan not found");
      return vrm.energy(loan.vrm_site_id, from, to);
    },
  );

  app.get<AddressParams>(
    "/lenders/:address/positions",
    { schema: routes.positions },
    async (request) => {
      const { address } = request.params;
      const positions = await lenderPositions(db, address);
      return mapConcurrent(positions, CLAIMABLE_CONCURRENCY, async (position) => ({
        ...position,
        claimable: await chain.claimable(position.id, address),
      }));
    },
  );

  app.get<AddressParams>("/operators/:address/loans", { schema: routes.operatorLoans }, (request) =>
    operatorLoans(db, request.params.address),
  );
}
