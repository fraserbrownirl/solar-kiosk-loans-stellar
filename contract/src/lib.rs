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

fn week_start(env: &Env, day: u64) -> u64 {
    check(env, day >= MONDAY_EPOCH, ContractError::MisalignedTimestamp);
    day - ((day - MONDAY_EPOCH) % WEEK)
}

fn accrue(env: &Env, loan: &Loan, position: &mut Position) {
    let delta = sub(env, loan.reward_index, position.index);
    let accrued = mul(env, position.contributed, delta);
    position.pending_scaled = add(env, position.pending_scaled, accrued);
    position.index = loan.reward_index;
}

fn pending_scaled(env: &Env, loan: &Loan, position: &Position) -> i128 {
    let delta = sub(env, loan.reward_index, position.index);
    add(
        env,
        position.pending_scaled,
        mul(env, position.contributed, delta),
    )
}

#[contractimpl]
impl SolarKioskLoans {
    pub fn init(env: Env, owner: Address, token: Address, admins: Vec<Address>) {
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

    pub fn create_loan(env: Env, admin: Address, terms: LoanTerms) -> u64 {
        extend_instance(&env);
        require_initialized(&env);
        admin.require_auth();
        let admins: Vec<Address> = env.storage().instance().get(&DataKey::Admins).unwrap();
        check(
            &env,
            admins.iter().any(|candidate| candidate == admin),
            ContractError::Unauthorized,
        );
        check(&env, terms.principal > 0, ContractError::InvalidInput);
        check(&env, terms.rate_per_kwh > 0, ContractError::InvalidInput);
        check(
            &env,
            terms.funding_deadline > env.ledger().timestamp(),
            ContractError::InvalidInput,
        );
        let contract = env.current_contract_address();
        check(
            &env,
            terms.supplier != contract && terms.operator != contract && terms.reporter != contract,
            ContractError::InvalidInput,
        );
        let multiplier = 10_000_i128 + i128::from(terms.return_bps);
        let total_owed = mul(&env, terms.principal, multiplier) / 10_000;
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
        let raised = add(&env, loan.raised, amount);
        check(
            &env,
            raised <= loan.terms.principal,
            ContractError::FundingCapExceeded,
        );
        let key = DataKey::Position(id, lender.clone());
        let existing = get_persistent::<Position>(&env, &key);
        let mut position = existing.clone().unwrap_or(Position {
            contributed: 0,
            index: 0,
            pending_scaled: 0,
            refunded: false,
        });
        accrue(&env, &loan, &mut position);
        position.contributed = add(&env, position.contributed, amount);
        if existing.is_none() {
            let mut lenders: Vec<Address> =
                get_persistent(&env, &DataKey::Lenders(id)).unwrap_or_else(|| Vec::new(&env));
            lenders.push_back(lender.clone());
            set_persistent(&env, &DataKey::Lenders(id), &lenders);
        }
        token_client(&env).transfer(&lender, env.current_contract_address(), &amount);
        loan.raised = raised;
        save_position(&env, id, &lender, &position);
        save_loan(&env, id, &loan);
        ContributedEvent {
            loan_id: id,
            lender,
            amount,
            raised,
        }
        .publish(&env);
        if raised == loan.terms.principal {
            loan.phase = Phase::Funded;
            save_loan(&env, id, &loan);
            FundedEvent {
                loan_id: id,
                raised,
            }
            .publish(&env);
        }
    }

    pub fn refund(env: Env, lender: Address, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        lender.require_auth();
        let mut loan = load_loan(&env, id);
        if loan.phase == Phase::Funding {
            check(
                &env,
                env.ledger().timestamp() > loan.terms.funding_deadline,
                ContractError::DeadlineNotPassed,
            );
            loan.phase = Phase::Refunding;
            save_loan(&env, id, &loan);
            RefundingStartedEvent {
                loan_id: id,
                funding_deadline: loan.terms.funding_deadline,
            }
            .publish(&env);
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
        token_client(&env).transfer(&env.current_contract_address(), &lender, &amount);
        save_position(&env, id, &lender, &position);
        RefundedEvent {
            loan_id: id,
            lender,
            amount,
        }
        .publish(&env);
    }

    pub fn disburse(env: Env, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let mut loan = load_loan(&env, id);
        loan.manager.require_auth();
        check(
            &env,
            loan.phase == Phase::Funded,
            ContractError::InvalidPhase,
        );
        token_client(&env).transfer(
            &env.current_contract_address(),
            &loan.terms.supplier,
            &loan.terms.principal,
        );
        loan.phase = Phase::Disbursed;
        save_loan(&env, id, &loan);
        DisbursedEvent {
            loan_id: id,
            supplier: loan.terms.supplier.clone(),
            amount: loan.terms.principal,
        }
        .publish(&env);
    }

    pub fn activate(env: Env, id: u64, first_day: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let mut loan = load_loan(&env, id);
        loan.manager.require_auth();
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
        let next_week = week_start(&env, first_day);
        loan.first_day = first_day;
        loan.next_week = next_week;
        loan.phase = Phase::Active;
        save_loan(&env, id, &loan);
        ActivatedEvent {
            loan_id: id,
            first_day,
            next_week,
        }
        .publish(&env);
    }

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
        check(
            &env,
            !env.storage().persistent().has(&key),
            ContractError::ReportExists,
        );
        check(&env, readings.len() == 24, ContractError::InvalidInput);
        let mut wh_total = 0_u64;
        for reading in readings.iter() {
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

    pub fn close_week(env: Env, id: u64, week: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let mut loan = load_loan(&env, id);
        check(
            &env,
            loan.phase == Phase::Active,
            ContractError::InvalidPhase,
        );
        check(&env, week == loan.next_week, ContractError::WeekOutOfOrder);
        let ready_at = add_time(&env, add_time(&env, week, WEEK), GRACE);
        check(
            &env,
            ready_at <= env.ledger().timestamp(),
            ContractError::WeekNotReady,
        );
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
        }
        .publish(&env);
    }

    pub fn pay(env: Env, operator: Address, id: u64, amount: i128) {
        extend_instance(&env);
        require_initialized(&env);
        operator.require_auth();
        let mut loan = load_loan(&env, id);
        check(
            &env,
            operator == loan.terms.operator,
            ContractError::Unauthorized,
        );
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
            });
            set_persistent(&env, &DataKey::Week(id, week), &invoice);
            if invoice.paid < invoice.due {
                still_open.push_back(week);
            }
        }
        set_persistent(&env, &DataKey::OpenWeeks(id), &still_open);
        loan.total_paid = add(&env, loan.total_paid, amount);
        let numerator = add(&env, mul(&env, amount, SCALE), loan.reward_remainder);
        loan.reward_index = add(&env, loan.reward_index, numerator / loan.terms.principal);
        loan.reward_remainder = numerator % loan.terms.principal;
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
        let available = sub(&env, loan.total_paid, loan.total_claimed);
        check(&env, amount <= available, ContractError::Overflow);
        position.pending_scaled %= SCALE;
        loan.total_claimed = add(&env, loan.total_claimed, amount);
        token_client(&env).transfer(&env.current_contract_address(), &lender, &amount);
        save_position(&env, id, &lender, &position);
        save_loan(&env, id, &loan);
        ClaimedEvent {
            loan_id: id,
            lender,
            amount,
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

    pub fn bump(env: Env, id: u64) {
        extend_instance(&env);
        require_initialized(&env);
        let loan = load_loan(&env, id);
        extend_persistent(&env, &DataKey::Lenders(id));
        extend_persistent(&env, &DataKey::OpenWeeks(id));
        let lenders: Vec<Address> =
            get_persistent(&env, &DataKey::Lenders(id)).unwrap_or_else(|| Vec::new(&env));
        for lender in lenders.iter() {
            let key = DataKey::Position(id, lender);
            if env.storage().persistent().has(&key) {
                extend_persistent(&env, &key);
            }
        }
        if loan.first_day != 0 {
            let mut week = week_start(&env, loan.first_day);
            while week < loan.next_week {
                let key = DataKey::Week(id, week);
                if env.storage().persistent().has(&key) {
                    extend_persistent(&env, &key);
                }
                week = add_time(&env, week, WEEK);
            }
            let today = day_start(env.ledger().timestamp());
            let mut day = loan.first_day;
            while day <= today {
                let key = DataKey::Report(id, day);
                if env.storage().persistent().has(&key) {
                    extend_persistent(&env, &key);
                }
                if day == today {
                    break;
                }
                day = add_time(&env, day, DAY);
            }
        }
    }
}

#[cfg(test)]
mod test;
