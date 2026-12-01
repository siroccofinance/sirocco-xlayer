// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20, ISwapRouter02} from "./interfaces/External.sol";
import {
    Authorization,
    IMorpho,
    IMorphoFlashLoanCallback,
    IMorphoOracle,
    MarketParams,
    Signature
} from "./interfaces/IMorpho.sol";
import {SafeTransfer} from "./lib/SafeTransfer.sol";
import {SiroccoGuard} from "./SiroccoGuard.sol";
import {SiroccoOracle} from "./SiroccoOracle.sol";

/// @title SiroccoAmplify
/// @notice Leverage on tokenized stocks, borrowed from Morpho. No Sirocco reserve and no custody:
/// every position is the user's own Morpho position (collateral: the stock, debt: USDC), which
/// Sirocco opens, resizes and closes in one transaction with a Morpho flash loan.
///
/// Open at 2x with $100: flash-borrow $100, buy $200 of the stock, deposit it as the user's
/// collateral, borrow $100 in the user's name, repay the flash loan. Then a TapeOut circuit judges
/// the result (leverage cap, distance to Morpho's liquidation, price paid, feeds, breaker) and the
/// whole transaction reverts if it refuses.
///
/// The user authorizes this contract on Morpho once (Morpho's own `setAuthorization`). The contract
/// only ever acts on `msg.sender`'s position, except `protect`, which can only reduce a position's
/// debt, only for users who turned the Shield on, and only when the Shield circuit allows it.
contract SiroccoAmplify is IMorphoFlashLoanCallback {
    using SafeTransfer for IERC20;

    /// Fee: 0.10% of the position's size on open, 0.10% of what the user receives on close.
    uint256 public constant FEE_BPS = 10;
    /// What a keeper earns for a Shield deleverage, on the debt it repays: 0.5%.
    uint256 public constant TIP_BPS = 50;
    /// Most stock a Shield deleverage may sell, over what the debt and the tip are worth at Morpho's
    /// oracle price: +1.5%, or +3.5% when liquidation is near. A keeper who pushes the pool further
    /// (a sandwich) cannot fill the sale at all, and the Shield circuit then judges the price got
    /// (1% band, 3% near liquidation).
    uint256 public constant SHIELD_SLACK_BPS = 150;
    uint256 public constant SHIELD_EMERGENCY_SLACK_BPS = 350;
    /// Leverage codes: leverage = 1 + code / 2.
    uint8 public constant MAX_LEV_CODE = 7;
    /// Shield targets in 64ths of the LLTV, by depth (circuits/src/rules.ts SHIELD_TARGETS):
    /// 84.4%, 79.7%, 75%. Just enough room, not a fire sale.
    uint256 internal constant TARGET_0 = 54;
    uint256 internal constant TARGET_1 = 51;
    uint256 internal constant TARGET_2 = 48;

    uint256 internal constant WAD = 1e18;
    uint256 internal constant ORACLE_SCALE = 1e36;
    uint256 internal constant VIRTUAL_SHARES = 1e6;
    uint256 internal constant VIRTUAL_ASSETS = 1;

    IMorpho public immutable morpho;
    IERC20 public immutable usdc;
    ISwapRouter02 public immutable router;
    SiroccoOracle public immutable oracle;
    SiroccoGuard public immutable guard;
    address public immutable treasury;

    struct Market {
        MarketParams params;
        bytes32 id;
        /// Uniswap path USDC -> ... -> stock (exactInput to buy, exactOutput to sell for exact USDC).
        bytes buyPath;
        /// Uniswap path stock -> ... -> USDC.
        bytes sellPath;
        /// LLTV class for the policy circuit: 62.5%, 77%, 86%, 91.5%.
        uint8 lltvClass;
    }

    struct MarketConfig {
        bytes32 id;
        bytes buyPath;
        bytes sellPath;
    }

    Market[] internal _markets;

    /// Shield per user and market: 0 off, else trigger code + 1.
    mapping(address user => mapping(uint256 market => uint8)) public shieldOf;

    /// What a user put into a market minus what they took out, in USDC (stock valued at Morpho's
    /// price when it moved). The app shows P&L as equity now minus this.
    mapping(address user => mapping(uint256 market => int256)) public netDeposit;

    struct Stats {
        uint128 volume; // USDC size of every open, increase, close and Shield sale
        uint64 opens;
        uint64 closes;
        uint64 shields;
        uint64 users;
    }

    mapping(uint256 market => Stats) public stats;
    mapping(address user => bool) public seen;

    // ---- transaction state ----
    uint256 private constant IDLE = 1;
    uint256 private constant BUSY = 2;
    uint256 private _status = IDLE;

    enum Action {
        Open,
        Close,
        Protect
    }

    struct OpenParams {
        uint256 market;
        uint256 usdcIn; // USDC from the user (6 decimals)
        uint256 stockIn; // stock from the user
        uint8 lev; // leverage code, 1 (1.5x) to 7 (4.5x); the circuit caps it per market
        uint256 minStockOut; // slippage bound on the stock bought
        uint256 deadline;
        uint8 shield; // 0 leaves the Shield as it is, 1..4 turns it on with trigger 0..3, 255 turns it off
    }

    struct CloseParams {
        uint256 market;
        uint256 fractionBps; // share of the position to close, 1..10000
        bool toStock; // receive the stock instead of USDC
        uint256 minOut; // least USDC (or stock) the user receives
        uint256 deadline;
    }

    struct OpenResult {
        uint256 borrowed;
        uint256 bought;
        uint256 spent;
        uint256 fee;
    }

    struct CloseResult {
        uint256 repaid;
        uint256 withdrawn;
        uint256 out;
        uint256 fee;
    }

    struct ProtectResult {
        uint256 repaid;
        uint256 sold;
        uint256 received;
        uint256 tip;
    }

    // flash-loan scratch space (only valid inside a call)
    OpenResult private _openRes;
    CloseResult private _closeRes;
    ProtectResult private _protectRes;

    event Opened(
        address indexed user,
        uint256 indexed market,
        uint8 lev,
        uint256 usdcIn,
        uint256 stockIn,
        uint256 bought,
        uint256 borrowed,
        uint256 fee
    );
    event Closed(
        address indexed user, uint256 indexed market, uint256 fractionBps, bool toStock, uint256 repaid, uint256 out, uint256 fee
    );
    event ShieldSet(address indexed user, uint256 indexed market, uint8 trigger);
    event Protected(
        address indexed user, uint256 indexed market, address indexed keeper, uint256 repaid, uint256 sold, uint256 tip
    );

    error Busy();
    error NotMorpho();
    error Expired();
    error BadMarket(uint256 market);
    error BadLeverage(uint8 lev);
    error BadFraction(uint256 bps);
    error NothingToDo();
    error NotAuthorized();
    error Refused(uint8 reason);
    error ShieldOff();
    error ShieldRefused();
    error ShieldNoProgress();
    error Slippage(uint256 got, uint256 min);
    error BadConfig(uint256 market);

    modifier exclusive() {
        if (_status != IDLE) revert Busy();
        _status = BUSY;
        _;
        _status = IDLE;
    }

    constructor(
        IMorpho morpho_,
        IERC20 usdc_,
        ISwapRouter02 router_,
        SiroccoOracle oracle_,
        SiroccoGuard guard_,
        address treasury_,
        MarketConfig[] memory configs
    ) {
        morpho = morpho_;
        usdc = usdc_;
        router = router_;
        oracle = oracle_;
        guard = guard_;
        treasury = treasury_;
        if (configs.length != oracle_.count()) revert BadConfig(configs.length);
        for (uint256 i; i < configs.length; i++) {
            MarketParams memory p = morpho_.idToMarketParams(configs[i].id);
            if (p.loanToken != address(usdc_) || p.collateralToken != oracle_.stock(i)) revert BadConfig(i);
            if (keccak256(abi.encode(p)) != configs[i].id) revert BadConfig(i);
            if (_first(configs[i].buyPath) != address(usdc_) || _last(configs[i].buyPath) != p.collateralToken) {
                revert BadConfig(i);
            }
            if (_first(configs[i].sellPath) != p.collateralToken || _last(configs[i].sellPath) != address(usdc_)) {
                revert BadConfig(i);
            }
            _markets.push(
                Market({
                    params: p,
                    id: configs[i].id,
                    buyPath: configs[i].buyPath,
                    sellPath: configs[i].sellPath,
                    lltvClass: _lltvClass(p.lltv, i)
                })
            );
        }
    }

    // =============================================================================================
    // Open / increase
    // =============================================================================================

    /// Opens (or adds to) a leveraged position with USDC and/or the stock itself.
    function open(OpenParams calldata o) external exclusive returns (OpenResult memory r) {
        r = _open(o);
    }

    /// Same, authorizing this contract on Morpho first with the user's signature (one transaction).
    function authorizeAndOpen(Authorization calldata a, Signature calldata s, OpenParams calldata o)
        external
        exclusive
        returns (OpenResult memory r)
    {
        _authorize(a, s);
        r = _open(o);
    }

    function _open(OpenParams calldata o) internal returns (OpenResult memory r) {
        if (block.timestamp > o.deadline) revert Expired();
        if (o.lev == 0 || o.lev > MAX_LEV_CODE) revert BadLeverage(o.lev);
        Market storage m = _market(o.market);
        if (!morpho.isAuthorized(msg.sender, address(this))) revert NotAuthorized();
        if (o.usdcIn == 0 && o.stockIn == 0) revert NothingToDo();
        morpho.accrueInterest(m.params);

        if (o.usdcIn > 0) usdc.safeTransferFrom(msg.sender, address(this), o.usdcIn);
        if (o.stockIn > 0) IERC20(m.params.collateralToken).safeTransferFrom(msg.sender, address(this), o.stockIn);

        // equity in USDC at Morpho's price, the extra exposure to borrow, the fee on the whole size
        uint256 price = IMorphoOracle(m.params.oracle).price();
        uint256 equity = o.usdcIn + o.stockIn * price / ORACLE_SCALE;
        uint256 borrow = equity * o.lev / 2;
        uint256 fee = (equity + borrow) * FEE_BPS / 10_000;
        if (fee > o.usdcIn + borrow) revert NothingToDo();

        morpho.flashLoan(
            address(usdc), borrow, abi.encode(Action.Open, abi.encode(msg.sender, o.market, o.usdcIn, o.stockIn, fee, o.minStockOut))
        );
        r = _openRes;
        delete _openRes;

        // the circuit judges what actually happened
        (uint8 ratio, uint8 impact) = _openFacts(m, o.market, msg.sender, r.spent, r.bought);
        uint8 reason = guard.checkOpen(o.market, msg.sender, o.lev, m.lltvClass, ratio, impact);
        if (reason != 0) revert Refused(reason);

        netDeposit[msg.sender][o.market] += int256(equity);
        Stats storage st = stats[o.market];
        st.volume += uint128(r.spent + o.stockIn * price / ORACLE_SCALE);
        st.opens++;
        if (!seen[msg.sender]) {
            seen[msg.sender] = true;
            st.users++;
        }

        if (o.shield != 0) _setShield(msg.sender, o.market, o.shield == type(uint8).max ? o.shield : o.shield - 1);

        emit Opened(msg.sender, o.market, o.lev, o.usdcIn, o.stockIn, r.bought, r.borrowed, r.fee);
    }

    function _onOpen(uint256 borrow, bytes memory data) internal {
        (address user, uint256 mi, uint256 usdcIn, uint256 stockIn, uint256 fee, uint256 minStockOut) =
            abi.decode(data, (address, uint256, uint256, uint256, uint256, uint256));
        Market storage m = _markets[mi];
        IERC20 stockT = IERC20(m.params.collateralToken);

        uint256 spend = usdcIn + borrow - fee;
        if (fee > 0) usdc.safeTransfer(treasury, fee);
        uint256 bought = _swapIn(m.buyPath, spend, minStockOut);

        uint256 collateral = bought + stockIn;
        stockT.forceApprove(address(morpho), collateral);
        morpho.supplyCollateral(m.params, collateral, user, "");
        if (borrow > 0) morpho.borrow(m.params, borrow, 0, user, address(this));
        usdc.forceApprove(address(morpho), borrow); // the flash loan is pulled back after the callback

        _openRes = OpenResult({borrowed: borrow, bought: bought, spent: spend, fee: fee});
    }

    /// The position's LTV over LLTV (sixteenths, up) and the price paid over Chainlink (0.1%, up).
    function _openFacts(Market storage m, uint256 mi, address user, uint256 spent, uint256 bought)
        internal
        view
        returns (uint8 ratio, uint8 impact)
    {
        (uint256 debt, uint256 value) = _debtAndValue(m, user);
        ratio = _ceilRatio(debt, value, m.params.lltv, 16, 15);

        (uint256 cl,) = oracle.chainlink(mi);
        if (cl == 0 || bought == 0) return (ratio, 15);
        uint8 dec = IERC20(m.params.collateralToken).decimals();
        // USD per whole stock, 18 decimals: spent (6 decimals) / bought (dec decimals)
        uint256 paid = spent * 1e12 * 10 ** dec / bought;
        if (paid <= cl) return (ratio, 0);
        uint256 steps = _divUp((paid - cl) * 1000, cl);
        impact = steps > 15 ? 15 : uint8(steps);
    }

    // =============================================================================================
    // Close / reduce
    // =============================================================================================

    /// Closes a share of the position. Never asks a circuit: a user can always leave.
    function close(CloseParams calldata c) external exclusive returns (CloseResult memory r) {
        if (block.timestamp > c.deadline) revert Expired();
        if (c.fractionBps == 0 || c.fractionBps > 10_000) revert BadFraction(c.fractionBps);
        Market storage m = _market(c.market);
        if (!morpho.isAuthorized(msg.sender, address(this))) revert NotAuthorized();
        morpho.accrueInterest(m.params);

        (, uint128 shares, uint128 coll) = morpho.position(m.id, msg.sender);
        uint256 repayShares = c.fractionBps == 10_000 ? shares : uint256(shares) * c.fractionBps / 10_000;
        uint256 withdraw = c.fractionBps == 10_000 ? coll : uint256(coll) * c.fractionBps / 10_000;
        if (withdraw == 0 && repayShares == 0) revert NothingToDo();
        uint256 debt = _sharesToAssetsUp(m.id, repayShares);

        bytes memory data = abi.encode(msg.sender, c.market, repayShares, withdraw, c.toStock);
        if (debt > 0) {
            morpho.flashLoan(address(usdc), debt, abi.encode(Action.Close, data));
        } else {
            _onClose(0, data);
        }
        r = _closeRes;
        delete _closeRes;

        // pay the fee and the user
        IERC20 outT = c.toStock ? IERC20(m.params.collateralToken) : usdc;
        r.fee = r.out * FEE_BPS / 10_000;
        uint256 net = r.out - r.fee;
        if (net < c.minOut) revert Slippage(net, c.minOut);
        if (r.fee > 0) outT.safeTransfer(treasury, r.fee);
        if (net > 0) outT.safeTransfer(msg.sender, net);
        r.out = net;

        // bookkeeping only: a failing oracle must never stop a user from leaving
        uint256 price;
        try IMorphoOracle(m.params.oracle).price() returns (uint256 p) {
            price = p;
        } catch {}
        uint256 netUsd = c.toStock ? net * price / ORACLE_SCALE : net;
        netDeposit[msg.sender][c.market] -= int256(netUsd);
        Stats storage st = stats[c.market];
        st.volume += uint128(r.withdrawn * price / ORACLE_SCALE);
        st.closes++;

        emit Closed(msg.sender, c.market, c.fractionBps, c.toStock, r.repaid, net, r.fee);
    }

    function _onClose(uint256 debt, bytes memory data) internal {
        (address user, uint256 mi, uint256 repayShares, uint256 withdraw, bool toStock) =
            abi.decode(data, (address, uint256, uint256, uint256, bool));
        Market storage m = _markets[mi];
        uint256 repaid;
        if (repayShares > 0) {
            usdc.forceApprove(address(morpho), debt);
            (repaid,) = morpho.repay(m.params, 0, repayShares, user, "");
        }
        morpho.withdrawCollateral(m.params, withdraw, user, address(this));

        uint256 out;
        if (!toStock) {
            uint256 got = _swapIn(m.sellPath, withdraw, debt);
            out = got - debt;
        } else if (debt > 0) {
            uint256 used = _swapOut(m.buyPath, debt, withdraw);
            out = withdraw - used;
        } else {
            out = withdraw;
        }
        if (debt > 0) usdc.forceApprove(address(morpho), debt);
        _closeRes = CloseResult({repaid: repaid, withdrawn: withdraw, out: out, fee: 0});
    }

    // =============================================================================================
    // Sirocco Shield
    // =============================================================================================

    /// Turns the Shield on (trigger 0..3: from 90.6%, 93.75%, 95.3% or 96.9% of the LLTV) or off (255).
    function setShield(uint256 mi, uint8 trigger) external {
        _market(mi);
        _setShield(msg.sender, mi, trigger);
    }

    function _setShield(address user, uint256 mi, uint8 trigger) internal {
        if (trigger == type(uint8).max) shieldOf[user][mi] = 0;
        else if (trigger <= 3) shieldOf[user][mi] = trigger + 1;
        else revert ShieldOff();
        emit ShieldSet(user, mi, trigger);
    }

    /// Deleverages a Shield user's position that got too close to Morpho's liquidation. Anyone can
    /// call it; the caller earns 0.5% of the debt repaid. The Shield circuit decides whether and how far.
    function protect(address user, uint256 mi) external exclusive returns (ProtectResult memory r) {
        uint8 s = shieldOf[user][mi];
        if (s == 0) revert ShieldOff();
        Market storage m = _market(mi);
        morpho.accrueInterest(m.params);

        (uint256 debt, uint256 value) = _debtAndValue(m, user);
        uint8 ratio = _floorRatio(debt, value, m.params.lltv);
        (bool allow, uint8 depth) = guard.checkShield(mi, user, ratio, s - 1, 0, false);
        if (!allow) revert ShieldRefused();

        // repay X so that (debt - X) / (value - X) = target LTV, then sell a bit more stock than X
        uint256 target = m.params.lltv * (depth == 0 ? TARGET_0 : depth == 1 ? TARGET_1 : TARGET_2) / 64;
        uint256 aim = value * target / WAD;
        if (debt <= aim) revert ShieldNoProgress();
        uint256 repay = (debt - aim) * WAD / (WAD - target);
        if (repay > debt) repay = debt;
        // judged against Morpho's own oracle: it is the price that liquidates. (A 30-minute average
        // would lag a fast drop and block the Shield exactly when it is needed.)
        uint256 price = IMorphoOracle(m.params.oracle).price();
        uint256 need = repay + repay * TIP_BPS / 10_000;
        uint256 slack = depth == 0 ? SHIELD_SLACK_BPS : SHIELD_EMERGENCY_SLACK_BPS;
        uint256 sell = _divUp(need * (10_000 + slack) * ORACLE_SCALE, 10_000 * price);
        (,, uint128 coll) = morpho.position(m.id, user);
        if (sell > coll) sell = coll;

        morpho.flashLoan(address(usdc), repay, abi.encode(Action.Protect, abi.encode(user, mi, sell, msg.sender)));
        r = _protectRes;
        delete _protectRes;

        // the Shield circuit judges the sale actually made, against the oracle
        uint256 fair = r.sold * price / ORACLE_SCALE;
        uint256 dev = r.received >= fair ? 0 : _divUp((fair - r.received) * 200, fair);
        (allow,) = guard.checkShield(mi, user, ratio, s - 1, dev > 7 ? 7 : uint8(dev), true);
        if (!allow) revert ShieldRefused();

        (uint256 debt2, uint256 value2) = _debtAndValue(m, user);
        if (value2 == 0 ? debt2 != 0 : debt2 * value >= debt * value2) revert ShieldNoProgress();

        stats[mi].volume += uint128(r.received);
        stats[mi].shields++;

        emit Protected(user, mi, msg.sender, r.repaid, r.sold, r.tip);
    }

    function _onProtect(uint256 repay, bytes memory data) internal {
        (address user, uint256 mi, uint256 maxSell, address keeper) =
            abi.decode(data, (address, uint256, uint256, address));
        Market storage m = _markets[mi];
        uint256 repaid = _repayUpTo(m, user, repay);
        morpho.withdrawCollateral(m.params, maxSell, user, address(this));

        // sell just enough stock for the flash loan and the keeper's tip
        uint256 tip = repay * TIP_BPS / 10_000;
        uint256 need = repay + tip;
        uint256 sold = _swapOut(m.buyPath, need, maxSell);
        if (tip > 0) usdc.safeTransfer(keeper, tip);

        // the stock not sold goes back to the user's collateral
        uint256 unused = maxSell - sold;
        if (unused > 0) {
            IERC20(m.params.collateralToken).forceApprove(address(morpho), unused);
            morpho.supplyCollateral(m.params, unused, user, "");
        }
        // a debt smaller than the flash loan (rounding) leaves USDC over: it is the user's
        if (repaid < repay) usdc.safeTransfer(user, repay - repaid);
        usdc.forceApprove(address(morpho), repay);
        _protectRes = ProtectResult({repaid: repaid, sold: sold, received: need, tip: tip});
    }

    // =============================================================================================
    // Morpho callback
    // =============================================================================================

    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(morpho)) revert NotMorpho();
        if (_status != BUSY) revert Busy();
        (Action a, bytes memory inner) = abi.decode(data, (Action, bytes));
        if (a == Action.Open) _onOpen(assets, inner);
        else if (a == Action.Close) _onClose(assets, inner);
        else _onProtect(assets, inner);
    }

    // =============================================================================================
    // Views
    // =============================================================================================

    function count() external view returns (uint256) {
        return _markets.length;
    }

    function market(uint256 i) external view returns (Market memory) {
        return _market(i);
    }

    /// A user's position at Morpho's last update: collateral, debt (USDC), collateral value (USDC),
    /// LTV and LTV over LLTV (both 18 decimals).
    function positionOf(address user, uint256 i)
        external
        view
        returns (uint256 collateral, uint256 debt, uint256 value, uint256 ltv, uint256 ofLltv)
    {
        Market storage m = _market(i);
        (,, uint128 coll) = morpho.position(m.id, user);
        collateral = coll;
        (debt, value) = _debtAndValue(m, user);
        if (value > 0) {
            ltv = debt * WAD / value;
            ofLltv = ltv * WAD / m.params.lltv;
        }
    }

    // =============================================================================================
    // Internals
    // =============================================================================================

    function _authorize(Authorization calldata a, Signature calldata s) internal {
        if (a.authorizer != msg.sender || a.authorized != address(this) || !a.isAuthorized) revert NotAuthorized();
        if (!morpho.isAuthorized(msg.sender, address(this))) morpho.setAuthorizationWithSig(a, s);
    }

    function _market(uint256 i) internal view returns (Market storage) {
        if (i >= _markets.length) revert BadMarket(i);
        return _markets[i];
    }

    function _swapIn(bytes memory path, uint256 amountIn, uint256 minOut) internal returns (uint256 out) {
        if (amountIn == 0) return 0;
        IERC20(_first(path)).forceApprove(address(router), amountIn);
        out = router.exactInput(
            ISwapRouter02.ExactInputParams({path: path, recipient: address(this), amountIn: amountIn, amountOutMinimum: minOut})
        );
    }

    /// Spends at most `maxIn` of the path's last token to receive exactly `amountOut` of its first
    /// token (exactOutput reads the path backwards).
    function _swapOut(bytes memory path, uint256 amountOut, uint256 maxIn) internal returns (uint256 used) {
        IERC20 tokenIn = IERC20(_last(path));
        tokenIn.forceApprove(address(router), maxIn);
        used = router.exactOutput(
            ISwapRouter02.ExactOutputParams({path: path, recipient: address(this), amountOut: amountOut, amountInMaximum: maxIn})
        );
        tokenIn.forceApprove(address(router), 0);
    }

    /// Repays up to `amount` USDC of the user's debt: the whole debt by shares when `amount` covers
    /// it (repaying by assets could round past the last share), else by assets.
    function _repayUpTo(Market storage m, address user, uint256 amount) internal returns (uint256 repaid) {
        (, uint128 shares,) = morpho.position(m.id, user);
        if (shares == 0 || amount == 0) return 0;
        uint256 all = _sharesToAssetsUp(m.id, shares);
        usdc.forceApprove(address(morpho), amount < all ? amount : all);
        if (amount >= all) (repaid,) = morpho.repay(m.params, 0, shares, user, "");
        else (repaid,) = morpho.repay(m.params, amount, 0, user, "");
    }

    /// Debt in USDC and collateral value in USDC at Morpho's oracle price.
    function _debtAndValue(Market storage m, address user) internal view returns (uint256 debt, uint256 value) {
        (, uint128 shares, uint128 coll) = morpho.position(m.id, user);
        debt = _sharesToAssetsUp(m.id, shares);
        value = uint256(coll) * IMorphoOracle(m.params.oracle).price() / ORACLE_SCALE;
    }

    function _sharesToAssetsUp(bytes32 id, uint256 shares) internal view returns (uint256) {
        if (shares == 0) return 0;
        (,, uint128 totalAssets, uint128 totalShares,,) = morpho.market(id);
        return _divUp(shares * (uint256(totalAssets) + VIRTUAL_ASSETS), uint256(totalShares) + VIRTUAL_SHARES);
    }

    /// ceil(debt / (value * lltv) * steps), capped.
    function _ceilRatio(uint256 debt, uint256 value, uint256 lltv, uint256 steps, uint256 cap)
        internal
        pure
        returns (uint8)
    {
        if (debt == 0) return 0;
        uint256 den = value * lltv / WAD;
        if (den == 0) return uint8(cap);
        uint256 r = _divUp(debt * steps, den);
        return uint8(r > cap ? cap : r);
    }

    /// floor(debt / (value * lltv) * 64), capped at 63.
    function _floorRatio(uint256 debt, uint256 value, uint256 lltv) internal pure returns (uint8) {
        uint256 den = value * lltv / WAD;
        if (den == 0) return debt == 0 ? 0 : 63;
        uint256 r = debt * 64 / den;
        return uint8(r > 63 ? 63 : r);
    }

    function _lltvClass(uint256 lltv, uint256 i) internal pure returns (uint8) {
        if (lltv == 0.625e18) return 0;
        if (lltv == 0.77e18) return 1;
        if (lltv == 0.86e18) return 2;
        if (lltv == 0.915e18) return 3;
        revert BadConfig(i);
    }

    function _divUp(uint256 a, uint256 b) internal pure returns (uint256) {
        return a == 0 ? 0 : (a - 1) / b + 1;
    }

    function _first(bytes memory path) internal pure returns (address a) {
        if (path.length < 43 || (path.length - 20) % 23 != 0) return address(0);
        assembly {
            a := shr(96, mload(add(path, 32)))
        }
    }

    function _last(bytes memory path) internal pure returns (address a) {
        if (path.length < 43 || (path.length - 20) % 23 != 0) return address(0);
        uint256 off = path.length - 20;
        assembly {
            a := shr(96, mload(add(add(path, 32), off)))
        }
    }
}
