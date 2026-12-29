/* Personal workspace; loaded only for the personal ledger. */
(function(){
"use strict";
if(!window.KAKEIBO_PERSONAL_MODE)return;
var C=window.PersonalBusinessCore, n=C.num, sum=C.sum, year=C.year;
var root=document.createElement("div"), dialog=document.createElement("dialog"), incomeLedger=document.createElement("dialog");
root.id="personalFinance";dialog.id="personalFinanceDialog";incomeLedger.id="personalIncomeLedger";
incomeLedger.setAttribute("aria-labelledby","pfIncomeTitle");
document.querySelector('[data-screen="money"]').appendChild(root);document.body.appendChild(dialog);document.body.appendChild(incomeLedger);
document.querySelector('[data-go="money"] small').textContent="事業管理";
var txs=[], records=[], categories=[], entryIndex=new Map(), loaded=false, loading=null, epoch=0, error="", tab="activity", month="", businessMonth=todayMonth(), homeMonth="", incomeMonth="", docQuery="", rulesBusy=false;
var today=function(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
function todayMonth(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");}
var cal=year(today()), fiscal=C.fiscal(today()), planMonth=today().slice(0,7), cashMonths=[];
var tax={private:"生活費",business:"事業経費",social:"社会保険料控除候補",medical:"医療費控除候補",other:"その他所得控除候補",advance:"立替金",excluded:"集計対象外",review:"要確認"};
var activity={none:"精算対象外",review:"精算対象・方式未確認",advance:"立替精算",subsidy:"経費補助"};
var statuses={unsubmitted:"未申請",submitted:"申請済",partial:"一部入金",paid:"精算済",rejected:"却下"};
var incomes={business:"事業所得",salary:"給与所得",misc:"雑所得",other:"その他・要確認"};
var incomeKinds=Object.assign({},incomes,{advance:"立替金"});
var receipts={missing:"未取得",saved:"別途保存済",notneeded:"不要"};
var accounts=["旅費交通費","通信費","消耗品費","新聞図書費","地代家賃","水道光熱費","広告宣伝費","支払手数料","荷造運賃","外注工賃","雑費"];
function e(v){return String(v==null?"":v).replace(/[&<>"']/g,function(x){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x];});}
function yen(v){return "¥"+Math.round(n(v)).toLocaleString("ja-JP");}
function db(){if(!window.kakeiboDb.hasPersonalUnlock())throw Error("個人用家計簿の再認証が必要です。");return window.kakeiboDb.client.from("personal_finance_records");}
function byId(k){return records.find(function(r){return r.id===k;});}
function p(r){return r&&r.payload||{};}
function txRecord(t){return byId("tx:"+t.id);}
function ofKind(k){return records.filter(function(r){return r.kind===k;});}
function entries(){return C.entries(txs,records);}
function docsFor(t){return ofKind("document").filter(function(r){return String(p(r).tx_id)===String(t.id)&&!!p(r).filename;});}
function eligible(t){return t.scope==="mine"&&(t.status==="confirmed"||t.status==="refunded");}
function uid(){return crypto.randomUUID();}
function opts(o,v){return Object.keys(o).map(function(k){return '<option value="'+e(k)+'"'+(String(v)===k?" selected":"")+'>'+e(o[k])+'</option>';}).join("");}
function select(id,label,o,v){return '<label>'+e(label)+'<select id="'+id+'">'+opts(o,v)+'</select></label>';}
function input(id,label,type,v,attrs){return '<label>'+e(label)+'<input id="'+id+'" type="'+type+'" value="'+e(v)+'" '+(attrs||"")+'></label>';}
function val(id){return dialog.querySelector("#"+id).value;}
function num(id){return Number(val(id));}
function btn(a,l,k){return '<button type="button" class="soft-button" data-pf-action="'+a+'" data-id="'+e(k||"")+'">'+e(l)+'</button>';}
function heading(l,a){return '<div class="pf-toolbar"><h3>'+e(l)+'</h3>'+(a||"")+'</div>';}
function card(l,v){return '<div class="pf-metric"><span>'+e(l)+'</span><strong>'+yen(v)+'</strong></div>';}
function stat(l,v){return '<div class="pf-stat"><span>'+e(l)+'</span><strong>'+e(v)+'</strong></div>';}
var disclosureState={},lastRendered="";
function section(l,body){return '<details class="pf-disclosure" data-section="'+e(l)+'"'+(disclosureState[tab]&&disclosureState[tab].has(l)?" open":"")+'><summary>'+e(l)+'</summary><div class="pf-disclosure-body">'+body+'</div></details>';}
function tabLink(k,l){return btn("tab",l,k);}
function actionPair(a,b){return '<div class="pf-actions">'+a+b+'</div>';}
function grid(){return '<div class="pf-grid">'+Array.from(arguments).join("")+'</div>';}
function line(title,sub,amount,a,k){return '<button type="button" class="pf-row" data-pf-action="'+a+'" data-id="'+e(k)+'"><span><strong>'+e(title)+'</strong><small>'+e(sub)+'</small></span><b>'+e(amount)+'</b><span aria-hidden="true">›</span></button>';}
function empty(s){return '<p class="pf-note">'+e(s)+'</p>';}
function period(id,y){var o={};for(var i=2020;i<=Math.max(year(today())+1,y);i++)o[i]=i+"年";return '<select id="'+id+'" aria-label="対象年">'+opts(o,y)+'</select>';}
function monthsOptions(){var o={"":"年度全体"};C.months(fiscal+"-04",(fiscal+1)+"-03").forEach(function(m){o[m]=m;});return o;}
function txLine(t,x){var totals=expenseBreakdown(t);var labels=x?[C.expenseKinds[C.expenseKind(x.p)]]:totals?Object.keys(C.expenseKinds).filter(function(k){return totals[k]!==0;}).map(function(k){return C.expenseKinds[k];}):["要確認"];return line(t.merchant_name||"利用先不明",t.date+" ・ "+(labels.join("、")||"生活費")+(docsFor(t).length?" ・ 証憑あり":""),yen(x?x.p.amount:t.amount),"tx",t.id);}
function activityRows(xs){return xs.filter(function(x){return C.expenseKind(x.p)==="activity"&&C.fiscal(x.date)===fiscal;});}
function incomeLine(r){var v=p(r);return line(v.title,(v.accrualDate||v.date||"")+" ・ "+(incomes[v.type]||"要確認")+" ・ "+(v.project||"事業未設定"),v.grossUnknown?"総額未確認":yen(v.amount),"income",r.id);}
function cashValue(label,value,cls,action){
 var tag=action?"button":"div";
 return '<'+tag+(action?' type="button" data-pf-action="'+action+'"':'')+' class="pf-cash-value '+(cls||"")+'"><span>'+e(label)+'</span><strong>'+e(yen(value))+'</strong>'+(action?'<i aria-hidden="true">›</i>':"")+'</'+tag+'>';
}
function incomePaymentStatus(v,asOf){
 if(!year(v.date))return "unpaid";
 return v.date>asOf||v.paymentStatus==="planned"?"planned":"paid";
}
function monthHasPending(m){
 return m>todayMonth()||ofKind("income").some(function(r){var v=p(r);return String(v.date||"").slice(0,7)===m&&incomePaymentStatus(v,today())==="planned";});
}
function incomeDuplicateCandidates(rows,k,candidate){
 var m=String(candidate.date||candidate.accrualDate||"").slice(0,7),amount=C.incomeCash(candidate);
 var group=function(v){var t=C.incomeType(v);return t==="salary"||t==="business"?"earnings":t;};
 var normalize=function(v){return String(v||"").normalize("NFKC").replace(/\s/g,"").toLowerCase();};
 return rows.filter(function(r){
   var v=p(r);
   if(r.id===k||String(v.date||v.accrualDate||"").slice(0,7)!==m)return false;
   var activityLike=function(x){return /活動(費|経費)/.test(normalize(x.title));};
   return normalize(v.title)===normalize(candidate.title)||(amount>0&&C.incomeCash(v)===amount&&group(v)===group(candidate))||(group(v)==="advance"&&group(candidate)==="advance"&&activityLike(v)&&activityLike(candidate));
 });
}
function cashGrid(a,planned,future){
 return '<div class="pf-cash-grid">'+cashValue(future?"収入（予定）":planned?"収入（予定含む）":"収入（入金額）",a.income+a.reimbursements)+cashValue("支出（利用日）",a.expense)+cashValue(planned?"収支見込み":"収支差額",a.balance,a.balance<0?"is-negative":"is-positive")+'</div>';
}
function renderIncomeLedger(){
 var el=incomeLedger, selected=incomeMonth||homeMonth||todayMonth();
 var planned=monthHasPending(selected);
 var title="収入"+(planned?"（予定）":"");
 var head='<div class="dialog-head"><h3 id="pfIncomeTitle">'+e(title)+'</h3><button type="button" data-pf-action="cash-close" aria-label="閉じる">×</button></div>';
 if(!loaded){el.innerHTML='<div class="dialog-card">'+head+empty(error||"読み込み中…")+'</div>';return;}
 var rs=ofKind("income").filter(function(r){var v=p(r);return String(v.date||v.accrualDate||"").slice(0,7)===selected;});
 var settlements=C.cashSettlementRows(txs,records,selected);
 var a=C.cashSummary(txs,records,selected);
 var count=rs.filter(function(r){return !!year(p(r).date);}).length+settlements.length;
 var rows=rs.map(function(r){
 var v=p(r),status=incomePaymentStatus(v,today()),statusLabel=status==="paid"?"入金済":status==="planned"?(v.date<today()?"入金未確認":"入金予定"):"未入金";
 var detail='<button type="button" class="pf-row" data-pf-action="cash-income" data-id="'+e(r.id)+'"><span><strong>'+e(v.title)+'</strong><small><span style="display:inline-block;white-space:nowrap">'+e(v.date||v.accrualDate||"")+'</span> <span style="display:inline-block;white-space:nowrap">'+e(statusLabel)+'</span> <span style="display:inline-block;white-space:nowrap">'+e(incomeKinds[C.incomeType(v)]||"要確認")+'</span></small></span><b>'+e(v.date?"＋"+yen(C.incomeCash(v)):"未入金")+'</b><span aria-hidden="true">›</span></button>';
 return {date:v.date||v.accrualDate||"",html:detail};
 });
 settlements.forEach(function(r){rows.push({date:r.date,html:'<div class="pf-row pf-cash-settlement"><span><strong>'+e(r.title)+'</strong><small>'+e(r.date+" ・ 精算入金（事業管理）")+'</small></span><b>＋'+yen(r.amount)+'</b></div>'});});
 rows.sort(function(a,b){return b.date.localeCompare(a.date);});
 var add='<button type="button" class="primary-button" data-pf-action="cash-income" data-online-only>＋ 収入を追加</button>';
 el.innerHTML='<div class="dialog-card pf-income-detail">'+head+
   '<label class="pf-income-month"><span>対象月</span><input type="month" id="pfIncomeMonth" value="'+e(selected)+'" aria-label="収入の対象月" required></label>'+
   '<div class="pf-income-total"><span>'+(planned?"入金済・予定 ":"入金済み ")+count+'件</span><strong>'+yen(a.income+a.reimbursements)+'</strong></div>'+
   '<div class="pf-income-breakdown">'+stat("通常の収入",yen(a.income))+stat("立替金・精算入金",yen(a.reimbursements))+'</div>'+
   '<div class="pf-income-rows">'+(rows.map(function(r){return r.html;}).join("")||empty("この月の収入は未登録です。"))+'</div>'+
   '<div class="pf-income-footer">'+add+'</div></div>';
}
function renderHomeCash(){
 var el=document.getElementById("personalFinanceHomeCash");if(!el)return;
 if(!loaded||!homeMonth){
   el.innerHTML='<div class="pf-home-cash-hero"><span>収支差額</span><strong>—</strong></div><div class="pf-home-cash-metrics">'+empty(error||"収支を読み込み中…")+'</div>';return;
 }
 var a=C.cashSummary(txs,records,homeMonth),planned=monthHasPending(homeMonth);
 el.innerHTML='<div class="pf-home-cash-hero '+(a.balance<0?"is-negative":"is-positive")+'"><span>'+(planned?"収支見込み":"収支差額")+'</span><strong>'+e((a.balance>0?"+":"")+yen(a.balance))+'</strong></div>'+
   '<div class="pf-home-cash-metrics pf-cash-grid">'+cashValue(homeMonth>todayMonth()?"収入（予定）":planned?"収入（予定含む）":"収入（入金額）",a.income+a.reimbursements,"","cash-list")+cashValue("支出（利用日）",a.expense,"","cash-expenses")+'</div>';
}
function renderIncomeAnalysis(months){
 if(Array.isArray(months))cashMonths=months.slice();
 var el=document.getElementById("personalIncomeAnalysis");if(!el)return;
 // A single month's overview belongs on Home. Analysis compares months.
 el.hidden=cashMonths.length<2;
 if(el.hidden){el.innerHTML="";return;}
 if(!loaded){el.innerHTML='<div class="pf-cash-card">'+heading("月別収支の推移")+empty(error||"収支を読み込み中…")+'</div>';return;}
 var rows=cashMonths.map(function(m){return {month:m,totals:C.cashSummary(txs,records,m)};});
 el.innerHTML='<div class="pf-cash-card">'+heading("月別収支の推移")+
   rows.map(function(row){return '<div class="pf-cash-month" data-cash-month="'+e(row.month)+'"><h4>'+e(row.month.replace("-","年")+"月")+'</h4>'+cashGrid(row.totals,monthHasPending(row.month),row.month>todayMonth())+'</div>';}).join("")+'</div>';
}
async function openCashIncome(k){
 if(navigator.onLine===false){alert("収入の登録・編集はオンラインで利用できます。");return;}
 if(!loaded)await load();
 if(!loaded){alert(error||"読み込み未完了");return;}
 if(k){if(byId(k)&&byId(k).kind==="income")editIncome(k);else alert("明細が見つかりません。再読み込みしてください。");return;}
 var selected=incomeMonth||homeMonth||todayMonth();
 var d=selected!==todayMonth()?selected+"-01":today();
 editIncome(null,{date:d,accrualDate:d});
}
function annualRows(a){return grid(card("事業収入",a.biz+a.subsidy),card("必要経費候補",a.expense),card("事業所得概算",a.profit),card("年末立替残高",a.closing));}
function reviewRows(xs){return txs.filter(eligible).filter(function(t){var z=entryIndex.get(String(t.id))||[];return year(t.date)===cal&&(!z.length||z.some(function(x){return x.p.purpose!=="advance"&&(!x.valid||!x.p.tax||x.p.tax==="review"||x.p.activity==="review"||x.p.activity==="subsidy"&&!x.p.subsidyType||x.p.activity==="advance"&&x.p.tax!=="advance"||x.p.tax!=="private"&&x.p.tax!=="excluded"&&x.p.receipt!=="saved"&&x.p.receipt!=="notneeded"&&!docsFor(t).length); }));});}
function syncHome(){
 var el=document.getElementById("personalFinanceHomeNet");if(!el)return;
 var title=document.getElementById("settlementTitle");
 if(title&&homeMonth)title.textContent=Number(homeMonth.slice(5,7))+"月の収支";
 var keys=Object.keys(C.expenseKinds), totals={activity:0,business:0,private:0,advance:0}, invalid=0;
 if(loaded&&homeMonth)txs.filter(eligible).filter(function(t){return String(t.date||"").slice(0,7)===homeMonth;}).forEach(function(t){
   var v=expenseBreakdown(t);if(!v){invalid+=n(t.amount);return;}
   keys.forEach(function(k){totals[k]+=v[k];});
 });
 el.innerHTML='<div class="pf-home-lines">'+keys.filter(function(k){return k!=="advance";}).map(function(k){return stat(C.expenseKinds[k],loaded&&homeMonth?yen(totals[k]):"—");}).join("")+(invalid?stat("要確認",yen(invalid)):"")+'</div>';
}
function expenseBreakdown(t){return C.expenseBreakdown(t,p(txRecord(t)));}

function taxPlan(){return ofKind("document").find(function(r){return p(r).taxPlanYear===cal;});}
function isDonation(t){return /ふるさと納税|フルサトノウゼイ|さとふる|ふるさとチョイス|ふるなび/i.test([t.merchant_name,t.category_name,t.memo].join(" "));}
function deductionCandidates(){return txs.filter(function(t){return year(t.date)===cal&&isDonation(t)&&C.deductionLinkValid(t,records,null,n(t.amount));});}
function deductionPanel(){
 var d=C.deductionSummary(records,cal),plan=p(taxPlan()), cap=n(plan.limit),total=d.totals.furusato;
 var h=heading("所得控除の管理",btn("deduction","＋ 登録"))+'<div class="pf-stats">'+stat("ふるさと納税の寄附額",yen(total))+stat("証明書取得",d.verified+" / "+d.donations+"件")+stat("上限額（自己設定・目安）",cap?yen(cap):"未設定")+stat("残り寄附可能額（目安）",cap?yen(Math.max(0,cap-total)):"—")+'</div>'+btn("taxPlan","上限額・申告状況を編集")+empty("申告状況："+(plan.filed?"申告済み":"未申告")+" ／ 寄附年月日で集計");
 if(cap&&total>cap)h+=empty("設定した上限目安を "+yen(total-cap)+" 超えています。");
 h+=section("ふるさと納税の明細（"+d.donations+"件）",d.rows.filter(function(r){return p(r).deductionKind==="furusato";}).map(deductionLine).join("")||empty("未登録"));
 var candidates=deductionCandidates();
 if(candidates.length)h+=section("カード明細からの寄附候補（"+candidates.length+"件）",empty("証明書の寄附日・金額を確認して登録してください。")+candidates.map(function(t){return line(t.merchant_name,t.date+" ・ 未確認",yen(t.amount),"deductionCandidate",t.id);}).join(""));
 h+=section("その他の所得控除",'<div class="pf-stats">'+Object.keys(C.deductionKinds).filter(function(k){return k!=="furusato";}).map(function(k){return stat(C.deductionKinds[k]+"（支払額）",yen(d.totals[k]));}).join("")+stat("医療費の補填額",yen(d.medicalReimbursement))+'</div>'+d.rows.filter(function(r){return p(r).deductionKind!=="furusato";}).map(deductionLine).join("")+empty("支払額を管理しています。控除額そのものではありません。")+btn("deduction","＋ 所得控除を登録"));
 return h+btn("deductionExport","所得控除CSV出力")+empty("申告用の情報は支出明細とは別に管理し、支出を追加しません。");
}
function deductionLine(r){var v=p(r),linked=txs.find(function(t){return String(t.id)===String(v.tx_id);}),valid=C.deductionLinkValid(linked,records,r.id,n(v.amount));return line(v.title,v.date+" ・ "+(v.filename||v.certificate==="saved"?"証明書あり":"証明書未取得")+(v.tx_id?(valid?" ・ 明細連携済":" ・ 明細の再確認が必要"):" ・ 明細未連携"),yen(v.amount),"deduction",r.id);}
function editTaxPlan(){
 var old=taxPlan(),v=p(old);
 form(cal+"年の申告状況",input("tpLimit","寄附上限額の目安（任意）","number",v.limit||"",'min="0" step="1"')+select("tpFiled","申告状況",{no:"未申告",yes:"申告済み"},v.filed?"yes":"no")+empty("上限額は試算結果を入力してください。自動計算は行いません。"),async function(){
 var limit=num("tpLimit");if(!Number.isSafeInteger(limit)||limit<0)throw Error("上限額を確認してください。");
 await save({id:old?old.id:uid(),kind:"document",payload:{taxPlanYear:cal,title:cal+"年 申告設定",date:cal+"-12-31",limit:limit,filed:val("tpFiled")==="yes"}});
 });
}
function editDeduction(k,txId){
 var v=p(byId(k)), t=txs.find(function(t){return String(t.id)===String(txId||v.tx_id);}), kind=v.deductionKind||"furusato";
 var links=txs.filter(function(z){return C.deductionLinkValid(z,records,k,n(z.amount));}).sort(function(a,b){return String(b.date).localeCompare(String(a.date));});
 var options={"":"紐づけなし（申告情報のみ）"};links.forEach(function(z){options[z.id]=z.date+" "+z.merchant_name+" "+yen(z.amount);});
 if(v.tx_id&&!Object.prototype.hasOwnProperty.call(options,v.tx_id))options[v.tx_id]="以前の明細（要確認）";
 form("所得控除の登録",select("tdKind","種類",C.deductionKinds,kind)+input("tdDate","寄附日・支払日（証明書の日付）","date",v.date||(t?t.date:cal===year(today())?today():cal+"-12-31"),"required")+input("tdAmount","寄附額・支払額（円）","number",v.amount||(t?t.amount:""),'required min="1" step="1"')+select("tdTx","既存の支出明細",options,t?t.id:v.tx_id||"")+input("tdTitle","自治体・支払先名","text",v.title||"","required")+input("tdAddress","寄附先の所在地（ふるさと納税）","text",v.address||"")+input("tdSite","利用サイト（任意）","text",v.site||"")+input("tdGift","返礼品（任意）","text",v.gift||"")+input("tdOrder","寄附番号・注文番号（任意）","text",v.order||"")+input("tdRefund","医療費の補填額（円）","number",v.reimbursement||0,'min="0" step="1"')+select("tdCert","証明書",{missing:"未取得",saved:"別途保存済"},v.certificate||"missing")+'<label>証明書の原本（PDF・画像、5MBまで）<input id="tdFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"></label>'+(v.filename?empty(v.filename)+'<button type="button" class="soft-button" id="tdDownload">原本を取得</button>':""),async function(){
 var kind=val("tdKind"),date=val("tdDate"),amount=num("tdAmount"),refund=kind==="medical"?num("tdRefund"):0,linked=val("tdTx"),title=val("tdTitle").trim(),order=val("tdOrder").trim();
 if(!year(date)||!title||!Number.isSafeInteger(amount)||amount<=0||!Number.isSafeInteger(refund)||refund<0||refund>amount)throw Error("日付・金額・支払先を確認してください。");
 if(linked&&!C.deductionLinkValid(txs.find(function(z){return String(z.id)===linked;}),records,k,amount))throw Error("紐づける明細の金額・用途・重複を確認してください。事業経費や立替金は対象外です。");
 if(kind==="furusato"&&order&&C.deductionRows(records).some(function(r){var x=p(r);return r.id!==k&&x.deductionKind===kind&&x.order===order&&x.title===title;}))throw Error("同じ寄附番号が登録済みです。");
 var dup=C.deductionRows(records).some(function(r){var x=p(r);return r.id!==k&&x.deductionKind===kind&&x.date===date&&x.title===title&&n(x.amount)===amount&&(!linked||!x.tx_id);});
 if(dup&&!confirm("同じ寄附・支払いの可能性があります。別の支払いとして登録しますか？"))throw Error("重複の可能性を確認してください。");
 var payload=Object.assign({},v,{deductionKind:kind,date:date,amount:amount,title:title,tx_id:linked||null,address:kind==="furusato"?val("tdAddress").trim():"",site:kind==="furusato"?val("tdSite").trim():"",gift:kind==="furusato"?val("tdGift").trim():"",order:kind==="furusato"?order:"",reimbursement:refund,certificate:val("tdCert")}),row={id:k||uid(),kind:"document",payload:payload},f=dialog.querySelector("#tdFile").files[0];
 if(f){if(!validReceipt(f))throw Error("5MB以内の対応画像またはPDFを選択してください。");payload.filename=f.name;payload.mime=f.type;row.file_data=await fileData(f);}
 await save(row);
 },k?function(){return del(k);}:null);
 function fields(){var kind=val("tdKind");["tdAddress","tdSite","tdGift","tdOrder"].forEach(function(id){dialog.querySelector("#"+id).closest("label").style.display=kind!=="furusato"?"none":"";});dialog.querySelector("#tdRefund").closest("label").style.display=kind!=="medical"?"none":"";}
 dialog.querySelector("#tdKind").onchange=fields;fields();
 dialog.querySelector("#tdTx").onchange=function(){var z=txs.find(function(t){return String(t.id)===val("tdTx");});if(z){dialog.querySelector("#tdAmount").value=z.amount;if(!k)dialog.querySelector("#tdDate").value=z.date;}};
 var file=dialog.querySelector("#tdFile"),preview=receiptPreviewHost();file.closest("label").after(preview);
 file.onchange=function(){preview.replaceChildren();if(file.files[0]&&validReceipt(file.files[0]))showReceiptPreview(preview,file.files[0]);};
 var b=dialog.querySelector("#tdDownload");if(b)b.onclick=async function(){try{var f=await readDocument(k);download(new Blob([f.bytes],{type:f.p.mime||"application/octet-stream"}),f.p.filename);}catch(err){dialog.querySelector(".pf-form-error").textContent=err.message||err;}};
}
function exportDeductions(){
 var rows=[["種類","寄附・支払日","寄附・支払先","所在地","支払額","医療費補填額","利用サイト","返礼品","寄附番号","明細ID","証明書"]];
 C.deductionRows(records,cal).forEach(function(r){var v=p(r);rows.push([C.deductionKinds[v.deductionKind],v.date,v.title,v.address,v.amount,v.reimbursement,v.site,v.gift,v.order,v.tx_id,v.filename||(v.certificate==="saved"?"別途保存済":"未取得")]);});
 csv(rows,cal+"年_所得控除");
}
function render(){
 var xs=entries();entryIndex=new Map();xs.forEach(function(x){var k=String(x.t.id);if(!entryIndex.has(k))entryIndex.set(k,[]);entryIndex.get(k).push(x);});syncHome(xs);renderHomeCash();renderIncomeLedger();renderIncomeAnalysis();if(dialog.open)return;
 if(lastRendered&&root.querySelectorAll)disclosureState[lastRendered]=new Set(Array.from(root.querySelectorAll("details[data-section][open]")).map(function(d){return d.dataset.section;}));
 var title='<div class="pf-heading"><h2>事業管理</h2></div>';
 if(!loaded){root.innerHTML=title+empty(error||"読み込み中…")+(error?btn("reload","再読み込み"):"");return;}
 var active=tab==="income"||tab==="docs"?"tax":tab;
 var tabs={activity:"活動経費",business:"事業経費",tax:"確定申告"};
 var h=title+'<div class="pf-tabs">'+Object.keys(tabs).map(function(k){return '<button type="button" data-pf-action="tab" data-id="'+k+'" aria-pressed="'+(active===k)+'">'+tabs[k]+'</button>';}).join("")+'</div>';
 if(error)h+=empty(error)+btn("reload","再読み込み");
 var a=C.annual(xs.filter(function(x){return x.p.purpose!=="advance";}),records,cal), al=activityRows(xs), review=reviewRows(xs);
 var b=ofKind("budget").filter(function(r){return n(p(r).year)===fiscal;}), overallBudget=b.find(function(r){return p(r).scope==="overall";}), categoryBudgets=b.filter(function(r){return p(r).scope!=="overall";});
 var currentMonth=today().slice(0,7), budgetSummary=C.activityBudgetSummary(xs,records,fiscal,currentMonth), expected=budgetSummary.forecast, cumulative=budgetSummary.cumulative, fixed=budgetSummary.fixed;
 var budget=overallBudget?n(p(overallBudget).amount):sum(categoryBudgets,function(r){return p(r).amount;}), hasBudget=!!overallBudget||categoryBudgets.length>0;
 if(tab==="activity"){
   var currentFixed=C.fixedActivityClaims(records,xs,currentMonth,currentMonth), monthly=sum(al.filter(function(x){return x.valid&&x.status!=="rejected"&&String(x.date).slice(0,7)===currentMonth;}),function(x){return x.expected;})+sum(currentFixed,function(x){return x.remaining;});
   var ratio=budget>0?Math.max(0,Math.min(100,cumulative/budget*100)):0;
   var remaining=function(used){return budget-used<0?'超過 '+yen(used-budget):yen(budget-used);}, budgetSection="活動経費予算の内訳";
   var budgetOpen=disclosureState[tab]&&disclosureState[tab].has(budgetSection);
   h+='<section class="pf-lead pf-budget-hero"><span>'+(fiscal===C.fiscal(today())?'今年度':fiscal+'年度')+'の活動経費予算</span><small class="pf-budget-forecast-label">年度末までの残額見込み</small><strong class="pf-budget-balance">'+(hasBudget?remaining(expected):'予算未設定')+'</strong>'+
     (hasBudget?'<div class="pf-budget-current"><span>現在の予算残額</span><b>'+remaining(cumulative)+'</b></div>':'')+
     '<details class="pf-budget-details" data-section="'+budgetSection+'"'+(budgetOpen?' open':'')+'><summary>'+(overallBudget?'内訳・予算編集':'内訳・予算登録')+'</summary><div class="pf-budget-detail-body">'+
     (budget>0?'<div class="pf-budget-track" role="progressbar" aria-label="現在の予算使用率" aria-valuenow="'+Math.round(ratio)+'" aria-valuemin="0" aria-valuemax="100"><i style="width:'+ratio+'%"></i></div>':'')+
     '<div class="pf-budget-month"><span>年度累計額（当月分まで）</span><b>'+yen(cumulative)+'</b></div>'+
     '<div class="pf-budget-month"><span>年度予算（上限）</span><b>'+(hasBudget?yen(budget):"未設定")+'</b></div>'+
     '<div class="pf-budget-month"><span>今後の計上見込み</span><b>'+yen(budgetSummary.future)+'</b></div>'+
     (fiscal===C.fiscal(today())?'<div class="pf-budget-month"><span>'+Number(currentMonth.slice(5))+'月の精算対象額</span><b>'+yen(monthly)+'</b></div>'+(currentFixed.length?'<div class="pf-budget-month"><span>うち毎月の固定請求額</span><b>'+yen(sum(currentFixed,function(x){return x.amount;}))+'</b></div>':''):'')+
     '<button type="button" class="pf-budget-setup" data-pf-action="budget"'+(overallBudget?' data-id="'+e(overallBudget.id)+'"':'')+'>'+(overallBudget?'年度予算を編集':'年度予算を登録する')+'</button></div></details></section>';
   h+='<div class="pf-actions" style="grid-template-columns:1fr"><button type="button" class="primary-button pf-primary" data-pf-action="pickActivity">＋ 活動経費を登録</button></div>';
   var fixedRows=ofKind("recurring").filter(function(r){return p(r).type==="activityFixed";});
   h+=section("毎月の固定活動経費",'<div class="pf-stats">'+stat("毎月の固定請求額",yen(sum(currentFixed,function(x){return x.amount;})))+stat("年度内の固定請求予定",yen(sum(fixed,function(x){return x.amount;})))+'</div>'+heading(currentMonth.replace("-","年")+"月",btn("fixedActivity","＋ 固定費"))+(fixedRows.map(function(r){var v=p(r),x=currentFixed.find(function(z){return z.id===r.id;});return line(v.title,x?x.date+" ・ 毎月末の請求"+(x.matched?"（明細に含まれる額 "+yen(x.matched)+"）":""):"適用期間外（"+v.start+(v.end?"〜"+v.end:"〜")+"）",yen(v.amount),"fixedActivity",r.id);}).join("")||empty("毎月の固定活動経費は未設定です。"))+empty("請求予定として活動経費・予算に自動計上します。実際の支出や入金は追加しません。"));
   h+=heading("活動経費の明細");
   var selected=xs.filter(function(x){return x.valid&&C.expenseKind(x.p)==="activity";}).slice().sort(function(a,b){return String(b.date).localeCompare(String(a.date));});
   h+=selected.map(function(x){var sub=x.t.date+(x.p.activityCategory?" ・ "+x.p.activityCategory:"");return line(x.t.merchant_name||"利用先不明",sub+receiptLabel(x.t),yen(x.p.amount),"tx",x.t.id);}).join("")||empty("活動経費の登録がありません。");
   var legacy=xs.filter(function(x){return x.p.purpose!=="advance"&&x.p.activity&&x.p.activity!=="none"&&!x.expected&&x.status!=="rejected";});if(legacy.length)h+=section("精算予定額が未設定（"+legacy.length+"件）",legacy.map(function(x){return txLine(x.t,x);}).join(""));
   var budgetBody='<div class="pf-toolbar"><strong>会計年度</strong>'+period("pfFiscal",fiscal)+'</div><div class="pf-stats">'+stat("年度累計額",yen(cumulative))+stat("登録済予算",hasBudget?yen(budget):"未設定")+stat("現在の予算残額",hasBudget?yen(budget-cumulative):"—")+stat("年度末の残額見込み",hasBudget?yen(budget-expected):"—")+'</div>'+heading("費目別予算",btn("budget","＋ 費目別予算","category"))+(categoryBudgets.map(function(r){var v=p(r),s=C.activityBudgetSummary(xs,records,fiscal,currentMonth,v.category),used=s.cumulative,pct=n(v.amount)>0?Math.max(0,Math.min(100,used/n(v.amount)*100)):0;return '<div class="pf-budget-item">'+line(v.category,"累計 "+yen(used)+" / 予算 "+yen(v.amount),yen(n(v.amount)-used),"budget",r.id)+(n(v.amount)>0?'<div class="pf-budget-item-track" aria-hidden="true"><i class="'+(used>n(v.amount)?'is-over':'')+'" style="width:'+pct+'%"></i></div>':'')+'</div>';}).join("")||empty("費目別予算は未設定"))+empty("累計は、登録した活動経費の精算対象額と当月までの固定請求額を集計しています。入金額は重複して加算しません。");
   h+=section("予算・年度別集計",budgetBody);
   h+=section("過去の申請・入金履歴",ofKind("batch").slice().sort(function(a,b){return String(p(b).date).localeCompare(String(p(a).date));}).map(function(r){var v=p(r);return line(v.title||(v.type==="payment"?"精算入金":"申請"),v.date+" ・ "+(v.items||[]).length+"件",yen(sum(v.items||[],function(i){return i.amount;})),"batch",r.id);}).join("")||empty("履歴なし"));
   h+=section("活動経費CSV出力",'<div class="pf-toolbar"><strong>対象年度</strong>'+period("pfExportFiscal",fiscal)+'</div><select id="pfActivityMonth" aria-label="対象月">'+opts(monthsOptions(),month)+'</select>'+btn("export","CSV出力"));
 }else if(tab==="business"){
   var direct=xs.filter(function(x){return x.valid&&C.expenseKind(x.p)==="business";});
   var monthlyBiz=direct.filter(function(x){return String(x.t.date).slice(0,7)===businessMonth;}).sort(function(a,b){return String(b.date).localeCompare(String(a.date));});
   var annualBiz=direct.filter(function(x){return String(x.t.date).slice(0,4)===businessMonth.slice(0,4);});
   h+='<div class="pf-toolbar"><strong>対象月</strong><input id="pfBusinessMonth" type="month" value="'+e(businessMonth)+'" aria-label="事業経費の対象月"></div><section class="pf-lead"><span>'+Number(businessMonth.slice(5))+'月の事業経費</span><strong>'+yen(sum(monthlyBiz,function(x){return x.p.amount;}))+'</strong></section><div class="pf-stats">'+stat(businessMonth.slice(0,4)+"年の事業経費",yen(sum(annualBiz,function(x){return x.p.amount;})))+'</div>';
   h+='<div class="pf-actions" style="grid-template-columns:1fr"><button type="button" class="primary-button pf-primary" data-pf-action="pick">＋ 事業経費を登録</button></div>';
   h+=heading("費目別内訳")+ (Array.from(new Set(monthlyBiz.map(function(x){return x.p.account||"未設定";}))).map(function(k){return stat(k,yen(sum(monthlyBiz.filter(function(x){return (x.p.account||"未設定")===k;}),function(x){return x.p.amount;})));}).join("")||empty("経費未登録"));
   h+=heading("事業経費の明細")+(monthlyBiz.map(function(x){return line(x.t.merchant_name||"利用先不明",x.t.date+" ・ "+(x.p.account||"未設定")+receiptLabel(x.t),yen(x.p.amount),"tx",x.t.id);}).join("")||empty("経費未登録"));
   h+=section("毎月の予定・固定費設定",heading("毎月の予定",btn("recurring","＋ 固定費・収入設定"))+'<div class="pf-toolbar"><input type="month" id="pfPlanMonth" aria-label="予定月" value="'+e(planMonth)+'"></div>'+recurringList());
   h+=section("自動仕分けルール",btn("pick","明細からルールを登録")+(ofKind("rule").map(function(r){return line(p(r).merchant,"同じ利用先・金額の新規確定明細",yen(p(r).amount),"rule",r.id);}).join("")||empty("登録なし")));
 }else if(tab==="tax"){
   h+='<div class="pf-toolbar"><strong>対象年（1〜12月）</strong>'+period("pfCalendar",cal)+'</div><section class="pf-lead"><span>事業所得（概算）</span><strong>'+yen(a.profit)+'</strong><small>登録済み・税務区分が確定した分</small></section><div class="pf-stats">'+stat("事業収入",yen(a.biz+a.subsidy))+stat("必要経費",yen(a.expense))+'</div>';
   h+=actionPair(btn("income","＋ 収入を登録"),btn("pick","支出を仕分け"));
    var unknownGross=a.incomes.filter(function(r){return p(r).grossUnknown;});if(unknownGross.length)h+=empty("報酬総額未確認の収入 "+unknownGross.length+"件は、総額・所得概算に含めていません。収入・経費一覧から確認してください。");
   h+=section("立替金台帳",'<div class="pf-stats">'+stat("年初残高",yen(a.opening))+stat("年間立替額",yen(a.added))+stat("年間精算額",yen(a.settled))+stat("年末残高",yen(a.closing))+'</div>'+empty("収入に登録した活動経費・立替金も入金日で精算額に集計します。")+(a.unresolved?empty("入金日未登録 "+yen(a.unresolved)):""));
   var unconfirmed=xs.filter(function(x){return x.valid&&year(x.date)===cal&&x.p.activity&&x.p.activity!=="none"&&(x.p.tax==="review"||x.p.activity==="review"||x.p.activity==="advance"&&x.p.tax!=="advance"||x.p.activity==="subsidy"&&!x.p.subsidyType);});
   if(unconfirmed.length){h+=empty("税務区分未確定の精算予定額 "+yen(sum(unconfirmed,function(x){return x.expected;}))+" は申告集計に含めていません。");h+=section("税務区分未確定の活動経費（"+unconfirmed.length+"件）",unconfirmed.map(function(x){return txLine(x.t,x);}).join(""));}
   h+=deductionPanel();
   h+=section("未連携の所得控除候補",'<div class="pf-stats">'+stat("社会保険料",yen(a.deductions.social))+stat("医療費（控除計算前）",yen(a.deductions.medical))+stat("その他所得控除",yen(a.deductions.other))+'</div>');
   h+=section("所得区分別収入",'<div class="pf-stats">'+Object.keys(incomes).map(function(k){return stat(incomes[k],yen(sum(a.incomes.filter(function(r){return p(r).type===k;}),function(r){return p(r).amount;})+n(a.subsidies[k])));}).join("")+'</div>'+(a.subsidies.review?empty("所得区分未確定の補助収入 "+yen(a.subsidies.review)):""));
   h+=section("確認が必要な明細（"+review.length+"件）",review.map(function(t){return txLine(t);}).join("")||empty("対象なし"));
   h+=heading("明細・書類")+actionPair(tabLink("income","収入・経費一覧"),tabLink("docs","領収書・証明書"));
   h+=section("CSV出力",btn("export","年間明細CSV")+" "+btn("ledger","立替金台帳CSV")+" "+btn("summary","年間集計CSV"));
 }else if(tab==="income"){
   h+=heading("収入・経費一覧",tabLink("tax","確定申告へ"))+'<div class="pf-toolbar"><strong>対象年</strong>'+period("pfCalendar",cal)+'</div><div class="pf-stats">'+stat("事業収入",yen(a.biz+a.subsidy))+stat("必要経費",yen(a.expense))+stat("事業所得（概算）",yen(a.profit))+'</div>'+heading("収入",btn("income","＋ 収入"))+(a.incomes.map(incomeLine).join("")||empty("収入未登録"));
   h+=heading("事業経費",btn("pick","＋ 明細"))+(xs.filter(function(x){return year(x.date)===cal&&x.p.tax==="business";}).map(function(x){return txLine(x.t,x);}).join("")||empty("経費未登録"));
   h+=section("勘定科目別",'<div class="pf-stats">'+Object.keys(a.accounts).sort().map(function(k){return stat(k,yen(a.accounts[k]));}).join("")+'</div>');
   var projects=Array.from(new Set(a.incomes.map(function(r){return p(r).project||"未設定";}).concat(xs.filter(function(x){return year(x.date)===cal&&C.expense(x);}).map(function(x){return x.p.project||"未設定";}))));
   h+=section("事業別（概算）",projects.map(function(k){return '<p class="pf-note">'+e(k)+"　収入 "+yen(sum(a.incomes.filter(function(r){return p(r).type==="business"&&(p(r).project||"未設定")===k;}),function(r){return p(r).amount;}))+" ／ 経費 "+yen(sum(xs.filter(function(x){return year(x.date)===cal&&(x.p.project||"未設定")===k;}),C.expense))+'</p>';}).join("")||empty("登録なし"));
 }else if(tab==="docs"){
   h+=heading("領収書・証明書",btn("document","＋ 書類"))+'<div class="pf-toolbar"><input id="pfDocSearch" type="search" placeholder="書類名・日付・ファイル名" value="'+e(docQuery)+'"></div><div id="pfDocList">'+docList()+'</div>';
   h+=section("証憑未登録",xs.filter(function(x){return year(x.date)===cal&&x.p.purpose!=="advance"&&x.p.tax!=="private"&&x.p.tax!=="excluded"&&x.p.receipt!=="saved"&&x.p.receipt!=="notneeded"&&!docsFor(x.t).length;}).map(function(x){return txLine(x.t,x);}).join("")||empty("対象なし"));
   h+=section("一括出力",btn("zip","原本一括ZIP出力"));
 }
 root.innerHTML=h;lastRendered=tab;
}
async function load(){
 if(loading)return loading;var gen=epoch;
 loading=(async function(){
  try{var all=[],from=0;while(true){var r=await db().select("id,kind,transaction_id,payload,updated_at").order("id").range(from,from+499);if(r.error)throw r.error;all=all.concat(r.data||[]);if((r.data||[]).length<500)break;from+=500;}if(gen!==epoch)return;records=all;loaded=true;error="";}
  catch(err){if(gen===epoch)error="事業管理の読み込みに失敗: "+(err.message||err);}
  finally{if(gen===epoch){loading=null;render();if(loaded){document.dispatchEvent(new Event("personal-finance-updated"));applyRules();}}}
 })();return loading;
}
async function save(row){
 var gen=epoch;row.updated_at=new Date().toISOString();var old=byId(row.id);
 var q=old?db().update(row).eq("id",row.id).eq("updated_at",old.updated_at):db().insert(row);
 var r=await q.select("id,kind,transaction_id,payload,updated_at").single();if(r.error)throw r.error;
 if(gen!==epoch)throw Error("再認証してください。");
 records=records.filter(function(x){return x.id!==r.data.id;}).concat(r.data);document.dispatchEvent(new Event("personal-finance-updated"));return r.data;
}
async function del(k){var old=byId(k);if(!old)return;var r=await db().delete().eq("id",k).eq("updated_at",old.updated_at).select("id");if(r.error)throw r.error;if(!r.data||!r.data.length)throw Error("削除を確認できませんでした。");records=records.filter(function(x){return x.id!==k;});document.dispatchEvent(new Event("personal-finance-updated"));}
function showSaved(message){
 var notice=document.getElementById("pfSavedNotice");
 if(!notice){notice=document.createElement("div");notice.id="pfSavedNotice";notice.setAttribute("role","status");notice.setAttribute("aria-live","polite");document.body.appendChild(notice);}
 notice.textContent=message;notice.hidden=false;
 clearTimeout(showSaved.timer);showSaved.timer=setTimeout(function(){notice.hidden=true;},5000);
}
function form(title,body,onSave,onRemove){
 if(dialog.open)dialog.close();
 dialog.innerHTML='<form class="dialog-card pf-form"><div class="dialog-head"><h3>'+e(title)+'</h3><button type="button" data-close aria-label="閉じる">×</button></div><div class="pf-form-body">'+body+'</div><div class="pf-form-footer"><p class="pf-form-error" role="alert"></p><div class="pf-form-actions"><button type="submit" class="primary-button">保存</button>'+(onRemove?'<button type="button" class="soft-button" data-remove>削除</button>':"")+'</div></div></form>';
 dialog.querySelector("[data-close]").onclick=function(){dialog.close();render();};
 var submit=dialog.querySelector('[type="submit"]'), close=dialog.querySelector("[data-close]");
 var saving=false;dialog.oncancel=function(ev){if(saving)ev.preventDefault();};
 function fail(err){dialog.querySelector(".pf-form-error").textContent="保存できませんでした： "+(err.message||err);submit.disabled=false;submit.textContent="保存";close.disabled=false;saving=false;}
 dialog.querySelector("form").onsubmit=async function(ev){ev.preventDefault();if(saving)return;saving=true;submit.disabled=true;close.disabled=true;submit.textContent="保存中…";dialog.querySelector(".pf-form-error").textContent="";try{var message=await onSave();saving=false;dialog.close();render();showSaved(typeof message==="string"?message:"保存しました");}catch(err){fail(err);}};
 if(onRemove)dialog.querySelector("[data-remove]").onclick=async function(){if(!confirm("登録を削除しますか？"))return;try{await onRemove();dialog.close();render();}catch(err){fail(err);}};
 dialog.showModal();
}
function defaultPart(t){return {id:uid(),amount:n(t.amount),activity:"none",tax:"review",expected:0,received:0,percent:100,status:"unsubmitted",receipt:"missing",project:"",memo:"",account:"",expenseDate:t.date,paidDate:t.date};}
function partFields(v,i){
 var k="p"+i;
 return '<section class="pf-edit-section" data-part="'+e(v.id)+'"><h4>用途 '+(i+1)+'</h4>'+
 select(k+"kind","支出の区分",{private:"生活費",business:"事業経費",activity:"活動経費",advance:"立替金"},C.expenseKind(v))+
 '<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end">'+input(k+"amount","対象金額（円）","number",v.amount,'step="1" required')+'<button type="button" class="soft-button" data-full-part="'+i+'">全額</button></div>'+
 input(k+"memo","備考（任意）","text",v.memo||"")+
 '<details class="pf-disclosure pf-form-details"><summary>詳細設定</summary><div class="pf-disclosure-body">'+
 select(k+"activity","精算の扱い",activity,v.activity||"none")+
 input(k+"expected","返ってくる予定額（円）","number",v.expected||0,'min="0" step="1" required')+
 input(k+"category","活動費目","text",v.activityCategory||"")+
 select(k+"tax","税務上の扱い",tax,v.tax||"review")+
 input(k+"account","勘定科目","text",v.account||"",'list="pfAccounts"')+
 input(k+"percent","事業利用割合（%）","number",v.percent==null?100:v.percent,'min="0" max="100" step="1" required')+
 select(k+"subsidy","補助収入の所得区分",Object.assign({"":"要確認"},incomes),v.subsidyType||"")+
 select(k+"status","申請状況",{unsubmitted:"未申請",submitted:"申請済",paid:"精算済（旧記録）",partial:"一部入金（旧記録）",rejected:"却下"},v.status||"unsubmitted")+
 input(k+"submitted","申請日","date",v.submittedDate||"")+
 input(k+"received","個別入金額（円）","number",v.received||0,'min="0" step="1" required')+
 input(k+"receivedDate","個別入金日","date",v.receivedDate||"")+
 input(k+"project","事業名","text",v.project||"")+
 input(k+"expenseDate","発生日","date",v.expenseDate||"",'required')+
 input(k+"paidDate","支払日","date",v.paidDate||"")+
 select(k+"receipt","領収書",receipts,v.receipt||"missing")+
 '</div></details><button type="button" class="soft-button" data-remove-part="'+i+'">この用途を削除</button></section>';
}
function readParts(ps){return ps.map(function(v,i){var k="p"+i;return Object.assign({},v,{amount:num(k+"amount"),purpose:val(k+"kind"),tax:val(k+"tax"),activity:val(k+"activity"),expected:num(k+"expected"),activityCategory:val(k+"category"),subsidyType:val(k+"subsidy"),status:val(k+"status"),submittedDate:val(k+"submitted"),received:num(k+"received"),receivedDate:val(k+"receivedDate"),project:val(k+"project"),account:val(k+"account"),percent:num(k+"percent"),expenseDate:val(k+"expenseDate"),paidDate:val(k+"paidDate"),receipt:val(k+"receipt"),memo:val(k+"memo")});});}
function receiptLabel(t){
 var count=docsFor(t).length;
 return count?" ・ 領収書 "+count+"件":"";
}
dialog.addEventListener("close",function(){
 if(!dialog.open)dialog.querySelector(".pf-receipts")?.remove();
});
function showTransactionReceipts(t){
 var docs=docsFor(t);
 if(!docs.length)return;
 var group=document.createElement("details"), summary=document.createElement("summary");
 group.className="pf-receipts";group.open=true;
 summary.textContent="領収書 "+docs.length+"件";group.append(summary);
 dialog.querySelector(".pf-simple-total, .pf-tx-context").after(group);
 docs.forEach(function(doc){
  var host=receiptPreviewHost(), name=document.createElement("small");
  name.textContent=p(doc).filename;
  group.append(name,host);
  showSavedReceiptPreview(host,doc.id);
 });
}
function editTx(id,initial,recurringKey,activityContext){
 var t=txs.find(function(t){return String(t.id)===String(id);});if(!t||!eligible(t)){alert("個人用の確定明細を選んでください。");return;}
 if(!initial&&!recurringKey&&window.KakeiboApp&&window.KakeiboApp.openPersonalExpenseEditor){
   if(dialog.open)dialog.close();
   window.KakeiboApp.openPersonalExpenseEditor(id,activityContext?"activity":null);
   return;
 }
 var old=p(txRecord(t)), ps=C.parts(t,old);
 if(initial||ps.length>1||n(t.amount)<0){editTxAdvanced(id,initial,recurringKey,activityContext);return;}
 var v=Object.assign(defaultPart(t),ps[0]||{}), stored=!!txRecord(t), prior=entries().filter(function(x){return String(x.t.id)===String(t.id);}), actual=sum(prior,function(x){return x.received;});
 var planned=v.activity==="none"?0:n(v.expected); var kind=C.expenseKind(v); if(activityContext&&!stored){kind="activity";planned=n(t.amount);}
 var body='<div class="pf-simple-total"><span>'+e(t.date)+' の支出額</span><strong>'+yen(t.amount)+'</strong></div>'+
 select("pfQuickKind","支出の種類",{private:"生活費",business:"事業経費",activity:"活動経費",advance:"立替金"},kind)+ '<p class="pf-entry-status" id="pfEntryStatus">'+(stored?"登録済み：精算予定 "+yen(planned)+" ／ 入金済 "+yen(actual):"未登録")+'</p>'+
 '<div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end">'+input("pfQuickExpected","返ってくる予定額（円）","number",planned,'min="0" max="'+n(t.amount)+'" step="1" required inputmode="numeric"')+'<button type="button" class="soft-button" id="pfQuickFull" style="min-height:44px;white-space:nowrap">全額</button></div>'+
 '<div class="pf-quick-balance"><span>自己負担見込み</span><strong id="pfQuickBalance">'+yen(n(t.amount)-planned)+'</strong></div>'+
 input("pfQuickCategory","活動費目（任意）","text",v.activityCategory||t.category_name||"")+
 input("pfQuickMemo","備考（任意）","text",v.memo||"")+
 '<button type="button" class="soft-button" id="pfQuickAdvanced">内訳・詳細設定</button>';
 form(t.merchant_name||"明細",body,async function(){
   var amount=num("pfQuickExpected"),category=val("pfQuickCategory").trim();
   if(!Number.isSafeInteger(amount)||amount<0||amount>n(t.amount))throw Error("精算予定額は0円から"+yen(t.amount)+"までです。");
   var choice=val("pfQuickKind"); if(choice==="private"||choice==="business")amount=0; if(choice==="advance"&&amount!==n(t.amount))throw Error("一部だけ立替の場合は詳細設定で用途を分けてください。"); var next=Object.assign({},v,{purpose:choice,amount:n(t.amount),expected:amount,activityCategory:choice==="activity"?category:"",memo:val("pfQuickMemo")});
   if(amount===0){next.activity="none";if(next.tax==="advance")next.tax="review";}
   else if(next.activity==="none"||!next.activity){next.activity="review";}
   // Do not assume the tax treatment of either the reimbursement or the remaining amount.
   // Preserve an existing confirmed classification unless the changed amount makes it incompatible.
   if(next.tax==="advance"&&amount!==n(t.amount)){next.tax="review";}else if(next.tax==="advance"){next.activity="advance";}
   if(next.activity==="advance"&&next.tax==="business"){next.tax="review";}
   if(choice==="advance"){next.tax="advance";next.activity="advance";}else if(choice==="private"){next.tax="private";next.activity="none";}else if(choice==="business"){next.tax="business";next.activity="none";next.account=next.account||"雑費";}else if(kind!=="activity"){next.tax="review";next.activity=amount>0?"review":"none";} if(next.status==="rejected"&&amount!==planned)next.status="unsubmitted";
   C.validateParts(t.amount,[next],prior);
   var row=await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:Object.assign({},old,{parts:[next],recurringKey:recurringKey||old.recurringKey||""})});
   if(!row||!row.payload||!row.payload.parts||n(row.payload.parts[0].expected)!==amount)throw Error("保存結果を確認できません。再読み込みしてください。");
   return "保存済み：精算予定 "+yen(amount)+" ／ 自己負担 "+yen(n(t.amount)-amount);
 });
 showTransactionReceipts(t);
 function preview(){var x=num("pfQuickExpected");dialog.querySelector("#pfQuickBalance").textContent=x>=0&&x<=n(t.amount)?yen(n(t.amount)-x):"—";dialog.querySelector("#pfEntryStatus").textContent=x===planned&&val("pfQuickCategory").trim()===(v.activityCategory||t.category_name||"")?(stored?"登録済み：精算予定 "+yen(planned)+" ／ 入金済 "+yen(actual):"未登録"):"未保存の変更があります";}
 ["pfQuickExpected","pfQuickCategory"].forEach(function(k){var field=dialog.querySelector("#"+k);field.addEventListener("input",preview);field.addEventListener("change",preview);});
 function fields(){var k=val("pfQuickKind"), reimb=k==="activity"||k==="advance";dialog.querySelector("#pfQuickExpected").closest("label").parentElement.style.display=reimb?"grid":"none";dialog.querySelector(".pf-quick-balance").style.display=reimb?"":"none";dialog.querySelector("#pfQuickCategory").closest("label").style.display=k==="activity"?"":"none";}
 dialog.querySelector("#pfQuickKind").onchange=function(){var k=val("pfQuickKind");dialog.querySelector("#pfQuickExpected").value=k==="activity"||k==="advance"?String(n(t.amount)):"0";fields();preview();};fields();
 dialog.querySelector("#pfQuickFull").onclick=function(){dialog.querySelector("#pfQuickExpected").value=String(n(t.amount));preview();};
 dialog.querySelector("#pfQuickAdvanced").onclick=function(){var x=num("pfQuickExpected"), choice=val("pfQuickKind"), draft=Object.assign({},v,{purpose:choice,expected:x,activityCategory:choice==="activity"?val("pfQuickCategory"):"",memo:val("pfQuickMemo")});if(choice==="advance"){draft.tax="advance";draft.activity="advance";}else if(choice==="private"||choice==="business"){draft.tax=choice;draft.activity="none";draft.expected=0;}else if(kind!=="activity"){draft.tax="review";draft.activity="review";}if(x>0&&draft.activity==="none")draft.activity="review";if(x===0)draft.activity="none";if(draft.tax==="advance"&&x===n(t.amount))draft.activity="advance";editTxAdvanced(id,[draft],recurringKey,activityContext);};
}
function editTxAdvanced(id,initial,recurringKey,activityContext){
 var t=txs.find(function(t){return String(t.id)===String(id);});if(!t||!eligible(t)){alert("個人用の確定明細を選んでください。");return;}
 var old=p(txRecord(t)), oldParts=C.parts(t,old), ps=initial||oldParts;
 if(!ps.length){ps=[defaultPart(t)];if(activityContext&&n(t.amount)>0){ps[0].activity="review";ps[0].expected=n(t.amount);}}ps=ps.map(function(v){return Object.assign({expenseDate:t.date,paidDate:t.date},v);});
 var body='<div class="pf-tx-context"><span>'+e(t.date)+'</span><strong>'+yen(t.amount)+'</strong></div>'+'<datalist id="pfAccounts">'+accounts.map(function(k){return '<option value="'+e(k)+'"></option>';}).join("")+'</datalist><div id="pfParts"></div><button type="button" class="soft-button" id="pfAddPart">＋ 支出区分を追加</button><div class="pf-disclosure-body"><label style="display:flex;align-items:center"><input id="pfRemember" type="checkbox" style="width:20px;min-height:20px"> 同じ利用先・金額に自動適用</label><button type="button" class="soft-button" id="pfAttach">領収書を添付（仕分け保存後）</button></div>';
 form(t.merchant_name||"明細",body,async function(){
   var next=readParts(ps), current=entries().filter(function(x){return String(x.t.id)===String(t.id);});
   C.validateParts(t.amount,next,current);
   next.forEach(function(v){if(v.received<0||v.received>v.expected||v.received>0&&(!v.receivedDate||v.paidDate&&v.receivedDate<v.paidDate))throw Error("個別入金額と入金日を確認してください。");if(v.received+sum(current.filter(function(x){return x.p.id===v.id;}).flatMap(function(x){return x.payments.filter(function(z){return z.batch!=="legacy";});}),function(z){return z.amount;})>v.expected)throw Error("入金合計が申請額を超えています。");if(v.tax==="business"&&!v.account.trim())throw Error("事業経費の勘定科目を入力してください。");});
   var remember=dialog.querySelector("#pfRemember").checked;
   await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:Object.assign({},old,{parts:next,recurringKey:recurringKey||old.recurringKey||""})});
   if(remember){var previous=ofKind("rule").find(function(r){return p(r).merchant===t.merchant_name&&n(p(r).amount)===n(t.amount);});await save({id:previous?previous.id:uid(),kind:"rule",payload:{merchant:t.merchant_name,amount:n(t.amount),startAt:new Date().toISOString(),parts:next.map(function(v){return Object.assign({},v,{received:0,receivedDate:"",submittedDate:"",status:"unsubmitted",receipt:"missing",expenseDate:"",paidDate:""});})}});}
 });
 showTransactionReceipts(t);
 function draw(){dialog.querySelector("#pfParts").innerHTML=ps.map(partFields).join("");dialog.querySelectorAll("[data-remove-part]").forEach(function(b){b.onclick=function(){ps=readParts(ps);if(ps.length===1)return;ps.splice(Number(b.dataset.removePart),1);draw();};});ps.forEach(function(v,i){var k="p"+i;var kindField=dialog.querySelector("#"+k+"kind");kindField.onchange=function(){var choice=kindField.value;dialog.querySelector("#"+k+"tax").value=choice==="activity"?"review":choice;dialog.querySelector("#"+k+"activity").value=choice==="activity"?"review":choice==="advance"?"advance":"none";dialog.querySelector("#"+k+"expected").value=choice==="activity"||choice==="advance"?String(num(k+"amount")):"0";if(choice==="business"&&!val(k+"account"))dialog.querySelector("#"+k+"account").value="雑費";visibility();};dialog.querySelector('[data-full-part="'+i+'"]').onclick=function(){dialog.querySelector("#"+k+"amount").value=String(n(t.amount)-ps.reduce(function(total,z,j){return total+(j===i?0:num("p"+j+"amount"));},0));if(kindField.value==="activity"||kindField.value==="advance")dialog.querySelector("#"+k+"expected").value=String(num(k+"amount"));syncAdvance();};function visibility(){var act=val(k+"activity"),tx=val(k+"tax"),hasHistory=num(k+"received")>0||!!val(k+"submitted");["expected","category","status","submitted","received","receivedDate"].forEach(function(f){var field=dialog.querySelector("#"+k+f);field.closest("label").style.display=act==="none"&&!hasHistory&&num(k+"expected")===0?"none":"";});dialog.querySelector("#"+k+"subsidy").closest("label").style.display=act==="subsidy"?"":"none";["account","percent"].forEach(function(f){dialog.querySelector("#"+k+f).closest("label").style.display=tx==="business"?"":"none";});dialog.querySelector("#"+k+"project").closest("label").style.display=tx==="business"||act!=="none"?"":"none";}dialog.querySelector("#"+k+"activity").onchange=function(){if(val(k+"activity")==="none"&&num(k+"received")===0&&!val(k+"submitted"))dialog.querySelector("#"+k+"expected").value=0;visibility();};function syncAdvance(){if(val(k+"tax")==="advance"){dialog.querySelector("#"+k+"activity").value="advance";dialog.querySelector("#"+k+"expected").value=String(num(k+"amount"));}visibility();}dialog.querySelector("#"+k+"tax").onchange=syncAdvance;dialog.querySelector("#"+k+"amount").addEventListener("input",syncAdvance);dialog.querySelector("#"+k+"expected").addEventListener("change",syncAdvance);var remove=dialog.querySelector('[data-remove-part="'+i+'"]');if(remove)remove.hidden=ps.length===1;syncAdvance();});}
 draw();dialog.querySelector("#pfAddPart").onclick=function(){ps=readParts(ps);var v=defaultPart(t);v.amount=n(t.amount)-sum(ps,function(z){return z.amount;});ps.push(v);draw();};
 dialog.querySelector("#pfAttach").onclick=function(){editDocument(null,t.id);};
}
async function applyRules(){
 if(!loaded||loading||rulesBusy||dialog.open||document.getElementById("classifyDialog")?.open)return;rulesBusy=true;var gen=epoch;
 try{var rules=ofKind("rule");for(var t of txs.filter(eligible)){if(gen!==epoch||dialog.open||document.getElementById("classifyDialog")?.open)break;if(txRecord(t))continue;var fixed=ofKind("recurring").filter(function(r){var v=p(r),m=t.date.slice(0,7),key=r.id+":"+m;return v.type==="expense"&&m>=v.start&&(!v.end||m<=v.end)&&C.matches(t,v,m)&&!ofKind("transaction").some(function(i){return p(i).recurringKey===key;})&&txs.filter(eligible).filter(function(z){return C.matches(z,v,m);}).length===1;});if(fixed.length===1){var f=fixed[0],ps=recurringParts(t,p(f));C.validateParts(t.amount,ps,[]);await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:{parts:ps,recurringKey:f.id+":"+t.date.slice(0,7)}});continue;}var matches=rules.filter(function(r){return p(r).merchant===t.merchant_name&&n(p(r).amount)===n(t.amount)&&(!p(r).startAt||t.created_at&&t.created_at>=p(r).startAt);});if(matches.length!==1)continue;var ps=(p(matches[0]).parts||[]).map(function(v){return Object.assign({},v,{id:uid(),expenseDate:t.date,paidDate:t.date,received:0,receivedDate:"",submittedDate:"",status:"unsubmitted",receipt:"missing"});});C.validateParts(t.amount,ps,[]);await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:{parts:ps,autoRule:matches[0].id}});}}
 catch(err){if(gen===epoch)error="自動仕分けの確認が必要: "+(err.message||err);}
 finally{rulesBusy=false;if(gen===epoch)render();}
}
function editRule(k){var r=byId(k);if(!r)return;form("自動仕分けルール",empty(p(r).merchant+" ／ "+yen(p(r).amount)+" の新規確定明細に適用します。削除しても既存の仕分けは維持されます。"),async function(){},function(){return del(k);});}
function pick(onlyReview,activityContext){var list=onlyReview?reviewRows(entries()):txs.filter(eligible);form("明細を選ぶ",'<label>検索<input id="pfSearch" type="search" placeholder="利用先・日付・費目"></label><div id="pfPickList"></div>',async function(){});dialog.querySelector(".pf-form-footer").hidden=true;
 function show(){var q=val("pfSearch").toLowerCase();dialog.querySelector("#pfPickList").innerHTML=list.filter(function(t){return [t.merchant_name,t.date,t.category_name].join(" ").toLowerCase().includes(q);}).map(function(t){return txLine(t);}).join("")||empty("該当なし");}
 dialog.querySelector("#pfSearch").oninput=show;dialog.querySelector("#pfPickList").onclick=function(ev){var b=ev.target.closest("[data-pf-action=tx]");if(b)editTx(b.dataset.id,null,null,activityContext);};show();}
