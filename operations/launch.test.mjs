import test from 'node:test'
import assert from 'node:assert/strict'
import {Keypair,PublicKey} from '@solana/web3.js'
import {NATIVE_MINT} from '@solana/spl-token'
import {PUMP_PROGRAM_ID,feeSharingConfigPda} from '@pump-fun/pump-sdk'
import {inspect,mintKey,publicRecord} from './launch.mjs'
import {parseSource,requireRecipient,claimPlan} from './fee-source.mjs'

const mint=Keypair.generate().publicKey
const owner=Keypair.generate().publicKey
const empty={version:1,revision:1,mint:null}
const info={mint:String(mint),symbol:'CHIPS',commitment:'finalized'}
test('reject malformed addresses and non-mainnet RPCs',async()=>{
  for(const ca of ['', 'javascript:alert(1)', 'a'.repeat(31), '1'.repeat(32), 'z'.repeat(44)])
    assert.throws(()=>mintKey(ca),/INVALID_MINT/)
  const rpc={getGenesisHash:async()=> 'devnet',getMultipleAccountsInfoAndContext:async()=>({value:[]})}
  await assert.rejects(inspect(info.mint,rpc),/NOT_MAINNET/)
})
test('channel check only advances the empty revision and never clears a launch',()=>{
  assert.deepEqual(publicRecord(empty,null),{...empty,revision:2})
  const live=publicRecord(empty,info)
  assert.deepEqual(live,{...empty,mint:String(mint),revision:2})
  assert.equal(publicRecord(live,info),live)
  assert.throws(()=>publicRecord(live,null),/MINT_ALREADY_SET/)
  assert.throws(()=>publicRecord(live,{...info,mint:String(owner)}),/MINT_ALREADY_SET/)
})
test('non-CHIPS and unfinalized test mints are never published',()=>{
  assert.throws(()=>publicRecord(empty,{...info,symbol:'TEST'}),/UNEXPECTED_TICKER/)
  assert.throws(()=>publicRecord(empty,{...info,commitment:'confirmed'}),/NOT_FINALIZED/)
})
test('direct SOL creator and sharing program address are distinct',()=>{
  const direct=parseSource(mint,{creator:owner,quoteMint:PublicKey.default},null)
  requireRecipient(direct,owner)
  assert.equal(direct.kind,'direct')
  assert.throws(()=>parseSource(mint,{creator:feeSharingConfigPda(mint),quoteMint:NATIVE_MINT},null),/SHARING_PROGRAM/)
  assert.throws(()=>requireRecipient({...direct,recipient:null},owner),/CREATOR_MISMATCH/)
  assert.throws(()=>requireRecipient({...direct,sol:false},owner),/SOL_QUOTE_REQUIRED/)
})
test('shared vault uses only eligible mint-scoped fees and checks the payout',async()=>{
  const source={kind:'sharing-config',recipient:owner,sol:true}
  const payout={programId:PUMP_PROGRAM_ID,keys:[{pubkey:mint},{pubkey:feeSharingConfigPda(mint)},{pubkey:owner,isWritable:true}]}
  const pump={
    getMinimumDistributableFee:async()=>({feesQuoteMint:NATIVE_MINT,distributableFees:500n,canDistribute:true}),
    buildDistributeCreatorFeesInstructions:async()=>({instructions:[payout]})
  }
  assert.equal(await claimPlan(pump,mint,source,owner,501),null)
  assert.deepEqual(await claimPlan(pump,mint,source,owner,500),[payout])
  payout.keys.pop()
  await assert.rejects(claimPlan(pump,mint,source,owner,500),/DISTRIBUTION_MISMATCH/)
  await assert.rejects(claimPlan(pump,mint,source,mint,500),/CREATOR_MISMATCH/)
})

test('the first ledger cannot replace a different announcement',async()=>{
  const {publish}=await import('./sync.mjs')
  const send=async(url,options)=>{
    assert.ok(!options.method)
    if(url.includes('public.json'))return new Response(null,{status:404})
    return Response.json({content:Buffer.from(JSON.stringify({...empty,mint:String(owner)})).toString('base64')})
  }
  await assert.rejects(publish({mint:String(mint)},'',send),/LAUNCH_MISMATCH/)
})
