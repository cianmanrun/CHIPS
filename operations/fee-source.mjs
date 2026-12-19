import {PublicKey} from '@solana/web3.js'
import {NATIVE_MINT} from '@solana/spl-token'
import {PUMP_SDK,PUMP_PROGRAM_ID,PUMP_FEE_PROGRAM_ID,feeSharingConfigPda,bondingCurvePda,
  normalizeQuoteMint} from '@pump-fun/pump-sdk'
import {check} from './engine.mjs'

export function parseSource(mint,curve,sharing){
  const shared=curve.creator.equals(feeSharingConfigPda(mint))
  const sol=normalizeQuoteMint(curve.quoteMint).equals(NATIVE_MINT)
  if(!shared)return {kind:'direct',recipient:curve.creator,sol}
  check(sharing?.owner.equals(PUMP_FEE_PROGRAM_ID),'INVALID_SHARING_PROGRAM')
  const cfg=PUMP_SDK.decodeSharingConfig(sharing)
  check(cfg.mint.equals(mint) && cfg.status?.active!=null,'INACTIVE_SHARING')
  const shares=cfg.shareholders
  const recipient=shares.length===1 && shares[0].shareBps===10000?shares[0].address:null
  return {kind:'sharing-config',recipient,sol,recipients:shares.length}
}
export function requireRecipient(source,owner){
  check(source.sol,'SOL_QUOTE_REQUIRED')
  check(source.recipient?.equals(owner) && PublicKey.isOnCurve(owner),'CREATOR_MISMATCH')
}
export async function sourceFor(conn,mint,owner){
  const [curve,sharing]=await conn.getMultipleAccountsInfo([bondingCurvePda(mint),feeSharingConfigPda(mint)])
  check(curve?.owner.equals(PUMP_PROGRAM_ID),'INVALID_CURVE_PROGRAM')
  const source=parseSource(mint,PUMP_SDK.decodeBondingCurve(curve),sharing)
  requireRecipient(source,owner)
  return source
}
export async function readFees(pump,mint,source){
  const owner=source.recipient
  requireRecipient(source,owner)
  if(source.kind==='direct'){
    const balance=await pump.getCreatorVaultBalanceBothPrograms(owner)
    return {lamports:BigInt(balance.toString()),scope:'creator',canCollect:true}
  }
  const state=await pump.getMinimumDistributableFee(mint,owner,{payer:owner})
  check(state.feesQuoteMint.equals(NATIVE_MINT),'SOL_QUOTE_REQUIRED')
  return {lamports:BigInt(state.distributableFees.toString()),scope:'mint',canCollect:state.canDistribute}
}
export async function claimPlan(pump,mint,source,owner,minimum){
  requireRecipient(source,owner)
  const fees=await readFees(pump,mint,source)
  if(!fees.canCollect || fees.lamports<BigInt(minimum))return null
  if(source.kind==='direct')return pump.collectCoinCreatorFeeInstructions(owner,owner)
  const plan=await pump.buildDistributeCreatorFeesInstructions(mint,{payer:owner})
  const payout=plan.instructions.at(-1)
  check(payout?.programId.equals(PUMP_PROGRAM_ID) && payout.keys.some(k=>k.pubkey.equals(mint)) &&
    payout.keys.some(k=>k.pubkey.equals(feeSharingConfigPda(mint))) &&
    payout.keys.some(k=>k.pubkey.equals(owner)&&k.isWritable),'DISTRIBUTION_MISMATCH')
  return plan.instructions
}
