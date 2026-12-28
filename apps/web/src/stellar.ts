import {
  assertDeployedTokenMatches,
  CONTRACT_ERRORS,
  contractErrorCode,
  type PublicConfig,
} from "@solar/shared";
import {
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";

const TRANSACTION_LIFETIME_SECONDS = 300;

/** The connected wallet. It approves every transaction; the app never sees a key. */
export interface Wallet {
  address: string;
  getNetwork(): Promise<{ networkPassphrase: string }>;
  signTransaction(
    xdr: string,
    options: { networkPassphrase: string; address: string },
  ): Promise<string>;
}

export interface ConfirmedCall {
  hash: string;
  result: unknown;
}

// Typed by error name, so a new contract error without a message does not compile.
const ERROR_MESSAGES: Record<keyof typeof CONTRACT_ERRORS, string> = {
  NotInitialized: "Contract is not initialized",
  AlreadyInitialized: "Contract is already initialized",
  Unauthorized: "This wallet is not authorized for that action",
  InvalidInput: "Check the entered values",
  InvalidPhase: "The loan is in the wrong phase for that action",
  DeadlinePassed: "The funding deadline has passed",
  DeadlineNotPassed: "The funding deadline has not passed",
  FundingCapExceeded: "Contribution exceeds the remaining raise",
  AlreadyRefunded: "This contribution was already refunded",
  MisalignedTimestamp: "Choose a UTC midnight",
  DayNotEnded: "This UTC day has not ended",
  ReportExists: "This day is already reported",
  WeekAlreadyInvoiced: "This week is already invoiced",
  WeekNotReady: "The reporting grace period has not ended",
  WeekOutOfOrder: "Weeks must close in order",
  Overpayment: "Payment exceeds the outstanding balance",
  NothingToClaim: "Nothing is claimable",
  Overflow: "The amount is too large",
};

export function friendlyError(error: unknown): string {
  const code = contractErrorCode(error);
  for (const [name, value] of Object.entries(CONTRACT_ERRORS)) {
    if (value === code) return ERROR_MESSAGES[name as keyof typeof CONTRACT_ERRORS];
  }
  // Wallets and Stellar RPC reject with plain { code, message } objects.
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}

/** Reads the contract and sends transactions that the connected wallet has approved. */
export class SolarClient {
  readonly rpc: rpc.Server;
  readonly contract: Contract;
  private readonly asset: Asset;
  private verification: Promise<void> | null = null;

  constructor(
    readonly config: PublicConfig,
    rpcServer?: rpc.Server,
  ) {
    this.rpc = rpcServer ?? new rpc.Server(config.rpcUrl, { timeout: 45_000 });
    this.contract = new Contract(config.contractId);
    this.asset = new Asset(config.token.code, config.token.issuer);
  }

  async query<T>(method: string): Promise<T> {
    const { contractId, networkPassphrase } = this.config;
    return (await this.rpc.queryContract<T>(contractId, method, null, networkPassphrase)).result;
  }

  /** The contract owner and the wallets it currently lists as admins. */
  async roles(): Promise<{ owner: string; admins: string[] }> {
    const [owner, admins] = await Promise.all([
      this.query<string>("owner"),
      this.query<string[]>("admins"),
    ]);
    return { owner, admins };
  }

  /** Calls the contract and resolves once the transaction is confirmed. */
  async submit(wallet: Wallet, method: string, args: xdr.ScVal[]): Promise<ConfirmedCall> {
    await this.verifyDeployment(wallet);
    const draft = await this.build(wallet.address, this.contract.call(method, ...args));
    return this.signAndSend(wallet, await this.rpc.prepareTransaction(draft));
  }

  /** Lets the wallet hold the configured token. */
  async addTrustline(wallet: Wallet): Promise<ConfirmedCall> {
    await this.verifyDeployment(wallet);
    const operation = Operation.changeTrust({ asset: this.asset });
    return this.signAndSend(wallet, await this.build(wallet.address, operation));
  }

  /** Token balance in base units; "0" without a trustline. */
  async tokenBalance(account: string): Promise<string> {
    const { networkPassphrase } = this.config;
    const { balanceEntry } = await this.rpc.getAssetBalance(account, this.asset, networkPassphrase);
    return balanceEntry?.amount ?? "0";
  }

  /** Rejects unless the account exists and can hold the configured token. */
  async requireTrustline(account: string): Promise<void> {
    await this.rpc.getAccountEntry(account);
    const { networkPassphrase, token } = this.config;
    const { balanceEntry } = await this.rpc.getAssetBalance(account, this.asset, networkPassphrase);
    if (!balanceEntry?.authorized) throw new Error(`${account} needs a ${token.code} trustline`);
  }

  /** Checks the wallet's network every time, and the RPC and deployed token once. */
  private async verifyDeployment(wallet: Wallet): Promise<void> {
    const network = await wallet.getNetwork();
    if (network.networkPassphrase !== this.config.networkPassphrase) {
      throw new Error(`Switch your wallet to Stellar ${this.config.network}`);
    }
    this.verification ??= this.verifyToken().catch((error: unknown) => {
      this.verification = null;
      throw error;
    });
    await this.verification;
  }

  private async verifyToken(): Promise<void> {
    const network = await this.rpc.getNetwork();
    if (network.passphrase !== this.config.networkPassphrase) {
      throw new Error("RPC network passphrase does not match this deployment");
    }
    assertDeployedTokenMatches(this.config, await this.query<string>("token"));
  }

  private async build(source: string, operation: xdr.Operation): Promise<Transaction> {
    const [account, ledger] = await Promise.all([
      this.rpc.getAccount(source),
      this.rpc.getLatestLedger(),
    ]);
    const { networkPassphrase } = this.config;
    return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase })
      .addOperation(operation)
      .setTimebounds(0, Number(ledger.closeTime) + TRANSACTION_LIFETIME_SECONDS)
      .build();
  }

  private async signAndSend(wallet: Wallet, transaction: Transaction): Promise<ConfirmedCall> {
    const { networkPassphrase } = this.config;
    const signed = await wallet.signTransaction(transaction.toXdr(), {
      networkPassphrase,
      address: wallet.address,
    });
    const sent = await this.rpc.sendTransaction(new Transaction(signed, networkPassphrase));
    if (sent.status === "ERROR") {
      throw new Error(sent.errorResult?.toXDR("base64") ?? "Transaction rejected");
    }
    if (sent.status === "TRY_AGAIN_LATER") throw new Error("The network is busy; try again");
    const final = await this.rpc.pollTransaction(sent.hash, { attempts: 30 });
    if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error(`Transaction ${sent.hash} did not succeed`);
    }
    const result: unknown = final.returnValue ? scValToNative(final.returnValue) : null;
    return { hash: sent.hash, result };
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
