const test=require("node:test"), assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const C=require("../../lib/personal-business.js");
const t=(id,date,amount,scope="mine")=>({id,date,amount,scope,status:amount<0?"refunded":"confirmed",merchant_name:"Test"});
const part=(id,amount,extra={})=>({id,amount,expected:0,activity:"none",tax:"private",percent:100,...extra});
const tx=(id,parts)=>({id:"tx:"+id,kind:"transaction",transaction_id:id,payload:{parts}});
const batch=(id,date,type,items)=>({id,kind:"batch",payload:{date,type,items}});
test("split allocation validates and prevents double counting",()=>{
 const p=[part("a",50000,{expected:50000,activity:"advance",tax:"advance"}),part("b",15000,{tax:"business",percent:40,memo:"area",account:"地代家賃"})];
 C.validateParts(65000,p,[]);
 const xs=C.entries([t(1,"2026-12-01",65000),t(2,"2026-12-01",9000,"shared")],[tx(1,p),tx(2,[part("a",9000,{tax:"business"})])]);
 assert.equal(xs.length,2);assert.equal(C.expense(xs[0]),0);assert.equal(C.expense(xs[1]),6000);
 assert.throws(()=>C.validateParts(65001,p,[]));assert.throws(()=>C.validateParts(50000,[part("a",50000,{expected:50000,activity:"advance",tax:"business"})],[]));
});
test("partial payments and year-crossing balances",()=>{
 const records=[tx(1,[part("a",50000,{expected:50000,activity:"advance",tax:"advance"})]),batch("a","2026-12-10","application",[{key:"1:a",amount:50000}]),batch("b","2026-12-20","payment",[{key:"1:a",amount:20000}]),batch("c","2027-01-20","payment",[{key:"1:a",amount:10000}])];
 const xs=C.entries([t(1,"2026-12-01",50000)],records);assert.equal(xs[0].status,"partial");assert.equal(xs[0].remaining,20000);
 const a=C.annual(xs,records,2026),b=C.annual(xs,records,2027);assert.deepEqual([a.opening,a.added,a.settled,a.closing],[0,50000,20000,30000]);assert.deepEqual([b.opening,b.added,b.settled,b.closing],[30000,0,10000,20000]);assert.equal(a.biz,0);assert.equal(a.expense,0);
 assert.throws(()=>C.validateBatch([{key:"1:a",amount:20001}],xs,"payment","2027-02-01"));assert.throws(()=>C.validateParts(50000,[part("b",50000)],xs));
});
test("legacy reimbursement retained, subsidy income separate, refund reduces expenses",()=>{
 const ts=[t(1,"2026-06-01",5000),t(2,"2026-06-02",10000),t(3,"2026-06-03",-1000)];
 const rs=[{id:"tx:1",kind:"transaction",transaction_id:1,payload:{activity:"advance",tax:"advance",expected:5000,received:5000,receivedDate:"2026-06-30",percent:100}},tx(2,[part("a",10000,{activity:"subsidy",expected:6000,tax:"business",subsidyType:"business",account:"消耗品費"})]),tx(3,[part("a",-1000,{tax:"business",account:"消耗品費"})]),batch("p","2026-06-30","payment",[{key:"2:a",amount:6000}])];
 const xs=C.entries(ts,rs),a=C.annual(xs,rs,2026);assert.equal(xs[0].status,"paid");assert.equal(a.closing,0);assert.equal(a.subsidy,6000);assert.equal(a.expense,9000);assert.equal(a.profit,-3000);
});
test("payment date, accrual date, social deductions and uncertain subsidy",()=>{
 const ts=[t(1,"2026-12-30",2000),t(2,"2026-12-30",5000),t(3,"2026-12-30",1000)];
 const rs=[tx(1,[part("a",2000,{tax:"social",paidDate:"2027-01-02"})]),tx(2,[part("a",5000,{activity:"advance",tax:"advance",expected:5000,paidDate:"2027-01-02"})]),tx(3,[part("a",1000,{activity:"subsidy",expected:1000,tax:"review"})]),batch("p","2027-01-10","payment",[{key:"3:a",amount:1000}]),{kind:"income",payload:{type:"business",amount:30000,accrualDate:"2026-12-31",date:"2027-01-10"}}];
 const xs=C.entries(ts,rs),a=C.annual(xs,rs,2026),b=C.annual(xs,rs,2027);assert.equal(a.biz,30000);assert.equal(a.deductions.social,0);assert.equal(b.deductions.social,2000);assert.equal(a.added,0);assert.equal(b.added,5000);assert.equal(b.subsidies.review,1000);assert.equal(b.biz,0);
});
test("month plans and matching",()=>{assert.deepEqual(C.months("2026-12","2027-02"),["2026-12","2027-01","2027-02"]);assert.equal(C.plannedDate("2028-02",31),"2028-02-29");assert.equal(C.matches(t(1,"2026-12-02",400),{title:"Test",amount:400},"2026-12"),true);assert.equal(C.matches(t(1,"2026-12-02",400,"shared"),{title:"Test",amount:400},"2026-12"),false);});
test("personal module syntax, isolation and actual loader",()=>{
 const read=(p)=>fs.readFileSync(path.join(__dirname,"../..",p),"utf8");
 const code=read("personal-finance.js");new vm.Script(code);new vm.Script(read("app.js"));new vm.Script(read("boot.js"));
 vm.runInNewContext(code,{window:{KAKEIBO_PERSONAL_MODE:false}}); // no document or DB: must not touch shared app.
 assert.ok(read("boot.js").includes('"./personal-finance.js?v="+VERSION'));
 assert.ok(read(".github/workflows/pages.yml").includes("app.js personal-finance.js"));
 assert.ok(!read("app.js").includes("// Personal finance workspace (personal mode only)."));
 const version=read("boot.js").match(/var VERSION = "([^"]+)";/);
 assert.ok(version,"boot version must be declared");
 assert.ok(read("index.html").includes("boot.js?v="+version[1]),"HTML and boot cache versions must match");
 for(const match of read("index.html").matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
});

