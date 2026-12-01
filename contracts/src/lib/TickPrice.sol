// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Prices from Uniswap v3 ticks: 1.0001^tick in 1e27 fixed point (raw token1 units per raw token0 unit).
library TickPrice {
    uint256 internal constant RAY = 1e27;
    /// 1.0001 in RAY.
    uint256 internal constant BASE = 1_000_100_000_000_000_000_000_000_000;
    /// Bound that keeps every intermediate product under 2^256 (1.0001^400000 ≈ 2.4e17). The
    /// xStocks pools sit around |tick| 210,000 to 230,000.
    uint256 internal constant MAX_ABS_TICK = 400_000;

    error TickOutOfRange(int256 tick);

    function ratioRay(int256 tick) internal pure returns (uint256) {
        uint256 a = tick < 0 ? uint256(-tick) : uint256(tick);
        if (a > MAX_ABS_TICK) revert TickOutOfRange(tick);
        uint256 r = RAY;
        uint256 b = BASE;
        while (a != 0) {
            if (a & 1 != 0) r = r * b / RAY;
            a >>= 1;
            if (a != 0) b = b * b / RAY;
        }
        return tick < 0 ? RAY * RAY / r : r;
    }
}
