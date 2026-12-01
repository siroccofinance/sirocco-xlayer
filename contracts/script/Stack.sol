// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Vm} from "forge-std/Vm.sol";
import {
    IBeacon,
    IERC20,
    ISwapRouter02,
    ITapeoutFactory,
    ITapeoutProcessor,
    ITransistors,
    IAggregator
} from "../src/interfaces/External.sol";
import {IMorpho} from "../src/interfaces/IMorpho.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {SiroccoGuard} from "../src/SiroccoGuard.sol";
import {SiroccoOracle} from "../src/SiroccoOracle.sol";
import {XLayer} from "./XLayer.sol";

/// Deploys Sirocco on X Layer: the TapeOut processor and circuits, then the three contracts.
/// Shared by script/Deploy.s.sol and the fork tests, so the tests run exactly what ships.
abstract contract Stack {
    Vm private constant _vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    string internal constant POLICY = "sirocco-leverage-policy";
    string internal constant SHIELD = "sirocco-shield";
    string internal constant BREAKER = "sirocco-market-breaker";

    struct Deployed {
        ITapeoutProcessor processor;
        uint256[3] ids;
        bytes32[3] hashes;
        SiroccoOracle oracle;
        SiroccoGuard guard;
        SiroccoAmplify amplify;
    }

    /// A new TapeOut processor ("Sirocco"), paid 0.1 BEM to the factory, with free transistors.
    function _newProcessor() internal returns (ITapeoutProcessor) {
        IERC20(XLayer.BEM).approve(XLayer.TAPEOUT_FACTORY, type(uint256).max);
        (address t, address c) = ITapeoutFactory(XLayer.TAPEOUT_FACTORY).createCPU(
            "Sirocco", "SRCO", "Sirocco Amplify: leverage on tokenized stocks whose risk rules are circuits", 1_000_000, 0
        );
        IERC20(XLayer.BEM).approve(t, type(uint256).max);
        IERC20(XLayer.BEM).approve(c, type(uint256).max);
        ITransistors(t).mint(0, 5_000); // NAND
        ITransistors(t).mint(1, 100); // LATCH
        return ITapeoutProcessor(c);
    }

    function _json(string memory name) internal view returns (string memory) {
        return _vm.readFile(string.concat(_vm.projectRoot(), "/../circuits/build/", name, ".json"));
    }

    function _netlist(string memory name) internal view returns (bytes memory) {
        return _vm.parseJsonBytes(_json(name), ".netlist");
    }

    function _tapeout(ITapeoutProcessor p, string memory name) internal returns (uint256 id, bytes32 hash) {
        string memory j = _json(name);
        bytes memory nl = _vm.parseJsonBytes(j, ".netlist");
        id = p.tapeout{value: p.TAPEOUT_FEE()}(nl, uint32(_vm.parseJsonUint(j, ".nIn")), uint32(_vm.parseJsonUint(j, ".nOut")));
        hash = keccak256(nl);
    }

    function _tapeoutAll(ITapeoutProcessor p) internal returns (uint256[3] memory ids, bytes32[3] memory hashes) {
        (ids[0], hashes[0]) = _tapeout(p, POLICY);
        (ids[1], hashes[1]) = _tapeout(p, SHIELD);
        (ids[2], hashes[2]) = _tapeout(p, BREAKER);
    }

    function _deploy(ITapeoutProcessor p, uint256[3] memory ids, bytes32[3] memory hashes, address treasury)
        internal
        returns (Deployed memory d)
    {
        d.processor = p;
        d.ids = ids;
        d.hashes = hashes;
        d.oracle = new SiroccoOracle(IMorpho(XLayer.MORPHO), IAggregator(XLayer.FEED_SEQUENCER), XLayer.oracleConfigs());
        d.guard = new SiroccoGuard(p, IBeacon(XLayer.TAPEOUT_BEACON), d.oracle, ids, hashes);
        d.amplify = new SiroccoAmplify(
            IMorpho(XLayer.MORPHO),
            IERC20(XLayer.USDC),
            ISwapRouter02(XLayer.SWAP_ROUTER),
            d.oracle,
            d.guard,
            treasury,
            XLayer.amplifyConfigs()
        );
        d.guard.bind(address(d.amplify));
    }
}
