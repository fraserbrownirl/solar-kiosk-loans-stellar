use soroban_sdk::{Env, IntoVal, TryFromVal, Val};

use crate::types::DataKey;

// Stellar archives entries whose time to live (TTL) runs out. Every access extends the
// entry to the maximum, but only once 100 ledgers have passed, to avoid paying for it
// on every call.
pub fn extend_instance(env: &Env) {
    let max_ttl = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max_ttl.saturating_sub(100), max_ttl);
}

pub fn extend_persistent(env: &Env, key: &DataKey) {
    let max_ttl = env.storage().max_ttl();
    env.storage()
        .persistent()
        .extend_ttl(key, max_ttl.saturating_sub(100), max_ttl);
}

pub fn get_persistent<T>(env: &Env, key: &DataKey) -> Option<T>
where
    T: TryFromVal<Env, Val>,
{
    if env.storage().persistent().has(key) {
        extend_persistent(env, key);
    }
    env.storage().persistent().get(key)
}

pub fn set_persistent<T>(env: &Env, key: &DataKey, value: T)
where
    T: IntoVal<Env, Val>,
{
    env.storage().persistent().set(key, &value);
    extend_persistent(env, key);
}
