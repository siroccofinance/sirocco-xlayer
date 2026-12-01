// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "../src/interfaces/External.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {Base} from "./Base.t.sol";

contract CloseTest is Base {
    function test_round_trip_costs_little() public {
        uint256 start = usdc.balanceOf(alice);
        _open(alice, SPY, 1_000e6, X2);
        SiroccoAmplify.CloseResult memory r = _close(alice, SPY, 10_000, false);
        (uint256 coll, uint256 debt,,,) = _position(alice, SPY);
        assertEq(coll, 0, "no collateral left");
        assertEq(debt, 0, "no debt left");
        uint256 back = usdc.balanceOf(alice) - (start - 1_000e6);
        assertEq(back, r.out);
        // fees 0.1% x2 on the size, swaps both ways: well under 1.5% of the deposit at 2x
        assertGt(back, 985e6, "round trip under 1.5%");
        assertEq(usdc.balanceOf(address(amp)), 0);
    }

    function test_close_half_keeps_the_leverage() public {
        _open(alice, QQQ, 2_000e6, X2);
        (, uint256 debt0,, uint256 ltv0,) = _position(alice, QQQ);
        _close(alice, QQQ, 5_000, false);
        (, uint256 debt1,, uint256 ltv1,) = _position(alice, QQQ);
        assertApproxEqRel(debt1, debt0 / 2, 0.001e18);
        assertApproxEqRel(ltv1, ltv0, 0.01e18, "same LTV after a proportional close");
    }

    function test_close_to_the_stock() public {
        address spy = oracle.stock(SPY);
        _open(alice, SPY, 1_000e6, X2);
        (uint256 coll,,,,) = _position(alice, SPY);
        SiroccoAmplify.CloseResult memory r = _close(alice, SPY, 10_000, true);
        uint256 got = IERC20(spy).balanceOf(alice);
        assertEq(got, r.out);
        // ~half the stock pays the debt back, the user keeps the rest
        assertApproxEqRel(got, coll / 2, 0.02e18);
        assertGt(IERC20(spy).balanceOf(treasury), 0, "fee in the stock");
        assertEq(IERC20(spy).balanceOf(address(amp)), 0);
        assertEq(usdc.balanceOf(address(amp)), 0);
    }

    function test_close_after_interest_accrues() public {
        _open(alice, NVDA, 1_000e6, X2);
        vm.warp(block.timestamp + 30 days);
        _close(alice, NVDA, 10_000, false);
        (uint256 coll, uint256 debt,,,) = _position(alice, NVDA);
        assertEq(coll + debt, 0);
    }

    function test_close_min_out() public {
        _open(alice, SPY, 1_000e6, X2);
        vm.prank(alice);
        vm.expectRevert();
        amp.close(
            SiroccoAmplify.CloseParams({
                market: SPY,
                fractionBps: 10_000,
                toStock: false,
                minOut: 2_000e6,
                deadline: block.timestamp
            })
        );
    }

    function test_close_works_with_the_breaker_tripped_and_the_processor_upgraded() public {
        _open(alice, SPY, 1_000e6, X2);
        _sequencerDown();
        guard.poke(SPY);
        assertTrue(guard.isTripped(SPY));
        vm.mockCall(
            address(guard.beacon()), abi.encodeWithSignature("implementation()"), abi.encode(address(0xdead))
        );
        _close(alice, SPY, 10_000, false);
        (uint256 coll,,,,) = _position(alice, SPY);
        assertEq(coll, 0, "exits never ask a circuit");
    }

    function test_full_close_works_even_if_the_oracle_reverts() public {
        _open(alice, SPY, 1_000e6, X2);
        vm.mockCallRevert(_params(SPY).oracle, abi.encodeWithSignature("price()"), "oracle down");
        _close(alice, SPY, 10_000, false);
        vm.clearMockedCalls();
        (uint256 coll,,,,) = _position(alice, SPY);
        assertEq(coll, 0, "a user can always leave");
    }

    function test_close_bad_fraction_and_empty() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.BadFraction.selector, uint256(0)));
        amp.close(SiroccoAmplify.CloseParams(SPY, 0, false, 0, block.timestamp));
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.BadFraction.selector, uint256(10_001)));
        amp.close(SiroccoAmplify.CloseParams(SPY, 10_001, false, 0, block.timestamp));
        vm.expectRevert(SiroccoAmplify.NothingToDo.selector);
        amp.close(SiroccoAmplify.CloseParams(SPY, 10_000, false, 0, block.timestamp));
        vm.stopPrank();
    }

    function test_users_are_isolated() public {
        _open(alice, SPY, 1_000e6, X2);
        _open(bob, SPY, 500e6, X2);
        _close(bob, SPY, 10_000, false);
        (uint256 coll, uint256 debt,,,) = _position(alice, SPY);
        assertGt(coll, 0);
        assertApproxEqAbs(debt, 1_000e6, 2);
    }
}
