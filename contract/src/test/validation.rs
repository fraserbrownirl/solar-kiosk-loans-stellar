//! Rejected input and calls made in the wrong phase.

use super::*;

/// Asserts that a call is rejected with this contract error.
macro_rules! assert_rejected {
    ($call:expr, $error:ident) => {
        assert_eq!(
            $call.err(),
            Some(Ok(contract_error(ContractError::$error))),
            "{}",
            stringify!($call)
        )
    };
}

#[test]
fn error_numbers_are_a_stable_interface() {
    // The web app maps these numbers to messages: see ERROR_MESSAGES in stellar.ts.
    let errors = [
        ContractError::NotInitialized,
        ContractError::AlreadyInitialized,
        ContractError::Unauthorized,
        ContractError::InvalidInput,
        ContractError::InvalidPhase,
        ContractError::DeadlinePassed,
        ContractError::DeadlineNotPassed,
        ContractError::FundingCapExceeded,
        ContractError::AlreadyRefunded,
        ContractError::MisalignedTimestamp,
        ContractError::DayNotEnded,
        ContractError::ReportExists,
        ContractError::WeekAlreadyInvoiced,
        ContractError::WeekNotReady,
        ContractError::WeekOutOfOrder,
        ContractError::Overpayment,
        ContractError::NothingToClaim,
        ContractError::Overflow,
    ];
    for (index, error) in errors.into_iter().enumerate() {
        assert_eq!(error as usize, index + 1);
    }
}

#[test]
fn loan_terms_are_limited() {
    let f = Fixture::new();
    let rejected = |change: fn(&Fixture, &mut LoanTerms)| {
        let mut terms = f.terms();
        change(&f, &mut terms);
        assert_rejected!(f.client.try_create_loan(&f.admin, &terms), InvalidInput);
    };
    rejected(|_, terms| terms.return_bps = MAX_RETURN_BPS + 1);
    rejected(|_, terms| terms.funding_deadline = BASE + MAX_FUNDING_WINDOW + 1);
    rejected(|f, terms| terms.supplier = f.token.address.clone());
    rejected(|f, terms| terms.operator = f.client.address.clone());
    rejected(|f, terms| terms.reporter = f.client.address.clone());
    rejected(|_, terms| terms.reporter = terms.operator.clone());

    let mut terms = f.terms();
    terms.return_bps = MAX_RETURN_BPS;
    terms.funding_deadline = BASE + MAX_FUNDING_WINDOW;
    let id = f.client.create_loan(&f.admin, &terms);
    assert_eq!(f.client.get_loan(&id).total_owed, 2 * PRINCIPAL);

    terms.rate_per_kwh = i128::MAX;
    assert_rejected!(f.client.try_create_loan(&f.admin, &terms), Overflow);
}

#[test]
fn the_admin_list_holds_one_to_ten_admins() {
    let f = Fixture::new();
    let mut admins = Vec::new(&f.env);
    for _ in 0..10 {
        admins.push_back(Address::generate(&f.env));
    }
    f.client.set_admins(&admins);
    admins.push_back(Address::generate(&f.env));
    assert_rejected!(f.client.try_set_admins(&admins), InvalidInput);
}

#[test]
fn roles_cannot_be_given_to_unusable_addresses() {
    let f = Fixture::new();
    let id = f.create();
    f.fund(id);
    let (admin, contract) = (&f.admin, &f.client.address);
    assert_rejected!(f.client.try_set_owner(contract), InvalidInput);
    assert_rejected!(f.client.try_set_manager(admin, &id, contract), InvalidInput);
    assert_rejected!(
        f.client.try_set_reporter(admin, &id, contract),
        InvalidInput
    );
    assert_rejected!(
        f.client.try_set_reporter(admin, &id, &f.operator),
        InvalidInput
    );
    assert_rejected!(
        f.client.try_set_supplier(admin, &id, contract),
        InvalidInput
    );
    assert_rejected!(
        f.client.try_set_supplier(admin, &id, &f.token.address),
        InvalidInput
    );
}

