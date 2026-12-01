// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";

contract SmokeTest is Base {
    function test_deploys_four_markets() public view {
        assertEq(amp.count(), 4);
        assertEq(oracle.count(), 4);
        assertEq(guard.amplify(), address(amp));
    }
}