function editBatch(type,key){
 var old=p(byId(key)), baseRecords=key?records.filter(function(r){return r.id!==key;}):records, xs=C.entries(txs,baseRecords), items=old.items||[];
 var candidates=xs.filter(function(x){return (key||x.p.purpose!=="advance")&&x.valid&&x.status!=="rejected"&&x.expected>0&&(type==="payment"?x.remaining>0:!x.applications.length||items.some(function(i){return i.key===x.key;}));});
 var body=input("batchTitle","申請・入金名","text",old.title||(type==="payment"?"活動経費精算":"活動経費申請"))+input("batchDate","日付","date",old.date||today(),'required')+empty("対象明細ごとに配分額を入力（0円は対象外）。複数件を一つの履歴に保存します。");
 body+=candidates.map(function(x,i){var prev=items.find(function(z){return z.key===x.key;});return '<section class="pf-edit-section"><strong>'+e(x.t.merchant_name)+" "+e(x.date)+'</strong>'+empty("上限 "+yen(type==="payment"?x.remaining:x.expected))+input("batch"+i,"配分額（円）","number",prev?prev.amount:0,'min="0" step="1" max="'+(type==="payment"?x.remaining:x.expected)+'" required')+'</section>';}).join("")||empty("対象なし");
 if(items.some(function(i){return !candidates.some(function(x){return x.key===i.key;});}))body+=empty("元明細がない履歴があります。削除または元明細を確認してください。");
 form(type==="payment"?"入金・一括精算":"一括申請",body,async function(){
   if(items.some(function(i){return !candidates.some(function(x){return x.key===i.key;});}))throw Error("元明細がない履歴は上書きできません。");
   var next=candidates.map(function(x,i){return {key:x.key,amount:num("batch"+i)};}).filter(function(i){return i.amount!==0;});
   C.validateBatch(next,xs,type,val("batchDate"));
   await save({id:key||uid(),kind:"batch",payload:{type:type,title:val("batchTitle"),date:val("batchDate"),items:next}});
 },key?function(){return del(key);}:null);
}
function editBudget(k){
 var createCategory=k==="category";if(createCategory)k=null;
 var v=p(byId(k)),overall=!createCategory&&(!k||v.scope==="overall");
 form(overall?"年度の活動経費予算":"費目別予算",(overall?"":input("bCategory","費目","text",v.category||"",'required'))+input("bYear","会計年度","number",v.year||fiscal,'min="2020" max="2100" required')+input("bAmount","予算額（税込・円）","number",v.amount||0,'min="0" step="1" required')+(overall?empty("年度全体の上限です。費目別の予算と重複して加算しません。"):""),async function(){
  var category=overall?"年度全体":val("bCategory").trim(),y=num("bYear"),amount=num("bAmount");
  if(!category||!Number.isSafeInteger(amount)||amount<0||!Number.isSafeInteger(y)||y<2020||y>2100)throw Error("費目・年度・予算額を確認してください。");
  if(ofKind("budget").some(function(r){return r.id!==k&&n(p(r).year)===y&&(overall?p(r).scope==="overall":p(r).scope!=="overall"&&p(r).category===category);}))throw Error("同じ年度・費目の予算が存在します。");
  await save({id:k||uid(),kind:"budget",payload:Object.assign({},v,{scope:overall?"overall":"category",category:category,year:y,amount:amount})});
 },k?function(){return del(k);}:null);
}
function editIncome(k,prefill){
 var old=byId(k),v=Object.assign({},p(old),prefill||{});
 var selectedMonth=incomeLedger.open?(incomeMonth||homeMonth||todayMonth()):"";
 function checkIncome(candidate){
   var actualMonth=String(candidate.date||candidate.accrualDate||"").slice(0,7);
   if(selectedMonth&&actualMonth!==selectedMonth&&!window.confirm("対象月は "+selectedMonth+" ですが、"+actualMonth+" に登録します。年月は合っていますか？"))throw Error("入金日の年月を確認してください。");
   if(!old&&actualMonth===selectedMonth&&actualMonth.slice(0,4)!==today().slice(0,4)&&!window.confirm(actualMonth+" の収入として登録します。年は合っていますか？"))throw Error("登録する年を確認してください。");
   var similar=incomeDuplicateCandidates(ofKind("income"),k,candidate);
   if(similar.length&&!window.confirm("同じ月に似た収入が登録されています。\n"+similar.map(function(r){var x=p(r);return (x.date||x.accrualDate||"")+" "+x.title+" "+yen(C.incomeCash(x));}).join("\n")+"\n別の入金として登録しますか？"))throw Error("重複候補の既存明細を編集してください。");
 }
 function selectSavedMonth(date){if(incomeLedger.open&&/^\d{4}-(0[1-9]|1[0-2])/.test(date||""))incomeMonth=date.slice(0,7);}
 form(old?"収入を編集":"収入登録",
  (selectedMonth?empty("対象月："+selectedMonth.replace("-","年")+"月"):"")+
  input("iTitle","内容","text",v.title||"",'required')+
  input("iDate","入金日（未入金は空欄）","date",v.date||"")+
  select("iPaymentStatus","入金状況",{planned:"入金予定・未確認",paid:"入金済み"},old?(incomePaymentStatus(v,today())==="planned"?"planned":"paid"):(v.date>today()?"planned":"paid"))+
  input("iCash","実際の入金額（円）","number",v.cashAmount==null?"":v.cashAmount,'min="0" step="1" placeholder="空欄なら総額−源泉徴収"')+
  select("iType","入金区分",incomeKinds,C.incomeType(v)||"other")+
  input("iMemo","備考","text",v.memo||"")+
  '<details id="iTaxDetails" class="pf-disclosure"'+(v.amount&&!v.grossUnknown?" open":"")+'><summary>報酬・税務の詳細</summary><div class="pf-disclosure-body">'+
  input("iAmount","報酬総額（円・不明なら空欄）","number",v.grossUnknown?"":v.amount||"",'min="1" step="1"')+
  input("iWithholding","源泉徴収額（円）","number",v.withholding||0,'min="0" step="1"')+
  input("iAccrual","報酬確定日","date",v.accrualDate||v.date||today())+
  input("iProject","事業名","text",v.project||"")+input("iCounterparty","支払元","text",v.counterparty||"")+'</div></details>'+
  '<p id="iIncomeNote" class="pf-note">総額未確認の収入は確定申告用の総額に含めません。口座間振替は登録しないでください。</p>'+'<p id="iAdvanceNote" class="pf-note" hidden>立替金は入金額だけで登録できます。既に精算入金として登録した金額は重複登録しないでください。</p>',
  async function(){
    var title=val("iTitle").trim(),gross=val("iAmount"),cash=val("iCash"),date=val("iDate"),withholding=num("iWithholding");
    if(!title)throw Error("内容を入力してください。");
    var paymentStatus=val("iPaymentStatus");
    if(date>today()&&paymentStatus==="paid")throw Error("未来の入金日は入金予定にしてください。");
    if(C.incomeType({title:title,type:val("iType")})==="advance"){
      if(!year(date)||cash===""||!Number.isSafeInteger(Number(cash))||Number(cash)<=0)throw Error("立替金の入金日と入金額を正しく入力してください。");
      var candidate=Object.assign({},v,{title:title,type:"advance",date:date,accrualDate:date,amount:Number(cash),cashAmount:Number(cash),grossUnknown:false,withholding:0,paymentStatus:paymentStatus,memo:val("iMemo")});
      checkIncome(candidate);
      await save({id:k||uid(),kind:"income",payload:candidate});
      selectSavedMonth(date);
      return;
    }
    if(gross===""&&(cash===""||!date))throw Error("報酬総額、または入金日と入金額を入力してください。");
    if(gross!==""&&(!Number.isSafeInteger(Number(gross))||Number(gross)<=0))throw Error("報酬総額を正しく入力してください。");
    if(cash!==""&&(!Number.isSafeInteger(Number(cash))||Number(cash)<0||!date))throw Error("入金日と入金額を正しく入力してください。");
    if(!Number.isSafeInteger(withholding)||withholding<0||(gross===""&&withholding)||(gross!==""&&withholding>Number(gross)))throw Error("源泉徴収額は確認済みの報酬総額以下にしてください。");
    var candidate=Object.assign({},v,{title:title,type:val("iType"),project:val("iProject"),counterparty:val("iCounterparty"),accrualDate:val("iAccrual")||date||today(),date:date,amount:gross===""?0:Number(gross),grossUnknown:gross==="",cashAmount:cash===""?null:Number(cash),withholding:withholding,paymentStatus:paymentStatus,memo:val("iMemo")});
    checkIncome(candidate);
    await save({id:k||uid(),kind:"income",payload:candidate});
    selectSavedMonth(date||val("iAccrual")||today());
  },old?function(){return del(k);}:null);
 var typeField=dialog.querySelector("#iType"),cashField=dialog.querySelector("#iCash"),dateField=dialog.querySelector("#iDate"),details=dialog.querySelector("#iTaxDetails");
 function syncIncomeType(){
   var title=val("iTitle");
   if(C.incomeType({title:title})==="advance")typeField.value="advance";
   var isAdvance=typeField.value==="advance";
   details.hidden=isAdvance;
   details.querySelectorAll("input").forEach(function(field){field.disabled=isAdvance;});
   dialog.querySelector("#iIncomeNote").hidden=isAdvance;
   dialog.querySelector("#iAdvanceNote").hidden=!isAdvance;
   cashField.required=dateField.required=isAdvance;
   cashField.min=isAdvance?"1":"0";
   var statusField=dialog.querySelector("#iPaymentStatus");
   if(dateField.value>today())statusField.value="planned";
   statusField.disabled=!dateField.value;
   var planned=statusField.value==="planned";
   dateField.closest("label").firstChild.nodeValue=planned?"入金予定日":isAdvance?"入金日":"入金日（未入金は空欄）";
   cashField.closest("label").firstChild.nodeValue=planned?"入金予定額（円）":"実際の入金額（円）";
   cashField.placeholder=isAdvance?"":"空欄なら総額−源泉徴収";
   if(isAdvance&&cashField.value===""&&v.date&&C.incomeCash(v)>0)cashField.value=String(C.incomeCash(v));
 }
 dialog.querySelector("#iTitle").addEventListener("input",syncIncomeType);
 typeField.addEventListener("change",syncIncomeType);
 dateField.addEventListener("change",function(){if(!old&&dateField.value<=today())dialog.querySelector("#iPaymentStatus").value="paid";syncIncomeType();});
 dialog.querySelector("#iPaymentStatus").addEventListener("change",syncIncomeType);syncIncomeType();
}
function editFixedActivity(k){
 var v=p(byId(k));
 form("毎月の固定活動経費",input("fTitle","請求費目","text",v.title||"",'required')+input("fAmount","毎月の請求額（円）","number",v.amount||"",'min="1" step="1" required')+input("fStart","開始月","month",v.start||today().slice(0,7),'required')+input("fEnd","終了月（任意）","month",v.end||"")+input("fMemo","備考","text",v.memo||"")+empty("毎月末の活動経費として計上します。既に同じ費目で活動経費に登録した金額は重複計上しません。"),async function(){
  var title=val("fTitle").trim(),amount=num("fAmount"),start=val("fStart"),end=val("fEnd");
  if(!title||!Number.isSafeInteger(amount)||amount<=0||!/^\d{4}-\d{2}$/.test(start)||end&&end<start)throw Error("費目・金額・適用期間を確認してください。");
  if(ofKind("recurring").some(function(r){var z=p(r);return r.id!==k&&z.type==="activityFixed"&&(z.activityCategory||z.title)===title&&(!z.end||z.end>=start)&&(!end||end>=z.start);}))throw Error("同じ費目・適用期間の固定活動経費が既に登録されています。");
  await save({id:k||uid(),kind:"recurring",payload:{type:"activityFixed",title:title,activityCategory:title,amount:amount,start:start,end:end,day:31,memo:val("fMemo")}});
 },k?function(){return del(k);}:null);
}
function editRecurring(k){
 var v=p(byId(k));
 form("固定費・固定収入設定",select("rType","種類",{expense:"固定費",income:"固定収入"},v.type||"expense")+input("rTitle","利用先・収入名","text",v.title||"",'required')+input("rStart","開始月","month",v.start||today().slice(0,7),'required')+input("rEnd","終了月（任意）","month",v.end||"")+input("rDay","予定日","number",v.day||1,'min="1" max="31" required')+input("rAmount","毎月の金額（円）","number",v.amount||0,'min="1" step="1" required')+input("rExpected","精算対象額（固定費の場合）","number",v.expected||0,'min="0" step="1" required')+select("rActivity","精算方式",activity,v.activity||"none")+select("rTax","精算対象の税務区分",tax,v.tax||"review")+select("rRestTax","自己負担部分の税務区分",tax,v.restTax||"private")+select("rSubsidy","補助収入の所得区分",Object.assign({"":"要確認"},incomes),v.subsidyType||"")+input("rCategory","活動費目","text",v.activityCategory||"")+input("rAccount","勘定科目","text",v.account||"")+input("rPercent","事業利用割合（%）","number",v.percent==null?100:v.percent,'min="0" max="100" step="1" required')+select("rIncomeType","収入の所得区分",incomes,v.incomeType||"other")+input("rProject","事業名","text",v.project||"")+input("rMemo","用途・按分根拠","text",v.memo||"")+empty("毎月の予定は自動表示します。実際の支払・入金は明細との紐づけで確定し、予定だけでは実績に計上しません。"),async function(){
 var type=val("rType"),amount=num("rAmount"),expected=type==="income"?0:num("rExpected");
 if(val("rEnd")&&val("rEnd")<val("rStart"))throw Error("終了月を確認してください。");
 if(expected>amount||expected>0&&val("rActivity")==="none")throw Error("精算対象額・方式を確認してください。");
 if(expected&&val("rTax")==="advance"&&val("rActivity")!=="advance")throw Error("立替金の精算方式を確認してください。");if(type==="expense"){var test={date:today(),amount:amount};var rv={expected:expected,activity:val("rActivity"),tax:val("rTax"),restTax:val("rRestTax"),account:val("rAccount"),percent:num("rPercent"),memo:val("rMemo")};C.validateParts(amount,recurringParts(test,rv),[]);if((expected&&rv.tax==="business"||amount>expected&&rv.restTax==="business")&&!rv.account.trim())throw Error("事業経費の勘定科目を指定してください。");}
 await save({id:k||uid(),kind:"recurring",payload:{type:type,title:val("rTitle").trim(),start:val("rStart"),end:val("rEnd"),day:num("rDay"),amount:amount,expected:expected,activity:val("rActivity"),tax:val("rTax"),restTax:val("rRestTax"),subsidyType:val("rSubsidy"),activityCategory:val("rCategory"),account:val("rAccount"),percent:num("rPercent"),incomeType:val("rIncomeType"),project:val("rProject"),memo:val("rMemo")}});
 },k?function(){return del(k);}:null);
}
function recurringList(){
 var rows=ofKind("recurring").filter(function(r){return p(r).type!=="activityFixed";});return (rows.map(function(r){var v=p(r),key=r.id+":"+planMonth;if(planMonth<v.start||v.end&&planMonth>v.end)return line(v.title,"対象期間外",yen(v.amount),"recurring",r.id);
 var linked=v.type==="income"?ofKind("income").some(function(i){return p(i).recurringKey===key;}):ofKind("transaction").some(function(i){return p(i).recurringKey===key;});
 return line(v.title,C.plannedDate(planMonth,v.day)+" ・ "+(linked?"紐づけ済":"未確認の予定"),yen(v.amount),"plan",r.id)+btn("recurring","設定変更",r.id);}).join("")||empty("固定費・報酬は未設定"));
}
function recurringParts(t,v){
 var a=[],common={expenseDate:t.date,paidDate:t.date,project:v.project,account:v.account,percent:v.percent,activityCategory:v.activityCategory,memo:v.memo,receipt:"missing",status:"unsubmitted",received:0};
 if(v.expected)a.push(Object.assign({},common,{id:uid(),amount:v.expected,expected:v.expected,activity:v.activity,tax:v.tax,subsidyType:v.subsidyType||""}));
 if(n(t.amount)-n(v.expected))a.push(Object.assign({},common,{id:uid(),amount:n(t.amount)-n(v.expected),expected:0,activity:"none",tax:v.restTax||"private"}));
 return a;
}
function plan(k){
 var r=byId(k);if(!r)return;var v=p(r), key=k+":"+planMonth,date=C.plannedDate(planMonth,v.day);
 if(v.type==="income"){
   var exact=ofKind("income").find(function(i){return p(i).recurringKey===key;});
   if(exact){editIncome(exact.id);return;}
   var candidates=ofKind("income").filter(function(i){return !p(i).recurringKey&&String(p(i).accrualDate||p(i).date||"").slice(0,7)===planMonth&&p(i).title===v.title&&n(p(i).amount)===n(v.amount);});
   if(candidates.length){form("既存収入との紐づけ",'<label>収入<select id="planIncome">'+candidates.map(function(i){return '<option value="'+e(i.id)+'">'+e(p(i).date+" "+p(i).title+" "+yen(p(i).amount))+'</option>';}).join("")+'</select></label>',async function(){var i=byId(val("planIncome"));await save({id:i.id,kind:"income",payload:Object.assign({},p(i),{recurringKey:key})});});return;}
   editIncome("fixed:"+key,{title:v.title,amount:v.amount,type:v.incomeType,project:v.project,accrualDate:date,date:"",recurringKey:key});return;
 }
 var linked=ofKind("transaction").find(function(i){return p(i).recurringKey===key;});
 if(linked){editTx(linked.transaction_id);return;}
 var list=txs.filter(eligible).filter(function(t){return t.date.slice(0,7)===planMonth&&!p(txRecord(t)).recurringKey;});
 list.sort(function(a,b){return Number(C.matches(b,v,planMonth))-Number(C.matches(a,v,planMonth));});
 form("固定費の明細と紐づけ",empty(v.title+" "+yen(v.amount)+" ／ "+date+"。取込済み明細を優先して選択してください。")+ '<label>既存明細<select id="planTx"><option value="">選択してください</option>'+list.map(function(t){return '<option value="'+e(t.id)+'">'+e(t.date+" "+t.merchant_name+" "+yen(t.amount)+(C.matches(t,v,planMonth)?"（一致候補）":""))+'</option>';}).join("")+'</select></label>'+empty("現金・口座振替で支払い済みの場合だけ、明細を新規登録できます。カード取込予定のものは登録しないでください。")+'<button type="button" class="soft-button" id="pfManualPlan">現金・口座払いを実績登録</button>',async function(){var t=list.find(function(t){return String(t.id)===val("planTx");});if(!t||n(t.amount)!==n(v.amount))throw Error("予定額と一致する明細を選んでください。予定額が変わった場合は設定を更新してください。");var existing=C.parts(t,p(txRecord(t)));var ps=existing.length?existing:recurringParts(t,v);C.validateParts(t.amount,ps,entries().filter(function(x){return String(x.t.id)===String(t.id);}));await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:Object.assign({},p(txRecord(t)),{parts:ps,recurringKey:key})});});
 dialog.querySelector("#pfManualPlan").onclick=function(){
  if(list.some(function(t){return n(t.amount)===n(v.amount);})){alert("同額の既存明細があります。先に明細を確認し、紐づけてください。");return;}
  var cat={};categories.forEach(function(c){cat[c.name||c]=c.name||c;});
  form("支払い済み固定費を登録",input("mDate","実際の支払日","date",date,'max="'+today()+'" required')+select("mCat","家計簿費目",cat,v.activityCategory||Object.keys(cat)[0])+empty("カード取込予定ではないこと、実際に支払済みであることを確認してください。"),async function(){
   if(val("mDate")>today()||!val("mCat"))throw Error("支払日・費目を確認してください。");
   var fresh=await window.kakeiboDb.getInitialData();var current=(fresh.transactions||[]).filter(eligible);
   if(current.some(function(t){return C.matches(t,v,planMonth)||t.date===val("mDate")&&n(t.amount)===n(v.amount)&&t.merchant_name===v.title;}))throw Error("同じ明細が存在します。再読み込みして紐づけてください。");
   var draft={date:val("mDate"),merchant_name:v.title,amount:n(v.amount),category_name:val("mCat"),scope:"mine",payer:"me",memo:v.memo||""};
   var req=k.slice(0,-6)+planMonth.replace("-","");
   var ps=recurringParts(draft,v);C.validateParts(draft.amount,ps,[]);
   var row=await window.kakeiboDb.addManualTransaction(draft,false,req);
   var t=Object.assign({},draft,{id:row.id,status:row.status||"confirmed"});
   txs=txs.filter(function(z){return String(z.id)!==String(t.id);}).concat(t);
   await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:{parts:ps,recurringKey:key}});
  });
 };
}
var receiptFileReads=new WeakMap();
function fileData(file){var cached=receiptFileReads.get(file);if(cached)return cached;var pending=new Promise(function(resolve,reject){var r=new FileReader();r.onload=function(){resolve(String(r.result).split(",")[1]);};r.onerror=function(){reject(r.error||Error("ファイルを読み込めませんでした。"));};r.onabort=function(){reject(Error("ファイルの読み込みが中断されました。"));};r.readAsDataURL(file);});receiptFileReads.set(file,pending);pending.catch(function(){receiptFileReads.delete(file);});return pending;}
// Preview only the selected or authenticated original, without uploading it elsewhere.
function receiptPreviewHost(){
 var host=document.createElement("div");host.className="receipt-preview";host.style.cssText="display:grid;gap:6px;min-width:0";host.setAttribute("aria-live","polite");return host;
}
function previewNotice(host,message){var node=document.createElement("p");node.textContent=message;node.style.cssText="margin:0;font-size:13px";host.replaceChildren(node);}
async function showReceiptPreview(host,blob){
 if(!validReceipt(blob)){previewNotice(host,"この形式はプレビューできません。");return;}
 var panel=document.createElement("div");panel.style.cssText="border:1px solid #d8d3dc;border-radius:8px;padding:8px;background:#fff;overflow:hidden;display:grid;justify-items:center;gap:6px;min-width:0";
 var status=document.createElement("span");status.textContent="プレビューを読み込み中…";panel.appendChild(status);host.replaceChildren(panel);
 function fallback(){status.textContent="プレビューできません。原本は保存・取得できます。";}
 try{
  if(blob.type==="application/pdf"){
   if(!window.pdfjsLib){fallback();return;}
   window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
   var task=window.pdfjsLib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false});
   try{
    var pdf=await task.promise,page=await pdf.getPage(1),base=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(2,800/base.width,1100/base.height)});
    var canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.cssText="display:block;max-width:100%;max-height:340px;width:auto;height:auto;object-fit:contain";canvas.setAttribute("role","img");canvas.setAttribute("aria-label","領収書 PDF 1ページ目");
    await page.render({canvasContext:canvas.getContext("2d"),viewport:viewport}).promise;
    if(panel.parentNode!==host)return;
    status.textContent="PDF 1 / "+pdf.numPages+" ページ";panel.prepend(canvas);
   }finally{await task.destroy();}
  }else{
   var img=document.createElement("img");img.alt="領収書のプレビュー";img.style.cssText="display:block;max-width:100%;max-height:340px;width:auto;height:auto;object-fit:contain";
   img.onload=function(){status.remove();};img.onerror=function(){img.remove();fallback();};
   img.src="data:"+blob.type+";base64,"+await fileData(blob);
   if(panel.parentNode===host)panel.prepend(img);
  }
 }catch(err){fallback();}
}
async function showSavedReceiptPreview(host,id){
 previewNotice(host,"領収書を読み込み中…");
 try{var f=await readDocument(id);await showReceiptPreview(host,new Blob([f.bytes],{type:f.p.mime||"application/octet-stream"}));}
 catch(err){previewNotice(host,"プレビューを取得できませんでした。");}
}
// Personal expense dialogs reuse the authenticated document store.
function installReceiptField(formId,memoId,inputId){
 var formEl=document.getElementById(formId), memo=document.getElementById(memoId);
 if(!formEl||!memo||document.getElementById(inputId))return;
 var wrap=document.createElement("div");wrap.style.display="grid";wrap.style.gap="6px";
 var label=document.createElement("label");label.textContent="領収書（任意）";
 var inputEl=document.createElement("input");inputEl.id=inputId;inputEl.type="file";inputEl.accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif";
 label.appendChild(inputEl);wrap.appendChild(label);
 var preview=receiptPreviewHost();preview.id=inputId+"Preview";wrap.appendChild(preview);
 var list=document.createElement("div");list.id=inputId+"List";list.style.display="grid";list.style.gap="6px";wrap.appendChild(list);
 memo.closest("label").after(wrap);
 inputEl.addEventListener("change",function(){var f=inputEl.files[0];inputEl.setCustomValidity(f&&!validReceipt(f)?"5MB以内の対応画像またはPDFを選択してください。":"");preview.replaceChildren();if(validReceipt(f))showReceiptPreview(preview,f);});
 formEl.addEventListener("reset",function(){inputEl.setCustomValidity("");preview.replaceChildren();list.replaceChildren();});
 var parentDialog=formEl.closest("dialog");if(parentDialog)parentDialog.addEventListener("close",function(){inputEl.value="";inputEl.setCustomValidity("");preview.replaceChildren();list.replaceChildren();});
}
function validReceipt(f){return !!f&&f.size>0&&f.size<=5*1024*1024&&/^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(f.type);}
async function prepareReceipt(inputId,t){
 var field=document.getElementById(inputId),f=field&&field.files[0];if(!f)return null;
 if(!validReceipt(f))throw Error("5MB以内の対応画像またはPDFを選択してください。");
 return {id:uid(),kind:"document",payload:{title:t.merchant_name+" 領収書",date:t.date,filename:f.name,mime:f.type},file_data:await fileData(f)};
}
async function saveReceipt(id,row){
 if(!row)return;
 if(!id)throw Error("明細IDがありません。");
 if(!loaded)await load();if(!loaded)throw Error(error||"事業管理の読み込みが完了していません。");
 var result=await save(Object.assign({},row,{payload:Object.assign({},row.payload,{tx_id:String(id)})}));
 if(!result||String(p(result).tx_id)!==String(id)||p(result).filename!==row.payload.filename)throw Error("領収書の紐づけを確認できません。");
 render();
}
async function openReceiptEditor(id){
 var field=document.getElementById("classifyReceipt"),list=document.getElementById("classifyReceiptList");
 if(!field||!list)return;field.value="";field.setCustomValidity("");list.replaceChildren();var preview=document.getElementById("classifyReceiptPreview");if(preview)preview.replaceChildren();
 if(!loaded)await load();
 if(String(document.getElementById("classifyId").value)!==String(id)||!document.getElementById("classifyDialog")?.open)return;
 docsFor({id:id}).forEach(function(r){
  var b=document.createElement("button");b.type="button";b.className="soft-button";b.textContent=p(r).filename+" を開く";
  b.onclick=async function(){b.disabled=true;try{var f=await readDocument(r.id);download(new Blob([f.bytes],{type:f.p.mime||"application/octet-stream"}),f.p.filename);}catch(err){alert(err.message||err);}finally{b.disabled=false;}};
  var card=document.createElement("div");card.style.cssText="display:grid;gap:6px;min-width:0";var host=receiptPreviewHost();card.append(host,b);list.appendChild(card);showSavedReceiptPreview(host,r.id);
 });
}
// The personal ledger stores purpose separately from the basic transaction.
function installPurposeFields(prefix){
 var formEl=document.getElementById(prefix+"Form"),cat=document.getElementById(prefix+"Category"),amount=document.getElementById(prefix+"Amount");
 if(!formEl||!cat||!amount||document.getElementById(prefix+"Kind"))return;
 var block=document.createElement("div");block.className="personal-purpose-fields";block.style.cssText="display:grid;gap:10px";
 block.innerHTML='<label>支出区分<select id="'+prefix+'Kind"><option value="private">生活費</option><option value="activity">活動経費</option><option value="business">事業経費</option><option value="advance">立替金</option></select></label>'+
 '<details id="'+prefix+'ActivityFields" style="display:none"><summary>活動経費の詳細（任意）</summary><div style="display:grid;gap:8px;padding-top:8px"><label>予算集計用の費目（通常は下の費目と同じ）<input id="'+prefix+'ActivityCategory" type="text" placeholder="例：旅費"></label><div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:end"><label>精算予定額（円）<input id="'+prefix+'Expected" type="number" min="1" step="1" inputmode="numeric"></label><button class="soft-button" type="button" id="'+prefix+'Full">全額</button></div></div></details>'+
 '<label id="'+prefix+'AccountLabel" style="display:none">勘定科目<select id="'+prefix+'Account"><option value="">選択してください</option>'+accounts.map(function(a){return '<option value="'+e(a)+'">'+e(a)+'</option>';}).join("")+'</select></label>';
 cat.closest("label").before(block);
 function field(s){return block.querySelector("#"+prefix+s);}
 var kind=field("Kind"),expected=field("Expected"),account=field("Account"),autoFull=true,locked=false;
 function update(){
  var act=!locked&&kind.value==="activity",biz=!locked&&kind.value==="business",a=Number(amount.value||0);
  field("ActivityFields").style.display=act?"block":"none";
  field("AccountLabel").style.display=biz?"grid":"none";
  kind.disabled=locked;expected.disabled=!act;expected.required=act;account.disabled=!biz;account.required=biz;
  expected.min=prefix==="classify"?"0":"1";
  expected.max=String(Math.max(0,a));if(autoFull)expected.value=a>0?String(a):"";
  kind.setCustomValidity(!locked&&(act||kind.value==="advance")&&a<0?"返金は詳細設定から用途を確認してください。":"");
 }
 kind.addEventListener("change",function(){autoFull=true;field("ActivityFields").open=false;update();});
 amount.addEventListener("input",update);
 expected.addEventListener("input",function(){autoFull=false;});
 expected.addEventListener("invalid",function(){if(!expected.disabled)field("ActivityFields").open=true;});
 field("Full").onclick=function(){autoFull=true;update();};
 formEl.addEventListener("reset",function(){autoFull=true;field("ActivityFields").open=false;queueMicrotask(update);});
 function set(v,kindValue,isLocked,amountValue){
  locked=!!isLocked;block.hidden=locked;block.style.display=locked?"none":"grid";
  kind.value=kindValue||"private";field("ActivityCategory").value=v.activityCategory||"";field("ActivityFields").open=false;
  Array.from(account.querySelectorAll("[data-extra-account]")).forEach(function(o){o.remove();});
  if(v.account&&!Array.from(account.options).some(function(o){return o.value===v.account;})){var option=document.createElement("option");option.value=v.account;option.textContent=v.account;option.dataset.extraAccount="";account.appendChild(option);}
  account.value=v.account||"";expected.value=String(n(v.expected));autoFull=kind.value==="activity"&&(v.expected==null||n(v.expected)===n(amountValue));update();
 }
 update();return {set:set,field:field};
}
function expenseKind(v){return C.expenseKind(v);}
var editFields,editState=null,editGeneration=0;
function installEditPurpose(){
 editFields=installPurposeFields("classify");
 var formEl=document.getElementById("classifyForm"),oldButton=document.getElementById("personalFinanceEditButton");
 if(!editFields||!formEl||!document.getElementById("classifyMemo"))return;
 if(oldButton)oldButton.remove();
 var detail=document.createElement("div");detail.className="personal-purpose-detail";
 detail.innerHTML='<p id="classifyPurposeSummary" role="status" hidden></p><div id="classifyPartAmounts" style="display:grid;gap:8px" hidden></div><button type="button" id="classifyPurposeAdvanced" class="source-link-button">複数の区分に分ける・詳細設定</button>';
 var receipt=document.getElementById("classifyReceipt");
 (receipt?receipt.closest("label").parentElement:document.getElementById("classifyMemo").closest("label")).after(detail);
 var parent=formEl.closest("dialog");
 var cat=document.getElementById("classifyCategory").closest("label");
 cat.before(detail.querySelector("#classifyPurposeSummary"),detail.querySelector("#classifyPartAmounts"));
 parent.addEventListener("close",function(){editGeneration++;editState=null;});
 detail.querySelector("button").onclick=function(){
  if(!editState||!editState.ready)return;
  var id=editState.id;
  var t=editState.tx;
  if(n(document.getElementById("classifyAmount").value)!==n(t.amount)||document.getElementById("classifyDate").value!==t.date){alert("金額・日付の変更を先に保存してから詳細設定を開いてください。");return;}
  var draft;
  try{if(!eligible(t))throw Error("先に明細を保存してください。");draft=prepareEditPurpose(t);}catch(err){if(!confirm("未保存の区分変更を取り消し、登録済みの内訳を詳細設定で開きますか？"))return;draft=null;}
  // Keep the basic editor open so returning from the advanced editor never drops basic-field drafts.
  dialog.addEventListener("close",function again(){if(parent.open&&String(document.getElementById("classifyId").value)===String(id))openEditPurpose(t);},{once:true});
  editTxAdvanced(id,draft&&draft.parts);
 };
}
async function openEditPurpose(t,preferredKind){
 var gen=++editGeneration, id=String(t.id), parent=document.getElementById("classifyDialog");
 var submit=document.querySelector('#classifyForm button[value="save"]'), summary=document.getElementById("classifyPurposeSummary"), advanced=document.getElementById("classifyPurposeAdvanced"), amounts=document.getElementById("classifyPartAmounts");
 editState={id:id,tx:Object.assign({},t),ready:false};submit.disabled=true;advanced.disabled=true;summary.hidden=false;summary.textContent="支出区分を読み込み中…";amounts.replaceChildren();amounts.style.display="none";editFields.set({},"private",true,t.amount);
 if(!loaded)await load();
 if(gen!==editGeneration||!parent.open||String(document.getElementById("classifyId").value)!==id)return;
 if(!loaded){summary.textContent=error||"支出区分を読み込めません。明細を開き直してください。";return;}
 var record=txRecord(t),old=p(record),ps=C.parts(t,old),v=ps[0]||{};
 // Split entries, refund histories and special tax/settlement data remain intact; edit them in details.
 var complex=ps.length>1||ps.length===1&&(n(v.amount)!==n(t.amount)||n(t.amount)<0&&v.activity&&v.activity!=="none");
 editState={id:id,tx:Object.assign({},t),ready:true,record:record,old:old,parts:ps,kind:expenseKind(v),complex:complex};
 editFields.set(v,editState.kind,complex,t.amount);
 if(!record&&preferredKind&&!complex){editFields.set({expected:t.amount},preferredKind,false,t.amount);}
 summary.hidden=!complex;summary.textContent=complex?"支出の内訳（合計を支出額と一致させてください）":"";
 if(complex){amounts.style.display="grid";amounts.hidden=false;ps.forEach(function(part,i){
  var label=document.createElement("label"),field=document.createElement("input");label.textContent=({private:"生活費",activity:"活動経費",business:"事業経費",advance:"立替金"})[expenseKind(part)]+"（円）";field.id="classifyPartAmount"+i;field.type="number";field.step="1";field.required=true;field.value=String(part.amount);label.appendChild(field);amounts.appendChild(label);
 });}
 advanced.disabled=!eligible(t);submit.disabled=false;
}
function prepareEditPurpose(t){
 if(!editState||!editState.ready)throw Error("支出区分の読み込みが完了していません。");
 var st=editState,oldRecord=txRecord(st.tx);
 if((oldRecord&&oldRecord.updated_at)!==(st.record&&st.record.updated_at))throw Error("別の画面で区分が変更されました。明細を開き直してください。");
 if(st.complex){
  var next=st.parts.map(function(v,i){
   var amount=Number(document.getElementById("classifyPartAmount"+i).value),part=Object.assign({},v,{amount:amount,purpose:C.expenseKind(v)});
   if(v.activity&&v.activity!=="none"&&n(v.expected)===n(v.amount))part.expected=amount;
   if(part.expenseDate===st.tx.date||!part.expenseDate)part.expenseDate=t.date;
   if(part.paidDate===st.tx.date||!part.paidDate)part.paidDate=t.date;
   return part;
  });
  C.validateParts(t.amount,next,entries().filter(function(x){return String(x.t.id)===st.id;}));
  return {parts:next,old:st.old,id:st.id,updatedAt:st.record&&st.record.updated_at||null,tx:Object.assign({},st.tx,t)};
 }
 var v=st.parts[0]||defaultPart(t),kind=editFields.field("Kind").value,changed=kind!==st.kind;
 var part=Object.assign(defaultPart(t),v,{purpose:kind,amount:n(t.amount)});
 if(!st.parts.length||changed){
  part.tax=kind==="activity"?"review":kind;
  part.activity=kind==="activity"?"review":kind==="advance"?"advance":"none";
  part.expected=0;part.percent=100;part.account="";part.activityCategory="";
  part.subsidyType="";
  if(changed){var priorHistory=entries().find(function(x){return String(x.t.id)===st.id&&x.p.id===v.id;});if(priorHistory&&(priorHistory.received||priorHistory.applications.length||priorHistory.status==="submitted"||priorHistory.status==="rejected"))throw Error("申請・入金履歴のある支出は詳細設定から変更してください。");part.status="unsubmitted";part.submittedDate="";part.receivedDate="";part.received=0;}
 }
 if(kind==="activity"){
  part.expected=Number(editFields.field("Expected").value);
  var customCategory=editFields.field("ActivityCategory").value.trim();
   part.activityCategory=(!customCategory||customCategory===st.tx.category_name)?t.category_name:customCategory;
  if(!part.activity||part.activity==="none")part.activity="review";
 }else if(kind==="advance"){part.activity="advance";part.tax="advance";part.expected=n(t.amount);}
 else if(kind==="business"){part.account=editFields.field("Account").value;if(!part.account)throw Error("勘定科目を選択してください。");}
 if(part.expenseDate===st.tx.date||!part.expenseDate)part.expenseDate=t.date;
 if(part.paidDate===st.tx.date||!part.paidDate)part.paidDate=t.date;
 var prior=entries().filter(function(x){return String(x.t.id)===st.id;});
 C.validateParts(t.amount,[part],prior);
 return {parts:[part],old:st.old,id:st.id,updatedAt:st.record&&st.record.updated_at||null,tx:Object.assign({},st.tx,t)};
}
async function saveEditPurpose(id,draft){
 if(!draft)return;
 if(String(id)!==draft.id)throw Error("明細IDが一致しません。");
 var result=await save({id:"tx:"+id,kind:"transaction",transaction_id:id,payload:Object.assign({},draft.old,{parts:draft.parts})});
 if(!result||!p(result).parts||p(result).parts.length!==draft.parts.length||draft.parts.some(function(part,i){var actual=p(result).parts[i];return actual.id!==part.id||actual.purpose!==part.purpose||n(actual.amount)!==n(part.amount)||n(actual.expected)!==n(part.expected)||actual.account!==part.account;}))throw Error("支出区分の保存結果を確認できません。");
 if(editState&&editState.id===String(id)){editState.record=result;editState.old=p(result);editState.parts=p(result).parts;editState.kind=expenseKind(editState.parts[0]);editState.tx=draft.tx;}
}

