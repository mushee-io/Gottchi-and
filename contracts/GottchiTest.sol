// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
contract GottchiTestToken is ERC20Burnable {
 constructor(uint256 supply) ERC20("Gottchi Test Token","tGOTTCHI") {
 require(block.chainid==84532||block.chainid==11155420||block.chainid==763373||block.chainid==31337,"testnet only");
 _mint(msg.sender,supply);
 }
}
contract GottchiDistributor is Ownable,Pausable {
 using SafeERC20 for IERC20;
 GottchiTestToken public immutable token;
 address public operator;
 mapping(bytes32=>bool) public processed;
 event Paid(bytes32 indexed id,address indexed recipient,uint256 amount,address referrer,uint256 referral,uint256 burned);
 constructor(GottchiTestToken t,address admin,address worker) Ownable(admin){
 require(block.chainid==84532||block.chainid==11155420||block.chainid==763373||block.chainid==31337,"testnet only");
 require(address(t).code.length>0&&worker!=address(0),"invalid configuration");token=t;operator=worker;_pause();
 }
 function setOperator(address next) external onlyOwner {require(next!=address(0),"invalid operator");operator=next;}
 function pause() external onlyOwner {_pause();}
 function unpause() external onlyOwner {_unpause();}
 function distribute(bytes32 id,address recipient,uint256 amount,address referrer,uint256 referral,uint256 burned) external whenNotPaused {
 require(msg.sender==operator,"operator only");
 require(!processed[id]&&id!=bytes32(0),"duplicate/invalid id");
 require(recipient!=address(0)&&amount>0&&referral==burned,"invalid allocation");
 require((referral==0&&referrer==address(0))||(referral>0&&referrer!=address(0)&&referrer!=recipient),"invalid referrer");
 processed[id]=true;
 IERC20(address(token)).safeTransfer(recipient,amount);
 if(referral>0)IERC20(address(token)).safeTransfer(referrer,referral);
 if(burned>0)token.burn(burned);
 emit Paid(id,recipient,amount,referrer,referral,burned);
 }
}
