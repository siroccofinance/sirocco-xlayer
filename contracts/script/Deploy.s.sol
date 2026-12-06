// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {ITapeoutProcessor} from "../src/interfaces/External.sol";
import {Stack} from "./Stack.sol";
import {XLayer} from "./XLayer.sol";

/// Deploys Sirocco on X Layer mainnet and writes deployments/xlayer.json.
///
///   forge script script/Deploy.s.sol --rpc-url xlayer --broadcast --private-key $(cat ~/.config/sirocco-xlayer/deployer.key)
///
/// Needs ~0.05 OKB for gas and tape-outs and 0.1 BEM for a new processor. PROCESSOR=<address>
/// reuses an existing processor (no BEM); each circuit is taped out again unless its id is given
/// (POLICY_ID, SHIELD_ID, BREAKER_ID). TREASURY defaults to the deployer.
contract Deploy is Script, Stack {
    function run() external {
        require(block.chainid == XLayer.CHAIN_ID, "not X Layer");
        address treasury = vm.envOr("TREASURY", msg.sender);
        string memory out = vm.envOr("OUT", string.concat(vm.projectRoot(), "/../deployments/xlayer.json"));

        vm.startBroadcast();
        ITapeoutProcessor p = ITapeoutProcessor(vm.envOr("PROCESSOR", address(0)));
        if (address(p) == address(0)) p = _newProcessor();

        uint256[3] memory ids;
        bytes32[3] memory hashes = [keccak256(_netlist(POLICY)), keccak256(_netlist(SHIELD)), keccak256(_netlist(BREAKER))];
        ids[0] = vm.envOr("POLICY_ID", uint256(0));
        ids[1] = vm.envOr("SHIELD_ID", uint256(0));
        ids[2] = vm.envOr("BREAKER_ID", uint256(0));
        // a circuit whose id is not given is taped out (again) on the processor
        if (ids[0] == 0) (ids[0], hashes[0]) = _tapeout(p, POLICY);
        if (ids[1] == 0) (ids[1], hashes[1]) = _tapeout(p, SHIELD);
        if (ids[2] == 0) (ids[2], hashes[2]) = _tapeout(p, BREAKER);

        Deployed memory d = _deploy(p, ids, hashes, treasury);
        vm.stopBroadcast();

        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "block", block.number);
        vm.serializeAddress(k, "processor", address(p));
        vm.serializeUint(k, "policyCircuit", ids[0]);
        vm.serializeUint(k, "shieldCircuit", ids[1]);
        vm.serializeUint(k, "breakerCircuit", ids[2]);
        vm.serializeAddress(k, "oracle", address(d.oracle));
        vm.serializeAddress(k, "guard", address(d.guard));
        vm.serializeAddress(k, "treasury", treasury);
        string memory json = vm.serializeAddress(k, "amplify", address(d.amplify));
        vm.writeJson(json, out);

        console.log("processor", address(p));
        console.log("oracle   ", address(d.oracle));
        console.log("guard    ", address(d.guard));
        console.log("amplify  ", address(d.amplify));
    }
}
