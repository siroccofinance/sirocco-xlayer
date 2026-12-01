// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base} from "./Base.t.sol";

/// Replays the rules' vectors (circuits/build/vectors.json) against the circuits taped out on the
/// real TapeOut processor: the chain computes what the rules say.
contract VectorsTest is Base {
    function test_policy_vectors_on_chain() public view {
        string memory j = vm.readFile(string.concat(vm.projectRoot(), "/../circuits/build/vectors.json"));
        uint256[] memory ins = vm.parseJsonUintArray(j, ".policyIn");
        uint256[] memory outs = vm.parseJsonUintArray(j, ".policyOut");
        for (uint256 i; i < ins.length; i++) {
            bytes memory o = d.processor.eval(d.ids[0], _packed(ins[i], 3));
            assertEq(uint8(o[0]), outs[i], vm.toString(ins[i]));
        }
    }

    function test_shield_vectors_on_chain() public view {
        string memory j = vm.readFile(string.concat(vm.projectRoot(), "/../circuits/build/vectors.json"));
        uint256[] memory ins = vm.parseJsonUintArray(j, ".shieldIn");
        uint256[] memory outs = vm.parseJsonUintArray(j, ".shieldOut");
        for (uint256 i; i < ins.length; i++) {
            bytes memory o = d.processor.eval(d.ids[1], _packed(ins[i], 2));
            assertEq(uint8(o[0]), outs[i], vm.toString(ins[i]));
        }
    }

    function _packed(uint256 v, uint256 n) internal pure returns (bytes memory b) {
        b = new bytes(n);
        for (uint256 i; i < n; i++) {
            b[i] = bytes1(uint8(v >> (8 * i)));
        }
    }
}
