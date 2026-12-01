// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IAggregator, IERC20, IUniswapV3Pool} from "./interfaces/External.sol";
import {IMorpho, MarketParams} from "./interfaces/IMorpho.sol";
import {TickPrice} from "./lib/TickPrice.sol";

/// @title SiroccoOracle
/// @notice The facts Sirocco's circuits read about each market: Chainlink's price and whether the
/// stock market is in session, the X Layer sequencer, the Uniswap pools' 30-minute average price, and
/// how much USDC the Morpho market still has to lend. Configured once at deployment, no admin.
contract SiroccoOracle {
    /// Feed status, as the circuits read it (2 bits).
    uint8 public constant FRESH = 0; // in session, answered within the heartbeat
    uint8 public constant CLOSED = 1; // the stock market is closed, the last answer stands
    uint8 public constant STALE = 2; // in session but no recent answer
    uint8 public constant INVALID = 3; // no usable answer

    /// Sequencer restarts and Monday's first feeds both get this long.
    uint256 public constant GRACE = 1 hours;
    /// After the session opens on Monday, feeds may take this long to answer (measured: up to ~02:00 UTC).
    uint256 public constant OPENING_GRACE = 3 hours;
    /// An answer older than this is never used, whatever the session (a long weekend is 3 days).
    uint256 public constant MAX_AGE = 4 days;
    /// Window of the pools' average price.
    uint32 public constant TWAP_WINDOW = 30 minutes;

    struct Hop {
        IUniswapV3Pool pool;
        /// The token we price from is the pool's token0.
        bool fromIsToken0;
    }

    struct Market {
        string symbol;
        address stock;
        uint8 stockDecimals;
        IAggregator feed;
        uint32 heartbeat;
        /// Morpho market, for its liquidity.
        bytes32 morphoId;
        /// Pools from the stock to a $1 stablecoin (one or two hops).
        Hop[] hops;
        uint8 quoteDecimals;
    }

    struct MarketConfig {
        string symbol;
        address stock;
        IAggregator feed;
        uint32 heartbeat;
        bytes32 morphoId;
        Hop[] hops;
        uint8 quoteDecimals;
    }

    IMorpho public immutable morpho;
    IAggregator public immutable sequencer;
    Market[] internal _markets;

    error BadConfig(uint256 market);
    error NoMarket(uint256 market);

    constructor(IMorpho morpho_, IAggregator sequencer_, MarketConfig[] memory configs) {
        morpho = morpho_;
        sequencer = sequencer_;
        for (uint256 i; i < configs.length; i++) {
            MarketConfig memory c = configs[i];
            if (c.stock == address(0) || address(c.feed) == address(0) || c.heartbeat == 0) revert BadConfig(i);
            if (c.hops.length == 0 || c.hops.length > 2) revert BadConfig(i);
            if (morpho_.idToMarketParams(c.morphoId).collateralToken != c.stock) revert BadConfig(i);
            Market storage m = _markets.push();
            m.symbol = c.symbol;
            m.stock = c.stock;
            m.stockDecimals = IERC20(c.stock).decimals();
            m.feed = c.feed;
            m.heartbeat = c.heartbeat;
            m.morphoId = c.morphoId;
            m.quoteDecimals = c.quoteDecimals;
            address from = c.stock;
            for (uint256 h; h < c.hops.length; h++) {
                Hop memory hop = c.hops[h];
                address t0 = hop.pool.token0();
                address t1 = hop.pool.token1();
                if (hop.fromIsToken0 ? t0 != from : t1 != from) revert BadConfig(i);
                from = hop.fromIsToken0 ? t1 : t0;
                m.hops.push(hop);
            }
        }
    }

    // ---- markets ---------------------------------------------------------------------------------

    function count() external view returns (uint256) {
        return _markets.length;
    }

    function market(uint256 i) public view returns (Market memory) {
        if (i >= _markets.length) revert NoMarket(i);
        return _markets[i];
    }

    function stock(uint256 i) external view returns (address) {
        return market(i).stock;
    }

    // ---- Chainlink -------------------------------------------------------------------------------

    /// The stock's Chainlink price in USD with 18 decimals, and when it was answered.
    function chainlink(uint256 i) public view returns (uint256 price, uint256 updatedAt) {
        IAggregator f = _get(i).feed;
        (, int256 answer,, uint256 at,) = f.latestRoundData();
        if (answer <= 0) return (0, at);
        price = uint256(answer) * 10 ** (18 - f.decimals());
        updatedAt = at;
    }

    function feedStatus(uint256 i) public view returns (uint8) {
        Market storage m = _get(i);
        (uint256 price, uint256 at) = chainlink(i);
        if (price == 0 || at == 0 || at > block.timestamp) return INVALID;
        uint256 age = block.timestamp - at;
        if (age > MAX_AGE) return INVALID;
        if (!sessionOpen(block.timestamp)) return CLOSED;
        if (age <= m.heartbeat) return FRESH;
        // Monday morning: the session is open but some feeds have not answered yet
        if (block.timestamp - lastOpening(block.timestamp) <= OPENING_GRACE) return CLOSED;
        return STALE;
    }

    /// US equities 24/5, as Chainlink's xStocks feeds follow it: closed from Saturday 00:00 UTC to
    /// Monday 01:00 UTC.
    function sessionOpen(uint256 t) public pure returns (bool) {
        uint256 weekday = (t / 1 days + 4) % 7; // 0 = Sunday (1970-01-01 was a Thursday)
        uint256 hour = (t % 1 days) / 1 hours;
        if (weekday == 6 || weekday == 0) return false;
        if (weekday == 1 && hour < 1) return false;
        return true;
    }

    /// Start of the current (or last) weekly session: Monday 01:00 UTC.
    function lastOpening(uint256 t) public pure returns (uint256) {
        uint256 day = t / 1 days;
        uint256 sinceMonday = (day + 3) % 7; // 0 on Mondays
        uint256 opening = (day - sinceMonday) * 1 days + 1 hours;
        return opening <= t ? opening : opening - 7 days;
    }

    /// The X Layer sequencer is up and has been for longer than the grace period.
    function sequencerUp() public view returns (bool) {
        (, int256 answer, uint256 startedAt,,) = sequencer.latestRoundData();
        return answer == 0 && startedAt != 0 && block.timestamp - startedAt > GRACE;
    }

    // ---- Uniswap ---------------------------------------------------------------------------------

    /// The stock's 30-minute average price on its pools, in USD with 18 decimals (the last hop's
    /// stablecoin counted as $1).
    function twap(uint256 i) public view returns (uint256) {
        Market storage m = _get(i);
        uint256 r = TickPrice.RAY; // raw units of the current token per raw stock unit, in RAY
        for (uint256 h; h < m.hops.length; h++) {
            Hop storage hop = m.hops[h];
            uint256 p = TickPrice.ratioRay(_meanTick(hop.pool));
            r = hop.fromIsToken0 ? r * p / TickPrice.RAY : r * TickPrice.RAY / p;
        }
        // raw quote per raw stock -> USD (18 decimals) per whole stock
        return r * 10 ** m.stockDecimals / 10 ** m.quoteDecimals / 1e9;
    }

    /// |TWAP - Chainlink| over Chainlink, in basis points (type(uint256).max without a price).
    function poolDeviationBps(uint256 i) public view returns (uint256) {
        (uint256 cl,) = chainlink(i);
        if (cl == 0) return type(uint256).max;
        uint256 p = twap(i);
        uint256 d = p > cl ? p - cl : cl - p;
        return d * 10_000 / cl;
    }

    function _meanTick(IUniswapV3Pool pool) internal view returns (int256) {
        uint32[] memory ago = new uint32[](2);
        ago[0] = TWAP_WINDOW;
        (int56[] memory cum,) = pool.observe(ago);
        int256 delta = int256(cum[1]) - int256(cum[0]);
        int256 tick = delta / int256(uint256(TWAP_WINDOW));
        if (delta < 0 && delta % int256(uint256(TWAP_WINDOW)) != 0) tick--; // round towards -inf
        return tick;
    }

    // ---- Morpho ----------------------------------------------------------------------------------

    /// USDC the Morpho market can still lend (supplied minus borrowed, at its last update).
    function liquidity(uint256 i) public view returns (uint256) {
        (uint128 supplied,, uint128 borrowed,,,) = morpho.market(_get(i).morphoId);
        return supplied > borrowed ? supplied - borrowed : 0;
    }

    function _get(uint256 i) internal view returns (Market storage) {
        if (i >= _markets.length) revert NoMarket(i);
        return _markets[i];
    }
}
