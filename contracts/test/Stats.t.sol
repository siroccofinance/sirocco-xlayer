// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";

contract StatsTest is Base {
    function _stats(uint256 m) internal view returns (uint128 volume, uint64 opens, uint64 closes, uint64 shields, uint64 users) {
        return amp.stats(m);
    }

    function test_counts_volume_users_and_trades() public {
        _open(alice, SPY, 1_000e6, X2);
        _open(alice, SPY, 1_000e6, X2);
        _open(bob, SPY, 500e6, X2);
        _close(bob, SPY, 10_000, false);
        (uint128 volume, uint64 opens, uint64 closes,, uint64 users) = _stats(SPY);
        assertEq(opens, 3);
        assertEq(closes, 1);
        assertEq(users, 2);
        // 2,000 + 2,000 + 1,000 opened (less fees), ~1,000 closed
        assertApproxEqRel(volume, 6_000e6, 0.01e18);
    }

    function test_net_deposit_gives_the_pnl() public {
        _open(alice, QQQ, 1_000e6, X2);
        assertEq(amp.netDeposit(alice, QQQ), 1_000e6);
        (, uint256 debt, uint256 value,,) = _position(alice, QQQ);
        int256 pnl = int256(value) - int256(debt) - amp.netDeposit(alice, QQQ);
        // right after opening, the P&L is the cost of getting in: fees and the swap
        assertLt(pnl, 0);
        assertGt(pnl, -15e6);
        _close(alice, QQQ, 10_000, false);
        assertLt(amp.netDeposit(alice, QQQ), 15e6, "what is left is the round trip's cost");
        assertGt(amp.netDeposit(alice, QQQ), 0);
    }
}
