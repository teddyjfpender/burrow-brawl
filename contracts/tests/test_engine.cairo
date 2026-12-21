//! Unit tests for the Cairo engine primitives.

use burrow_brawl::engine::math::{cell_of, div_trunc, isqrt};
use burrow_brawl::engine::weapons::{CLUSTER, SKIP, ammo_of, default_ammo, with_ammo};

#[test]
fn test_div_trunc() {
    assert_eq!(div_trunc(7, 2), 3);
    assert_eq!(div_trunc(-7, 2), -3);
    assert_eq!(div_trunc(-1, 3), 0);
}

#[test]
fn test_cell_of_floors() {
    assert_eq!(cell_of(0), 0);
    assert_eq!(cell_of(16383), 0);
    assert_eq!(cell_of(16384), 1);
    assert_eq!(cell_of(-1), -1);
    assert_eq!(cell_of(-16384), -1);
    assert_eq!(cell_of(-16385), -2);
}

#[test]
fn test_isqrt() {
    assert_eq!(isqrt(0), 0);
    assert_eq!(isqrt(15), 3);
    assert_eq!(isqrt(16), 4);
    assert_eq!(isqrt(1099511627775), 1048575);
}

#[test]
fn test_ammo_packing() {
    let a = default_ammo();
    assert_eq!(ammo_of(a, 0), 255);
    assert_eq!(ammo_of(a, CLUSTER), 3);
    assert_eq!(ammo_of(a, SKIP), 255);
    let b = with_ammo(a, CLUSTER, 2);
    assert_eq!(ammo_of(b, CLUSTER), 2);
    assert_eq!(ammo_of(b, 3), 255);
}
