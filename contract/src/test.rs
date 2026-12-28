extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, vec, Address, Env, Vec,
};

use super::*;

mod accounting;
mod auth;
mod validation;

const BASE: u64 = 1_760_000_000;
const PRINCIPAL: i128 = 120_000_000;

struct Fixture<'a> {
    env: Env,
    client: SolarKioskLoansClient<'a>,
    token: token::Client<'a>,
    token_admin: token::StellarAssetClient<'a>,
    owner: Address,
    admin: Address,
    supplier: Address,
    operator: Address,
    reporter: Address,
    lenders: [Address; 3],
}

impl Fixture<'_> {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(BASE);
        let owner = Address::generate(&env);
        let admin = Address::generate(&env);
        let supplier = Address::generate(&env);
        let operator = Address::generate(&env);
        let reporter = Address::generate(&env);
        let lenders = [
            Address::generate(&env),
            Address::generate(&env),
            Address::generate(&env),
        ];
        let token_address = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let token = token::Client::new(&env, &token_address);
        let token_admin = token::StellarAssetClient::new(&env, &token_address);
        let contract_id = env.register(
            SolarKioskLoans,
            (
                owner.clone(),
                token_address.clone(),
                vec![&env, admin.clone()],
            ),
        );
        let client = SolarKioskLoansClient::new(&env, &contract_id);
        Self {
            env,
            client,
            token,
            token_admin,
            owner,
            admin,
            supplier,
            operator,
            reporter,
            lenders,
        }
    }

    fn terms(&self) -> LoanTerms {
        LoanTerms {
            principal: PRINCIPAL,
            return_bps: 2500,
            rate_per_kwh: 1_000_000,
            funding_deadline: BASE + 10_000,
            supplier: self.supplier.clone(),
            operator: self.operator.clone(),
            reporter: self.reporter.clone(),
        }
    }

    fn create(&self) -> u64 {
        self.client.create_loan(&self.admin, &self.terms())
    }

    fn mint_and_contribute(&self, lender: &Address, id: u64, amount: i128) {
        self.token_admin.mint(lender, &amount);
        self.client.contribute(lender, &id, &amount);
    }

    fn fund(&self, id: u64) {
        self.mint_and_contribute(&self.lenders[0], id, 20_000_000);
        self.mint_and_contribute(&self.lenders[1], id, 40_000_000);
        self.mint_and_contribute(&self.lenders[2], id, 60_000_000);
    }

    fn first_day(&self) -> u64 {
        (BASE - 21 * DAY) / DAY * DAY
    }

    fn activate(&self, id: u64) {
        self.fund(id);
        self.client.disburse(&id);
        self.client.activate(&id, &self.first_day());
    }

    fn readings(&self, hourly_wh: u32) -> Vec<u32> {
        Vec::from_array(&self.env, [hourly_wh; 24])
    }

    fn set_time(&self, timestamp: u64) {
        self.env.ledger().set_timestamp(timestamp);
    }
}

fn test_week(day: u64) -> u64 {
    day - ((day - MONDAY_EPOCH) % WEEK)
}

fn contract_error(error: ContractError) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(error as u32)
}

#[test]
fn full_lifecycle_distributes_repayments_proportionally() {
    let fixture = Fixture::new();
    let id = fixture.create();
    assert_eq!(id, 1);
    fixture.activate(id);
    assert_eq!(fixture.token.balance(&fixture.supplier), PRINCIPAL);

    let day = fixture.first_day();
    fixture
        .client
        .submit_report(&id, &day, &fixture.readings(10_000));
    fixture.client.close_week(&id, &test_week(day));
    let loan = fixture.client.get_loan(&id);
    assert_eq!(loan.total_invoiced, 150_000_000);
    assert_eq!(
        fixture.client.get_week(&id, &test_week(day)).wh_total,
        240_000
    );

    fixture.token_admin.mint(&fixture.operator, &150_000_000);
    fixture.client.pay(&fixture.operator, &id, &50_000_000);
    assert_eq!(fixture.client.get_loan(&id).phase, Phase::Active);
    fixture.client.pay(&fixture.operator, &id, &100_000_000);
    assert_eq!(fixture.client.get_loan(&id).phase, Phase::Repaid);

    let expected = [25_000_000, 50_000_000, 75_000_000];
    let mut claimed = 0;
    for (index, lender) in fixture.lenders.iter().enumerate() {
        assert_eq!(fixture.client.claimable(lender, &id), expected[index]);
        fixture.client.claim(lender, &id);
        assert_eq!(fixture.token.balance(lender), expected[index]);
        claimed += expected[index];
    }
    assert_eq!(claimed, 150_000_000);
    assert_eq!(fixture.client.get_loan(&id).total_claimed, claimed);
    assert_eq!(fixture.token.balance(&fixture.client.address), 0);
    assert_eq!(fixture.client.open_weeks(&id).len(), 0);
}

