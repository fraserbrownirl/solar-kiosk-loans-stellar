// Solar kiosk loans.
//
// A loan moves through these phases and never goes back:
//
//   Funding -> Funded -> Disbursed -> Active -> Repaid
//      \          \
//       `----------`--> Refunding
//
// Lenders fund the principal, the supplier is paid, and the reporter then
// submits hourly energy readings for each day. Each closed week turns its
// energy into an invoice, and every payment is split between the lenders in
// proportion to what they contributed.
//
// Every loan holds its tokens in this one contract, so each function must only
// move an amount that the loan's own totals account for.
//
// Comments here use `//`, not `///`: doc comments are compiled into the contract
// interface and would change the WASM hash of the deployed contract.

#![no_std]

mod storage;
mod types;

use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, Env, Vec};

use storage::{extend_instance, extend_persistent, get_persistent, set_persistent};
use types::*;

#[contract]
pub struct SolarKioskLoans;

fn check(env: &Env, condition: bool, error: ContractError) {
    if !condition {
        panic_with_error!(env, error);
    }
}

fn add(env: &Env, left: i128, right: i128) -> i128 {
    left.checked_add(right)
        .unwrap_or_else(|| panic_with_error!(env, ContractError::Overflow))
}

fn sub(env: &Env, left: i128, right: i128) -> i128 {
    left.checked_sub(right)
        .unwrap_or_else(|| panic_with_error!(env, ContractError::Overflow))
}

fn mul(env: &Env, left: i128, right: i128) -> i128 {
    left.checked_mul(right)
        .unwrap_or_else(|| panic_with_error!(env, ContractError::Overflow))
}

fn add_time(env: &Env, left: u64, right: u64) -> u64 {
    left.checked_add(right)
        .unwrap_or_else(|| panic_with_error!(env, ContractError::Overflow))
}

fn require_initialized(env: &Env) {
    check(
        env,
        env.storage().instance().has(&DataKey::Owner),
        ContractError::NotInitialized,
    );
}

fn owner(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&DataKey::Owner)
        .unwrap_or_else(|| panic_with_error!(env, ContractError::NotInitialized))
}

fn configured_token(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&DataKey::Token)
        .unwrap_or_else(|| panic_with_error!(env, ContractError::NotInitialized))
}

fn token_client(env: &Env) -> token::Client<'_> {
    token::Client::new(env, &configured_token(env))
}

fn validate_admins(env: &Env, admins: &Vec<Address>) {
    check(
        env,
        !admins.is_empty() && admins.len() <= 10,
        ContractError::InvalidInput,
    );
    for left in 0..admins.len() {
        for right in (left + 1)..admins.len() {
            check(
                env,
                admins.get(left).unwrap() != admins.get(right).unwrap(),
                ContractError::InvalidInput,
            );
        }
    }
}

fn require_admin(env: &Env, admin: &Address) {
    admin.require_auth();
    let admins: Vec<Address> = env.storage().instance().get(&DataKey::Admins).unwrap();
    check(
        env,
        admins.iter().any(|candidate| candidate == *admin),
        ContractError::Unauthorized,
    );
}

// The manager must also still be an admin, so removing an admin stops them from
// disbursing or activating the loans they manage. `set_manager` hands such a loan
// to a current admin.
fn require_current_manager(env: &Env, loan: &Loan) {
    loan.manager.require_auth();
    let admins: Vec<Address> = env.storage().instance().get(&DataKey::Admins).unwrap();
    check(
        env,
        admins.iter().any(|candidate| candidate == loan.manager),
        ContractError::Unauthorized,
    );
}

fn load_loan(env: &Env, id: u64) -> Loan {
    get_persistent(env, &DataKey::Loan(id))
        .unwrap_or_else(|| panic_with_error!(env, ContractError::InvalidInput))
}

fn save_loan(env: &Env, id: u64, loan: &Loan) {
    set_persistent(env, &DataKey::Loan(id), loan);
}