test("three primary tabs and tax subpages render from isolated ledger fixture",async()=>{
 const code=fs.readFileSync(path.join(__dirname,"../../personal-finance.js"),"utf8");
 const els=[];
 const el=()=>({id:"",innerHTML:"",textContent:"",open:false,tagName:"DIV",events:{},setAttribute(){},appendChild(x){els.push(x)},addEventListener(k,f){this.events[k]=f}});
 const money=el(),label=el(),home=el(),cash=el(),analysis=el(),ledgerView=el();home.id="personalFinanceHomeNet";cash.id="personalFinanceHomeCash";analysis.id="personalIncomeAnalysis";ledgerView.id="ledgerListView";ledgerView.insertBefore=x=>els.push(x);els.push(cash,analysis,ledgerView);
 const now=new Date(), fiscalYear=now.getFullYear()-(now.getMonth()<3?1:0);
 const rs=[{id:"total-budget",kind:"budget",payload:{scope:"overall",year:fiscalYear,category:"年度全体",amount:935482}},{id:"sub-budget",kind:"budget",payload:{scope:"category",year:fiscalYear,category:"TEST固定家賃",amount:80000}},{id:"tx:1",kind:"transaction",transaction_id:1,payload:{parts:[part("a",50000,{activity:"advance",tax:"advance",expected:50000})]},updated_at:"2026-12-01T00:00:00Z"},{id:"advance",kind:"income",payload:{type:"advance",title:"TEST 立替金回収",date:"2026-12-03",cashAmount:30000,amount:30000}},{id:"fixed-rent",kind:"recurring",payload:{type:"activityFixed",title:"TEST固定家賃",activityCategory:"TEST固定家賃",amount:60000,start:"2020-01"}}];
 const document={dispatchEvent(){},createElement:()=>el(),querySelector:s=>s.includes("data-screen")?money:label,body:el(),getElementById:s=>s===home.id?home:els.find(x=>x.id===s)};
 const db={hasPersonalUnlock:()=>true,client:{from:table=>{assert.equal(table,"personal_finance_records");return {select:()=>({order:()=>({range:async()=>({data:rs})})})}}}};
 const window={KAKEIBO_PERSONAL_MODE:true,PersonalBusinessCore:C,kakeiboDb:db};
 vm.runInNewContext(code,{window,document,Event:class Event{constructor(type){this.type=type;}}});
 window.KakeiboPersonalFinance.setTransactions([t(1,"2026-12-01",50000),{...t(2,"2026-12-01",90000,"shared"),merchant_name:"SHARED_SENTINEL"}],"2026-12");
 await window.KakeiboPersonalFinance.show();
 const root=els.find(x=>x.id==="personalFinance"),ledger=els.find(x=>x.id==="personalIncomeLedger");
 assert.ok(!els.some(x=>x.textContent==="立替金・返金"),"legacy advance/refund dialog entry is absent");
 assert.ok(!code.includes("function openAdvanceList("),"legacy dialog is removed");
 for(const [key,expected] of [["business","毎月の予定"],["activity","今年度の活動経費予算"],["income","勘定科目別"],["tax","立替金台帳"],["docs","原本一括ZIP"]]){
  await root.events.click({target:{closest:()=>({dataset:{pfAction:"tab",id:key}})}});
  assert.ok(root.innerHTML.includes(expected),key);if(key==="tax"){assert.match(root.innerHTML,/年間精算額<\/span><strong>¥30,000/);assert.match(root.innerHTML,/年末残高<\/span><strong>¥20,000/);}assert.deepEqual([...root.innerHTML.matchAll(/data-pf-action="tab" data-id="([^"]+)" aria-pressed=/g)].map(m=>m[1]),["activity","business","tax"]);assert.ok(!root.innerHTML.includes("SHARED_SENTINEL"));
 }
 assert.deepEqual([...home.innerHTML.matchAll(/class="pf-stat"><span>([^<]+)<\/span>/g)].map(m=>m[1]),["活動経費","事業経費","生活費"]);assert.ok(!home.innerHTML.includes("50,000"));assert.equal(window.KakeiboPersonalFinance.expenseBreakdown(t(1,"2026-12-01",50000)).advance,50000);assert.equal(label.textContent,"事業管理");
 await root.events.click({target:{closest:()=>({dataset:{pfAction:"tab",id:"activity"}})}});
 assert.ok(root.innerHTML.includes("活動経費の明細"));
 assert.ok(root.innerHTML.includes("うち毎月の固定請求額")&&root.innerHTML.includes("TEST固定家賃")&&root.innerHTML.includes("60,000"));
 const hero=root.innerHTML.match(/<section class="pf-lead pf-budget-hero">([\s\S]*?)<\/section>/)[1];
 const [visible,details]=hero.split('<details class="pf-budget-details"');
 assert.ok(visible.includes("年度末までの残額見込み")&&visible.includes("現在の予算残額"),"forecast and current balance remain visible");
 assert.ok(details.startsWith(' data-section="活動経費予算の内訳"><summary>'),"budget details are closed initially");
 assert.ok(!visible.includes("年度累計額（当月分まで）")&&!visible.includes("年度予算（上限）")&&!visible.includes("年度予算を編集"),"details do not clutter summary");
 assert.ok(details.includes("年度累計額（当月分まで）")&&details.includes("935,482")&&details.includes('data-pf-action="budget" data-id="total-budget"'),"cumulative, limit, and original edit action remain accessible");
 assert.ok(!root.innerHTML.includes("1,015,482"),"category budgets do not add to the overall annual ceiling");
 assert.ok(!home.innerHTML.includes("60,000"),"planned claim must not change actual spending");assert.ok(!root.innerHTML.includes("まだ返ってきていないお金"));assert.ok(!root.innerHTML.includes("pfActivityFilter"));
 assert.ok(ledger.innerHTML.includes("TEST 立替金回収")&&ledger.innerHTML.includes("立替金")&&ledger.innerHTML.includes("30,000"));
 window.KakeiboPersonalFinance.renderIncomeAnalysis(["2026-12"]);assert.equal(analysis.hidden,true);assert.equal(analysis.innerHTML,"");
 assert.ok(!cash.innerHTML.includes("立替金・精算入金")&&cash.innerHTML.includes("cash-list")&&cash.innerHTML.includes("cash-expenses")&&cash.innerHTML.includes("30,000")&&cash.innerHTML.includes("¥-20,000"));
 window.KakeiboPersonalFinance.renderIncomeAnalysis(["2026-12","2027-01"]);assert.equal(analysis.hidden,false);assert.ok(analysis.innerHTML.includes('data-cash-month="2026-12"')&&analysis.innerHTML.includes('data-cash-month="2027-01"'));
 window.KakeiboPersonalFinance.setTransactions([t(1,"2026-12-01",50000)],"2027-01");assert.ok(!cash.innerHTML.includes("30,000")&&!cash.innerHTML.includes("50,000"));
 window.KakeiboPersonalFinance.setTransactions([t(1,"2026-12-01",50000)],"2026-12");assert.ok(cash.innerHTML.includes("30,000"));
 await root.events.click({target:{closest:()=>({dataset:{pfAction:"tab",id:"income"}})}});
 assert.ok(!root.innerHTML.includes("TEST 立替金回収"));
});

test("cash summary shares income records, counts actual payments once and excludes unpaid/other ledger",()=>{
 const ts=[t(1,"2026-12-01",65000),t(2,"2026-12-02",12000),t(3,"2026-12-03",-2000),t(4,"2026-12-04",99999,"shared"),{...t(5,"2026-12-01",999),status:"unclassified"}];
 const rs=[tx(1,[part("a",65000,{activity:"advance",tax:"advance",expected:65000,received:10000,receivedDate:"2026-12-05"})]),
  batch("p","2026-12-06","payment",[{key:"1:a",amount:20000}]),
  batch("app","2026-12-01","application",[{key:"1:a",amount:65000}]),
  batch("later","2027-01-01","payment",[{key:"1:a",amount:5000}]),
  {kind:"income",payload:{date:"2026-12-02",accrualDate:"2026-11-30",type:"business",amount:300000,withholding:10000}},
  {kind:"income",payload:{date:"2026-12-08",amount:0,cashAmount:25000,grossUnknown:true}},
  {kind:"income",payload:{date:"",accrualDate:"2026-12-12",amount:100000}},
  {kind:"income",payload:{date:"2027-01-15",amount:50000}}];
 assert.deepEqual(C.cashSummary(ts,rs,"2026-12"),{income:315000,expense:75000,reimbursements:30000,balance:270000,incomeCount:2});
 assert.deepEqual(C.cashSummary(ts,rs,"2027-01"),{income:50000,expense:0,reimbursements:5000,balance:55000,incomeCount:1});
 assert.equal(C.sum(C.cashSettlementRows(ts,rs,"2026-12"),p=>p.amount),30000);
 assert.equal(C.sum(C.cashSettlementRows(ts,rs,"2027-01"),p=>p.amount),5000);
 assert.equal(C.incomeCash({date:"2026-12-01",amount:100000,cashAmount:73500,withholding:3000}),73500);
 assert.equal(C.incomeCash({date:"",amount:100000}),0);
});


test("standalone advance repayment is cash but not ordinary or taxable income",()=>{
 const txs=[t(1,"2026-12-01",30000)];
 const salary={id:"salary",kind:"income",payload:{type:"salary",date:"2026-12-03",amount:250000}};
 const advance={id:"advance",kind:"income",payload:{type:"advance",date:"2026-12-05",accrualDate:"2026-12-05",cashAmount:30000,amount:30000}};
 const unpaid={id:"unpaid",kind:"income",payload:{type:"advance",date:"",accrualDate:"2026-12-05",cashAmount:10000,amount:10000}};
 const records=[salary,advance,unpaid];
 assert.deepEqual(C.cashSummary(txs,records,"2026-12"),{income:250000,expense:30000,reimbursements:30000,balance:250000,incomeCount:2});
 assert.deepEqual(C.annual([],records,2026).incomes.map(r=>r.id),["salary"]);
 assert.equal(C.annual([],records,2026).biz,0);
 const reclassified=records.map(r=>r.id==="advance"?{...r,payload:{...r.payload,type:"other"}}:r);
 assert.equal(C.cashSummary(txs,reclassified,"2026-12").income,280000);
 assert.equal(C.cashSummary(txs,reclassified,"2026-12").reimbursements,0);
 assert.equal(C.cashSummary(txs,reclassified,"2026-12").balance,250000);
});

test("fixed activity claims repeat monthly and only supplement activity amounts",()=>{
 const fixed=(id,title,amount,start,end="")=>({id,kind:"recurring",payload:{type:"activityFixed",title,activityCategory:title,amount,start,end}});
 const records=[fixed("rent","Rent",60000,"2026-11"),fixed("car","Car",30000,"2026-11"),fixed("phone","Phone",2000,"2026-11"),fixed("pc","PC",5000,"2026-11"),fixed("one","One",100,"2027-02","2027-02")];
 const txs=[t(1,"2026-12-01",70000),t(2,"2026-12-02",60000,"shared")];
 records.push(tx(1,[part("r",70000,{activity:"review",tax:"review",expected:40000,activityCategory:"Rent",purpose:"activity"})]));
 const xs=C.entries(txs,records);
 assert.equal(C.fixedActivityClaims(records,xs,"2026-10","2026-10").length,0);
 const dec=C.fixedActivityClaims(records,xs,"2026-12","2026-12");
 assert.equal(dec.length,4);assert.equal(C.sum(dec,x=>x.amount),97000);assert.equal(C.sum(dec,x=>x.remaining),57000);
 assert.equal(dec.find(x=>x.category==="Rent").matched,40000);
 assert.equal(C.sum(C.fixedActivityClaims(records,xs,"2027-01","2027-01"),x=>x.remaining),97000);
 const feb=C.fixedActivityClaims(records,xs,"2027-02","2027-02");assert.ok(feb.every(x=>x.date==="2027-02-28"));assert.equal(C.sum(feb,x=>x.amount),97100);
 assert.equal(C.sum(C.fixedActivityClaims(records,xs,"2027-03","2027-03"),x=>x.amount),97000);
 assert.equal(C.cashSummary(txs,records,"2026-12").expense,70000);
 assert.equal(C.annual(xs,records,2026).expense,0);
});

test("activity budget separates cumulative spending through this month from future fixed claims",()=>{
 const fixed=(id,title,amount,start,end="")=>({id,kind:"recurring",payload:{type:"activityFixed",title,activityCategory:title,amount,start,end}});
 const records=[fixed("oct","Rent",36774,"2026-10","2026-10"),fixed("rent","Rent",60000,"2026-11"),fixed("car","Car",30000,"2026-11"),fixed("phone","Phone",2000,"2026-11"),fixed("pc","PC",5000,"2026-11"),{kind:"income",payload:{type:"advance",date:"2026-12-31",cashAmount:108472}}];
 const ts=[t(1,"2026-12-10",70000),t(2,"2026-11-10",5000),t(3,"2027-02-01",9000),t(4,"2026-12-12",10000)];
 records.push(tx(1,[part("rent",70000,{activity:"review",expected:40000,activityCategory:"Rent",purpose:"activity"})]),tx(2,[part("extra",5000,{activity:"review",expected:5000,activityCategory:"Other",purpose:"activity"})]),tx(3,[part("future",9000,{activity:"review",expected:9000,activityCategory:"Other",purpose:"activity"})]),tx(4,[part("advance",10000,{activity:"advance",expected:10000,activityCategory:"Other",purpose:"advance"})]));
 const xs=C.entries(ts,records),s=C.activityBudgetSummary(xs,records,2026,"2026-12");
 assert.equal(s.cumulative,36774+97000*2+5000);
 assert.equal(s.future,97000*3+9000);
 assert.equal(s.forecast,s.cumulative+s.future);
 assert.equal(C.activityBudgetSummary(xs,records,2026,"2026-12","Rent").cumulative,36774+60000*2);
 assert.equal(C.activityBudgetSummary(xs,records,2026,"2027-04").cumulative,s.forecast);
 assert.equal(C.activityBudgetSummary(xs,records,2027,"2026-12").cumulative,0);
});


test("activity expense and advance income auto-classifies and settles on receipt date",()=>{
 const records=[
  {id:"activity",kind:"income",payload:{title:"10月分 活動経費",type:"business",date:"2026-12-05",accrualDate:"2026-10-31",amount:30000,cashAmount:28000}},
  {id:"advance",kind:"income",payload:{title:"立替金",type:"other",date:"2027-01-05",amount:5000}},
  {id:"explicit",kind:"income",payload:{title:"精算",type:"advance",date:"2026-12-10",amount:2000}},
  {id:"unpaid",kind:"income",payload:{title:"活動経費",type:"business",date:"",accrualDate:"2026-12-31",amount:99999}},
  {id:"fee",kind:"income",payload:{title:"報酬",type:"business",date:"2026-12-05",amount:100000}},
  tx(1,[part("a",50000,{activity:"advance",tax:"advance",expected:50000})]),
  batch("payment","2026-12-15","payment",[{key:"1:a",amount:10000}])
 ];
 const ts=[t(1,"2026-12-01",50000)],xs=C.entries(ts,records);
 const a=C.annual(xs,records,2026),b=C.annual(xs,records,2027);
 assert.deepEqual([a.added,a.settled,a.closing,a.biz,a.profit],[50000,40000,10000,100000,100000]);
 assert.deepEqual(a.advanceIncomes.map(r=>r.id),["activity","explicit"]);
 assert.deepEqual([b.opening,b.settled,b.closing],[10000,5000,5000]);
 assert.deepEqual(C.cashSummary(ts,records,"2026-12"),{income:100000,expense:50000,reimbursements:40000,balance:90000,incomeCount:3});
 assert.equal(C.incomeType({title:"活動経費",type:"business"}),"advance");
 assert.equal(C.incomeType({title:"報酬",type:"business"}),"business");
});

test("expense purpose keeps activity, business, private and advance mutually exclusive",()=>{
 const insurance=t(1,"2026-11-26",15240), ai=t(2,"2026-11-01",3000), advance=t(3,"2026-11-07",5890);
 assert.deepEqual(C.expenseBreakdown(insurance,{parts:[part("a",15240,{purpose:"activity",expected:15240,activity:"review",tax:"review"})]}),{activity:15240,business:0,private:0,advance:0});
 assert.deepEqual(C.expenseBreakdown(ai,{parts:[part("b",3000,{purpose:"business",tax:"business"})]}),{activity:0,business:3000,private:0,advance:0});
 assert.deepEqual(C.expenseBreakdown(advance,{parts:[part("c",5890,{purpose:"advance",activity:"advance",tax:"advance",expected:5890})]}),{activity:0,business:0,private:0,advance:5890});
 assert.deepEqual(C.expenseBreakdown(t(4,"2026-12-01",10000),{parts:[part("d",3000,{purpose:"activity",activity:"review",expected:1000}),part("e",7000,{purpose:"business",tax:"business",percent:50})]}),{activity:3000,business:7000,private:0,advance:0});
 assert.deepEqual(C.expenseBreakdown(t(5,"2026-12-01",-500),{parts:[part("f",-500,{purpose:"business",tax:"business"})]}),{activity:0,business:-500,private:0,advance:0});
 assert.deepEqual(C.expenseBreakdown(t(6,"2026-12-01",1000),{}),{activity:0,business:0,private:1000,advance:0});
 assert.deepEqual(C.expenseBreakdown(t(7,"2026-12-01",1000),{parts:[part("g",1000,{activity:"advance",tax:"advance",activityCategory:"交通費",expected:1000})]}),{activity:1000,business:0,private:0,advance:0});
 assert.equal(C.expenseBreakdown(t(8,"2026-12-01",1000),{parts:[part("h",900)]}),null);
});

test("deduction metadata uses donation dates, does not add cash or expense, and excludes linked legacy deductions",()=>{
 const donation=t(41,"2026-12-30",30000),health=t(42,"2026-11-03",20000),business=t(43,"2026-11-03",30000);
 const rs=[tx(41,[part("donation",30000,{tax:"other",paidDate:"2027-01-10"})]),tx(42,[part("health",20000,{tax:"social"})]),tx(43,[part("biz",30000,{tax:"business",purpose:"business"})])];
 assert.equal(C.deductionLinkValid(donation,rs,null,30000),true);
 assert.equal(C.deductionLinkValid(business,rs,null,30000),false);
 assert.equal(C.deductionLinkValid(donation,rs,null,29999),false);
 rs.push({id:"d",kind:"document",payload:{deductionKind:"furusato",date:"2026-12-30",amount:30000,tx_id:"41",filename:"cert.pdf"}},{id:"h",kind:"document",payload:{deductionKind:"health",date:"2026-11-03",amount:20000,tx_id:"42"}},{id:"m",kind:"document",payload:{deductionKind:"medical",date:"2026-11-03",amount:9000,reimbursement:3000}},{id:"plan",kind:"document",payload:{taxPlanYear:2026,limit:35000}});
 assert.equal(C.deductionLinkValid(donation,rs,null,30000),false);
 assert.equal(C.deductionLinkValid(donation,rs,"d",30000),true);
 assert.equal(C.deductionSummary(rs,2026).totals.furusato,30000);
 assert.equal(C.deductionSummary(rs,2027).totals.furusato,0);
 assert.equal(C.deductionSummary(rs,2026).verified,1);
 assert.equal(C.deductionSummary(rs,2026).medicalReimbursement,3000);
 const xs=C.entries([donation,health,business],rs);
 assert.equal(C.annual(xs,rs,2026).deductions.social,0);
 assert.equal(C.annual(xs,rs,2027).deductions.other,0);
 assert.equal(C.annual(xs,rs,2026).expense,30000);
 assert.equal(C.cashSummary([donation,health,business],rs,"2026-12").expense,30000);
});