#[test]
fn failed_raise_refunds_every_lender_exactly_once() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.mint_and_contribute(&fixture.lenders[0], id, 20_000_000);
    fixture.mint_and_contribute(&fixture.lenders[1], id, 40_000_000);
    fixture.set_time(BASE + 10_001);
    assert_eq!(
        fixture.client.try_refund(&fixture.lenders[0], &id),
        Ok(Ok(()))
    );
    assert_eq!(fixture.client.get_loan(&id).phase, Phase::Refunding);
    fixture.client.refund(&fixture.lenders[1], &id);
    assert_eq!(fixture.token.balance(&fixture.lenders[0]), 20_000_000);
    assert_eq!(fixture.token.balance(&fixture.lenders[1]), 40_000_000);
    assert_eq!(
        fixture.client.try_refund(&fixture.lenders[0], &id),
        Err(Ok(contract_error(ContractError::AlreadyRefunded)))
    );
}

#[test]
fn invoicing_counts_missing_days_as_zero_and_caps_the_last_invoice() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.activate(id);
    let first_day = fixture.first_day();
    let first_week = test_week(first_day);
    fixture
        .client
        .submit_report(&id, &first_day, &fixture.readings(1_000));
    fixture.client.close_week(&id, &first_week);
    let first = fixture.client.get_week(&id, &first_week);
    assert_eq!(first.wh_total, 24_000);
    assert_eq!(first.due, 24_000_000);

    fixture.client.close_week(&id, &(first_week + WEEK));
    assert_eq!(fixture.client.get_week(&id, &(first_week + WEEK)).due, 0);
    fixture.client.close_week(&id, &(first_week + 2 * WEEK));
    let loan = fixture.client.get_loan(&id);
    assert_eq!(loan.total_invoiced, 24_000_000);
    assert_eq!(loan.next_week, first_week + 3 * WEEK);

    fixture.set_time(first_week + 4 * WEEK + GRACE);
    fixture
        .client
        .submit_report(&id, &(first_day + 3 * WEEK), &fixture.readings(10_000));
    fixture.client.close_week(&id, &(first_week + 3 * WEEK));
    assert_eq!(fixture.client.get_loan(&id).total_invoiced, 150_000_000);
}

#[test]
fn payments_settle_open_weeks_oldest_first() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.activate(id);
    let first_day = fixture.first_day();
    let first_week = test_week(first_day);
    fixture
        .client
        .submit_report(&id, &first_day, &fixture.readings(1_000));
    fixture.client.close_week(&id, &first_week);
    fixture
        .client
        .submit_report(&id, &(first_day + WEEK), &fixture.readings(1_000));
    fixture.client.close_week(&id, &(first_week + WEEK));

    fixture.token_admin.mint(&fixture.operator, &30_000_000);
    fixture.client.pay(&fixture.operator, &id, &30_000_000);
    assert_eq!(fixture.client.get_week(&id, &first_week).paid, 24_000_000);
    assert_eq!(
        fixture.client.get_week(&id, &(first_week + WEEK)).paid,
        6_000_000
    );
    assert_eq!(
        fixture.client.open_weeks(&id),
        vec![&fixture.env, first_week + WEEK]
    );
}