fn load_position(env: &Env, id: u64, lender: &Address) -> Position {
    get_persistent(env, &DataKey::Position(id, lender.clone()))
        .unwrap_or_else(|| panic_with_error!(env, ContractError::InvalidInput))
}

fn save_position(env: &Env, id: u64, lender: &Address, position: &Position) {
    set_persistent(env, &DataKey::Position(id, lender.clone()), position);
}

fn load_week(env: &Env, id: u64, week: u64) -> WeekInvoice {
    get_persistent(env, &DataKey::Week(id, week))
        .unwrap_or_else(|| panic_with_error!(env, ContractError::InvalidInput))
}

// Weeks start on Monday 00:00 UTC. `MONDAY_EPOCH` is the first Monday after 1970-01-01.
fn week_start(env: &Env, day: u64) -> u64 {
    check(env, day >= MONDAY_EPOCH, ContractError::MisalignedTimestamp);
    day - ((day - MONDAY_EPOCH) % WEEK)
}

// How lenders are paid.
//
// Updating every lender on each payment would be too expensive, so the loan keeps
// `reward_index`: the total paid so far per unit of principal, multiplied by
// `SCALE`. A position stores the index it last saw. The amount earned since then is
// `contributed * (loan.reward_index - position.index)`, still multiplied by `SCALE`.
//
// `accrue` moves that amount into `pending_scaled` and catches the position up. It
// must run before `contributed` or `pending_scaled` changes.
fn accrue(env: &Env, loan: &Loan, position: &mut Position) {
    let delta = sub(env, loan.reward_index, position.index);
    let accrued = mul(env, position.contributed, delta);
    position.pending_scaled = add(env, position.pending_scaled, accrued);
    position.index = loan.reward_index;
}

// The result of `accrue` without changing the position.
fn pending_scaled(env: &Env, loan: &Loan, position: &Position) -> i128 {
    let delta = sub(env, loan.reward_index, position.index);
    add(
        env,
        position.pending_scaled,
        mul(env, position.contributed, delta),
    )
}

// Each lender's share is rounded down to a whole token unit, so a few units can be
// left over once the loan is repaid. The last lender to join receives them, which
// leaves nothing stuck in the contract. The loop is bounded by `MAX_LENDERS`.
fn distribute_final_dust(env: &Env, id: u64, loan: &Loan) {
    let lenders: Vec<Address> =
        get_persistent(env, &DataKey::Lenders(id)).unwrap_or_else(|| Vec::new(env));
    let mut accounted = loan.total_claimed;
    for lender in lenders.iter() {
        let position = load_position(env, id, &lender);
        accounted = add(env, accounted, pending_scaled(env, loan, &position) / SCALE);
    }
    let dust = sub(env, loan.total_paid, accounted);
    if dust > 0 {
        let lender = lenders.get(lenders.len() - 1).unwrap();
        let mut position = load_position(env, id, &lender);
        accrue(env, loan, &mut position);
        position.pending_scaled = add(env, position.pending_scaled, mul(env, dust, SCALE));
        save_position(env, id, &lender, &position);
    }
}