#[test]
fn a_replaced_supplier_receives_the_principal() {
    let f = Fixture::new();
    let id = f.create();
    let replacement = Address::generate(&f.env);
    assert_rejected!(
        f.client.try_set_supplier(&f.admin, &id, &replacement),
        InvalidPhase
    );
    f.fund(id);
    f.client.set_supplier(&f.admin, &id, &replacement);
    f.client.disburse(&id);
    assert_eq!(f.token.balance(&replacement), PRINCIPAL);
    assert_eq!(f.token.balance(&f.supplier), 0);
}

#[test]
fn calls_outside_their_phase_are_rejected() {
    let f = Fixture::new();
    let id = f.create();
    let day = f.first_day();
    let week = test_week(day);
    let (c, admin, lender) = (&f.client, &f.admin, &f.lenders[0]);

    // Funding
    assert_rejected!(c.try_disburse(&id), InvalidPhase);
    assert_rejected!(c.try_submit_report(&id, &day, &f.readings(1)), InvalidPhase);
    assert_rejected!(c.try_close_week(&id, &week), InvalidPhase);
    assert_rejected!(c.try_pay(&f.operator, &id, &1), InvalidPhase);
    assert_rejected!(c.try_claim(lender, &id), InvalidPhase);

    // Active
    f.activate(id);
    assert_rejected!(c.try_disburse(&id), InvalidPhase);
    assert_rejected!(c.try_activate(&id, &day), InvalidPhase);
    assert_rejected!(c.try_cancel_loan(admin, &id), InvalidPhase);
    assert_rejected!(c.try_refund(lender, &id), InvalidPhase);
    assert_rejected!(c.try_set_manager(admin, &id, admin), InvalidPhase);

    // Repaid
    c.submit_report(&id, &day, &f.readings(10_000));
    c.close_week(&id, &week);
    f.token_admin.mint(&f.operator, &150_000_000);
    c.pay(&f.operator, &id, &150_000_000);
    assert_rejected!(c.try_pay(&f.operator, &id, &1), InvalidPhase);
    assert_rejected!(c.try_close_week(&id, &(week + WEEK)), InvalidPhase);
    assert_rejected!(c.try_set_reporter(admin, &id, &f.reporter), InvalidPhase);
}

#[test]
fn unknown_loans_and_records_are_rejected() {
    let f = Fixture::new();
    assert_rejected!(f.client.try_get_loan(&1), InvalidInput);
    assert_rejected!(f.client.try_lenders(&1), InvalidInput);
    let id = f.create();
    let stranger = &f.lenders[0];
    assert_rejected!(f.client.try_get_position(&id, stranger), InvalidInput);
    assert_rejected!(f.client.try_get_report(&id, &0), InvalidInput);
    assert_rejected!(f.client.try_get_week(&id, &0), InvalidInput);
    assert_eq!(f.client.claimable(stranger, &id), 0);
    f.client.cancel_loan(&f.admin, &id);
    assert_rejected!(f.client.try_refund(stranger, &id), InvalidInput);
}

#[test]
fn impossible_hourly_readings_are_rejected() {
    let f = Fixture::new();
    let id = f.create();
    f.activate(id);
    let day = f.first_day();
    f.client
        .submit_report(&id, &day, &f.readings(MAX_HOURLY_WH));
    assert_rejected!(
        f.client
            .try_submit_report(&id, &day, &f.readings(MAX_HOURLY_WH + 1)),
        InvalidInput
    );
}

#[test]
fn a_fully_invoiced_loan_closes_no_more_weeks() {
    let f = Fixture::new();
    let id = f.create();
    f.activate(id);
    let day = f.first_day();
    f.client.submit_report(&id, &day, &f.readings(10_000));
    f.client.close_week(&id, &test_week(day));
    assert_rejected!(
        f.client.try_close_week(&id, &(test_week(day) + WEEK)),
        InvalidInput
    );
}

#[test]
fn a_canceled_loan_refunds_without_waiting_for_the_deadline() {
    let f = Fixture::new();
    let id = f.create();
    f.fund(id);
    f.client.cancel_loan(&f.admin, &id);
    for lender in &f.lenders {
        let contributed = f.client.get_position(&id, lender).contributed;
        f.client.refund(lender, &id);
        assert_eq!(f.token.balance(lender), contributed);
    }
    assert_eq!(f.client.get_loan(&id).raised, 0);
    assert_eq!(f.token.balance(&f.client.address), 0);
}