#[test]
fn admins_are_validated_and_removed_managers_can_be_replaced() {
    let fixture = Fixture::new();
    assert_eq!(
        fixture.client.try_set_admins(&Vec::new(&fixture.env)),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    assert_eq!(
        fixture.client.try_set_admins(&vec![
            &fixture.env,
            fixture.admin.clone(),
            fixture.admin.clone()
        ]),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    let id = fixture.create();
    fixture.fund(id);
    fixture
        .client
        .set_admins(&vec![&fixture.env, fixture.owner.clone()]);
    assert_eq!(
        fixture
            .client
            .try_create_loan(&fixture.admin, &fixture.terms()),
        Err(Ok(contract_error(ContractError::Unauthorized)))
    );
    assert_eq!(
        fixture.client.try_disburse(&id),
        Err(Ok(contract_error(ContractError::Unauthorized)))
    );
    fixture
        .client
        .set_manager(&fixture.owner, &id, &fixture.owner);
    fixture.client.disburse(&id);
    assert_eq!(fixture.client.get_loan(&id).phase, Phase::Disbursed);
}

#[test]
fn funding_validation_rejects_bad_terms_amounts_and_deadlines() {
    let fixture = Fixture::new();
    let mut terms = fixture.terms();
    terms.principal = 0;
    assert_eq!(
        fixture.client.try_create_loan(&fixture.admin, &terms),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    terms = fixture.terms();
    terms.rate_per_kwh = 0;
    assert_eq!(
        fixture.client.try_create_loan(&fixture.admin, &terms),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    terms = fixture.terms();
    terms.funding_deadline = BASE;
    assert_eq!(
        fixture.client.try_create_loan(&fixture.admin, &terms),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    terms = fixture.terms();
    terms.supplier = fixture.client.address.clone();
    assert_eq!(
        fixture.client.try_create_loan(&fixture.admin, &terms),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );

    let id = fixture.create();
    assert_eq!(
        fixture.client.try_contribute(&fixture.lenders[0], &id, &0),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    assert_eq!(
        fixture.client.try_contribute(&fixture.lenders[0], &id, &1),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    fixture
        .token_admin
        .mint(&fixture.lenders[0], &(PRINCIPAL + 1));
    fixture
        .client
        .contribute(&fixture.lenders[0], &id, &(PRINCIPAL + 1));
    assert_eq!(fixture.client.get_loan(&id).raised, PRINCIPAL);
    assert_eq!(fixture.token.balance(&fixture.lenders[0]), 1);
    assert_eq!(
        fixture.client.try_contribute(&fixture.lenders[0], &id, &1),
        Err(Ok(contract_error(ContractError::InvalidPhase)))
    );

    let second = fixture.create();
    let refund_pending = fixture.create();
    assert_eq!(
        fixture
            .client
            .try_refund(&fixture.lenders[0], &refund_pending),
        Err(Ok(contract_error(ContractError::DeadlineNotPassed)))
    );
    fixture.set_time(BASE + 10_001);
    assert_eq!(
        fixture
            .client
            .try_contribute(&fixture.lenders[0], &second, &1),
        Err(Ok(contract_error(ContractError::DeadlinePassed)))
    );
}

#[test]
fn report_validation_enforces_time_week_and_reading_rules() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.activate(id);
    let day = fixture.first_day();
    assert_eq!(
        fixture
            .client
            .try_submit_report(&id, &(day + 1), &fixture.readings(1)),
        Err(Ok(contract_error(ContractError::MisalignedTimestamp)))
    );
    assert_eq!(
        fixture
            .client
            .try_submit_report(&id, &(day - DAY), &fixture.readings(1)),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    assert_eq!(
        fixture
            .client
            .try_submit_report(&id, &(BASE / DAY * DAY), &fixture.readings(1)),
        Err(Ok(contract_error(ContractError::DayNotEnded)))
    );
    assert_eq!(
        fixture
            .client
            .try_submit_report(&id, &day, &Vec::new(&fixture.env)),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    fixture
        .client
        .submit_report(&id, &day, &fixture.readings(1));
    fixture
        .client
        .submit_report(&id, &day, &fixture.readings(2));
    assert_eq!(fixture.client.get_report(&id, &day).wh_total, 48);
    fixture.client.close_week(&id, &test_week(day));
    assert_eq!(
        fixture
            .client
            .try_submit_report(&id, &day, &fixture.readings(1)),
        Err(Ok(contract_error(ContractError::WeekAlreadyInvoiced)))
    );
}

#[test]
fn activation_and_close_week_validation_enforce_order_and_grace() {
    let fixture = Fixture::new();
    let id = fixture.create();
    assert_eq!(
        fixture.client.try_activate(&id, &fixture.first_day()),
        Err(Ok(contract_error(ContractError::InvalidPhase)))
    );
    fixture.fund(id);
    fixture.client.disburse(&id);
    assert_eq!(
        fixture.client.try_activate(&id, &(fixture.first_day() + 1)),
        Err(Ok(contract_error(ContractError::MisalignedTimestamp)))
    );
    let today = BASE / DAY * DAY;
    fixture.client.activate(&id, &today);
    assert_eq!(
        fixture
            .client
            .try_close_week(&id, &(test_week(today) + WEEK)),
        Err(Ok(contract_error(ContractError::WeekOutOfOrder)))
    );
    assert_eq!(
        fixture.client.try_close_week(&id, &test_week(today)),
        Err(Ok(contract_error(ContractError::WeekNotReady)))
    );
}

#[test]
fn payment_and_claim_validation_reject_unauthorised_and_invalid_amounts() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.activate(id);
    assert_eq!(
        fixture.client.try_claim(&fixture.lenders[0], &id),
        Err(Ok(contract_error(ContractError::NothingToClaim)))
    );
    assert_eq!(
        fixture.client.try_pay(&fixture.operator, &id, &0),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    assert_eq!(
        fixture.client.try_pay(&fixture.lenders[0], &id, &1),
        Err(Ok(contract_error(ContractError::Overpayment)))
    );
    let day = fixture.first_day();
    fixture
        .client
        .submit_report(&id, &day, &fixture.readings(1_000));
    fixture.client.close_week(&id, &test_week(day));
    assert_eq!(
        fixture.client.try_pay(&fixture.operator, &id, &150_000_001),
        Err(Ok(contract_error(ContractError::Overpayment)))
    );
}

#[test]
fn views_and_bump_expose_state_without_changing_it() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.mint_and_contribute(&fixture.lenders[0], id, 10_000_000);
    assert_eq!(fixture.client.loan_count(), 1);
    assert_eq!(fixture.client.owner(), fixture.owner);
    assert_eq!(fixture.client.token(), fixture.token.address);
    assert_eq!(
        fixture.client.admins(),
        vec![&fixture.env, fixture.admin.clone()]
    );
    assert_eq!(
        fixture.client.lenders(&id),
        vec![&fixture.env, fixture.lenders[0].clone()]
    );
    assert_eq!(
        fixture
            .client
            .get_position(&id, &fixture.lenders[0])
            .contributed,
        10_000_000
    );
    let before = fixture.client.get_loan(&id);
    fixture.client.bump(
        &id,
        &vec![&fixture.env, fixture.lenders[0].clone()],
        &Vec::new(&fixture.env),
        &Vec::new(&fixture.env),
    );
    assert_eq!(fixture.client.get_loan(&id), before);
}

#[test]
fn checked_arithmetic_reverts_overflow() {
    let fixture = Fixture::new();
    let mut terms = fixture.terms();
    terms.principal = i128::MAX;
    terms.return_bps = 1;
    assert_eq!(
        fixture.client.try_create_loan(&fixture.admin, &terms),
        Err(Ok(contract_error(ContractError::Overflow)))
    );
}

#[test]
fn funded_loans_can_be_refunded_after_the_disbursement_window() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.fund(id);
    fixture.set_time(BASE + DISBURSE_WINDOW);
    assert_eq!(
        fixture.client.try_refund(&fixture.lenders[0], &id),
        Err(Ok(contract_error(ContractError::InvalidPhase)))
    );
    fixture.set_time(BASE + DISBURSE_WINDOW + 1);
    fixture.client.refund(&fixture.lenders[0], &id);
    assert_eq!(fixture.token.balance(&fixture.lenders[0]), 20_000_000);
    assert_eq!(fixture.client.get_loan(&id).raised, 100_000_000);
}

#[test]
fn activation_bounds_reject_far_past_and_future_dates() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.fund(id);
    fixture.client.disburse(&id);
    assert_eq!(
        fixture.client.try_activate(&id, &MONDAY_EPOCH),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    let future = (BASE / DAY + 1) * DAY;
    assert_eq!(
        fixture.client.try_activate(&id, &future),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    fixture.client.activate(&id, &fixture.first_day());
    assert_eq!(fixture.client.get_loan(&id).activated_at, BASE);
}

#[test]
fn close_week_requires_reporter_until_the_public_delay() {
    let fixture = Fixture::new();
    let id = fixture.create();
    fixture.activate(id);
    let first_week = test_week(fixture.first_day());
    fixture.client.close_week(&id, &first_week);
    assert!(fixture
        .env
        .auths()
        .iter()
        .any(|(address, _)| *address == fixture.reporter));
    fixture.set_time(BASE + PUBLIC_CLOSE_DELAY);
    fixture.client.close_week(&id, &(first_week + WEEK));
    assert!(fixture.env.auths().is_empty());
}

#[test]
fn final_repayment_distributes_all_rounding_units_and_accepts_a_third_party_payer() {
    let fixture = Fixture::new();
    let mut terms = fixture.terms();
    terms.principal = 30_000_001;
    let id = fixture.client.create_loan(&fixture.admin, &terms);
    fixture.mint_and_contribute(&fixture.lenders[0], id, 10_000_000);
    fixture.mint_and_contribute(&fixture.lenders[1], id, 10_000_000);
    fixture.mint_and_contribute(&fixture.lenders[2], id, 10_000_001);
    fixture.client.disburse(&id);
    fixture.client.activate(&id, &fixture.first_day());
    let day = fixture.first_day();
    fixture
        .client
        .submit_report(&id, &day, &fixture.readings(10_000));
    fixture.client.close_week(&id, &test_week(day));
    let total_owed = fixture.client.get_loan(&id).total_owed;
    fixture.token_admin.mint(&fixture.lenders[0], &total_owed);
    fixture.client.pay(&fixture.lenders[0], &id, &total_owed);
    for lender in fixture.lenders.iter() {
        fixture.client.claim(lender, &id);
    }
    let loan = fixture.client.get_loan(&id);
    assert_eq!(loan.total_claimed, total_owed);
    assert_eq!(fixture.token.balance(&fixture.client.address), 0);
}

#[test]
fn admins_can_rotate_stuck_roles_and_cancel_before_disbursement() {
    let fixture = Fixture::new();
    let id = fixture.create();
    let replacement = Address::generate(&fixture.env);
    fixture
        .client
        .set_reporter(&fixture.admin, &id, &replacement);
    assert_eq!(fixture.client.get_loan(&id).terms.reporter, replacement);
    fixture.client.cancel_loan(&fixture.admin, &id);
    assert_eq!(fixture.client.get_loan(&id).phase, Phase::Refunding);
    fixture.client.set_owner(&replacement);
    assert_eq!(fixture.client.owner(), replacement);
}

#[test]
fn bump_rejects_oversized_batches() {
    let fixture = Fixture::new();
    let id = fixture.create();
    let days = Vec::from_array(&fixture.env, [0_u64; 101]);
    assert_eq!(
        fixture
            .client
            .try_bump(&id, &Vec::new(&fixture.env), &Vec::new(&fixture.env), &days,),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
}

#[test]
fn shared_time_vectors_match_the_contract_constants() {
    let vectors: serde_json::Value =
        serde_json::from_str(include_str!("../../test-vectors/time.json")).unwrap();
    assert_eq!(DAY, vectors["constants"]["day"].as_u64().unwrap());
    assert_eq!(WEEK, vectors["constants"]["week"].as_u64().unwrap());
    assert_eq!(GRACE, vectors["constants"]["grace"].as_u64().unwrap());
    assert_eq!(
        PUBLIC_CLOSE_DELAY,
        vectors["constants"]["publicCloseDelay"].as_u64().unwrap()
    );
    assert_eq!(
        MAX_BACKFILL,
        vectors["constants"]["maxBackfill"].as_u64().unwrap()
    );
    assert_eq!(
        DISBURSE_WINDOW,
        vectors["constants"]["disburseWindow"].as_u64().unwrap()
    );
    assert_eq!(
        MONDAY_EPOCH,
        vectors["constants"]["mondayEpoch"].as_u64().unwrap()
    );
    let env = Env::default();
    for case in vectors["weekStarts"].as_array().unwrap() {
        let timestamp = case["timestamp"].as_u64().unwrap();
        assert_eq!(
            week_start(&env, timestamp),
            case["expected"].as_u64().unwrap(),
            "week start for {timestamp}"
        );
    }
    for case in vectors["dayStarts"].as_array().unwrap() {
        let timestamp = case["timestamp"].as_u64().unwrap();
        assert_eq!(
            day_start(timestamp),
            case["expected"].as_u64().unwrap(),
            "day start for {timestamp}"
        );
    }
    for case in vectors["weekReadyAt"].as_array().unwrap() {
        let week = case["week"].as_u64().unwrap();
        assert_eq!(
            add_time(&env, add_time(&env, week, WEEK), GRACE),
            case["expected"].as_u64().unwrap(),
            "week ready at {week}"
        );
    }
}
