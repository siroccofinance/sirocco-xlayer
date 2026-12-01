// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAggregator, IUniswapV3Pool} from "../src/interfaces/External.sol";
import {SiroccoOracle} from "../src/SiroccoOracle.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";

/// X Layer mainnet (chain 196) addresses, checked on chain on 2026-12-01.
library XLayer {
    uint256 internal constant CHAIN_ID = 196;

    // ---- tokens ----
    address internal constant USDC = 0xB6CEceAB302E2E4948951eE7843FC24E92933061; // Morpho's loan token
    address internal constant USDG = 0x4ae46a509F6b1D9056937BA4500cb143933D2dc8; // Paxos Global Dollar
    address internal constant WNVDAX = 0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5;
    address internal constant WTSLAX = 0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171;
    address internal constant WSPYX = 0xE7E553Cd128F0011777323A0b44a7b96EA1CB540;
    address internal constant WQQQX = 0x4C1AE29c159838fC1b224636E28E086EB69101f7;
    address internal constant WGOOGLX = 0xf8c5308F80E459bb53d9EbE689854d9cBb2Caa6f;

    // ---- Morpho Blue ----
    address internal constant MORPHO = 0xeb00C490E888286357dC5B0a35D37D9260D11Ab5;
    bytes32 internal constant MKT_NVDA = 0x0c19a193032b01e2ecee6a0a35e9be9a905a78c52f24a56c6a2f64bd2e0b5601; // 77%
    bytes32 internal constant MKT_TSLA = 0x4c9f59cd117fa58cc1e708deee2dd9ef08bdb537f870b1e61e5cfa2419a11445; // 77%
    bytes32 internal constant MKT_SPY = 0xdfd1a7454eb7ae5dbbd4399f35e0207255ab479b3ceaf42cd6ec5cf2cbb8ddcc; // 86%
    bytes32 internal constant MKT_QQQ = 0x0c852bb690ec939c27ca6771de584d47e97b47a4a988526a739821fc529da9c2; // 86%
    bytes32 internal constant MKT_GOOGL = 0xeb1d5993406983798777f691ad975422e9ada82f85cc13a1c3d6584416933b5d; // 77%

    // ---- Uniswap v3 ----
    address internal constant SWAP_ROUTER = 0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA; // SwapRouter02
    address internal constant QUOTER = 0x976183ac3d09840d243a88c0268badb3b3e3259f; // QuoterV2
    address internal constant POOL_WNVDAX = 0x2a2B11730C2b6d99a58034A869dd810D7300a7b2; // USDG/wNVDAx 0.05%
    address internal constant POOL_WTSLAX = 0x6A58944EEd3d2074E137Eb4e94b302FE4AF247a6; // USDC/wTSLAx 0.05%
    address internal constant POOL_WSPYX = 0x07c40850D14064D20eB0AfDEf9574675392f2c11; // USDG/wSPYx 0.05%
    address internal constant POOL_WQQQX = 0x2Bd90724ffc80ba22Ec7Af8CFd2B4b51Ff395b04; // wQQQx/USDC 0.05%
    address internal constant POOL_WGOOGLX = 0x091F2AbEb246fC3A186457Af9e3aaaB3C78E6832; // wSPYx/wGOOGLx 0.05%

    // ---- Chainlink ----
    address internal constant FEED_SEQUENCER = 0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9;
    address internal constant FEED_WNVDAX = 0x761FE3B4C1043862bB0c53F5fAAe19F159F6b303;
    address internal constant FEED_WTSLAX = 0xf35fE36ad2A24e8197A048135b3d1787b5665AB9;
    address internal constant FEED_WSPYX = 0xFf1Ad069D1500970e5f0e5375b011C24EA819950;
    address internal constant FEED_WQQQX = 0x70149e006a03dF3739B8C37E4d80145Dea4c09F6;
    address internal constant FEED_WGOOGLX = 0x64B67C4C176E78064E0470a062C83c17AE0FA779;
    /// In session an equity feed answers far more often; past this it counts as stale.
    uint32 internal constant EQUITY_HEARTBEAT = 6 hours;

    // ---- TapeOut ----
    address internal constant TAPEOUT_FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    address internal constant TAPEOUT_BEACON = 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C;
    address internal constant BEM = 0x60e62Efa9405d6873C5deaBD4E6CC91c25363952; // pays the processor fee

    uint24 internal constant FEE_STABLE = 100;
    uint24 internal constant FEE_STOCK = 500;

    function buyPaths() internal pure returns (bytes[5] memory p) {
        p[0] = abi.encodePacked(USDC, FEE_STABLE, USDG, FEE_STOCK, WNVDAX);
        p[1] = abi.encodePacked(USDC, FEE_STOCK, WTSLAX);
        p[2] = abi.encodePacked(USDC, FEE_STABLE, USDG, FEE_STOCK, WSPYX);
        p[3] = abi.encodePacked(USDC, FEE_STOCK, WQQQX);
        p[4] = abi.encodePacked(USDC, FEE_STABLE, USDG, FEE_STOCK, WSPYX, FEE_STOCK, WGOOGLX);
    }

    function sellPaths() internal pure returns (bytes[5] memory p) {
        p[0] = abi.encodePacked(WNVDAX, FEE_STOCK, USDG, FEE_STABLE, USDC);
        p[1] = abi.encodePacked(WTSLAX, FEE_STOCK, USDC);
        p[2] = abi.encodePacked(WSPYX, FEE_STOCK, USDG, FEE_STABLE, USDC);
        p[3] = abi.encodePacked(WQQQX, FEE_STOCK, USDC);
        p[4] = abi.encodePacked(WGOOGLX, FEE_STOCK, WSPYX, FEE_STOCK, USDG, FEE_STABLE, USDC);
    }

    function morphoIds() internal pure returns (bytes32[5] memory) {
        return [MKT_NVDA, MKT_TSLA, MKT_SPY, MKT_QQQ, MKT_GOOGL];
    }

    function oracleConfigs() internal view returns (SiroccoOracle.MarketConfig[] memory c) {
        c = new SiroccoOracle.MarketConfig[](5);
        c[0] = _stock("NVDAx", WNVDAX, FEED_WNVDAX, MKT_NVDA, _hop(POOL_WNVDAX, WNVDAX));
        c[1] = _stock("TSLAx", WTSLAX, FEED_WTSLAX, MKT_TSLA, _hop(POOL_WTSLAX, WTSLAX));
        c[2] = _stock("SPYx", WSPYX, FEED_WSPYX, MKT_SPY, _hop(POOL_WSPYX, WSPYX));
        c[3] = _stock("QQQx", WQQQX, FEED_WQQQX, MKT_QQQ, _hop(POOL_WQQQX, WQQQX));
        SiroccoOracle.Hop[] memory g = new SiroccoOracle.Hop[](2);
        g[0] = _hop(POOL_WGOOGLX, WGOOGLX)[0];
        g[1] = _hop(POOL_WSPYX, WSPYX)[0];
        c[4] = _stock("GOOGLx", WGOOGLX, FEED_WGOOGLX, MKT_GOOGL, g);
    }

    function amplifyConfigs() internal pure returns (SiroccoAmplify.MarketConfig[] memory c) {
        c = new SiroccoAmplify.MarketConfig[](5);
        bytes[5] memory b = buyPaths();
        bytes[5] memory s = sellPaths();
        bytes32[5] memory ids = morphoIds();
        for (uint256 i; i < 5; i++) {
            c[i] = SiroccoAmplify.MarketConfig({id: ids[i], buyPath: b[i], sellPath: s[i]});
        }
    }

    function _stock(string memory sym, address t, address feed, bytes32 id, SiroccoOracle.Hop[] memory hops)
        private
        pure
        returns (SiroccoOracle.MarketConfig memory)
    {
        return SiroccoOracle.MarketConfig({
            symbol: sym,
            stock: t,
            feed: IAggregator(feed),
            heartbeat: EQUITY_HEARTBEAT,
            morphoId: id,
            hops: hops,
            quoteDecimals: 6
        });
    }

    function _hop(address pool, address from) private view returns (SiroccoOracle.Hop[] memory h) {
        h = new SiroccoOracle.Hop[](1);
        h[0] = SiroccoOracle.Hop({pool: IUniswapV3Pool(pool), fromIsToken0: IUniswapV3Pool(pool).token0() == from});
    }
}
