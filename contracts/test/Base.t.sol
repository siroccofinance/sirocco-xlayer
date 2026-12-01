// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IAggregator, IERC20, ITapeoutProcessor} from "../src/interfaces/External.sol";
import {IMorpho, IMorphoOracle, MarketParams} from "../src/interfaces/IMorpho.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {SiroccoGuard} from "../src/SiroccoGuard.sol";
import {SiroccoOracle} from "../src/SiroccoOracle.sol";
import {Stack} from "../script/Stack.sol";
import {XLayer} from "../script/XLayer.sol";

/// Fork of X Layer mainnet with Sirocco deployed exactly as script/Deploy.s.sol does it.
/// FORK_BLOCK pins the block (default: a Tuesday afternoon, stock market in session).
abstract contract Base is Test, Stack {
    uint256 internal constant NVDA = 0;
    uint256 internal constant TSLA = 1;
    uint256 internal constant SPY = 2;
    uint256 internal constant QQQ = 3;
    uint256 internal constant GOOGL = 4;

    // leverage codes
    uint8 internal constant X1_5 = 1;
    uint8 internal constant X2 = 2;
    uint8 internal constant X2_5 = 3;
    uint8 internal constant X3 = 4;

    IMorpho internal morpho = IMorpho(XLayer.MORPHO);
    IERC20 internal usdc = IERC20(XLayer.USDC);

    address internal deployer = makeAddr("deployer");
    address internal treasury = makeAddr("treasury");
    address internal alice;
    uint256 internal aliceKey;
    address internal bob = makeAddr("bob");
    address internal keeper = makeAddr("keeper");

    Deployed internal d;
    SiroccoAmplify internal amp;
    SiroccoGuard internal guard;
    SiroccoOracle internal oracle;

    function setUp() public virtual {
        uint256 blockNo = vm.envOr("FORK_BLOCK", uint256(77_377_358));
        vm.createSelectFork(vm.rpcUrl("xlayer"), blockNo);
        (alice, aliceKey) = makeAddrAndKey("alice");

        vm.deal(deployer, 10 ether);
        deal(XLayer.BEM, deployer, 1e8);
        vm.startPrank(deployer);
        ITapeoutProcessor p = _newProcessor();
        (uint256[3] memory ids, bytes32[3] memory hashes) = _tapeoutAll(p);
        d = _deploy(p, ids, hashes, treasury);
        vm.stopPrank();
        amp = d.amplify;
        guard = d.guard;
        oracle = d.oracle;

        for (uint256 i; i < 2; i++) {
            address u = i == 0 ? alice : bob;
            deal(XLayer.USDC, u, 100_000e6);
            vm.startPrank(u);
            usdc.approve(address(amp), type(uint256).max);
            morpho.setAuthorization(address(amp), true);
            for (uint256 m; m < 5; m++) {
                IERC20(oracle.stock(m)).approve(address(amp), type(uint256).max);
            }
            vm.stopPrank();
        }
    }

    // ---- helpers ---------------------------------------------------------------------------------

    function _open(address user, uint256 m, uint256 usdcIn, uint8 lev) internal returns (SiroccoAmplify.OpenResult memory) {
        vm.prank(user);
        return amp.open(_openParams(m, usdcIn, 0, lev));
    }

    function _openParams(uint256 m, uint256 usdcIn, uint256 stockIn, uint8 lev)
        internal
        view
        returns (SiroccoAmplify.OpenParams memory)
    {
        return SiroccoAmplify.OpenParams({
            market: m,
            usdcIn: usdcIn,
            stockIn: stockIn,
            lev: lev,
            minStockOut: 0,
            deadline: block.timestamp + 1 hours
        });
    }

    function _close(address user, uint256 m, uint256 bps, bool toStock) internal returns (SiroccoAmplify.CloseResult memory) {
        vm.prank(user);
        return amp.close(
            SiroccoAmplify.CloseParams({
                market: m,
                fractionBps: bps,
                toStock: toStock,
                minOut: 0,
                deadline: block.timestamp + 1 hours
            })
        );
    }

    function _position(address user, uint256 m)
        internal
        view
        returns (uint256 coll, uint256 debt, uint256 value, uint256 ltv, uint256 ofLltv)
    {
        return amp.positionOf(user, m);
    }

    function _params(uint256 m) internal view returns (MarketParams memory) {
        return amp.market(m).params;
    }

    /// Moves Morpho's oracle price of a market by `bps` (negative = down), the pool unchanged.
    function _moveOracle(uint256 m, int256 bps) internal {
        address o = _params(m).oracle;
        uint256 p = IMorphoOracle(o).price();
        uint256 np = uint256(int256(p) * (10_000 + bps) / 10_000);
        vm.mockCall(o, abi.encodeWithSelector(IMorphoOracle.price.selector), abi.encode(np));
    }

    function _sequencerDown() internal {
        vm.mockCall(
            XLayer.FEED_SEQUENCER,
            abi.encodeWithSelector(IAggregator.latestRoundData.selector),
            abi.encode(uint80(1), int256(1), block.timestamp, block.timestamp, uint80(1))
        );
    }

    /// Next Saturday at 12:00 UTC.
    function _saturdayNoon() internal view returns (uint256) {
        uint256 day = block.timestamp / 1 days;
        uint256 weekday = (day + 4) % 7; // 0 Sunday
        uint256 ahead = (6 + 7 - weekday) % 7;
        if (ahead == 0) ahead = 7;
        return (day + ahead) * 1 days + 12 hours;
    }
}