#[contractimpl]
impl SolarKioskLoans {
    pub fn __constructor(env: Env, owner: Address, token: Address, admins: Vec<Address>) {
        extend_instance(&env);
        check(
            &env,
            !env.storage().instance().has(&DataKey::Owner),
            ContractError::AlreadyInitialized,
        );
        owner.require_auth();
        validate_admins(&env, &admins);
        check(
            &env,
            token != env.current_contract_address(),
            ContractError::InvalidInput,
        );
        env.storage().instance().set(&DataKey::Owner, &owner);
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Admins, &admins);
        env.storage().instance().set(&DataKey::LoanCount, &0_u64);
        AdminsSetEvent {
            loan_id: 0,
            admins: admins.clone(),
        }
        .publish(&env);
    }

    pub fn set_admins(env: Env, admins: Vec<Address>) {
        extend_instance(&env);
        require_initialized(&env);
        owner(&env).require_auth();
        validate_admins(&env, &admins);
        env.storage().instance().set(&DataKey::Admins, &admins);
        AdminsSetEvent { loan_id: 0, admins }.publish(&env);
    }

    // Both owners sign, so ownership cannot be handed to a mistyped address.
    pub fn set_owner(env: Env, new_owner: Address) {
        extend_instance(&env);
        require_initialized(&env);
        owner(&env).require_auth();
        new_owner.require_auth();
        check(
            &env,
            new_owner != env.current_contract_address(),
            ContractError::InvalidInput,
        );
        env.storage().instance().set(&DataKey::Owner, &new_owner);
        OwnerSetEvent {
            loan_id: 0,
            owner: new_owner,
        }
        .publish(&env);
    }

    // The new manager can only act while they are an admin: see `require_current_manager`.
    pub fn set_manager(env: Env, admin: Address, id: u64, manager: Address) {
        extend_instance(&env);
        require_initialized(&env);
        require_admin(&env, &admin);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            matches!(
                loan.phase,
                Phase::Funding | Phase::Funded | Phase::Disbursed
            ),
            ContractError::InvalidPhase,
        );
        check(
            &env,
            manager != env.current_contract_address(),
            ContractError::InvalidInput,
        );
        loan.manager = manager;
        save_loan(&env, id, &loan);
        LoanUpdatedEvent { loan_id: id, loan }.publish(&env);
    }

    pub fn set_reporter(env: Env, admin: Address, id: u64, reporter: Address) {
        extend_instance(&env);
        require_initialized(&env);
        require_admin(&env, &admin);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            matches!(
                loan.phase,
                Phase::Funding | Phase::Funded | Phase::Disbursed | Phase::Active
            ),
            ContractError::InvalidPhase,
        );
        check(
            &env,
            reporter != env.current_contract_address(),
            ContractError::InvalidInput,
        );
        check(
            &env,
            reporter != loan.terms.operator,
            ContractError::InvalidInput,
        );
        loan.terms.reporter = reporter;
        save_loan(&env, id, &loan);
        LoanUpdatedEvent { loan_id: id, loan }.publish(&env);
    }

    pub fn set_supplier(env: Env, admin: Address, id: u64, supplier: Address) {
        extend_instance(&env);
        require_initialized(&env);
        require_admin(&env, &admin);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            loan.phase == Phase::Funded,
            ContractError::InvalidPhase,
        );
        check(
            &env,
            supplier != env.current_contract_address(),
            ContractError::InvalidInput,
        );
        check(
            &env,
            supplier != configured_token(&env),
            ContractError::InvalidInput,
        );
        loan.terms.supplier = supplier;
        save_loan(&env, id, &loan);
        LoanUpdatedEvent { loan_id: id, loan }.publish(&env);
    }

    pub fn cancel_loan(env: Env, admin: Address, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        require_admin(&env, &admin);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            matches!(loan.phase, Phase::Funding | Phase::Funded),
            ContractError::InvalidPhase,
        );
        loan.phase = Phase::Refunding;
        save_loan(&env, id, &loan);
        RefundingStartedEvent {
            loan_id: id,
            funding_deadline: loan.terms.funding_deadline,
        }
        .publish(&env);
    }

    pub fn create_loan(env: Env, admin: Address, terms: LoanTerms) -> u64 {
        extend_instance(&env);
        require_initialized(&env);
        require_admin(&env, &admin);
        let now = env.ledger().timestamp();
        check(&env, terms.principal > 0, ContractError::InvalidInput);
        check(&env, terms.rate_per_kwh > 0, ContractError::InvalidInput);
        check(
            &env,
            terms.return_bps <= MAX_RETURN_BPS,
            ContractError::InvalidInput,
        );
        check(
            &env,
            terms.funding_deadline > now,
            ContractError::InvalidInput,
        );
        check(
            &env,
            terms.funding_deadline <= add_time(&env, now, MAX_FUNDING_WINDOW),
            ContractError::InvalidInput,
        );
        let contract = env.current_contract_address();
        let configured_token = configured_token(&env);
        check(
            &env,
            terms.supplier != contract && terms.operator != contract && terms.reporter != contract,
            ContractError::InvalidInput,
        );
        check(
            &env,
            terms.supplier != configured_token,
            ContractError::InvalidInput,
        );
        check(
            &env,
            terms.reporter != terms.operator,
            ContractError::InvalidInput,
        );
        let multiplier = 10_000_i128 + i128::from(terms.return_bps);
        // The fixed return is rounded down.
        let total_owed = mul(&env, terms.principal, multiplier) / 10_000;
        // Reject terms whose later arithmetic could overflow. Otherwise a funded loan
        // could reach a payment or a week that always fails.
        mul(&env, total_owed, SCALE);
        let max_weekly_wh = i128::from(MAX_HOURLY_WH) * 24 * 7;
        mul(&env, max_weekly_wh, terms.rate_per_kwh);
        let id = env
            .storage()
            .instance()
            .get::<DataKey, u64>(&DataKey::LoanCount)
            .unwrap()
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, ContractError::Overflow));
        let loan = Loan {
            terms,
            manager: admin,
            phase: Phase::Funding,
            raised: 0,
            total_owed,
            funded_at: 0,
            activated_at: 0,
            first_day: 0,
            next_week: 0,
            total_invoiced: 0,
            total_paid: 0,
            total_claimed: 0,
            reward_index: 0,
            reward_remainder: 0,
        };
        save_loan(&env, id, &loan);
        set_persistent(&env, &DataKey::Lenders(id), Vec::<Address>::new(&env));
        set_persistent(&env, &DataKey::OpenWeeks(id), Vec::<u64>::new(&env));
        env.storage().instance().set(&DataKey::LoanCount, &id);
        LoanCreatedEvent { loan_id: id, loan }.publish(&env);
        id
    }

    pub fn contribute(env: Env, lender: Address, id: u64, amount: i128) {
        extend_instance(&env);
        require_initialized(&env);
        lender.require_auth();
        check(&env, amount > 0, ContractError::InvalidInput);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            loan.phase == Phase::Funding,
            ContractError::InvalidPhase,
        );
        check(
            &env,
            env.ledger().timestamp() <= loan.terms.funding_deadline,
            ContractError::DeadlinePassed,
        );
        // A contribution larger than the space left is filled up to the principal, so
        // two lenders racing for the last place do not both fail.
        let room = sub(&env, loan.terms.principal, loan.raised);
        let accepted = if amount < room { amount } else { room };
        // The last contribution may be below the minimum, or the loan could get stuck
        // just short of its principal.
        check(
            &env,
            accepted >= MIN_CONTRIBUTION || accepted == room,
            ContractError::InvalidInput,
        );
        let raised = add(&env, loan.raised, accepted);
        let key = DataKey::Position(id, lender.clone());
        let existing = get_persistent::<Position>(&env, &key);
        let mut position = existing.clone().unwrap_or(Position {
            contributed: 0,
            index: 0,
            pending_scaled: 0,
            claimed: 0,
            refunded: false,
        });
        accrue(&env, &loan, &mut position);
        position.contributed = add(&env, position.contributed, accepted);
        if existing.is_none() {
            let mut lenders: Vec<Address> =
                get_persistent(&env, &DataKey::Lenders(id)).unwrap_or_else(|| Vec::new(&env));
            check(
                &env,
                lenders.len() < MAX_LENDERS,
                ContractError::InvalidInput,
            );
            lenders.push_back(lender.clone());
            set_persistent(&env, &DataKey::Lenders(id), &lenders);
        }
        token_client(&env).transfer(&lender, env.current_contract_address(), &accepted);
        loan.raised = raised;
        save_position(&env, id, &lender, &position);
        save_loan(&env, id, &loan);
        ContributedEvent {
            loan_id: id,
            lender,
            amount: accepted,
            raised,
            contributed: position.contributed,
        }
        .publish(&env);
        if raised == loan.terms.principal {
            loan.phase = Phase::Funded;
            loan.funded_at = env.ledger().timestamp();
            save_loan(&env, id, &loan);
            FundedEvent {
                loan_id: id,
                raised,
            }
            .publish(&env);
        }
    }

    // Lenders can take their money back once the raise misses its deadline, or once a
    // funded loan has not been disbursed within `DISBURSE_WINDOW`. The first refund moves
    // the loan to Refunding; no admin is needed.
    pub fn refund(env: Env, lender: Address, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        lender.require_auth();
        let mut loan = load_loan(&env, id);
        let now = env.ledger().timestamp();
        let funding_expired = loan.phase == Phase::Funding && now > loan.terms.funding_deadline;
        let disbursement_expired =
            loan.phase == Phase::Funded && now > add_time(&env, loan.funded_at, DISBURSE_WINDOW);
        if funding_expired || disbursement_expired {
            loan.phase = Phase::Refunding;
            save_loan(&env, id, &loan);
            RefundingStartedEvent {
                loan_id: id,
                funding_deadline: loan.terms.funding_deadline,
            }
            .publish(&env);
        }
        if loan.phase == Phase::Funding {
            check(&env, funding_expired, ContractError::DeadlineNotPassed);
        }
        check(
            &env,
            loan.phase == Phase::Refunding,
            ContractError::InvalidPhase,
        );
        let mut position = load_position(&env, id, &lender);
        check(&env, !position.refunded, ContractError::AlreadyRefunded);
        check(&env, position.contributed > 0, ContractError::InvalidInput);
        let amount = position.contributed;
        position.refunded = true;
        position.contributed = 0;
        loan.raised = sub(&env, loan.raised, amount);
        save_position(&env, id, &lender, &position);
        save_loan(&env, id, &loan);
        token_client(&env).transfer(&env.current_contract_address(), &lender, &amount);
        RefundedEvent {
            loan_id: id,
            lender,
            amount,
            raised: loan.raised,
        }
        .publish(&env);
    }

    // The supplier receives the whole principal. From here on refunds are impossible.
    pub fn disburse(env: Env, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let mut loan = load_loan(&env, id);
        require_current_manager(&env, &loan);
        check(
            &env,
            loan.phase == Phase::Funded,
            ContractError::InvalidPhase,
        );
        loan.phase = Phase::Disbursed;
        save_loan(&env, id, &loan);
        token_client(&env).transfer(
            &env.current_contract_address(),
            &loan.terms.supplier,
            &loan.terms.principal,
        );
        DisbursedEvent {
            loan_id: id,
            supplier: loan.terms.supplier.clone(),
            amount: loan.terms.principal,
        }
        .publish(&env);
    }

    // `first_day` may lie up to `MAX_BACKFILL` in the past, for a kiosk that is already running.
    pub fn activate(env: Env, id: u64, first_day: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let mut loan = load_loan(&env, id);
        require_current_manager(&env, &loan);
        check(
            &env,
            loan.phase == Phase::Disbursed,
            ContractError::InvalidPhase,
        );
        check(
            &env,
            first_day.is_multiple_of(DAY),
            ContractError::MisalignedTimestamp,
        );
        let now = env.ledger().timestamp();
        let today = day_start(now);
        check(&env, first_day <= today, ContractError::InvalidInput);
        check(
            &env,
            add_time(&env, first_day, MAX_BACKFILL) >= today,
            ContractError::InvalidInput,
        );
        let next_week = week_start(&env, first_day);
        loan.first_day = first_day;
        loan.next_week = next_week;
        loan.activated_at = now;
        loan.phase = Phase::Active;
        save_loan(&env, id, &loan);
        ActivatedEvent {
            loan_id: id,
            first_day,
            next_week,
        }
        .publish(&env);
    }

    // A report can be replaced until its week is closed, so the reporter can correct a
    // day when late readings arrive.
    pub fn submit_report(env: Env, id: u64, day: u64, readings: Vec<u32>) {
        extend_instance(&env);
        require_initialized(&env);
        let loan = load_loan(&env, id);
        loan.terms.reporter.require_auth();
        check(
            &env,
            loan.phase == Phase::Active,
            ContractError::InvalidPhase,
        );
        check(
            &env,
            day.is_multiple_of(DAY),
            ContractError::MisalignedTimestamp,
        );
        check(&env, day >= loan.first_day, ContractError::InvalidInput);
        let now = env.ledger().timestamp();
        check(
            &env,
            add_time(&env, day, DAY) <= now,
            ContractError::DayNotEnded,
        );
        let week = week_start(&env, day);
        check(
            &env,
            week >= loan.next_week,
            ContractError::WeekAlreadyInvoiced,
        );
        let key = DataKey::Report(id, day);
        check(&env, readings.len() == 24, ContractError::InvalidInput);
        let mut wh_total = 0_u64;
        for reading in readings.iter() {
            check(&env, reading <= MAX_HOURLY_WH, ContractError::InvalidInput);
            wh_total = wh_total
                .checked_add(u64::from(reading))
                .unwrap_or_else(|| panic_with_error!(&env, ContractError::Overflow));
        }
        let report = Report {
            readings,
            wh_total,
            submitted_at: now,
        };
        set_persistent(&env, &key, &report);
        ReportSubmittedEvent {
            loan_id: id,
            day,
            report,
        }
        .publish(&env);
    }

    // Weeks close strictly in order, `GRACE` after they end. A day without a report counts
    // as zero energy. Only the reporter can close a week at first. After
    // `PUBLIC_CLOSE_DELAY` anyone can, so an absent reporter cannot stop invoicing.
    pub fn close_week(env: Env, id: u64, week: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            loan.phase == Phase::Active,
            ContractError::InvalidPhase,
        );
        check(
            &env,
            loan.total_invoiced < loan.total_owed,
            ContractError::InvalidInput,
        );
        check(&env, week == loan.next_week, ContractError::WeekOutOfOrder);
        let now = env.ledger().timestamp();
        let week_end = add_time(&env, week, WEEK);
        let ready_at = add_time(&env, week_end, GRACE);
        check(&env, ready_at <= now, ContractError::WeekNotReady);
        // A backfilled week ended before activation, so its delay counts from activation.
        let public_base = if week_end > loan.activated_at {
            week_end
        } else {
            loan.activated_at
        };
        let public_at = add_time(&env, public_base, PUBLIC_CLOSE_DELAY);
        if now < public_at {
            loan.terms.reporter.require_auth();
        }
        let mut wh_total = 0_u64;
        for offset in 0..7_u64 {
            let day = add_time(&env, week, offset * DAY);
            if let Some(report) = get_persistent::<Report>(&env, &DataKey::Report(id, day)) {
                wh_total = wh_total
                    .checked_add(report.wh_total)
                    .unwrap_or_else(|| panic_with_error!(&env, ContractError::Overflow));
            }
        }
        let calculated = mul(&env, wh_total as i128, loan.terms.rate_per_kwh) / 1000;
        let remaining = sub(&env, loan.total_owed, loan.total_invoiced);
        // The last invoice stops at the total owed.
        let due = if calculated > remaining {
            remaining
        } else {
            calculated
        };
        let invoice = WeekInvoice {
            wh_total,
            due,
            paid: 0,
        };
        set_persistent(&env, &DataKey::Week(id, week), &invoice);
        if due > 0 {
            let mut open: Vec<u64> =
                get_persistent(&env, &DataKey::OpenWeeks(id)).unwrap_or_else(|| Vec::new(&env));
            open.push_back(week);
            set_persistent(&env, &DataKey::OpenWeeks(id), &open);
        }
        loan.total_invoiced = add(&env, loan.total_invoiced, due);
        loan.next_week = add_time(&env, week, WEEK);
        save_loan(&env, id, &loan);
        WeekInvoicedEvent {
            loan_id: id,
            week,
            invoice,
            next_week: loan.next_week,
            total_invoiced: loan.total_invoiced,
        }
        .publish(&env);
    }

    // Anyone may pay on the operator's behalf. A payment can only cover what has been
    // invoiced, and settles the oldest open week first.
    pub fn pay(env: Env, operator: Address, id: u64, amount: i128) {
        extend_instance(&env);
        require_initialized(&env);
        operator.require_auth();
        let mut loan = load_loan(&env, id);
        check(&env, amount > 0, ContractError::InvalidInput);
        check(
            &env,
            loan.phase == Phase::Active,
            ContractError::InvalidPhase,
        );
        let outstanding = sub(&env, loan.total_invoiced, loan.total_paid);
        check(&env, amount <= outstanding, ContractError::Overpayment);
        token_client(&env).transfer(&operator, env.current_contract_address(), &amount);
        let open: Vec<u64> =
            get_persistent(&env, &DataKey::OpenWeeks(id)).unwrap_or_else(|| Vec::new(&env));
        let mut still_open = Vec::new(&env);
        let mut settled = Vec::new(&env);
        let mut remaining = amount;
        for week in open.iter() {
            if remaining == 0 {
                still_open.push_back(week);
                continue;
            }
            let mut invoice = load_week(&env, id, week);
            let invoice_outstanding = sub(&env, invoice.due, invoice.paid);
            let applied = if remaining < invoice_outstanding {
                remaining
            } else {
                invoice_outstanding
            };
            invoice.paid = add(&env, invoice.paid, applied);
            remaining = sub(&env, remaining, applied);
            settled.push_back(WeekSettlement {
                week,
                amount: applied,
                paid: invoice.paid,
            });
            set_persistent(&env, &DataKey::Week(id, week), &invoice);
            if invoice.paid < invoice.due {
                still_open.push_back(week);
            }
        }
        set_persistent(&env, &DataKey::OpenWeeks(id), &still_open);
        loan.total_paid = add(&env, loan.total_paid, amount);
        // Carry the division remainder into the next payment, so rounding does not add up
        // over many small payments.
        let numerator = add(&env, mul(&env, amount, SCALE), loan.reward_remainder);
        loan.reward_index = add(&env, loan.reward_index, numerator / loan.terms.principal);
        loan.reward_remainder = numerator % loan.terms.principal;
        if loan.total_paid == loan.total_owed {
            distribute_final_dust(&env, id, &loan);
        }
        save_loan(&env, id, &loan);
        PaidEvent {
            loan_id: id,
            operator,
            amount,
            total_paid: loan.total_paid,
            settled,
        }
        .publish(&env);
        if loan.total_paid == loan.total_owed {
            loan.phase = Phase::Repaid;
            save_loan(&env, id, &loan);
            RepaidEvent {
                loan_id: id,
                total_paid: loan.total_paid,
            }
            .publish(&env);
        }
    }

    pub fn claim(env: Env, lender: Address, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        lender.require_auth();
        let mut loan = load_loan(&env, id);
        check(
            &env,
            matches!(loan.phase, Phase::Active | Phase::Repaid),
            ContractError::InvalidPhase,
        );
        let mut position = load_position(&env, id, &lender);
        accrue(&env, &loan, &mut position);
        let amount = position.pending_scaled / SCALE;
        check(&env, amount > 0, ContractError::NothingToClaim);
        // A loan can never pay out more than it was paid. The accounting above already
        // guarantees this; the check protects the other loans if that is ever wrong.
        let available = sub(&env, loan.total_paid, loan.total_claimed);
        check(&env, amount <= available, ContractError::Overflow);
        // Keep the fraction of a unit for the next claim.
        position.pending_scaled %= SCALE;
        position.claimed = add(&env, position.claimed, amount);
        loan.total_claimed = add(&env, loan.total_claimed, amount);
        save_position(&env, id, &lender, &position);
        save_loan(&env, id, &loan);
        token_client(&env).transfer(&env.current_contract_address(), &lender, &amount);
        ClaimedEvent {
            loan_id: id,
            lender,
            amount,
            claimed: position.claimed,
            total_claimed: loan.total_claimed,
        }
        .publish(&env);
    }

    pub fn get_loan(env: Env, id: u64) -> Loan {
        extend_instance(&env);
        require_initialized(&env);
        load_loan(&env, id)
    }

    pub fn get_position(env: Env, id: u64, lender: Address) -> Position {
        extend_instance(&env);
        require_initialized(&env);
        load_position(&env, id, &lender)
    }

    pub fn claimable(env: Env, lender: Address, id: u64) -> i128 {
        extend_instance(&env);
        require_initialized(&env);
        let loan = load_loan(&env, id);
        let key = DataKey::Position(id, lender);
        match get_persistent::<Position>(&env, &key) {
            Some(position) => pending_scaled(&env, &loan, &position) / SCALE,
            None => 0,
        }
    }

    pub fn get_report(env: Env, id: u64, day: u64) -> Report {
        extend_instance(&env);
        require_initialized(&env);
        get_persistent(&env, &DataKey::Report(id, day))
            .unwrap_or_else(|| panic_with_error!(&env, ContractError::InvalidInput))
    }

    pub fn get_week(env: Env, id: u64, week: u64) -> WeekInvoice {
        extend_instance(&env);
        require_initialized(&env);
        load_week(&env, id, week)
    }

    pub fn open_weeks(env: Env, id: u64) -> Vec<u64> {
        extend_instance(&env);
        require_initialized(&env);
        load_loan(&env, id);
        get_persistent(&env, &DataKey::OpenWeeks(id)).unwrap_or_else(|| Vec::new(&env))
    }

    pub fn lenders(env: Env, id: u64) -> Vec<Address> {
        extend_instance(&env);
        require_initialized(&env);
        load_loan(&env, id);
        get_persistent(&env, &DataKey::Lenders(id)).unwrap_or_else(|| Vec::new(&env))
    }

    pub fn admins(env: Env) -> Vec<Address> {
        extend_instance(&env);
        require_initialized(&env);
        env.storage().instance().get(&DataKey::Admins).unwrap()
    }

    pub fn owner(env: Env) -> Address {
        extend_instance(&env);
        owner(&env)
    }

    pub fn token(env: Env) -> Address {
        extend_instance(&env);
        configured_token(&env)
    }

    pub fn loan_count(env: Env) -> u64 {
        extend_instance(&env);
        require_initialized(&env);
        env.storage()
            .instance()
            .get(&DataKey::LoanCount)
            .unwrap_or(0)
    }

    // Extends the lifetime of stored entries so that the network does not archive them.
    // Anyone may call it, and it changes nothing else.
    pub fn bump(env: Env, id: u64, lenders: Vec<Address>, weeks: Vec<u64>, days: Vec<u64>) {
        extend_instance(&env);
        require_initialized(&env);
        load_loan(&env, id);
        let key_count = lenders.len() + weeks.len() + days.len();
        check(
            &env,
            key_count <= MAX_BUMP_KEYS,
            ContractError::InvalidInput,
        );
        extend_persistent(&env, &DataKey::Lenders(id));
        extend_persistent(&env, &DataKey::OpenWeeks(id));
        for lender in lenders.iter() {
            let key = DataKey::Position(id, lender);
            if env.storage().persistent().has(&key) {
                extend_persistent(&env, &key);
            }
        }
        for week in weeks.iter() {
            let key = DataKey::Week(id, week);
            if env.storage().persistent().has(&key) {
                extend_persistent(&env, &key);
            }
        }
        for day in days.iter() {
            let key = DataKey::Report(id, day);
            if env.storage().persistent().has(&key) {
                extend_persistent(&env, &key);
            }
        }
    }
}

#[cfg(test)]
mod test;
