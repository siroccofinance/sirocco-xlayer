// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Prices from Uniswap v3 ticks: 1.0001^tick, in 1e18 fixed point.
library TickPrice {
    uint256 internal constant ONE = 1e18;
    /// 1.0001 in 1e27 fixed point; squaring keeps 27 decimals of precision.
    uint256 internal constant BASE = 1_000_100_000_000_000_000_000_000_000;
    uint256 internal constant RAY = 1e27;
    /// Ticks used by real pools stay far inside this (887272 is Uniswap's bound).
    uint256 internal constant MAX_ABS_TICK = 887_272;

    error TickOutOfRange(int256 tick);

    /// 1.0001^tick scaled by 1e18 (token1 per token0, in raw units).
    function ratio(int256 tick) internal pure returns (uint256) {
        uint256 a = tick < 0 ? uint256(-tick) : uint256(tick);
        if (a > MAX_ABS_TICK) revert TickOutOfRange(tick);
        uint256 r = RAY;
        uint256 b = BASE;
        while (a != 0) {
            if (a & 1 != 0) r = r * b / RAY;
            a >>= 1;
            if (a != 0) b = b * b / RAY;
        }
        // r = 1.0001^|tick| in RAY; invert for negative ticks
        return tick < 0 ? RAY * ONE / r : r / 1e9;
    }
}
