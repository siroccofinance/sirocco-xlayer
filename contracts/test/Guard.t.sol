// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAggregator, IBeacon} from "../src/interfaces/External.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {SiroccoGuard} from "../src/SiroccoGuard.sol";
import {SiroccoOracle} from "../src/SiroccoOracle.sol";
import {Base} from "./Base.t.sol";
import {XLayer} from "../script/XLayer.sol";

contract GuardTest is Base {
    function test_pins_the_circuits() public view {
        guard.checkCircuit(d.ids[0], d.hashes[0], 17, 4, 0);
        guard.checkCircuit(d.ids[1], d.hashes[1], 13, 3, 0);
        guard.checkCircuit(d.ids[2], d.hashes[2], 5, 2, 4);
    }

    function test_rejects_a_wrong_netlist_at_deployment() public {
        bytes32[3] memory h = d.hashes;
        h[0] = keccak256("not the policy");
        IBeacon b = guard.beacon();
        vm.expectRevert(abi.encodeWithSelector(SiroccoGuard.CircuitMismatch.selector, d.ids[0]));
        new SiroccoGuard(d.processor, b, oracle, d.ids, h);
        uint256[3] memory ids = d.ids;
        (ids[0], ids[1]) = (ids[1], ids[0]);
        vm.expectRevert(abi.encodeWithSelector(SiroccoGuard.CircuitMismatch.selector, ids[0]));
        new SiroccoGuard(d.processor, b, oracle, ids, d.hashes);
    }

    function test_fails_closed_when_the_processor_is_upgraded() public {
        vm.mockCall(address(guard.beacon()), abi.encodeWithSignature("implementation()"), abi.encode(address(0xbeef)));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoGuard.ProcessorUpgraded.selector, address(0xbeef)));
        amp.open(_openParams(SPY, 1_000e6, 0, X2));
    }

    function test_only_amplify_asks_with_side_effects_and_binds_once() public {
        vm.expectRevert(SiroccoGuard.NotAmplify.selector);
        guard.checkOpen(SPY, alice, X2, 2, 8, 0);
        vm.expectRevert(SiroccoGuard.NotAmplify.selector);
        guard.checkShield(SPY, alice, 28, 1, 0, true);
        vm.prank(deployer);
        vm.expectRevert(SiroccoGuard.AlreadyBound.selector);
        guard.bind(address(1));
    }

    function test_policy_on_chain_matches_the_rule() public view {
        // a few hand-picked cases (the JS tests cover every input; test/Vectors.t.sol replays them)
        SiroccoGuard.PolicyInput memory p = SiroccoGuard.PolicyInput(2, 1, 12, 2, 0, true, false);
        (bool allow, uint8 reason,,) = guard.policy(p);
        assertTrue(allow);
        assertEq(reason, 0);
        p.lev = 4;
        (allow, reason,,) = guard.policy(p);
        assertEq(reason, 1);
        p.lev = 2;
        p.ratio = 14;
        (, reason,,) = guard.policy(p);
        assertEq(reason, 2);
        p.ratio = 12;
        p.impact = 9;
        (, reason,,) = guard.policy(p);
        assertEq(reason, 3);
        p.impact = 0;
        p.feed = 2;
        (, reason,,) = guard.policy(p);
        assertEq(reason, 4);
        p.seqUp = false;
        (, reason,,) = guard.policy(p);
        assertEq(reason, 5);
        p.tripped = true;
        (, reason,,) = guard.policy(p);
        assertEq(reason, 6);
    }

    // ---- breaker ---------------------------------------------------------------------------------

    function test_breaker_trips_and_blocks_new_leverage() public {
        _sequencerDown();
        assertTrue(guard.poke(SPY));
        vm.clearMockedCalls();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.Refused.selector, uint8(6)));
        amp.open(_openParams(SPY, 1_000e6, 0, X2));
        // other markets are not affected
        _open(alice, QQQ, 1_000e6, X2);
    }

    function test_breaker_resets_after_eight_healthy_beats_fifteen_minutes_apart() public {
        _sequencerDown();
        guard.poke(SPY);
        vm.clearMockedCalls();
        uint256 t = vm.getBlockTimestamp();
        // healthy beats too close together do not count
        for (uint256 i; i < 10; i++) {
            vm.warp(t + i * 60);
            assertTrue(guard.poke(SPY));
        }
        t = vm.getBlockTimestamp();
        for (uint256 i = 1; i <= 8; i++) {
            vm.warp(t + i * 15 minutes);
            bool tripped = guard.poke(SPY);
            assertEq(tripped, i < 8, "resets on the eighth");
        }
        _open(alice, SPY, 1_000e6, X2);
    }

    function test_breaker_trips_on_a_pool_far_from_the_oracle() public {
        // a TWAP 30 minutes long: push the pool, then let half an hour pass
        _movePool(SPY, -800);
        vm.warp(block.timestamp + 31 minutes);
        _keepFeedsFresh();
        (bool tripped,, uint8 f) = guard.preview(SPY);
        assertTrue(f & 2 != 0, "pool far");
        assertTrue(tripped);
    }

    function test_a_flash_push_does_not_trip_the_breaker() public {
        _movePool(SPY, -800);
        (bool tripped,, uint8 f) = guard.preview(SPY);
        assertEq(f & 2, 0, "30-minute average barely moved");
        assertFalse(tripped);
    }

    function test_an_unreadable_pool_trips_the_breaker_without_breaking_the_beat() public {
        vm.mockCallRevert(address(oracle), abi.encodeWithSelector(oracle.poolDeviationBps.selector, SPY), "bad tick");
        (bool tripped,, uint8 f) = guard.preview(SPY);
        assertTrue(f & 2 != 0, "counted as far");
        assertTrue(tripped);
        assertTrue(guard.poke(SPY));
    }

    function test_breaker_trips_on_a_dry_market() public {
        // a GOOGL market with $10 left to lend
        vm.mockCall(
            address(morpho),
            abi.encodeWithSignature("market(bytes32)", XLayer.MKT_GOOGL),
            abi.encode(uint128(1_000e6), uint128(1_000e12), uint128(1_000e6 - 10e6), uint128(990e12), uint128(block.timestamp), uint128(0))
        );
        (bool tripped,, uint8 f) = guard.preview(GOOGL);
        assertTrue(f & 8 != 0, "dry");
        assertTrue(tripped);
    }

    // ---- sessions --------------------------------------------------------------------------------

    function test_weekend_caps_leverage_at_2x() public {
        if (oracle.sessionOpen(block.timestamp)) vm.warp(_saturdayNoon()); // FORK_BLOCK may already be a weekend
        assertEq(oracle.feedStatus(SPY), oracle.CLOSED());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.Refused.selector, uint8(7)));
        amp.open(_openParams(SPY, 1_000e6, 0, X2_5));
        _open(alice, SPY, 1_000e6, X2);
    }

    function test_session_calendar() public view {
        // 2026-11-28 is a Saturday, 2026-11-30 a Monday
        uint256 sat = 1_795_824_000; // 2026-11-28 00:00 UTC
        assertFalse(oracle.sessionOpen(sat));
        assertFalse(oracle.sessionOpen(sat + 1 days + 23 hours)); // Sunday 23:00
        assertFalse(oracle.sessionOpen(sat + 2 days + 30 minutes)); // Monday 00:30
        assertTrue(oracle.sessionOpen(sat + 2 days + 1 hours)); // Monday 01:00
        assertTrue(oracle.sessionOpen(sat - 1)); // Friday 23:59:59
        assertEq(oracle.lastOpening(sat + 2 days + 5 hours), sat + 2 days + 1 hours);
        assertEq(oracle.lastOpening(sat + 2 days), sat - 5 days + 1 hours);
    }

    function test_stale_feed_in_session_is_refused() public {
        vm.warp(block.timestamp + 7 hours);
        if (!oracle.sessionOpen(block.timestamp)) return;
        assertEq(oracle.feedStatus(SPY), oracle.STALE());
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(SiroccoAmplify.Refused.selector, uint8(6))); // the breaker trips first
        amp.open(_openParams(SPY, 1_000e6, 0, X2));
    }

    // ---- oracle ----------------------------------------------------------------------------------

    function test_twap_tracks_chainlink() public view {
        for (uint256 m; m < N; m++) {
            (uint256 cl,) = oracle.chainlink(m);
            uint256 tw = oracle.twap(m);
            assertApproxEqRel(tw, cl, 0.02e18, oracle.market(m).symbol);
        }
    }

    function test_oracle_rejects_a_bad_config() public {
        SiroccoOracle.MarketConfig[] memory c = XLayer.oracleConfigs();
        c[0].morphoId = XLayer.MKT_NVDA; // S&P 500 config with the NVIDIA market
        vm.expectRevert(abi.encodeWithSelector(SiroccoOracle.BadConfig.selector, uint256(0)));
        new SiroccoOracle(morpho, IAggregator(XLayer.FEED_SEQUENCER), c);
    }

    function _keepFeedsFresh() internal {
        for (uint256 m; m < N; m++) {
            IAggregator f = oracle.market(m).feed;
            (uint80 id, int256 a,,, uint80 ans) = f.latestRoundData();
            vm.mockCall(
                address(f),
                abi.encodeWithSelector(IAggregator.latestRoundData.selector),
                abi.encode(id, a, block.timestamp, block.timestamp, ans)
            );
        }
    }
}
