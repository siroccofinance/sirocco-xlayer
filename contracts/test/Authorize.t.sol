// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Authorization, Signature} from "../src/interfaces/IMorpho.sol";
import {SiroccoAmplify} from "../src/SiroccoAmplify.sol";
import {Base} from "./Base.t.sol";

/// One transaction for a new user: Morpho authorization by signature, then the open.
contract AuthorizeTest is Base {
    bytes32 internal constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(uint256 chainId,address verifyingContract)");
    bytes32 internal constant AUTH_TYPEHASH =
        keccak256("Authorization(address authorizer,address authorized,bool isAuthorized,uint256 nonce,uint256 deadline)");

    function _sign(uint256 key, Authorization memory a) internal view returns (Signature memory s) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPEHASH, block.chainid, address(morpho)));
        bytes32 h = keccak256(abi.encode(AUTH_TYPEHASH, a.authorizer, a.authorized, a.isAuthorized, a.nonce, a.deadline));
        (s.v, s.r, s.s) = vm.sign(key, keccak256(abi.encodePacked("\x19\x01", domain, h)));
    }

    function test_authorize_and_open_in_one_transaction() public {
        (address carol, uint256 key) = makeAddrAndKey("carol");
        deal(address(usdc), carol, 1_000e6);
        vm.prank(carol);
        usdc.approve(address(amp), type(uint256).max);
        Authorization memory a = Authorization(carol, address(amp), true, morpho.nonce(carol), block.timestamp + 1 hours);
        Signature memory s = _sign(key, a);
        vm.prank(carol);
        amp.authorizeAndOpen(a, s, _openParams(SPY, 1_000e6, 0, X2));
        assertTrue(morpho.isAuthorized(carol, address(amp)));
        (, uint256 debt,,,) = _position(carol, SPY);
        assertApproxEqAbs(debt, 1_000e6, 1);
    }

    function test_rejects_an_authorization_for_someone_else() public {
        (address carol, uint256 key) = makeAddrAndKey("carol");
        Authorization memory a = Authorization(carol, address(amp), true, morpho.nonce(carol), block.timestamp + 1 hours);
        Signature memory s = _sign(key, a);
        vm.prank(bob); // bob replays carol's signature
        vm.expectRevert(SiroccoAmplify.NotAuthorized.selector);
        amp.authorizeAndOpen(a, s, _openParams(SPY, 100e6, 0, X2));
        a.authorizer = bob;
        a.authorized = address(0xdead);
        vm.prank(bob);
        vm.expectRevert(SiroccoAmplify.NotAuthorized.selector);
        amp.authorizeAndOpen(a, s, _openParams(SPY, 100e6, 0, X2));
    }
}
