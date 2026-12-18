const test=require('node:test'), assert=require('node:assert/strict'), f=require('../../lib/csv-format');
const {webcrypto}=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=webcrypto;
test('quoted fields, Shift-JIS decoded text, preamble, CRLF and comma yen',()=>{
 const r=f.read('請求情報\r\n利用日,利用先,利用金額\r\n2026/12/10,"店舗, A","1,200"\r\n2026/12/12,返金,-300\r\n合計,その他,900');
 const h=f.candidateRows(r.rows,false).find(x=>x.score===3);
 assert.equal(h.rowIndex,1);
 assert.deepEqual(f.convert(r.rows,h.rowIndex,h.mapping,'2026-12',false),{rows:[{date:'2026-12-10',merchant:'店舗, A',amount:1200,needsBankReview:false},{date:'2026-12-12',merchant:'返金',amount:-300,needsBankReview:false}],ignored:1,excluded:0});
});
test('unfamiliar English and unknown header mapping can be reused only for same schema',async()=>{
 const a=f.read('custom-date;memo-x;cost-x\n20261201;shop;1500');
 const mapping={dateIndex:0,merchantIndex:1,amountIndex:2,mode:'charge'};
 assert.equal(f.infer(a.rows[0],false).dateIndex,-1);
 assert.equal(f.convert(a.rows,0,mapping,'2026-12',false).rows[0].amount,1500);
 const first=await f.signature(a.rows[0],a.delimiter);
 const b=f.read('custom-date;memo-x;cost-x\n20261202;other;2000');
 assert.equal(first,await f.signature(b.rows[0],b.delimiter));
 assert.notEqual(first,await f.signature(['cost-x','memo-x','custom-date'],b.delimiter));
 assert.notEqual(first,await f.signature(b.rows[0],','));
});
test('bank deposits excluded, transfer flagged for human and card debit is not guessed',()=>{
 const r=f.read('日付,摘要,出金額,入金額\n2026/12/01,給与,,50000\n2026/12/03,カード引落,3000,\n2026/12/05,スーパー,1000,');
 const h=f.infer(r.rows[0],true);
 const result=f.convert(r.rows,0,h,'2026-12',true);
 assert.equal(result.excluded,1);assert.equal(result.rows.length,2);assert.equal(result.rows[0].needsBankReview,true);assert.equal(result.rows[1].needsBankReview,false);
 assert.equal(f.infer(['日付','摘要','金額'],true).mode,'');
 assert.equal(f.valid(f.infer(['日付','摘要','金額'],true),3,true),false);
});
test('negative bank debits and reversed credit card conventions',()=>{
 const r=f.read('date\tdescription\tamount\n2026-12-01\tstore\t-300\n2026-12-02\tdeposit\t1000');
 const p={dateIndex:0,merchantIndex:1,amountIndex:2,mode:'debitnegative'};
 assert.equal(f.convert(r.rows,0,p,'2026-12',true).rows[0].amount,300);
 assert.equal(f.convert(r.rows,0,p,'2026-12',true).excluded,1);
 p.mode='negativecharge';assert.equal(f.convert(r.rows,0,p,'2026-12',false).rows[1].amount,-1000);
});
test('reject invalid dates, decimals, ambiguous columns and malformed CSV',()=>{
 assert.equal(f.parseDate('2026/02/30','2026-02'),null);
 assert.equal(f.parseDate('12/31','2027-01'),'2026-12-31');
 assert.equal(f.parseAmount('123.45'),null);
 assert.equal(f.parseAmount('USD 100'),null);
 assert.equal(f.parseAmount('(1,200)'),-1200);
 assert.equal(f.valid({dateIndex:0,merchantIndex:0,amountIndex:1,mode:'charge'},3,false),false);
 assert.throws(()=>f.read('a,b,c\n"x,y,z'));
});
