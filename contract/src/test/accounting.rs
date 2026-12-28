//! Properties that must hold for any split of contributions and payments.

use std::vec::Vec as StdVec;

use super::*;

/// A small deterministic generator (xorshift64), so that a failing seed can be replayed.
struct Random(u64);

impl Random {
    fn between(&mut self, low: i128, high: i128) -> i128 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        low + i128::from(self.0) % (high - low + 1)
    }
}

/// Funds a loan from new lenders, reports enough energy to bill it, and closes the week.
fn invoice_in_full(fixture: &Fixture, id: u64) {
    fixture.client.disburse(&id);
    fixture.client.activate(&id, &fixture.first_day());
    let day = fixture.first_day();
    let readings = fixture.readings(MAX_HOURLY_WH);
    fixture.client.submit_report(&id, &day, &readings);
    fixture.client.close_week(&id, &test_week(day));
    let loan = fixture.client.get_loan(&id);
    assert_eq!(loan.total_invoiced, loan.total_owed);
}

#[test]
fn tokens_are_conserved_for_random_splits_payments_and_claims() {
    for seed in 1..=40_u64 {
        let fixture = Fixture::new();
        let mut random = Random(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15));
        let mut terms = fixture.terms();
        terms.principal = random.between(20 * MIN_CONTRIBUTION, 500_000_000);
        terms.return_bps = random.between(0, i128::from(MAX_RETURN_BPS)) as u32;
        let principal = terms.principal;
        let id = fixture.client.create_loan(&fixture.admin, &terms);

        let mut lenders = StdVec::new();
        while fixture.client.get_loan(&id).phase == Phase::Funding {
            let lender = Address::generate(&fixture.env);
            let amount = random.between(MIN_CONTRIBUTION, principal / 3);
            fixture.mint_and_contribute(&lender, id, amount);
            let accepted = fixture.client.get_position(&id, &lender).contributed;
            assert_eq!(fixture.token.balance(&lender), amount - accepted);
            // Move the change away, so that balances below show only what was claimed.
            if amount > accepted {
                fixture
                    .token
                    .transfer(&lender, &fixture.owner, &(amount - accepted));
            }
            lenders.push((lender, accepted));
        }
        invoice_in_full(&fixture, id);

        let owed = fixture.client.get_loan(&id).total_owed;
        fixture.token_admin.mint(&fixture.operator, &owed);
        let mut payments = 0;
        while fixture.client.get_loan(&id).phase == Phase::Active {
            let outstanding = owed - fixture.client.get_loan(&id).total_paid;
            let amount = random.between(1, (owed / 6).min(outstanding));
            // Finish eventually: the last payment settles everything.
            let amount = if payments == 15 { outstanding } else { amount };
            fixture.client.pay(&fixture.operator, &id, &amount);
            payments += 1;

            let (lender, _) = &lenders[random.between(0, lenders.len() as i128 - 1) as usize];
            if fixture.client.claimable(lender, &id) > 0 {
                fixture.client.claim(lender, &id);
            }
            let loan = fixture.client.get_loan(&id);
            let held = fixture.token.balance(&fixture.client.address);
            assert_eq!(held, loan.total_paid - loan.total_claimed, "seed {seed}");
            let claimable: i128 = lenders
                .iter()
                .map(|(lender, _)| fixture.client.claimable(lender, &id))
                .sum();
            assert!(claimable <= held, "seed {seed}: more claimable than held");
        }

        let last = lenders.len() - 1;
        for (index, (lender, contributed)) in lenders.iter().enumerate() {
            if fixture.client.claimable(lender, &id) > 0 {
                fixture.client.claim(lender, &id);
            }
            let received = fixture.token.balance(lender);
            let fair = owed * contributed / principal;
            // Rounding costs a lender at most one unit. The last one receives the leftovers.
            let most = if index == last {
                fair + lenders.len() as i128
            } else {
                fair
            };
            assert!(
                (fair - 1..=most).contains(&received),
                "seed {seed}: lender {index} received {received}, fair share {fair}"
            );
        }
        assert_eq!(fixture.token.balance(&fixture.client.address), 0);
    }
}

#[test]
fn the_largest_loan_can_be_repaid_within_network_limits() {
    // The test environment enforces the mainnet resource limits on every call.
    let fixture = Fixture::new();
    let mut terms = fixture.terms();
    terms.principal = 100 * MIN_CONTRIBUTION + 7;
    let id = fixture.client.create_loan(&fixture.admin, &terms);
    let lenders: StdVec<Address> = (0..MAX_LENDERS)
        .map(|_| Address::generate(&fixture.env))
        .collect();
    let (last, others) = lenders.split_last().unwrap();
    for lender in others {
        fixture.mint_and_contribute(lender, id, MIN_CONTRIBUTION);
    }
    fixture.mint_and_contribute(last, id, MIN_CONTRIBUTION);

    // The list is full, but a lender already on it can still add the rest.
    let late = Address::generate(&fixture.env);
    fixture.token_admin.mint(&late, &7);
    assert_eq!(
        fixture.client.try_contribute(&late, &id, &7),
        Err(Ok(contract_error(ContractError::InvalidInput)))
    );
    fixture.mint_and_contribute(last, id, 7);
    invoice_in_full(&fixture, id);

    let owed = fixture.client.get_loan(&id).total_owed;
    fixture.token_admin.mint(&fixture.operator, &owed);
    fixture.client.pay(&fixture.operator, &id, &owed);
    for lender in &lenders {
        fixture.client.claim(lender, &id);
    }
    assert_eq!(fixture.client.get_loan(&id).phase, Phase::Repaid);
    assert_eq!(fixture.token.balance(&fixture.client.address), 0);
}

#[test]
fn one_loan_never_pays_out_another_loans_tokens() {
    let fixture = Fixture::new();
    let repaid = fixture.create();
    fixture.fund(repaid);
    let raising = fixture.create();
    fixture.mint_and_contribute(&fixture.lenders[0], raising, 50_000_000);
    invoice_in_full(&fixture, repaid);
    let owed = fixture.client.get_loan(&repaid).total_owed;
    fixture.token_admin.mint(&fixture.operator, &owed);
    fixture.client.pay(&fixture.operator, &repaid, &owed);
    for lender in &fixture.lenders {
        fixture.client.claim(lender, &repaid);
    }
    assert_eq!(
        fixture.token.balance(&fixture.client.address),
        fixture.client.get_loan(&raising).raised
    );
}
