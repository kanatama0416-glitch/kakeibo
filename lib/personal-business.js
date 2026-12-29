/* Personal business finance v3. No shared-ledger access. */
(function (global, factory) {
  "use strict";
  var core = factory();
  if (typeof module === "object" && module.exports) module.exports = core;
  else global.PersonalBusinessCore = core;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  function num(v) { return Number.isFinite(Number(v)) ? Number(v) : 0; }
  function sum(a, f) { return a.reduce(function(s,x){return s+num(f(x));},0); }
  function year(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d||"") ? Number(d.slice(0,4)) : 0; }
  function fiscal(d) { return year(d) ? year(d)-(Number(d.slice(5,7))<4?1:0) : 0; }
  function key(tx,part) { return String(tx)+":"+String(part); }
  function parts(t,p) {
    p=p||{};
    if(Array.isArray(p.parts)&&p.parts.length)return p.parts.map(function(x){return Object.assign({},x);});
    if(!p.tax&&!p.activity)return [];
    return [Object.assign({},p,{id:"legacy",amount:num(t.amount),percent:p.percent==null?100:num(p.percent)})];
  }
  // Household purpose is independent of tax deductions and reimbursement forecasts.
  var expenseKinds = {activity:"活動経費",business:"事業経費",private:"生活費",advance:"立替金"};
  function expenseKind(p) {
    p=p||{};
    if(Object.prototype.hasOwnProperty.call(expenseKinds,p.purpose))return p.purpose;
    if(p.activity&&p.activity!=="none")return p.tax==="advance"&&!p.activityCategory?"advance":"activity";
    return p.tax==="business"?"business":p.tax==="advance"?"advance":"private";
  }
  function expenseBreakdown(t,p) {
    var totals={activity:0,business:0,private:0,advance:0}, ps=parts(t,p);
    if(!ps.length){totals.private=num(t.amount);return totals;}
    if(sum(ps,function(v){return v.amount;})!==num(t.amount))return null;
    ps.forEach(function(v){totals[expenseKind(v)]+=num(v.amount);});
    return totals;
  }
  function entries(txs,records) {
    var map=new Map(records.filter(function(r){return r.kind==="transaction";}).map(function(r){return [String(r.transaction_id),r.payload||{}];}));
    var batch=records.filter(function(r){return r.kind==="batch";});
    return txs.filter(function(t){return t.scope==="mine"&&(t.status==="confirmed"||t.status==="refunded");}).flatMap(function(t){
      return parts(t,map.get(String(t.id))).map(function(p){
        var k=key(t.id,p.id), payments=[], applications=[];
        if(num(p.received)>0)payments.push({date:p.receivedDate||"",amount:num(p.received),batch:"legacy"});
        if(p.submittedDate)applications.push({date:p.submittedDate,batch:"legacy"});
        batch.forEach(function(r){var b=r.payload||{};(b.items||[]).filter(function(i){return i.key===k;}).forEach(function(i){
          if(b.type==="payment")payments.push({date:b.date,amount:num(i.amount),batch:r.id});
          if(b.type==="application")applications.push({date:b.date,batch:r.id,amount:num(i.amount)});
        });});
        var received=sum(payments,function(x){return x.amount;}), expected=p.activity&&p.activity!=="none"?Math.max(0,num(p.expected)):0;
        var remaining=Math.max(0,expected-received), rejected=p.status==="rejected";
        var status=rejected?"rejected":expected>0&&remaining===0?"paid":received>0?"partial":applications.length||p.status==="submitted"?"submitted":"unsubmitted";
        return {key:k,t:t,p:p,date:p.expenseDate||t.date,paidDate:p.paidDate||t.date,expected:expected,received:received,remaining:rejected?0:remaining,payments:payments,applications:applications,status:status,valid:sum(parts(t,map.get(String(t.id))),function(x){return x.amount;})===num(t.amount)};
      });
    });
  }
  function expense(x) {
    if(!x.valid||x.p.tax!=="business"||x.p.activity==="review"||x.p.activity==="advance")return 0;
    return Math.round(num(x.p.amount)*num(x.p.percent)/100);
  }
  function advance(x) {return x.valid&&x.p.tax==="advance"&&x.p.activity==="advance"&&x.status!=="rejected"?Math.min(Math.max(0,num(x.p.amount)),x.expected):0;}
  // Income reimbursements are identified by the saved type or explicit receipt title.
  function incomeType(p) {
    p=p||{};
    return p.type==="advance"||/活動経費|立替金/.test(String(p.title||""))?"advance":p.type;
  }
  function advanceIncomeRows(records) {
    return records.filter(function(r){return r.kind==="income"&&incomeType(r.payload)==="advance"&&r.payload.paymentStatus!=="planned"&&incomeCash(r.payload)>0;});
  }
  var deductionKinds={furusato:"ふるさと納税",pension:"国民年金",health:"国民健康保険",medical:"医療費",life:"生命保険",ideco:"iDeCo"};
  function deductionRows(records,y) {
    return records.filter(function(r){var v=r.payload||{};return r.kind==="document"&&Object.prototype.hasOwnProperty.call(deductionKinds,v.deductionKind)&&(!y||year(v.date)===y);});
  }
  function deductionLinkValid(t,records,id,amount) {
    if(!t||t.scope!=="mine"||t.status!=="confirmed"||num(t.amount)!==amount||amount<=0)return false;
    if(deductionRows(records).some(function(r){return r.id!==id&&String(r.payload.tx_id||"")===String(t.id);}))return false;
    var tr=records.find(function(r){return r.kind==="transaction"&&String(r.transaction_id)===String(t.id);});
    return parts(t,tr&&tr.payload).every(function(p){return expenseKind(p)==="private"&&(!p.activity||p.activity==="none")&&p.tax!=="business"&&p.tax!=="advance";});
  }
  function deductionSummary(records,y) {
    var rows=deductionRows(records,y), totals={},count=0,verified=0;
    Object.keys(deductionKinds).forEach(function(k){totals[k]=0;});
    rows.forEach(function(r){var v=r.payload;totals[v.deductionKind]+=num(v.amount);if(v.deductionKind==="furusato"){count++;if(v.filename||v.certificate==="saved")verified++;}});
    return {rows:rows,totals:totals,donations:count,verified:verified,medicalReimbursement:sum(rows.filter(function(r){return r.payload.deductionKind==="medical";}),function(r){return r.payload.reimbursement;})};
  }
  function annual(xs,records,y) {
    var before=y+"-01-01", opening=0,added=0,settled=0,subsidies={business:0,salary:0,misc:0,other:0,review:0},unresolved=0;
    var own=xs.filter(function(x){return year(x.date)===y;});
    xs.forEach(function(x){
      var a=advance(x);
      if(a&&x.paidDate&&x.paidDate<before)opening+=a;
      if(a&&year(x.paidDate)===y)added+=a;
      x.payments.forEach(function(p){
        if(a&&p.date&&p.date<before)opening-=p.amount;
        if(a&&year(p.date)===y)settled+=p.amount;
        if(x.valid&&x.p.activity==="subsidy"&&year(p.date)===y){var k=x.p.subsidyType;subsidies[Object.prototype.hasOwnProperty.call(subsidies,k)?k:"review"]+=p.amount;}
        if(!p.date&&(a||x.p.activity==="subsidy"))unresolved+=p.amount;
      });
    });
    // Standalone income receipts are settlements, not taxable income. Use actual
    // receipt dates/amounts; prior-year receipts reduce the opening balance.
    var advanceIncomes=advanceIncomeRows(records);
    advanceIncomes.forEach(function(r){
      var p=r.payload, amount=incomeCash(p);
      if(p.date<before)opening-=amount;
      if(year(p.date)===y)settled+=amount;
    });
    var incomes=records.filter(function(r){return r.kind==="income"&&incomeType(r.payload)!=="advance"&&year((r.payload||{}).accrualDate||(r.payload||{}).date)===y;});
    var biz=sum(incomes.filter(function(r){return r.payload.type==="business";}),function(r){return r.payload.amount;});
    var deductions={social:0,medical:0,other:0}, accounts={};
    var linkedDeductions=new Set(deductionRows(records).filter(function(r){return r.payload.tx_id!=null&&r.payload.tx_id!=="";}).map(function(r){return String(r.payload.tx_id);}));
    own.forEach(function(x){if(x.valid&&!linkedDeductions.has(String(x.t.id))&&Object.prototype.hasOwnProperty.call(deductions,x.p.tax)&&year(x.paidDate)===y)deductions[x.p.tax]+=num(x.p.amount);var a=expense(x);if(a)accounts[x.p.account||"未設定"]=(accounts[x.p.account||"未設定"]||0)+a;});
    // Deductions follow payment dates, including December expenses paid in January.
    xs.filter(function(x){return year(x.date)!==y&&year(x.paidDate)===y&&x.valid;}).forEach(function(x){if(!linkedDeductions.has(String(x.t.id))&&Object.prototype.hasOwnProperty.call(deductions,x.p.tax))deductions[x.p.tax]+=num(x.p.amount);});
    var exp=sum(own,expense),subsidy=subsidies.business;
    return {opening:opening,added:added,settled:settled,closing:opening+added-settled,subsidy:subsidy,subsidies:subsidies,biz:biz,expense:exp,profit:biz+subsidy-exp,deductions:deductions,accounts:accounts,unresolved:unresolved,incomes:incomes,advanceIncomes:advanceIncomes.filter(function(r){return year(r.payload.date)===y;})};
  }
  function validateParts(amount,ps,oldEntries){
    if(!ps.length||sum(ps,function(p){return p.amount;})!==num(amount))throw Error("用途別の合計を元明細の金額と一致させてください。");
    var ids=new Set();
    ps.forEach(function(p){
      if(!p.id||ids.has(p.id))throw Error("用途の識別子が重複しています。");ids.add(p.id);
      if(!Number.isSafeInteger(p.amount)||p.amount===0||Math.sign(p.amount)!==Math.sign(num(amount)))throw Error("用途別金額を正しく入力してください。");
      if(!Number.isSafeInteger(p.expected)||p.expected<0||p.expected>Math.max(0,p.amount))throw Error("申請予定額は用途別金額以下にしてください。");
      if(p.activity==="none"&&p.expected)throw Error("活動経費対象外には申請額を登録できません。");
      if(p.tax==="advance"&&(p.activity!=="advance"||p.expected!==p.amount))throw Error("税務上の立替金は精算対象額と同額に分けて登録してください。");
      if(p.activity==="advance"&&p.tax==="business")throw Error("立替精算と事業経費は分けてください。");
      if(p.percent<0||p.percent>100||!Number.isFinite(p.percent))throw Error("事業利用割合は0〜100%です。");
      if(p.tax==="business"&&p.percent!==100&&!String(p.memo||"").trim())throw Error("家事按分の根拠を入力してください。");
      var old=(oldEntries||[]).find(function(x){return x.p.id===p.id;});
      if(old&&old.received>p.expected)throw Error("入金済額より申請予定額を小さくできません。");
      if(old&&old.applications.some(function(a){return num(a.amount)>p.expected;}))throw Error("登録済申請額より申請予定額を小さくできません。");
      if(old&&old.payments.some(function(z){return z.batch!=="legacy";})&&p.activity==="none")throw Error("入金履歴のある用途は対象外にできません。");
      if(old&&old.received>0&&p.status==="rejected")throw Error("入金済みの用途を却下にはできません。先に入金記録を修正してください。");
    });
    (oldEntries||[]).forEach(function(x){if((x.payments.length||x.applications.length)&&!ids.has(x.p.id))throw Error("申請・入金履歴のある用途は削除できません。");});
  }
  function validateBatch(items,xs,type,date){
    if(!year(date)||!items.length)throw Error("日付と対象明細を入力してください。");
    var used=new Set();
    items.forEach(function(i){
      var x=xs.find(function(x){return x.key===i.key;});
      if(!x||!x.valid||x.status==="rejected"||used.has(i.key))throw Error("対象明細を確認してください。");used.add(i.key);
      var max=type==="payment"?x.remaining:x.expected;
      if(type==="payment"&&x.paidDate&&date<x.paidDate)throw Error("精算入金日は支払日以降を指定してください。");
      if(!Number.isSafeInteger(i.amount)||i.amount<=0||i.amount>max)throw Error("申請額・入金額が対象明細の上限を超えています。");
    });
  }
  function months(start,end){
    var a=[];if(!/^\d{4}-\d{2}$/.test(start||"")||!/^\d{4}-\d{2}$/.test(end||""))return a;
    var y=Number(start.slice(0,4)),m=Number(start.slice(5));if(m<1||m>12)return a;
    while(a.length<1200){var k=y+"-"+String(m).padStart(2,"0");if(k>end)break;a.push(k);if(++m>12){m=1;y++;}}
    return a;
  }
  function plannedDate(m,day){var y=Number(m.slice(0,4)),mo=Number(m.slice(5));return m+"-"+String(Math.min(Math.max(1,num(day)),new Date(y,mo,0).getDate())).padStart(2,"0");}
  function matches(t,r,m){return t.scope==="mine"&&String(t.date||"").slice(0,7)===m&&String(t.merchant_name||"").trim()===String(r.title||"").trim()&&num(t.amount)===num(r.amount);}
  // A fixed monthly claim is a budget commitment, not a new bank/card expense.
  // Any already classified activity amount in the exact fee category reduces the
  // outstanding claim forecast, so it never counts twice in the activity budget.
  function fixedActivityClaims(records,xs,start,end) {
    var planned=[], covered=new Map();
    xs.forEach(function(x){
      if(!x.valid||x.status==="rejected"||expenseKind(x.p)!=="activity"||!x.p.activity||x.p.activity==="none")return;
      var category=String(x.p.activityCategory||"").trim(), month=String(x.date||"").slice(0,7);
      if(!category||!month)return;
      var k=month+":"+category;
      covered.set(k,(covered.get(k)||0)+Math.max(0,num(x.expected)));
    });
    var fixed=records.filter(function(r){return r.kind==="recurring"&&(r.payload||{}).type==="activityFixed";});
    months(start,end).forEach(function(m){
      fixed.forEach(function(r){
        var v=r.payload||{},amount=num(v.amount),category=String(v.activityCategory||v.title||"").trim();
        if(!category||!/^\d{4}-\d{2}$/.test(v.start||"")||m<v.start||v.end&&m>v.end||!Number.isSafeInteger(amount)||amount<=0)return;
        var key=m+":"+category,matched=Math.min(amount,covered.get(key)||0);
        covered.set(key,(covered.get(key)||0)-matched);
        planned.push({id:r.id,month:m,date:plannedDate(m,31),title:v.title||category,category:category,amount:amount,matched:matched,remaining:amount-matched,memo:v.memo||""});
      });
    });
    return planned;
  }
  // Use the same eligible activity rows and deduplicated fixed claims for both
  // the month-to-date fiscal total and the full-year planning forecast.
  function activityBudgetSummary(xs,records,y,asOfMonth,category) {
    var start=y+"-04",end=(y+1)+"-03";
    var actual=xs.filter(function(x){return x.valid&&x.status!=="rejected"&&expenseKind(x.p)==="activity"&&x.p.activity&&x.p.activity!=="none"&&fiscal(x.date)===y&&(category==null||x.p.activityCategory===category);});
    var fixed=fixedActivityClaims(records,xs,start,end).filter(function(x){return category==null||x.category===category;});
    var actualThrough=actual.filter(function(x){return String(x.date).slice(0,7)<=asOfMonth;});
    var fixedThrough=fixed.filter(function(x){return x.month<=asOfMonth;});
    var cumulative=sum(actualThrough,function(x){return x.expected;})+sum(fixedThrough,function(x){return x.remaining;});
    var forecast=sum(actual,function(x){return x.expected;})+sum(fixed,function(x){return x.remaining;});
    return {cumulative:cumulative,forecast:forecast,future:forecast-cumulative,fixed:fixed};
  }
  function incomeCash(p) {
    p=p||{};
    if(!year(p.date))return 0;
    if(p.cashAmount!=null&&p.cashAmount!=="")return Math.max(0,num(p.cashAmount));
    return Math.max(0,num(p.amount)-num(p.withholding));
  }
  // Same dated legacy settlement payments in the cash summary and income detail.
  function cashSettlementRows(txs,records,m) {
    return entries(txs,records).filter(function(x){return x.valid&&x.p.purpose!=="advance"&&x.p.activity&&x.p.activity!=="none";}).flatMap(function(x){
      return x.payments.filter(function(payment){return year(payment.date)&&String(payment.date).slice(0,7)===m;}).map(function(payment){
        return {title:x.t.merchant_name||"活動経費",date:payment.date,amount:payment.amount};
      });
    });
  }
  function cashSummary(txs,records,m) {
    var inMonth=function(d){return year(d)&&String(d).slice(0,7)===m;};
    var incomeRecords=records.filter(function(r){return r.kind==="income"&&inMonth((r.payload||{}).date);});
    var income=sum(incomeRecords.filter(function(r){return incomeType(r.payload)!=="advance";}),function(r){return incomeCash(r.payload);});
    var expense=sum(txs.filter(function(t){return t.scope==="mine"&&(t.status==="confirmed"||t.status==="refunded")&&inMonth(t.date);}),function(t){return t.amount;});
    // Preserve tax distinctions; the UI combines actual income and reimbursements.
    var reimbursements=sum(incomeRecords.filter(function(r){return incomeType(r.payload)==="advance";}),function(r){return incomeCash(r.payload);})+sum(cashSettlementRows(txs,records,m),function(payment){return payment.amount;});
    return {income:income,expense:expense,reimbursements:reimbursements,balance:income+reimbursements-expense,incomeCount:incomeRecords.length};
  }
  return {deductionKinds:deductionKinds,deductionRows:deductionRows,deductionSummary:deductionSummary,deductionLinkValid:deductionLinkValid,expenseKinds:expenseKinds,expenseKind:expenseKind,expenseBreakdown:expenseBreakdown,incomeType:incomeType,activityBudgetSummary:activityBudgetSummary,fixedActivityClaims:fixedActivityClaims,incomeCash:incomeCash,cashSummary:cashSummary,cashSettlementRows:cashSettlementRows,num:num,sum:sum,year:year,fiscal:fiscal,key:key,parts:parts,entries:entries,expense:expense,advance:advance,annual:annual,validateParts:validateParts,validateBatch:validateBatch,months:months,plannedDate:plannedDate,matches:matches};
});

