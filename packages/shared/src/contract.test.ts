import { readFileSync } from "node:fs";

import { Keypair, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import { CONTRACT_ERRORS, contractErrorCode, loanTermsScVal, parsePhase } from "./contract.js";
import { PHASES } from "./types.js";

const rust = readFileSync(new URL("../../../contract/src/types.rs", import.meta.url), "utf8");

function rustEnum(name: string): string {
  const body = rust.match(new RegExp(`pub enum ${name} \\{([^}]*)\\}`))?.[1];
  if (!body) throw new Error(`${name} not found in types.rs`);
  return body.replace(/\/\/.*$/gm, "");
}

describe("contract parity", () => {
  it("mirrors every Rust error code", () => {
    const codes = [...rustEnum("ContractError").matchAll(/(\w+) = (\d+)/g)];
    expect(Object.fromEntries(codes.map(([, key, code]) => [key, Number(code)]))).toEqual(
      CONTRACT_ERRORS,
    );
  });

  it("mirrors every Rust loan phase", () => {
    expect(rustEnum("Phase").match(/\w+/g)).toEqual([...PHASES]);
  });
});

describe("parsePhase", () => {
  it.each(PHASES)("reads %s from events, view calls, and SQL", (phase) => {
    const event = scValToNative(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(phase)])) as unknown;
    expect(parsePhase(event)).toBe(phase);
    expect(parsePhase({ tag: phase })).toBe(phase);
    expect(parsePhase(phase)).toBe(phase);
  });

  it.each([["0"], [["Unknown"]], [{}], [null], [0]])("rejects %j", (value) => {
    expect(() => parsePhase(value)).toThrow("Unknown loan phase");
  });
});

describe("contractErrorCode", () => {
  it("reads only contract errors", () => {
    expect(contractErrorCode(new Error("HostError: Error(Contract, #14) at close_week"))).toBe(14);
    expect(contractErrorCode("Error(Contract,#4)")).toBe(4);
    expect(contractErrorCode(new Error("Error(Budget, ExceededLimit)"))).toBeNull();
    expect(contractErrorCode(new Error("contract unavailable, retry #4"))).toBeNull();
  });
});

describe("loanTermsScVal", () => {
  it("encodes exact base units with fields in the order Soroban requires", () => {
    const wallet = Keypair.random().publicKey();
    const value = scValToNative(
      loanTermsScVal({
        principal: "50000000",
        return_bps: 2500,
        rate_per_kwh: "100000",
        funding_deadline: 1767225600,
        supplier: wallet,
        operator: wallet,
        reporter: wallet,
      }),
    ) as Record<string, unknown>;
    expect(value.principal).toBe(50000000n);
    expect(value.return_bps).toBe(2500);
    expect(Object.keys(value)).toEqual(Object.keys(value).sort());
  });
});
