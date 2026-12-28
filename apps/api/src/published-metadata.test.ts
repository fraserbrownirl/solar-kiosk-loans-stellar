import type { LoanMetadataInput } from "@solar/shared";
import { expect, it } from "vitest";

import deployment from "../../../deployments/testnet.json" with { type: "json" };
import { applyPublishedMetadata } from "./published-metadata.js";
import { saveLoan } from "./read-model.js";
import { getLoan, saveMetadata } from "./repository.js";
import { describeWithDatabase } from "./testing/database.js";
import { activeLoan } from "./testing/fixtures.js";

const { contractId, loans } = deployment;

describeWithDatabase("applyPublishedMetadata", (db) => {
  const save = (id: string) => db().transaction((client) => saveLoan(client, activeLoan({ id })));

  it("names every published loan and labels simulated energy", async () => {
    const ids = Object.keys(loans);
    for (const id of ids) await save(id);
    expect(await applyPublishedMetadata(db(), "testnet", contractId)).toBe(ids.length);
    for (const [id, published] of Object.entries(loans)) {
      const loan = (await getLoan(db(), id))!;
      expect(loan.display_name).not.toBe("");
      expect(loan.data_source).toBe(published.metadata.data_source);
    }
  });

  it("never overwrites details saved by a manager", async () => {
    await save("1");
    const own = { ...loans["1"].metadata, display_name: "My kiosk" } as LoanMetadataInput;
    await db().transaction((client) => saveMetadata(client, "1", own));
    expect(await applyPublishedMetadata(db(), "testnet", contractId)).toBe(0);
    expect((await getLoan(db(), "1"))!.display_name).toBe("My kiosk");
  });

  it("ignores deployments of other contracts and missing files", async () => {
    await save("1");
    expect(await applyPublishedMetadata(db(), "testnet", "another contract")).toBe(0);
    const empty = new URL("./fixtures/", import.meta.url);
    expect(await applyPublishedMetadata(db(), "testnet", contractId, empty)).toBe(0);
  });
});
