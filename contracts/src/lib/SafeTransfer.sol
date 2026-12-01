// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "../interfaces/External.sol";

/// ERC-20 calls that accept tokens returning nothing and revert on a false return.
library SafeTransfer {
    error TransferFailed(address token);

    function safeTransfer(IERC20 t, address to, uint256 amount) internal {
        _call(t, abi.encodeCall(IERC20.transfer, (to, amount)));
    }

    function safeTransferFrom(IERC20 t, address from, address to, uint256 amount) internal {
        _call(t, abi.encodeCall(IERC20.transferFrom, (from, to, amount)));
    }

    /// Sets an allowance, resetting it to zero first for tokens that require it.
    function forceApprove(IERC20 t, address spender, uint256 amount) internal {
        if (!_try(t, abi.encodeCall(IERC20.approve, (spender, amount)))) {
            _call(t, abi.encodeCall(IERC20.approve, (spender, 0)));
            _call(t, abi.encodeCall(IERC20.approve, (spender, amount)));
        }
    }

    function _try(IERC20 t, bytes memory data) private returns (bool) {
        (bool ok, bytes memory ret) = address(t).call(data);
        return ok && (ret.length == 0 || abi.decode(ret, (bool))) && address(t).code.length > 0;
    }

    function _call(IERC20 t, bytes memory data) private {
        if (!_try(t, data)) revert TransferFailed(address(t));
    }
}