function prepareManualPurpose(t){
 var field=document.getElementById("manualExpenseKind");if(!field)throw Error("支出区分を読み込めません。再読み込みしてください。");
 var kind=field.value,part=Object.assign(defaultPart(t),{purpose:kind,tax:kind==="activity"?"review":kind});
 if(kind==="activity"){
  part.expected=Number(document.getElementById("manualExpenseExpected").value);part.activity="review";
  part.activityCategory=document.getElementById("manualExpenseActivityCategory").value.trim()||t.category_name;
  if(part.expected<=0)throw Error("精算予定額を入力してください。");
 }else if(kind==="advance"){part.activity="advance";part.expected=n(t.amount);}
 else if(kind==="business"){part.account=document.getElementById("manualExpenseAccount").value;if(!part.account)throw Error("勘定科目を選択してください。");}
 C.validateParts(t.amount,[part],[]);return part;
}
async function saveManualPurpose(id,part){
 if(!id)throw Error("明細IDを確認できません。");
 if(!loaded)await load();if(!loaded)throw Error(error||"事業管理の読み込みが完了していません。");
 var result=await save({id:"tx:"+id,kind:"transaction",transaction_id:id,payload:{parts:[part]}});
 if(!result||!p(result).parts||p(result).parts[0].purpose!==part.purpose)throw Error("支出区分の保存結果を確認できません。");
}
installPurposeFields("manualExpense");
installReceiptField("manualExpenseForm","manualExpenseMemo","manualExpenseReceipt");
installReceiptField("classifyForm","classifyMemo","classifyReceipt");
installEditPurpose();
function docList(){return ofKind("document").filter(function(r){var v=p(r);if(v.taxPlanYear)return false;return [v.title,v.date,v.filename].join(" ").toLowerCase().includes(docQuery.toLowerCase());}).map(function(r){var v=p(r);return line(v.title,v.date+" ・ "+(v.filename||"ファイル未添付"),"開く","document",r.id);}).join("")||empty("書類なし");}
async function readDocument(k){var r=await db().select("file_data,payload").eq("id",k).single();if(r.error)throw r.error;if(!r.data.file_data)throw Error("原本が未登録です。");return {bytes:Uint8Array.from(atob(r.data.file_data),function(c){return c.charCodeAt(0);}),p:r.data.payload};}
function editDocument(k,txId){
 var v=p(byId(k));if(v.deductionKind)return editDeduction(k);form("領収書・証明書",input("dTitle","書類名","text",v.title||"",'required')+input("dDate","書類の日付","date",v.date||today(),'required')+'<label>明細との紐づけ<select id="dTx"><option value="">なし</option>'+txs.filter(eligible).map(function(t){return '<option value="'+e(t.id)+'"'+(String(txId||v.tx_id)===String(t.id)?" selected":"")+'>'+e(t.date+" "+t.merchant_name+" "+yen(t.amount))+'</option>';}).join("")+'</select></label><label>原本（PDF・画像、5MBまで）<input id="dFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"></label>'+(v.filename?empty(v.filename)+'<button type="button" class="soft-button" id="dDownload">原本を取得</button>':""),async function(){
 var f=dialog.querySelector("#dFile").files[0],payload=Object.assign({},v,{title:val("dTitle"),date:val("dDate"),tx_id:val("dTx")||null}),row={id:k||uid(),kind:"document",payload:payload};
 if(f){if(f.size>5*1024*1024||!/^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(f.type))throw Error("5MB以内の対応画像またはPDFを選択してください。");payload.filename=f.name;payload.mime=f.type;row.file_data=await fileData(f);}
 await save(row);
 },k?function(){return del(k);}:null);
 var field=dialog.querySelector("#dFile"),preview=receiptPreviewHost();field.closest("label").after(preview);
 function refreshDocumentPreview(){var selected=field.files[0];preview.replaceChildren();if(selected){if(validReceipt(selected))showReceiptPreview(preview,selected);}else if(k&&v.filename){var savedHost=receiptPreviewHost();preview.appendChild(savedHost);showSavedReceiptPreview(savedHost,k);}}
 field.addEventListener("change",refreshDocumentPreview);refreshDocumentPreview();
 dialog.addEventListener("close",function(){preview.replaceChildren();},{once:true});
 var b=dialog.querySelector("#dDownload");if(b)b.onclick=async function(){try{var f=await readDocument(k);download(new Blob([f.bytes],{type:f.p.mime||"application/octet-stream"}),f.p.filename);}catch(err){dialog.querySelector(".pf-form-error").textContent=err.message||err;}};
}
function download(blob,name){var u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},1000);}
function csvCell(v){var s=String(v==null?"":v);if(typeof v!=="number"&&/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csv(rows,name){download(new Blob(["\ufeff"+rows.map(function(r){return r.map(csvCell).join(",");}).join("\r\n")],{type:"text/csv;charset=utf-8"}),name+".csv");}
function exportData(mode){
 var xs=entries().filter(function(x){return x.p.purpose!=="advance";}),a=C.annual(xs,records,cal),list=tab==="activity"?activityRows(xs).filter(function(x){return !month||x.date.slice(0,7)===month;}):xs.filter(function(x){return (x.p.tax!=="private"&&x.p.tax!=="excluded"||x.p.activity&&x.p.activity!=="none")&&(year(x.date)===cal||year(x.paidDate)===cal||x.payments.some(function(z){return year(z.date)===cal;}));});
 if(mode==="summary"){var rows=[["項目","金額"],["事業収入",a.biz+a.subsidy],["必要経費",a.expense],["事業所得概算",a.profit],["社会保険料",a.deductions.social],["医療費候補",a.deductions.medical],["その他所得控除候補",a.deductions.other],["補助収入（所得区分要確認）",a.subsidies.review],["年初立替残高",a.opening],["年間立替額",a.added],["年間精算額",a.settled],["年末立替残高",a.closing]];Object.keys(a.accounts).forEach(function(k){rows.push([k,a.accounts[k]]);});var d=C.deductionSummary(records,cal);Object.keys(C.deductionKinds).forEach(function(k){rows.push([C.deductionKinds[k]+"（登録済支払額）",d.totals[k]]);});rows.push(["医療費補填額",d.medicalReimbursement]);csv(rows,cal+"年_年間集計");return;}
 if(mode==="ledger"){var ledger=[["種別","日付","明細ID","利用先","立替増加","精算減少"],["年初残高",cal+"-01-01","","",a.opening,0]];xs.forEach(function(x){if(!C.advance(x))return;if(year(x.paidDate)===cal)ledger.push(["立替",x.paidDate,x.key,x.t.merchant_name,C.advance(x),0]);x.payments.filter(function(z){return year(z.date)===cal;}).forEach(function(z){ledger.push(["精算",z.date,x.key,x.t.merchant_name,0,z.amount]);});});a.advanceIncomes.forEach(function(r){var v=p(r);ledger.push(["精算（収入）",v.date,r.id,v.title,0,C.incomeCash(v)]);});ledger.push(["年末残高",cal+"-12-31","","",a.closing,0]);csv(ledger,cal+"年_立替台帳");return;}
 var rows=[["種別","発生日","支払・入金日","明細ID","内容","事業","税務区分","金額","勘定科目","事業割合","経費候補","活動区分","費目","申請予定","申請日","精算状態","入金累計","未精算","領収書","源泉徴収","備考"]];
 list.forEach(function(x){rows.push(["支出",x.date,x.paidDate,x.key,x.t.merchant_name,x.p.project,tax[x.p.tax],x.p.amount,x.p.account,x.p.percent,tab==="activity"||year(x.date)===cal?C.expense(x):0,activity[x.p.activity],x.p.activityCategory,x.expected,x.applications.map(function(z){return z.date;}).join(" / "),statuses[x.status],x.received,x.remaining,x.p.receipt,"",x.p.memo]);x.payments.filter(function(z){return tab==="activity"||year(z.date)===cal;}).forEach(function(z){rows.push(["精算入金","",z.date,x.key,x.t.merchant_name,x.p.project,x.p.subsidyType||tax[x.p.tax],z.amount,"","","",activity[x.p.activity],x.p.activityCategory]);});});
 if(tab==="activity"){
  var first=month||fiscal+"-04",last=month||((fiscal+1)+"-03"<today().slice(0,7)?(fiscal+1)+"-03":today().slice(0,7));
  C.fixedActivityClaims(records,xs,first,last).filter(function(x){return x.remaining>0;}).forEach(function(x){rows.push(["固定活動経費（請求予定）",x.date,"",x.id+":"+x.month,x.title,"","",x.remaining,"","","","固定請求",x.category,x.remaining,"","","","","","",x.memo]);});
 }
 if(tab!=="activity")a.incomes.forEach(function(r){var v=p(r);rows.push(["収入",v.accrualDate||v.date,v.date,r.id,v.title,v.project,incomes[v.type]||"要確認",v.grossUnknown?"":v.amount,"","","","","","","","","","","",n(v.withholding),(v.memo||"")+(v.grossUnknown?" / 報酬総額未確認、入金額 "+yen(C.incomeCash(v)):"")]);});
 csv(rows,tab==="activity"?(month||fiscal+"年度")+"_活動経費":cal+"年_確定申告明細");
}
function zipStore(files){
 var enc=new TextEncoder(),parts=[],central=[],offset=0,table=new Uint32Array(256);
 for(var i=0;i<256;i++){var c=i;for(var j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0;}
 function crc(bytes){var c=0xffffffff;for(var v of bytes)c=table[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
 function header(size){var b=new Uint8Array(size);return {b:b,d:new DataView(b.buffer)};}
 files.forEach(function(f){var name=enc.encode(f.name),size=f.bytes.length,check=crc(f.bytes),l=header(30),h=header(46),d=l.d;
 d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint32(14,check,true);d.setUint32(18,size,true);d.setUint32(22,size,true);d.setUint16(26,name.length,true);
 d=h.d;d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,check,true);d.setUint32(20,size,true);d.setUint32(24,size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);parts.push(l.b,name,f.bytes);central.push(h.b,name);offset+=30+name.length+size;});
 var end=header(22),d=end.d;d.setUint32(0,0x06054b50,true);d.setUint16(8,files.length,true);d.setUint16(10,files.length,true);d.setUint32(12,sum(central,function(x){return x.length;}),true);d.setUint32(16,offset,true);
 return new Blob(parts.concat(central,[end.b]),{type:"application/zip"});
}
async function downloadAll(){
 var list=ofKind("document").filter(function(r){return !!p(r).filename;}),files=[],size=0,gen=epoch;
 if(!list.length)throw Error("原本が登録されていません。");
 for(var r of list){var f=await readDocument(r.id);if(gen!==epoch)throw Error("再認証してください。");size+=f.bytes.length;if(size>150*1024*1024)throw Error("一括出力が150MBを超えます。個別取得してください。");files.push({name:String(f.p.date||"")+"_"
 +r.id+"_"+String(f.p.filename||"document").replace(/[\\/:*?"<>|]/g,"_"),bytes:f.bytes});}
 download(zipStore(files),"証憑原本_"+today()+".zip");
}
var homeCash=document.getElementById("personalFinanceHomeCash");
if(homeCash)homeCash.addEventListener("click",function(ev){
 var b=ev.target.closest("[data-pf-action]");if(!b)return;
 if(b.dataset.pfAction==="cash-list"){if(!incomeLedger.open){incomeMonth=homeMonth||todayMonth();renderIncomeLedger();incomeLedger.showModal();if(navigator.onLine!==false&&window.kakeiboDb.hasPersonalUnlock())load();}}
 if(b.dataset.pfAction==="cash-expenses"){
   document.querySelector('.nav-item[data-go="transactions"]')?.click();
   document.querySelector('[data-ledger-view="list"]')?.click();
   document.querySelector('#ledgerListView [data-filter="all"]')?.click();
 }
});
incomeLedger.addEventListener("change",function(ev){
 if(ev.target.id!=="pfIncomeMonth")return;
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(ev.target.value)){ev.target.value=incomeMonth||homeMonth||todayMonth();return;}
 incomeMonth=ev.target.value;renderIncomeLedger();
 // Keep keyboard focus on the picker when its contents are refreshed.
 incomeLedger.querySelector("#pfIncomeMonth")?.focus();
});
incomeLedger.addEventListener("click",async function(ev){
 var b=ev.target.closest("[data-pf-action]");if(!b)return;
 if(b.dataset.pfAction==="cash-close"){incomeLedger.close();return;}
 if(b.dataset.pfAction==="cash-income"){try{await openCashIncome(b.dataset.id);}catch(err){alert(err.message||err);}}
});
root.addEventListener("click",async function(ev){
 var b=ev.target.closest("[data-pf-action]");if(!b)return;var a=b.dataset.pfAction,k=b.dataset.id;
 try{if(a==="tab"){tab=k;render();}else if(a==="reload")await load();else if(a==="tx")editTx(k);else if(a==="pick")pick(false);else if(a==="pickActivity")pick(false,true);else if(a==="review")pick(true);else if(a==="income")editIncome(k);else if(a==="budget")editBudget(k);else if(a==="document")editDocument(k);else if(a==="deduction")editDeduction(k);else if(a==="deductionCandidate")editDeduction(null,k);else if(a==="taxPlan")editTaxPlan();else if(a==="deductionExport")exportDeductions();else if(a==="application"||a==="payment")editBatch(a);else if(a==="batch")editBatch(p(byId(k)).type,k);else if(a==="fixedActivity")editFixedActivity(k);else if(a==="recurring")editRecurring(k);else if(a==="plan")plan(k);else if(a==="rule")editRule(k);else if(a==="export"||a==="ledger"||a==="summary")exportData(a);else if(a==="zip"){b.disabled=true;await downloadAll();b.disabled=false;}}catch(err){alert(err.message||err);b.disabled=false;}
});
root.addEventListener("change",function(ev){var k=ev.target.id;if(k==="pfFiscal"){fiscal=n(ev.target.value);month="";}else if(k==="pfActivityMonth")month=ev.target.value;else if(k==="pfExportFiscal"){fiscal=n(ev.target.value);month="";}else if(k==="pfCalendar")cal=n(ev.target.value);else if(k==="pfPlanMonth")planMonth=ev.target.value;else if(k==="pfBusinessMonth"){if(!/^\d{4}-\d{2}$/.test(ev.target.value))return;businessMonth=ev.target.value;}else return;render();});
root.addEventListener("input",function(ev){if(ev.target.id==="pfDocSearch"){docQuery=ev.target.value;document.getElementById("pfDocList").innerHTML=docList();}});
dialog.addEventListener("close",function(){render();if(loaded)applyRules();if(window.KakeiboApp&&window.KakeiboApp.refreshPersonalData)window.KakeiboApp.refreshPersonalData();});
window.KakeiboPersonalFinance={refresh:load,renderIncomeAnalysis:renderIncomeAnalysis,incomeMonths:function(){return ofKind("income").map(function(r){var v=p(r),d=v.date||v.accrualDate||"";return year(d)?d.slice(0,7):"";}).filter(Boolean);},openEditPurpose:openEditPurpose,prepareEditPurpose:prepareEditPurpose,saveEditPurpose:saveEditPurpose,prepareManualPurpose:prepareManualPurpose,saveManualPurpose:saveManualPurpose,prepareReceipt:prepareReceipt,saveReceipt:saveReceipt,openReceiptEditor:openReceiptEditor,expenseTypeLabel:function(t){if(!loaded)return "確認中";if(C.deductionRows(records).some(function(r){return p(r).deductionKind==="furusato"&&String(p(r).tx_id||"")===String(t.id)&&C.deductionLinkValid(t,records,r.id,n(p(r).amount));}))return "ふるさと納税";var totals=expenseBreakdown(t);if(!totals)return "未分類";return Object.keys(C.expenseKinds).filter(function(k){return totals[k]!==0;}).map(function(k){return C.expenseKinds[k];}).join("・")||"生活費";},expenseBreakdown:function(t){return loaded?expenseBreakdown(t):null;},setTransactions:function(list,m,cats){categories=cats||categories;txs=(list||[]).filter(function(t){return t.scope==="mine";});homeMonth=m||"";if(loaded){render();applyRules();}else {syncHome([]);renderHomeCash();if(window.kakeiboDb.hasPersonalUnlock())load();}},show:function(){render();return load();},edit:async function(id){if(!loaded)await load();if(loaded)editTx(id);else alert(error||"読み込み未完了");},reset:function(){epoch++;txs=[];records=[];tab="activity";businessMonth=todayMonth();disclosureState={};lastRendered="";var notice=document.getElementById("pfSavedNotice");if(notice){notice.textContent="";notice.hidden=true;}loaded=false;loading=null;error="";homeMonth="";incomeMonth="";cashMonths=[];if(dialog.open)dialog.close();if(incomeLedger.open)incomeLedger.close();root.innerHTML="";var ledger=document.getElementById("personalIncomeLedger"),analysis=document.getElementById("personalIncomeAnalysis");if(ledger)ledger.innerHTML="";if(analysis){analysis.innerHTML="";analysis.hidden=true;}var homeCash=document.getElementById("personalFinanceHomeCash"),homeNet=document.getElementById("personalFinanceHomeNet");if(homeCash)homeCash.innerHTML="";if(homeNet)homeNet.innerHTML="";}};
})();

