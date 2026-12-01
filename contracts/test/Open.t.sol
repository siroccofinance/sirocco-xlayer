// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "../src/interfaces/External.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {Base} from "./Base.t.sol";

contract OpenTest is Base {
    function test_open_2x_nvidia_with_usdc() public {
        uint256 before = usdc.balanceOf(alice);
        SiroccoAmplify.OpenResult memory r = _open(alice, NVDA, 1_000e6, X2);
        assertEq(before - usdc.balanceOf(alice), 1_000e6, "deposit taken");
        assertEq(r.borrowed, 1_000e6, "2x borrows the deposit");
        assertEq(r.fee, 2e6, "0.10% of $2,000");
        assertEq(usdc.balanceOf(treasury), 2e6);

        (uint256 coll, uint256 debt, uint256 value, uint256 ltv,) = _position(alice, NVDA);
        assertEq(coll, r.bought, "all the stock is collateral");
        assertApproxEqAbs(debt, 1_000e6, 1, "debt is the flash loan");
        assertApproxEqRel(value, 2_000e6, 0.01e18, "exposure ~$2,000");
        assertApproxEqRel(ltv, 0.5e18, 0.01e18, "LTV ~50%");
        // nothing stays in the contract
        assertEq(usdc.balanceOf(address(amp)), 0);
        assertEq(IERC20(oracle.stock(NVDA)).balanceOf(address(amp)), 0);
    }

    function test_open_every_market_at_its_cap() public {
        uint8[5] memory caps = [X2_5, X2_5, X3, X3, X2_5];
        uint256[5] memory size = [uint256(1_000e6), 100e6, 1_000e6, 1_000e6, 1_000e6];
        for (uint256 m; m < 5; m++) {
            if (oracle.liquidity(m) < size[m] * 2) continue; // a market with too little USDC to lend
            _open(alice, m, size[m], caps[m]);
            (,,,, uint256 ofLltv) = _position(alice, m);
            assertLt(ofLltv, 0.8125e18, "under 13/16 of the LLTV");
        }
    }

    function test_open_with_the_stock_itself() public {
        address nv = oracle.stock(NVDA);
        deal(nv, alice, 5e18);
        vm.prank(alice);
        SiroccoAmplify.OpenResult memory r = amp.open(_openParams(NVDA, 0, 5e18, X2));
        (uint256 coll,, uint256 value, uint256 ltv,) = _position(alice, NVDA);
        assertEq(coll, 5e18 + r.bought);
        assertApproxEqRel(ltv, 0.5e18, 0.01e18);
        assertGt(value, 0);
        assertEq(IERC20(nv).balanceOf(alice), 0);
    }

    function test_open_twice_adds_to_the_position() public {
        _open(alice, SPY, 500e6, X2);
        _open(alice, SPY, 500e6, X2);
        (, uint256 debt,, uint256 ltv,) = _position(alice, SPY);
        assertApproxEqAbs(debt, 1_000e6, 2);
        assertApproxEqRel(ltv, 0.5e18, 0.01e18);
    }

    function test_above_the_cap_is_refused_by_the_circuit() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.Refused.selector, uint8(1)));
        amp.open(_openParams(NVDA, 1_000e6, 0, X3)); // 3x on a 77% market
    }

    function test_4x_on_an_86_percent_market_is_refused() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.Refused.selector, uint8(1)));
        amp.open(_openParams(SPY, 1_000e6, 0, 6));
    }

    function test_needs_morpho_authorization() public {
        address carol = makeAddr("carol");
        deal(address(usdc), carol, 1_000e6);
        vm.startPrank(carol);
        usdc.approve(address(amp), type(uint256).max);
        vm.expectRevert(SiroccoAmplify.NotAuthorized.selector);
        amp.open(_openParams(NVDA, 1_000e6, 0, X2));
        vm.stopPrank();
    }

    function test_bad_inputs() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.BadLeverage.selector, uint8(0)));
        amp.open(_openParams(NVDA, 1_000e6, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.BadLeverage.selector, uint8(8)));
        amp.open(_openParams(NVDA, 1_000e6, 0, 8));
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.BadMarket.selector, uint256(5)));
        amp.open(_openParams(5, 1_000e6, 0, X2));
        vm.expectRevert(SiroccoAmplify.NothingToDo.selector);
        amp.open(_openParams(NVDA, 0, 0, X2));
        SiroccoAmplify.OpenParams memory o = _openParams(NVDA, 1_000e6, 0, X2);
        o.deadline = block.timestamp - 1;
        vm.expectRevert(SiroccoAmplify.Expired.selector);
        amp.open(o);
        vm.stopPrank();
    }

    function test_slippage_bound_on_the_stock_bought() public {
        SiroccoAmplify.OpenParams memory o = _openParams(NVDA, 1_000e6, 0, X2);
        o.minStockOut = 1_000e18; // 1,000 NVIDIA shares for $2,000
        vm.prank(alice);
        vm.expectRevert();
        amp.open(o);
    }

    function test_callback_only_from_morpho_during_a_call() public {
        vm.expectRevert(SiroccoAmplify.NotMorpho.selector);
        amp.onMorphoFlashLoan(1, "");
        vm.prank(address(morpho));
        vm.expectRevert(SiroccoAmplify.Busy.selector);
        amp.onMorphoFlashLoan(1, "");
    }
}
