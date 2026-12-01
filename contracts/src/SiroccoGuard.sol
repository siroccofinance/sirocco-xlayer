// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IBeacon, ITapeoutProcessor} from "./interfaces/External.sol";
import {SiroccoOracle} from "./SiroccoOracle.sol";

/// @title SiroccoGuard
/// @notice Sirocco's link to TapeOut. Three circuits on X Layer decide, inside the user's
/// transaction, what Sirocco may do (circuits/src/rules.ts):
///  - the leverage policy, on every open and increase;
///  - the Shield, on every keeper deleverage;
///  - the market breaker, a stateful circuit with one state per market.
/// Closing a position never asks a circuit.
///
/// The guard pins what it calls: the processor's beacon implementation (TapeOut processors are
/// upgradeable proxies) and each circuit's netlist hash and shape, checked at deployment. If the
/// processor is upgraded, every call fails closed (closing stays open: it never asks).
contract SiroccoGuard {
    // ---- circuit shapes (circuits/src/rules.ts) ----
    uint32 internal constant POLICY_IN = 17;
    uint32 internal constant POLICY_OUT = 4;
    uint32 internal constant SHIELD_IN = 12;
    uint32 internal constant SHIELD_OUT = 3;
    uint32 internal constant BREAKER_IN = 5;
    uint32 internal constant BREAKER_OUT = 2;
    uint32 internal constant BREAKER_STATE = 4;

    /// A healthy beat counts towards a reset at most once per interval.
    uint256 public constant BEAT_INTERVAL = 15 minutes;
    /// A pool this far from Chainlink (30-minute average, in session) trips the breaker: 3%.
    uint256 public constant POOL_FAR_BPS = 300;
    /// Under this much USDC left to lend (6 decimals) the market is dry: $50.
    uint256 public constant DRY_USDC = 50e6;

    uint256 internal constant CALL_GAS = 3_000_000;
    uint256 internal constant MAX_RETURN = 256;

    ITapeoutProcessor public immutable processor;
    IBeacon public immutable beacon;
    address public immutable pinnedImplementation;
    SiroccoOracle public immutable oracle;
    uint256 public immutable policyCircuit;
    uint256 public immutable shieldCircuit;
    uint256 public immutable breakerCircuit;
    address public immutable deployer;

    /// The Amplify contract, the only one allowed to ask the policy with side effects.
    address public amplify;

    struct Breaker {
        uint8 state; // bit 0 tripped, bits 1..3 healthy beats counted
        uint64 lastCounted;
    }

    mapping(uint256 market => Breaker) public breakers;

    struct PolicyInput {
        uint8 lev; // leverage code: 1 + lev / 2
        uint8 lltv; // LLTV class: 62.5%, 77%, 86%, 91.5%
        uint8 ratio; // LTV after the trade over LLTV, sixteenths, rounded up, max 15
        uint8 impact; // execution premium over Chainlink, 0.1% steps, rounded up, max 15
        uint8 feed; // SiroccoOracle feed status
        bool seqUp;
        bool tripped;
    }

    struct ShieldInput {
        uint8 ratio; // LTV over LLTV, 32nds, rounded down, max 31
        uint8 trigger; // user trigger code 0..3
        uint8 dev; // |execution - oracle| in 0.5% steps, rounded up, max 7
        bool seqUp;
        bool feedOk;
    }

    event Beat(uint256 indexed market, uint8 facts, uint8 state, bool tripped);
    event PolicyDecision(uint256 indexed market, address indexed user, uint256 inputs, uint256 outputs);
    event ShieldDecision(uint256 indexed market, address indexed user, uint256 inputs, uint256 outputs);

    error ProcessorUpgraded(address implementation);
    error CircuitMismatch(uint256 id);
    error CircuitCallFailed(uint256 id);
    error NotAmplify();
    error AlreadyBound();

    constructor(
        ITapeoutProcessor processor_,
        IBeacon beacon_,
        SiroccoOracle oracle_,
        uint256[3] memory ids, // policy, shield, breaker
        bytes32[3] memory hashes
    ) {
        processor = processor_;
        beacon = beacon_;
        pinnedImplementation = beacon_.implementation();
        oracle = oracle_;
        (policyCircuit, shieldCircuit, breakerCircuit) = (ids[0], ids[1], ids[2]);
        deployer = msg.sender;
        checkCircuit(ids[0], hashes[0], POLICY_IN, POLICY_OUT, 0);
        checkCircuit(ids[1], hashes[1], SHIELD_IN, SHIELD_OUT, 0);
        checkCircuit(ids[2], hashes[2], BREAKER_IN, BREAKER_OUT, BREAKER_STATE);
    }

    /// Set once by the deployer, right after the Amplify contract exists.
    function bind(address amplify_) external {
        if (msg.sender != deployer) revert NotAmplify();
        if (amplify != address(0)) revert AlreadyBound();
        amplify = amplify_;
    }

    function checkCircuit(uint256 id, bytes32 hash, uint32 nIn, uint32 nOut, uint32 nState) public view {
        (uint32 i, uint32 o, uint32 s,) = processor.circuitInfo(id);
        if (i != nIn || o != nOut || s != nState || keccak256(processor.netlist(id)) != hash) {
            revert CircuitMismatch(id);
        }
    }

    // ---- 1. leverage policy ----------------------------------------------------------------------

    function packPolicy(PolicyInput memory p) public pure returns (uint256 v) {
        v = uint256(p.lev & 7) | uint256(p.lltv & 3) << 3 | uint256(p.ratio & 15) << 5 | uint256(p.impact & 15) << 9
            | uint256(p.feed & 3) << 13 | (p.seqUp ? 1 << 15 : 0) | (p.tripped ? 1 << 16 : 0);
    }

    /// The policy circuit's verdict on these inputs: allow, and the reason when refused.
    function policy(PolicyInput memory p) public view returns (bool allow, uint8 reason, uint256 inputs, uint256 out) {
        inputs = packPolicy(p);
        out = _eval(policyCircuit, _packed(inputs, POLICY_IN));
        allow = out & 1 == 1;
        reason = uint8(out >> 1) & 7;
    }

    /// Asked by Amplify after an open or increase has been executed (the numbers are the real ones):
    /// beats the market's breaker with live facts, then asks the policy. Returns the reason (0 = allowed).
    function checkOpen(uint256 market, address user, uint8 lev, uint8 lltvClass, uint8 ratio, uint8 impact)
        external
        returns (uint8 reason)
    {
        if (msg.sender != amplify) revert NotAmplify();
        bool tripped = _beat(market);
        PolicyInput memory p = PolicyInput({
            lev: lev,
            lltv: lltvClass,
            ratio: ratio,
            impact: impact,
            feed: oracle.feedStatus(market),
            seqUp: oracle.sequencerUp(),
            tripped: tripped
        });
        bool allow;
        uint256 inputs;
        uint256 out;
        (allow, reason, inputs, out) = policy(p);
        emit PolicyDecision(market, user, inputs, out);
        if (allow) reason = 0;
    }

    // ---- 2. Shield -------------------------------------------------------------------------------

    function packShield(ShieldInput memory s) public pure returns (uint256 v) {
        v = uint256(s.ratio & 31) | uint256(s.trigger & 3) << 5 | uint256(s.dev & 7) << 7 | (s.seqUp ? 1 << 10 : 0)
            | (s.feedOk ? 1 << 11 : 0);
    }

    function shield(ShieldInput memory s) public view returns (bool allow, uint8 depth, uint256 inputs, uint256 out) {
        inputs = packShield(s);
        out = _eval(shieldCircuit, _packed(inputs, SHIELD_IN));
        allow = out & 1 == 1;
        depth = uint8(out >> 1) & 3;
    }

    /// The Shield's verdict with the live sequencer and feed. `log` emits the decision (Amplify only).
    function checkShield(uint256 market, address user, uint8 ratio, uint8 trigger, uint8 dev, bool log)
        external
        returns (bool allow, uint8 depth)
    {
        if (log && msg.sender != amplify) revert NotAmplify();
        uint8 f = oracle.feedStatus(market);
        ShieldInput memory s = ShieldInput({
            ratio: ratio,
            trigger: trigger,
            dev: dev,
            seqUp: oracle.sequencerUp(),
            feedOk: f <= oracle.CLOSED()
        });
        uint256 inputs;
        uint256 out;
        (allow, depth, inputs, out) = shield(s);
        if (log) emit ShieldDecision(market, user, inputs, out);
    }

    // ---- 3. market breaker -----------------------------------------------------------------------

    /// The breaker's input facts for a market right now (bits: stale, poolFar, seqDown, dry, counts).
    function facts(uint256 market) public view returns (uint8 f) {
        bool open = oracle.sessionOpen(block.timestamp);
        uint8 status = oracle.feedStatus(market);
        bool stale = status >= oracle.STALE();
        bool poolFar;
        if (open && status == oracle.FRESH()) {
            // a pool whose average cannot be read counts as far (it never blocks the beat itself)
            try oracle.poolDeviationBps(market) returns (uint256 bps) {
                poolFar = bps > POOL_FAR_BPS;
            } catch {
                poolFar = true;
            }
        }
        bool seqDown = !oracle.sequencerUp();
        bool dry = oracle.liquidity(market) < DRY_USDC;
        bool counts = block.timestamp >= breakers[market].lastCounted + BEAT_INTERVAL;
        f = (stale ? 1 : 0) | (poolFar ? 2 : 0) | (seqDown ? 4 : 0) | (dry ? 8 : 0) | (counts ? 16 : 0);
    }

    /// Beats a market's breaker with live facts. Anyone may call it (a keeper does, every 15 minutes).
    function poke(uint256 market) external returns (bool tripped) {
        return _beat(market);
    }

    /// What a beat now would give, without storing it.
    function preview(uint256 market) public view returns (bool tripped, uint8 state, uint8 f) {
        f = facts(market);
        (state, tripped,) = _step(breakers[market].state, f);
    }

    function isTripped(uint256 market) external view returns (bool) {
        return breakers[market].state & 1 == 1;
    }

    function _beat(uint256 market) internal returns (bool tripped) {
        uint8 f = facts(market);
        Breaker storage b = breakers[market];
        bool healthy;
        uint8 state;
        (state, tripped, healthy) = _step(b.state, f);
        b.state = state;
        // a trip restarts the clock: the first healthy beat that counts comes 15 minutes later
        if (!healthy || (healthy && f & 16 != 0)) b.lastCounted = uint64(block.timestamp);
        emit Beat(market, f, state, tripped);
    }

    function _step(uint8 state, uint8 f) internal view returns (uint8 next, bool tripped, bool healthy) {
        bytes memory ret = _call(
            breakerCircuit,
            abi.encodeCall(ITapeoutProcessor.step, (breakerCircuit, abi.encodePacked(state), abi.encodePacked(f)))
        );
        (bytes memory s, bytes memory o) = abi.decode(ret, (bytes, bytes));
        if (s.length != 1 || o.length != 1) revert CircuitCallFailed(breakerCircuit);
        next = uint8(s[0]) & 15;
        tripped = uint8(o[0]) & 1 == 1;
        healthy = uint8(o[0]) & 2 == 2;
    }

    // ---- calling circuits ------------------------------------------------------------------------

    function _call(uint256 id, bytes memory data) internal view returns (bytes memory) {
        address impl = beacon.implementation();
        if (impl != pinnedImplementation) revert ProcessorUpgraded(impl);
        (bool ok, bytes memory ret) = address(processor).staticcall{gas: CALL_GAS}(data);
        if (!ok || ret.length > MAX_RETURN) revert CircuitCallFailed(id);
        return ret;
    }

    function _eval(uint256 id, bytes memory inputs) internal view returns (uint256 v) {
        bytes memory out = abi.decode(_call(id, abi.encodeCall(ITapeoutProcessor.eval, (id, inputs))), (bytes));
        if (out.length > 32) revert CircuitCallFailed(id);
        for (uint256 i; i < out.length; i++) {
            v |= uint256(uint8(out[i])) << (8 * i);
        }
    }

    function _packed(uint256 v, uint256 nBits) internal pure returns (bytes memory b) {
        b = new bytes((nBits + 7) / 8);
        for (uint256 i; i < b.length; i++) {
            b[i] = bytes1(uint8(v >> (8 * i)));
        }
    }
}
