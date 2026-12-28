import { assertDeployedTokenMatches, type LoanTerms, type PublicConfig } from "@solar/shared";
import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  scValToNative,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

export interface WalletSigner {
  (xdr: string, options: { networkPassphrase: string; address: string }): Promise<string>;
}

export interface WalletNetwork {
  getNetwork(): Promise<{ network: string; networkPassphrase: string }>;
}

export function u64(value: string | number | bigint): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

export function i128(value: string | bigint): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "i128" });
}

export function address(value: string): xdr.ScVal {
  return new Address(value).toScVal();
}

export function readingsScVal(readings: number[]): xdr.ScVal {
  return xdr.ScVal.scvVec(readings.map((reading) => nativeToScVal(reading, { type: "u32" })));
}

export function loanTermsScVal(terms: LoanTerms): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("funding_deadline"),
      val: u64(terms.funding_deadline),
    }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("operator"), val: address(terms.operator) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("principal"), val: i128(terms.principal) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("rate_per_kwh"), val: i128(terms.rate_per_kwh) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("reporter"), val: address(terms.reporter) }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("return_bps"),
      val: nativeToScVal(terms.return_bps, { type: "u32" }),
    }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("supplier"), val: address(terms.supplier) }),
  ]);
}

export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/Error\(Contract,\s*#(\d+)\)/) ?? message.match(/contract.*#(\d+)/i);
  const names: Record<string, string> = {
    "1": "Contract is not initialized",
    "2": "Contract is already initialized",
    "3": "This wallet is not authorized for that action",
    "4": "Check the entered values",
    "5": "The loan is in the wrong phase for that action",
    "6": "The funding deadline has passed",
    "7": "The funding deadline has not passed",
    "8": "Contribution exceeds the remaining raise",
    "9": "This contribution was already refunded",
    "10": "Choose a UTC midnight",
    "11": "This UTC day has not ended",
    "12": "This day is already reported",
    "13": "This week is already invoiced",
    "14": "The reporting grace period has not ended",
    "15": "Weeks must close in order",
    "16": "Payment exceeds the outstanding balance",
    "17": "Nothing is claimable",
    "18": "The amount is too large",
  };
  return match?.[1] ? (names[match[1]] ?? message) : message;
}

export class SolarClient {
  readonly rpc: rpc.Server;
  readonly contract: Contract;
  private verification: Promise<void> | null = null;

  constructor(
    readonly config: PublicConfig,
    rpcServer?: rpc.Server,
  ) {
    this.rpc = rpcServer ?? new rpc.Server(config.rpcUrl, { timeout: 45_000 });
    this.contract = new Contract(config.contractId);
  }

  verifyToken(): Promise<void> {
    if (!this.verification) {
      this.verification = (async () => {
        const network = await this.rpc.getNetwork();
        if (network.passphrase !== this.config.networkPassphrase) {
          throw new Error("RPC network passphrase does not match this deployment");
        }
        const { result: deployed } = await this.rpc.queryContract<string>(
          this.config.contractId,
          "token",
          null,
          this.config.networkPassphrase,
        );
        assertDeployedTokenMatches(this.config, deployed);
      })().catch((error) => {
        this.verification = null;
        throw error;
      });
    }
    return this.verification;
  }

  private async beforeTransaction(wallet: WalletNetwork): Promise<void> {
    const network = await wallet.getNetwork();
    if (network.networkPassphrase !== this.config.networkPassphrase) {
      throw new Error(`Switch your wallet to Stellar ${this.config.network}`);
    }
    await this.verifyToken();
  }

  async query<T>(method: string, args: Record<string, unknown> | null = null): Promise<T> {
    const { result } = await this.rpc.queryContract<T>(
      this.config.contractId,
      method,
      args,
      this.config.networkPassphrase,
    );
    return result;
  }

  async prepare(source: string, method: string, args: xdr.ScVal[]): Promise<Transaction> {
    const [account, ledger] = await Promise.all([
      this.rpc.getAccount(source),
      this.rpc.getLatestLedger(),
    ]);
    const transaction = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimebounds(0, Number(ledger.closeTime) + 300)
      .build();
    return this.rpc.prepareTransaction(transaction);
  }

  async submit(
    wallet: WalletNetwork & { address: string },
    signer: WalletSigner,
    method: string,
    args: xdr.ScVal[],
  ): Promise<{ hash: string; result: unknown }> {
    await this.beforeTransaction(wallet);
    const prepared = await this.prepare(wallet.address, method, args);
    const signedXdr = await signer(prepared.toXdr(), {
      networkPassphrase: this.config.networkPassphrase,
      address: wallet.address,
    });
    const response = await this.rpc.sendTransaction(
      new Transaction(signedXdr, this.config.networkPassphrase),
    );
    if (response.status === "ERROR")
      throw new Error(response.errorResult?.toXDR("base64") ?? "Transaction rejected");
    if (response.status === "TRY_AGAIN_LATER") throw new Error("The network is busy; try again");
    const final = await this.rpc.pollTransaction(response.hash, { attempts: 30 });
    if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error(`Transaction ${response.hash} did not succeed`);
    }
    return {
      hash: response.hash,
      result: final.returnValue ? scValToNative(final.returnValue) : null,
    };
  }

  async trustlineBalance(source: string): Promise<string> {
    const result = await this.rpc.getAssetBalance(
      source,
      new Asset(this.config.token.code, this.config.token.issuer),
      this.config.networkPassphrase,
    );
    return result.balanceEntry?.amount ?? "0";
  }

  async checkAccountAndTrustline(source: string): Promise<void> {
    await this.rpc.getAccountEntry(source);
    const balance = await this.rpc.getAssetBalance(
      source,
      new Asset(this.config.token.code, this.config.token.issuer),
      this.config.networkPassphrase,
    );
    if (!balance.balanceEntry?.authorized) {
      throw new Error(`${source} needs a ${this.config.token.code} trustline`);
    }
  }

  async addTrustline(
    wallet: WalletNetwork & { address: string },
    signer: WalletSigner,
  ): Promise<string> {
    await this.beforeTransaction(wallet);
    const [account, ledger] = await Promise.all([
      this.rpc.getAccount(wallet.address),
      this.rpc.getLatestLedger(),
    ]);
    const transaction = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(
        Operation.changeTrust({
          asset: new Asset(this.config.token.code, this.config.token.issuer),
        }),
      )
      .setTimebounds(0, Number(ledger.closeTime) + 300)
      .build();
    const signedXdr = await signer(transaction.toXdr(), {
      networkPassphrase: this.config.networkPassphrase,
      address: wallet.address,
    });
    const response = await this.rpc.sendTransaction(
      new Transaction(signedXdr, this.config.networkPassphrase),
    );
    if (response.status === "ERROR") throw new Error("Trustline transaction was rejected");
    const final = await this.rpc.pollTransaction(response.hash, { attempts: 30 });
    if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS)
      throw new Error("Trustline transaction failed");
    return response.hash;
  }
}

export function validateAddress(value: string): boolean {
  try {
    Keypair.fromPublicKey(value);
    return true;
  } catch {
    return false;
  }
}
