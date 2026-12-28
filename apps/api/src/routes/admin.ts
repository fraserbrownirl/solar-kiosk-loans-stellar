import {
  assertUtcMidnight,
  type Loan,
  type LoanMetadataInput,
  type VrmSiteCheck,
  weekStart,
} from "@solar/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";

import type { AppOptions } from "../app.js";
import { errorMessage, HttpError } from "../errors.js";
import { saveSnapshot } from "../read-model.js";
import { getLoan, reporterFailures, saveMetadata } from "../repository.js";
import { routes } from "../schemas.js";

type LoanParams = { Params: { id: string } };

export function registerAdminRoutes(app: FastifyInstance, options: AppOptions): void {
  const { config, db, chain, vrm, queue } = options;
  const adminWallets = new WeakMap<FastifyRequest, string>();

  /** Tokens outlive changes to the admin list, so membership is checked on every request. */
  const preHandler = async (request: FastifyRequest) => {
    let wallet: string;
    try {
      wallet = (await request.jwtVerify<{ sub: string }>()).sub;
    } catch {
      throw new HttpError(401, "Unauthorized");
    }
    let admins: string[];
    try {
      admins = await chain.admins();
    } catch (error) {
      request.log.error(error);
      throw new HttpError(503, "Stellar RPC is unavailable; try again");
    }
    if (!admins.includes(wallet)) {
      throw new HttpError(403, "Wallet is not a current contract admin");
    }
    adminWallets.set(request, wallet);
  };

  const requireReadableSite = async (siteId: string) => {
    try {
      await vrm.overallStats(siteId);
    } catch (error) {
      throw new HttpError(
        502,
        `VRM installation ${siteId} is not readable: ${errorMessage(error)}`,
      );
    }
  };

  const managedLoan = async (request: FastifyRequest<LoanParams>): Promise<Loan> => {
    const { id } = request.params;
    if (!(await chain.loanIds()).includes(id)) throw new HttpError(404, "Loan not found");
    const loan = await chain.loan(id);
    if (loan.manager !== adminWallets.get(request)) {
      throw new HttpError(403, "Wallet is not this loan's manager");
    }
    return loan;
  };

  app.post<LoanParams & { Body: LoanMetadataInput }>(
    "/admin/loans/:id/metadata",
    { schema: routes.saveMetadata, preHandler },
    async (request) => {
      const { id } = await managedLoan(request);
      await requireReadableSite(request.body.vrm_site_id);
      // A loan created seconds ago may not be indexed yet, so its row is written from the contract.
      const snapshot = (await getLoan(db, id)) ? null : await chain.loanSnapshot(id);
      await db.transaction(async (client) => {
        if (snapshot) await saveSnapshot(client, snapshot);
        await saveMetadata(client, id, request.body);
      });
      return getLoan(db, id);
    },
  );

  app.get<{ Params: { siteId: string } }>(
    "/admin/vrm/:siteId",
    { schema: routes.checkVrm, preHandler },
    async (request) => {
      const { siteId } = request.params;
      await requireReadableSite(siteId);
      const location = await vrm.location(siteId).catch((error: unknown) => {
        // The location is a convenience; a loan can be created without it.
        request.log.warn({ error }, "VRM location unavailable");
        return null;
      });
      return { accessible: true, location } satisfies VrmSiteCheck;
    },
  );

  app.get("/admin/reporter", { schema: routes.reporter, preHandler }, async () => {
    const [balance, failures] = await Promise.all([
      chain.nativeBalance(config.reporterAddress).catch(() => "0"),
      reporterFailures(db),
    ]);
    return { address: config.reporterAddress, xlm_balance: balance, failures };
  });

  app.post<{ Params: { id: string; day: number } }>(
    "/admin/loans/:id/reports/:day",
    { schema: routes.queueReport, preHandler },
    async (request, reply) => {
      if (!queue) throw new HttpError(503, "Reporter queue is not configured");
      const { day } = request.params;
      try {
        assertUtcMidnight(day);
      } catch {
        throw new HttpError(400, "Day must be a UTC midnight");
      }
      const loan = await managedLoan(request);
      if (loan.phase !== "Active") throw new HttpError(409, "Loan is not active");
      if (day < loan.first_day) throw new HttpError(400, "Report day is before loan activation");
      if (weekStart(day) < loan.next_week) {
        throw new HttpError(409, "Week has already been invoiced");
      }
      const siteId = (await getLoan(db, loan.id))?.vrm_site_id;
      if (!siteId) throw new HttpError(409, "Loan has no VRM site");
      const report = await vrm.dailyReport(siteId, day, await chain.latestLedgerTime());
      if (report.kind !== "report") {
        throw new HttpError(409, `VRM day is ${report.kind}; no report was queued`);
      }
      await queue.enqueue(loan.id, { kind: "report", day, readings: report.readings });
      return reply.code(202).send({ status: "queued" });
    },
  );
}
