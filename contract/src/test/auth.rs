//! Who must sign what. The other tests use `mock_all_auths`, which accepts any
//! signature, so they cannot notice a missing `require_auth`.

use std::vec::Vec as StdVec;

use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
use soroban_sdk::{IntoVal, Val};

use super::*;

fn signers(fixture: &Fixture) -> StdVec<Address> {
    let auths = fixture.env.auths();
    auths.into_iter().map(|(address, _)| address).collect()
}

/// Asserts that a call succeeds with every signature available and used exactly
/// `expected`, and that the same call from the same state fails without them.
fn assert_signed_by<T, E>(
    fixture: &Fixture,
    name: &str,
    expected: &[&Address],
    call: impl Fn() -> Result<T, E>,
) {
    fixture.env.set_auths(&[]);
    assert!(call().is_err(), "{name} must fail without a signature");
    fixture.env.mock_all_auths();
    assert!(call().is_ok(), "{name} must succeed when signed");
    let expected: StdVec<Address> = expected.iter().map(|address| (*address).clone()).collect();
    assert_eq!(signers(fixture), expected, "signers of {name}");
}

#[test]
fn every_state_change_needs_the_right_signature() {
    let f = Fixture::new();
    let c = &f.client;
    let (admin, owner, lender) = (&f.admin, &f.owner, &f.lenders[0]);
    f.token_admin.mint(lender, &PRINCIPAL);

    assert_signed_by(&f, "create_loan", &[admin], || {
        c.try_create_loan(admin, &f.terms())
    });
    assert_signed_by(&f, "contribute", &[lender], || {
        c.try_contribute(lender, &1, &PRINCIPAL)
    });
    assert_signed_by(&f, "set_supplier", &[admin], || {
        c.try_set_supplier(admin, &1, &f.supplier)
    });
    assert_signed_by(&f, "set_reporter", &[admin], || {
        c.try_set_reporter(admin, &1, &f.reporter)
    });
    assert_signed_by(&f, "set_manager", &[admin], || {
        c.try_set_manager(admin, &1, admin)
    });
    assert_signed_by(&f, "disburse", &[admin], || c.try_disburse(&1));
    assert_signed_by(&f, "activate", &[admin], || {
        c.try_activate(&1, &f.first_day())
    });

    let day = f.first_day();
    assert_signed_by(&f, "submit_report", &[&f.reporter], || {
        c.try_submit_report(&1, &day, &f.readings(10_000))
    });
    assert_signed_by(&f, "close_week", &[&f.reporter], || {
        c.try_close_week(&1, &test_week(day))
    });
    f.token_admin.mint(&f.operator, &150_000_000);
    assert_signed_by(&f, "pay", &[&f.operator], || {
        c.try_pay(&f.operator, &1, &150_000_000)
    });
    assert_signed_by(&f, "claim", &[lender], || c.try_claim(lender, &1));

    f.create();
    f.mint_and_contribute(lender, 2, 10_000_000);
    assert_signed_by(&f, "cancel_loan", &[admin], || c.try_cancel_loan(admin, &2));
    assert_signed_by(&f, "refund", &[lender], || c.try_refund(lender, &2));

    let admins = vec![&f.env, admin.clone()];
    assert_signed_by(&f, "set_admins", &[owner], || c.try_set_admins(&admins));
    assert_signed_by(&f, "set_owner", &[owner, &f.supplier], || {
        c.try_set_owner(&f.supplier)
    });
}

#[test]
fn a_signature_from_someone_else_is_not_enough() {
    let f = Fixture::new();
    f.create();
    f.fund(1);
    let stranger = Address::generate(&f.env);
    let signed_by_stranger = |fn_name: &'static str, args: Vec<Val>| {
        f.env.mock_auths(&[MockAuth {
            address: &stranger,
            invoke: &MockAuthInvoke {
                contract: &f.client.address,
                fn_name,
                args,
                sub_invokes: &[],
            },
        }]);
    };

    signed_by_stranger("disburse", (1_u64,).into_val(&f.env));
    assert!(f.client.try_disburse(&1).is_err());

    signed_by_stranger("refund", (&f.lenders[0], 1_u64).into_val(&f.env));
    assert!(f.client.try_refund(&f.lenders[0], &1).is_err());

    // Signing for themselves does not make the stranger an admin.
    signed_by_stranger("cancel_loan", (&stranger, 1_u64).into_val(&f.env));
    assert_eq!(
        f.client.try_cancel_loan(&stranger, &1),
        Err(Ok(contract_error(ContractError::Unauthorized)))
    );

    let admins = vec![&f.env, stranger.clone()];
    signed_by_stranger("set_admins", (&admins,).into_val(&f.env));
    assert!(f.client.try_set_admins(&admins).is_err());

    assert_eq!(f.client.get_loan(&1).phase, Phase::Funded);
    assert_eq!(f.client.admins(), vec![&f.env, f.admin.clone()]);
}

#[test]
fn views_and_bump_need_no_signature() {
    let f = Fixture::new();
    f.create();
    f.fund(1);
    f.env.set_auths(&[]);
    f.client.get_loan(&1);
    f.client.claimable(&f.lenders[0], &1);
    let none = Vec::new(&f.env);
    f.client
        .bump(&1, &vec![&f.env, f.lenders[0].clone()], &none, &none);
}
