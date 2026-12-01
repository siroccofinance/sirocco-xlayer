// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {Base} from "./Base.t.sol";

contract ShieldTest is Base {
    function setUp() public override {
        super.setUp();
        _open(alice, NVDA, 2_000e6, X2_5); // 60% LTV on a 77% market: ~78% of the LLTV
        vm.prank(alice);
        amp.setShield(NVDA, 1); // from 93.75% of the LLTV
    }

    function _protect() internal returns (SiroccoAmplify.ProtectResult memory) {
        vm.prank(keeper);
        return amp.protect(alice, NVDA);
    }

    function test_does_nothing_while_the_position_is_safe() public {
        vm.prank(keeper);
        vm.expectRevert(SiroccoAmplify.ShieldRefused.selector);
        amp.protect(alice, NVDA);
    }

    function test_deleverages_back_to_84_percent_of_the_lltv() public {
        _crash(NVDA, -1_800); // NVIDIA -18%: ~95% of the LLTV, Morpho liquidates at ~-22%
        (,,,, uint256 before) = _position(alice, NVDA);
        assertGe(before, 0.9375e18);
        SiroccoAmplify.ProtectResult memory r = _protect();
        (,,,, uint256 afterR) = _position(alice, NVDA);
        assertLt(afterR, 0.85e18, "back to ~84% of the LLTV");
        assertGt(afterR, 0.80e18, "but not more than needed");
        assertGt(usdc.balanceOf(keeper), 0, "keeper tipped");
        assertApproxEqRel(r.tip, r.repaid * 50 / 10_000, 0.05e18);
        assertEq(usdc.balanceOf(address(amp)), 0);
    }

    function test_cuts_deeper_near_liquidation() public {
        _crash(NVDA, -2_100); // ~98.6% of the LLTV: a step from liquidation
        (,,,, uint256 before) = _position(alice, NVDA);
        assertGe(before, 0.984375e18, "emergency band");
        _protect();
        (,,,, uint256 afterR) = _position(alice, NVDA);
        assertLt(afterR, 0.77e18, "back to ~75%");
    }

    function test_cheaper_than_a_morpho_liquidation() public {
        _crash(NVDA, -1_800);
        (uint256 coll0, uint256 debt0, uint256 value0,,) = _position(alice, NVDA);
        _protect();
        (uint256 coll1, uint256 debt1, uint256 value1,,) = _position(alice, NVDA);
        uint256 equity0 = value0 - debt0;
        uint256 equity1 = value1 - debt1;
        uint256 lost = equity0 - equity1;
        uint256 repaid = debt0 - debt1;
        // Morpho's liquidation incentive at 77% LLTV is ~7.4% of the debt repaid
        assertLt(lost * 10_000 / repaid, 300, "under 3% of the debt repaid");
        assertLt(coll1, coll0);
    }

    function test_only_when_turned_on() public {
        _moveOracle(NVDA, -1_200);
        vm.prank(alice);
        amp.setShield(NVDA, type(uint8).max);
        vm.prank(keeper);
        vm.expectRevert(SiroccoAmplify.ShieldOff.selector);
        amp.protect(alice, NVDA);
    }

    function test_respects_the_users_trigger() public {
        vm.prank(alice);
        amp.setShield(NVDA, 3); // from 96.9%
        _moveOracle(NVDA, -1_800); // ~95%
        vm.prank(keeper);
        vm.expectRevert(SiroccoAmplify.ShieldRefused.selector);
        amp.protect(alice, NVDA);
    }

    function test_never_with_the_sequencer_down() public {
        _moveOracle(NVDA, -1_400);
        _sequencerDown();
        vm.prank(keeper);
        vm.expectRevert(SiroccoAmplify.ShieldRefused.selector);
        amp.protect(alice, NVDA);
    }

    function test_refuses_to_sell_into_a_pool_far_below_the_oracle() public {
        _moveOracle(NVDA, -1_800); // in the trigger band at Morpho's price
        _movePool(NVDA, -2_300); // but the pool is ~6% under it: a sale would give the stock away
        vm.prank(keeper);
        vm.expectRevert(); // the sale cannot fill inside the cap
        amp.protect(alice, NVDA);
    }

    function test_accepts_a_worse_pool_when_liquidation_is_near() public {
        _moveOracle(NVDA, -2_100); // ~98.6% of the LLTV
        _movePool(NVDA, -2_300); // pool ~2.5% under the oracle: within the emergency band
        _protect();
        (,,,, uint256 r) = _position(alice, NVDA);
        assertLt(r, 0.80e18);
    }

    function test_a_sandwich_cannot_take_more_than_the_band() public {
        _crash(NVDA, -1_800); // in the trigger band, pool and oracle together
        _movePool(NVDA, -200); // a keeper pushes the pool 2% under the oracle before protecting
        vm.prank(keeper);
        vm.expectRevert(); // over the 1.5% cap: the sale does not fill
        amp.protect(alice, NVDA);
    }

    function test_turned_on_in_the_same_transaction_as_the_open() public {
        SiroccoAmplify.OpenParams memory o = _openParams(SPY, 1_000e6, 0, X2);
        o.shield = 3; // trigger 2: from 95.3% of the LLTV
        vm.prank(bob);
        amp.open(o);
        assertEq(amp.shieldOf(bob, SPY), 3);
        o.shield = type(uint8).max; // and off again with the next open
        vm.prank(bob);
        amp.open(o);
        assertEq(amp.shieldOf(bob, SPY), 0);
        o.shield = 5;
        vm.prank(bob);
        vm.expectRevert(SiroccoAmplify.ShieldOff.selector);
        amp.open(o);
    }

    function test_bad_trigger() public {
        vm.prank(alice);
        vm.expectRevert(SiroccoAmplify.ShieldOff.selector);
        amp.setShield(NVDA, 4);
    }
}
