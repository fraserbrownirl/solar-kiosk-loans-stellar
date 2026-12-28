use soroban_sdk::{contracterror, contractevent, contracttype, Address, Vec};

// Fixed-point factor of `Loan::reward_index` and `Position::pending_scaled`.
pub const SCALE: i128 = 1_000_000_000_000_000_000;
// Times are in seconds. `test-vectors/time.json` keeps them equal to the TypeScript code.
pub const DAY: u64 = 86_400;
pub const WEEK: u64 = 604_800;
pub const GRACE: u64 = 172_800;
pub const PUBLIC_CLOSE_DELAY: u64 = 14 * DAY;
pub const MAX_BACKFILL: u64 = 28 * DAY;
pub const DISBURSE_WINDOW: u64 = 7 * DAY;
pub const MAX_FUNDING_WINDOW: u64 = 90 * DAY;
// 0.1 of a token with 7 decimals. Stops tiny positions from using up `MAX_LENDERS`.
pub const MIN_CONTRIBUTION: i128 = 1_000_000;
// Bounds the loop in the final payment, so that it fits in one transaction.
pub const MAX_LENDERS: u32 = 100;
pub const MAX_BUMP_KEYS: u32 = 100;
pub const MAX_RETURN_BPS: u32 = 10_000;
pub const MAX_HOURLY_WH: u32 = 1_000_000;
pub const MONDAY_EPOCH: u64 = 345_600;

pub fn day_start(timestamp: u64) -> u64 {
    timestamp / DAY * DAY
}

// The numbers are part of the public interface: never renumber them.
//
// `FundingCapExceeded` and `ReportExists` are reserved. An oversized contribution is
// partly accepted and a report can be replaced, so nothing raises them.
// `NotInitialized` and `AlreadyInitialized` guard against a missing or repeated
// constructor, which the network already prevents.
#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ContractError {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    Unauthorized = 3,
    InvalidInput = 4,
    InvalidPhase = 5,
    DeadlinePassed = 6,
    DeadlineNotPassed = 7,
    FundingCapExceeded = 8,
    AlreadyRefunded = 9,
    MisalignedTimestamp = 10,
    DayNotEnded = 11,
    ReportExists = 12,
    WeekAlreadyInvoiced = 13,
    WeekNotReady = 14,
    WeekOutOfOrder = 15,
    Overpayment = 16,
    NothingToClaim = 17,
    Overflow = 18,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Phase {
    Funding,
    Funded,
    Disbursed,
    Active,
    Repaid,
    Refunding,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LoanTerms {
    pub principal: i128,
    pub return_bps: u32,
    pub rate_per_kwh: i128,
    pub funding_deadline: u64,
    pub supplier: Address,
    pub operator: Address,
    pub reporter: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Loan {
    pub terms: LoanTerms,
    pub manager: Address,
    pub phase: Phase,
    pub raised: i128,
    pub total_owed: i128,
    pub funded_at: u64,
    pub activated_at: u64,
    pub first_day: u64,
    pub next_week: u64,
    pub total_invoiced: i128,
    pub total_paid: i128,
    pub total_claimed: i128,
    // Explained at `accrue` in lib.rs.
    pub reward_index: i128,
    pub reward_remainder: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub contributed: i128,
    pub index: i128,
    pub pending_scaled: i128,
    pub claimed: i128,
    pub refunded: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Report {
    pub readings: Vec<u32>,
    pub wh_total: u64,
    pub submitted_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WeekInvoice {
    pub wh_total: u64,
    pub due: i128,
    pub paid: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WeekSettlement {
    pub week: u64,
    pub amount: i128,
    pub paid: i128,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Owner,
    Admins,
    Token,
    LoanCount,
    Loan(u64),
    Position(u64, Address),
    Report(u64, u64),
    Week(u64, u64),
    OpenWeeks(u64),
    Lenders(u64),
}

// Events carry resulting totals, not only changes, so the indexer can apply one twice
// without harm. `loan_id` is 0 for events about the whole contract.
#[contractevent(topics = ["AdminsSet"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct AdminsSetEvent {
    #[topic]
    pub loan_id: u64,
    pub admins: Vec<Address>,
}

#[contractevent(topics = ["LoanCreated"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LoanCreatedEvent {
    #[topic]
    pub loan_id: u64,
    pub loan: Loan,
}

#[contractevent(topics = ["Contributed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ContributedEvent {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub amount: i128,
    pub raised: i128,
    pub contributed: i128,
}

#[contractevent(topics = ["Funded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FundedEvent {
    #[topic]
    pub loan_id: u64,
    pub raised: i128,
}

#[contractevent(topics = ["RefundingStarted"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefundingStartedEvent {
    #[topic]
    pub loan_id: u64,
    pub funding_deadline: u64,
}

#[contractevent(topics = ["Refunded"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefundedEvent {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub amount: i128,
    pub raised: i128,
}

#[contractevent(topics = ["Disbursed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DisbursedEvent {
    #[topic]
    pub loan_id: u64,
    pub supplier: Address,
    pub amount: i128,
}

#[contractevent(topics = ["Activated"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ActivatedEvent {
    #[topic]
    pub loan_id: u64,
    pub first_day: u64,
    pub next_week: u64,
}

#[contractevent(topics = ["ReportSubmitted"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReportSubmittedEvent {
    #[topic]
    pub loan_id: u64,
    pub day: u64,
    pub report: Report,
}

#[contractevent(topics = ["WeekInvoiced"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WeekInvoicedEvent {
    #[topic]
    pub loan_id: u64,
    pub week: u64,
    pub invoice: WeekInvoice,
    pub next_week: u64,
    pub total_invoiced: i128,
}

#[contractevent(topics = ["Paid"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaidEvent {
    #[topic]
    pub loan_id: u64,
    pub operator: Address,
    pub amount: i128,
    pub total_paid: i128,
    pub settled: Vec<WeekSettlement>,
}

#[contractevent(topics = ["Repaid"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RepaidEvent {
    #[topic]
    pub loan_id: u64,
    pub total_paid: i128,
}

#[contractevent(topics = ["OwnerSet"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct OwnerSetEvent {
    #[topic]
    pub loan_id: u64,
    pub owner: Address,
}

#[contractevent(topics = ["LoanUpdated"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LoanUpdatedEvent {
    #[topic]
    pub loan_id: u64,
    pub loan: Loan,
}

#[contractevent(topics = ["Claimed"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ClaimedEvent {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub amount: i128,
    pub claimed: i128,
    pub total_claimed: i128,
}
