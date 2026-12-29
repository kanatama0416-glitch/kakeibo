(async function(){
"use strict";
const result=document.getElementById("result");
let passed=[];
const delay=()=>new Promise(r=>setTimeout(r,10));
async function until(fn,label){for(let i=0;i<100;i++){if(fn())return;await delay();}throw Error("Timeout: "+label);}
function assert(v,label){if(!v)throw Error(label);passed.push(label);}
const $=s=>document.querySelector(s);
const click=s=>{const x=$(s);if(!x)throw Error("Missing selector "+s);x.click();};
function set(id,v){const x=document.getElementById(id);if(!x)throw Error("Missing field "+id);x.value=String(v);x.dispatchEvent(new Event("change",{bubbles:true}));}
const tab=k=>{if(k==="income"||k==="docs")click('#personalFinance [data-pf-action="tab"][data-id="tax"]');click('#personalFinance [data-pf-action="tab"][data-id="'+k+'"]');};
const expand=l=>{const d=[...document.querySelectorAll("#personalFinance details[data-section]")].find(x=>x.dataset.section.startsWith(l));if(!d)throw Error("Missing disclosure "+l);d.open=true;};
const action=k=>click('#personalFinance [data-pf-action="'+k+'"]');
const form=()=>$("#personalFinanceDialog form");
async function save(label){form().requestSubmit();await until(()=>!$("#personalFinanceDialog").open||!!$(".pf-form-error")?.textContent,label);if($("#personalFinanceDialog").open)throw Error(label+": "+$(".pf-form-error").textContent);await delay();}
const record=id=>window.fixtureRecords.find(r=>r.id===id);
try{
 const index=await (await fetch("../index.html")).text();const parsed=new DOMParser().parseFromString(index,"text/html");parsed.querySelectorAll("style").forEach(x=>document.head.appendChild(document.importNode(x,true)));
 window.KakeiboPersonalFinance.setTransactions(window.fixtureTransactions,"2026-12",[{name:"家賃"},{name:"日用品"}]);
 await window.KakeiboPersonalFinance.show();
 assert($("#personalFinance").innerText.includes("今年度の活動経費予算"),"open reimbursement first");
 const budgetDetails=$(".pf-budget-details");
 assert(!budgetDetails.open&&!$(".pf-budget-detail-body").getBoundingClientRect().height,"budget details hidden by default");
 assert($(".pf-budget-hero").innerText.includes("年度末までの残額見込み"),"forecast is primary");
 $(".pf-budget-details > summary").click();
 assert(budgetDetails.open&&$(".pf-budget-setup").getBoundingClientRect().height>0&&$(".pf-budget-detail-body").innerText.includes("年度累計額（当月分まで）"),"tap reveals budget details and registration");
 $(".pf-budget-details > summary").click();
 assert(!budgetDetails.open&&!$(".pf-budget-detail-body").getBoundingClientRect().height,"tap closes details again");
 assert($("#personalFinance .pf-tabs").children.length===3&&[...$("#personalFinance .pf-tabs").children].map(x=>x.textContent).join(",")==="活動経費,事業経費,確定申告","three compact navigation tabs");
 assert(!$("#personalFinanceHomeNet .pf-metric"),"no nested home metric cards");
 const homeAmount=$("#personalFinanceHomeNet .pf-stat strong");assert(getComputedStyle(homeAmount).color==="rgb(34, 37, 43)"&&homeAmount.getBoundingClientRect().height>0,"home amount visible in dark text");
 await window.KakeiboPersonalFinance.edit(1);
 set("pfQuickKind","activity");set("pfQuickExpected",50000);set("pfQuickCategory","住居費");
 assert($("#pfQuickBalance").textContent==="¥15,000","simple entry calculates self burden");
 assert($("#pfEntryStatus").textContent.includes("未保存"),"unsaved state displayed");
 await save("quick reimbursement");
 assert(record("tx:1").payload.parts[0].expected===50000,"quick amount stored without tax decision");
 assert(record("tx:1").payload.parts[0].tax==="review","tax remains unconfirmed");
 assert($("#pfSavedNotice").textContent.includes("保存済み"),"confirmed save feedback");
 await window.KakeiboPersonalFinance.edit(1);
 assert($("#pfQuickExpected").value==="50000"&&$("#pfEntryStatus").textContent.includes("登録済み"),"reopening shows persisted amount");
 click("#pfQuickAdvanced");
 set("p0amount",50000);set("p0activity","advance");set("p0tax","advance");set("p0expected",50000);set("p0category","住居費");
 click("#pfAddPart");set("p1tax","private");set("p1amount",15000);
 await save("split");
 assert(record("tx:1").payload.parts.map(p=>p.amount).join(",")==="50000,15000","split stored");
 // Existing paired settlement history remains readable after the simpler activity UI.
 const legacyKey="1:"+record("tx:1").payload.parts[0].id;
 for(const [id,type,date,amount] of [["app","application","2026-12-03",50000],["p1","payment","2026-12-04",20000],["p2","payment","2027-01-05",10000]]){
  window.fixtureRecords.push({id,kind:"batch",updated_at:"2026-12-05T00:00:00Z",payload:{type,title:id,date,items:[{key:legacyKey,amount}]}});
 }
 await window.KakeiboPersonalFinance.show();tab("activity");
 assert($("#personalFinance").innerText.includes("活動経費の明細")&&!$("#personalFinance").innerText.includes("まだ返ってきていないお金")&&!$("#pfActivityFilter"),"activity view lists expenses without tracking unpaid amounts");
 expand("過去の申請・入金履歴");
 assert($("#personalFinance [data-id='p1']")&&$("#personalFinance [data-id='p2']"),"historical settlements retained");
 tab("tax");set("pfCalendar","2026");expand("立替金台帳");
 assert($("#personalFinance").innerText.includes("30,000"),"2026 closing balance");
 set("pfCalendar","2027");
 assert($("#personalFinance details[data-section='立替金台帳']").open,"expanded tax details persist across year change");
 assert($("#personalFinance").innerText.includes("20,000"),"2027 closing balance");
 await window.KakeiboPersonalFinance.edit(2);
 set("pfQuickKind","business");click("#pfQuickAdvanced");
 set("p0tax","business");set("p0account","消耗品費");set("p0percent",50);set("p0memo","半分は業務用途");
 await save("business expense");
 assert(record("tx:2").payload.parts[0].percent===50,"business expense allocation stored");
 const homePurpose=Object.fromEntries([...document.querySelectorAll("#personalFinanceHomeNet .pf-stat")].map(x=>[x.querySelector("span").textContent,x.querySelector("strong").textContent]));
 assert(homePurpose["活動経費"]==="¥50,000"&&homePurpose["事業経費"]==="¥12,000"&&homePurpose["生活費"]==="¥15,000"&&Object.keys(homePurpose).length===3&&!("立替金" in homePurpose),"home uses three saved purposes, not tax allocation or reimbursement");
 assert(window.KakeiboPersonalFinance.expenseTypeLabel(window.fixtureTransactions[0])==="活動経費・生活費","ledger label uses the same split");
 assert(window.KakeiboPersonalFinance.expenseBreakdown(window.fixtureTransactions[1]).business===12000,"analysis source uses actual business allocation");
 // A nonzero advance remains in the ledger and cash total, but never gets a fourth Home card.
 const advanceFixture={id:4,scope:"mine",status:"confirmed",date:"2026-12-03",merchant_name:"TEST 立替支出",amount:1000,category_name:"日用品"};
 window.fixtureRecords.push({id:"tx:4",kind:"transaction",transaction_id:4,payload:{parts:[{id:"advance-test",purpose:"advance",tax:"advance",amount:1000,expected:0}]}});
 window.KakeiboPersonalFinance.setTransactions([...window.fixtureTransactions,advanceFixture],"2026-12");
 await window.KakeiboPersonalFinance.refresh();
 assert(window.KakeiboPersonalFinance.expenseBreakdown(advanceFixture).advance===1000,"advance remains classified");
 assert($("#personalFinanceHomeNet .pf-home-lines").children.length===3&&!$("#personalFinanceHomeNet").innerText.includes("立替金")&&$("#personalFinanceHomeCash .pf-cash-value:nth-child(2)").innerText.includes("78,000"),"nonzero advance hidden only from Home breakdown, included in cash expenses");
 window.fixtureRecords=window.fixtureRecords.filter(r=>r.id!=="tx:4");
 window.KakeiboPersonalFinance.setTransactions(window.fixtureTransactions,"2026-12");
 await window.KakeiboPersonalFinance.refresh();

 tab("business");set("pfBusinessMonth","2026-12");
 assert($("#personalFinance .pf-lead strong").textContent==="¥12,000","business management matches home and analysis");

 tab("income");set("pfCalendar","2026");action("income");
 set("iTitle","TEST 報酬");set("iType","business");set("iAccrual","2026-12-01");set("iDate","2026-12-05");set("iAmount",300000);set("iWithholding",10000);
 await save("income");
 assert(window.fixtureRecords.some(r=>r.kind==="income"&&r.payload.withholding===10000),"income and withholding stored");
 assert($("#personalFinance").innerText.includes("294,000"),"annual profit after allocation");
 window.KakeiboPersonalFinance.renderIncomeAnalysis(["2026-12","2027-01"]);
 assert(!$("#ledgerListView #personalIncomeLedger"),"income is absent from expense ledger");
 assert(!$("#personalIncomeLedger").open,"income detail starts closed");
 click('#personalFinanceHomeCash [data-pf-action="cash-list"]');
 assert($("#personalIncomeLedger").open&&$("#pfIncomeTitle").textContent==="収入"&&$("#pfIncomeMonth").value==="2026-12","home income opens selected month detail");
 assert($("#personalIncomeLedger .pf-income-total strong").textContent==="¥310,000"&&$("#personalIncomeLedger").innerText.includes("290,000")&&$("#personalIncomeLedger").innerText.includes("精算入金（事業管理）"),"detail total includes linked settlement and ordinary income");
 assert($("#personalFinanceHomeCash .pf-cash-value").textContent.includes("310,000")&&$("#personalFinanceHomeCash .pf-cash-value:nth-child(2)").textContent.includes("77,000")&&$("#personalFinanceHomeCash .pf-cash-value").parentElement.children.length===2,"home shows two cards with all deposits included");
 assert($("#personalFinanceHomeCash .pf-home-cash-hero strong").textContent==="+¥233,000","home cash difference counts December income and reimbursement once");
 assert($("#personalIncomeAnalysis [data-cash-month='2026-12']").innerText.includes("233,000")&&$("#personalIncomeAnalysis [data-cash-month='2027-01']").innerText.includes("10,000"),"analysis compares December and January separately");
 click('#personalIncomeLedger [data-pf-action="cash-income"]:not([data-id])');
 set("iTitle","TEST 入金だけ");set("iDate","2026-12-12");set("iCash",25000);
 await save("cash-only registration");
 const cash=window.fixtureRecords.find(r=>r.kind==="income"&&r.payload.title==="TEST 入金だけ");
 assert(cash&&cash.payload.grossUnknown&&cash.payload.amount===0&&cash.payload.cashAmount===25000,"cash-only entry stores no invented gross amount");
 assert($("#personalIncomeLedger .pf-income-total strong").textContent==="¥335,000","income immediately refreshed");
 assert($("#personalFinanceHomeCash .pf-home-cash-hero strong").textContent==="+¥258,000"&&$("#personalIncomeAnalysis [data-cash-month='2026-12']").innerText.includes("258,000"),"home and analysis immediately refreshed");
 click('#personalIncomeLedger [data-id="'+cash.id+'"]');
 set("iCash",30000);await save("edit cash income");
 assert(window.fixtureRecords.filter(r=>r.kind==="income").length===2&&$("#personalIncomeLedger .pf-income-total strong").textContent==="¥340,000","edit replaces rather than duplicates");
 click('#personalIncomeLedger [data-pf-action="cash-close"]');tab("tax");set("pfCalendar","2026");assert($("#personalFinance").innerText.includes("報酬総額未確認")&&$("#personalFinance").innerText.includes("294,000"),"cash-only entry excluded from tax gross");
 click('#personalFinanceHomeCash [data-pf-action="cash-list"]');click('#personalIncomeLedger [data-id="'+cash.id+'"]');
 click('#personalFinanceDialog [data-remove]');
 await until(()=>!$("#personalFinanceDialog").open,"delete cash income");
 assert(!window.fixtureRecords.some(r=>r.id===cash.id)&&$("#personalIncomeLedger .pf-income-total strong").textContent==="¥310,000","delete refreshes same income record");
 // Standalone advance repayment: enter it in income, with no link to a transaction.
 window.KakeiboPersonalFinance.renderIncomeAnalysis(["2026-12"]);
 click('#personalIncomeLedger [data-pf-action="cash-income"]:not([data-id])');
 set("iTitle","TEST 活動経費回収");set("iType","advance");set("iDate","2026-12-13");set("iCash",13000);
 assert($("#iTaxDetails").hidden&&$("#iCash").required&&$("#iDate").required,"advance hides tax fields and requires only actual deposit");
 await save("advance repayment");
 const advance=window.fixtureRecords.find(r=>r.kind==="income"&&r.payload.type==="advance");
 assert(advance&&advance.payload.cashAmount===13000&&advance.payload.withholding===0&&!advance.payload.grossUnknown,"standalone advance record saved");
 assert($("#personalIncomeLedger").innerText.includes("立替金")&&$("#personalIncomeLedger .pf-income-total strong").textContent==="¥323,000","advance listed within income deposits");
 function cashValues(){const values=Object.fromEntries([...$("#personalFinanceHomeCash").querySelectorAll(".pf-cash-value")].map(x=>[x.querySelector("span").textContent,x.querySelector("strong").textContent]));values[$("#personalFinanceHomeCash .pf-home-cash-hero span").textContent]=$("#personalFinanceHomeCash .pf-home-cash-hero strong").textContent.replace(/^\+/,"");return values;}
 assert($("#personalIncomeAnalysis").hidden&&$("#personalIncomeAnalysis").innerHTML==="","single-month analysis does not duplicate home summary");
 assert(cashValues()["収入（入金額）"]==="¥323,000"&&!("立替金・精算入金" in cashValues())&&cashValues()["収支差額"]==="¥246,000","advance is included once in displayed income and difference");
 click('#personalIncomeLedger [data-id="'+advance.id+'"]');assert($("#iType").value==="advance","advance classification persists on edit");set("iCash",14000);await save("edit advance");
 assert(cashValues()["収入（入金額）"]==="¥324,000"&&window.fixtureRecords.filter(r=>r.payload.type==="advance"&&r.kind==="income").length===1,"editing replaces advance without duplicates");
 click('#personalIncomeLedger [data-pf-action="cash-close"]');tab("income");set("pfCalendar","2026");assert(!$("#personalFinance").innerText.includes("TEST 活動経費回収"),"advance excluded from taxable revenue list");
 click('#personalFinanceHomeCash [data-pf-action="cash-list"]');click('#personalIncomeLedger [data-id="'+advance.id+'"]');click('#personalFinanceDialog [data-remove]');await until(()=>!$("#personalFinanceDialog").open,"delete advance");
 assert(!window.fixtureRecords.some(r=>r.id===advance.id)&&cashValues()["収入（入金額）"]==="¥310,000","delete advance refreshes cash analysis");
 click('#personalIncomeLedger [data-pf-action="cash-close"]');
 assert(!$("#personalIncomeLedger").open,"close returns to Home");
 let navClicks=0,listClicks=0,filterClicks=0;
 $('.nav-item[data-go="transactions"]').addEventListener("click",()=>navClicks++);
 $('[data-ledger-view="list"]').addEventListener("click",()=>listClicks++);
 $('#ledgerListView [data-filter="all"]').addEventListener("click",()=>filterClicks++);
 click('#personalFinanceHomeCash [data-pf-action="cash-expenses"]');
 assert(navClicks===1&&listClicks===1&&filterClicks===1,"home expense opens unfiltered expense list");
 window.KakeiboPersonalFinance.setTransactions(window.fixtureTransactions,"2027-01");
 const januaryCash=cashValues();
 const now=new Date(), thisMonth=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0");
 const januaryPlanned="2027-01">thisMonth;
 assert(januaryCash[januaryPlanned?"収入（予定）":"収入（入金額）"]==="¥10,000"&&!("立替金・精算入金" in januaryCash),"January reimbursement appears in January cash income");
 assert($("#personalIncomeAnalysis").hidden&&cashValues()[januaryPlanned?"収支見込み":"収支差額"]==="¥10,000","January home summary follows selected month");
 window.KakeiboPersonalFinance.renderIncomeAnalysis(["2026-12","2027-01"]);
 assert(!$("#personalIncomeAnalysis").hidden&&$("#personalIncomeAnalysis [data-cash-month='2027-01']").innerText.includes("10,000"),"multi-month comparison visible again");
 const futureDate=new Date(now.getFullYear(),now.getMonth()+5,1);
 const futureMonth=futureDate.getFullYear()+"-"+String(futureDate.getMonth()+1).padStart(2,"0");
 window.KakeiboPersonalFinance.setTransactions(window.fixtureTransactions,"2026-12");
 click('#personalFinanceHomeCash [data-pf-action="cash-list"]');
 assert($("#pfIncomeMonth").value==="2026-12","income month initially follows Home");
 set("pfIncomeMonth",futureMonth);
 assert($("#pfIncomeTitle").textContent==="収入（予定）"&&$("#pfIncomeMonth").value===futureMonth,"arbitrary future month is clearly marked as planned");
 assert(cashValues()["収入（入金額）"]==="¥310,000","selecting income month does not change Home");
 click('#personalIncomeLedger [data-pf-action="cash-income"]:not([data-id])');
 assert($("#iDate").value===futureMonth+"-01"&&$("#iCash").closest("label").textContent.includes("入金予定額"),"new arbitrary future income defaults to selected date");
 set("iTitle","TEST 将来収入");set("iCash",45000);
 const originalConfirm=window.confirm;
 let yearWarning="";
 window.confirm=message=>{yearWarning=message;return false;};
 set("iDate","2025-03-01");form().requestSubmit();
 await until(()=>!!$(".pf-form-error")?.textContent,"reject mismatched year");
 assert(yearWarning.includes(futureMonth)&&yearWarning.includes("2025-03")&&$("#personalFinanceDialog").open,"year mismatch warns and does not save");
 window.confirm=originalConfirm;
 set("iDate",futureMonth+"-01");await save("future month income");
 const plannedIncome=window.fixtureRecords.find(r=>r.kind==="income"&&r.payload.title==="TEST 将来収入");
 assert(plannedIncome&&plannedIncome.payload.date===futureMonth+"-01"&&plannedIncome.payload.cashAmount===45000&&plannedIncome.payload.paymentStatus==="planned","planned income stored in selected future month");
 assert($("#personalIncomeLedger").innerText.includes("入金予定")&&$("#personalIncomeLedger").innerText.includes("45,000")&&$("#pfIncomeMonth").value===futureMonth,"planned income shown in selected month detail");
 assert(cashValues()["収入（入金額）"]==="¥310,000","future income not included in December");
 set("pfIncomeMonth","2025-03");
 assert($("#pfIncomeTitle").textContent==="収入"&&$("#pfIncomeMonth").value==="2025-03"&&!$("#personalIncomeLedger").innerText.includes("TEST 将来収入"),"arbitrary past month shows only its own income");
 click('#personalIncomeLedger [data-pf-action="cash-income"]:not([data-id])');
 assert($("#iDate").value==="2025-03-01","past month prefilled");
 set("iTitle","TEST 過去収入");set("iCash",12345);await save("past month income");
 const pastIncome=window.fixtureRecords.find(r=>r.kind==="income"&&r.payload.title==="TEST 過去収入");
 assert(pastIncome&&pastIncome.payload.date==="2025-03-01"&&$("#personalIncomeLedger").innerText.includes("12,345"),"past income saved and displayed");
 click('#personalIncomeLedger [data-id="'+pastIncome.id+'"]');
 set("iDate","2025-04-02");await save("move past income");
 assert($("#pfIncomeMonth").value==="2025-04"&&$("#personalIncomeLedger").innerText.includes("12,345"),"editing date follows saved month");
 click('#personalIncomeLedger [data-id="'+pastIncome.id+'"]');click('#personalFinanceDialog [data-remove]');await until(()=>!$("#personalFinanceDialog").open,"delete past income");
 set("pfIncomeMonth",futureMonth);
 click('#personalIncomeLedger [data-id="'+plannedIncome.id+'"]');click('#personalFinanceDialog [data-remove]');await until(()=>!$("#personalFinanceDialog").open,"delete planned income");
 click('#personalIncomeLedger [data-pf-action="cash-close"]');
 click('#personalFinanceHomeCash [data-pf-action="cash-list"]');
 assert($("#pfIncomeMonth").value==="2026-12","reopening income starts at Home month");
 click('#personalIncomeLedger [data-pf-action="cash-close"]');
 assert(!$("#personalFinanceHomeCash").innerText.includes("収入が未登録のため")&&!$("#personalIncomeAnalysis").innerText.includes("口座残高の増減とは異なります"),"Unnecessary explanatory notes not restored");

 tab("business");set("pfBusinessMonth","2026-12");assert($("#personalFinance").innerText.includes("12,000")&&$("#personalFinance").innerText.includes("消耗品費"),"business expense monthly actual amount and category");expand("毎月の予定");action("recurring");
 set("rType","expense");set("rTitle","TEST 電気");set("rStart","2026-12");set("rAmount",8000);set("rRestTax","private");
 await save("recurring");
 set("pfPlanMonth","2027-01");
 assert($("#personalFinance").innerText.includes("TEST 電気")&&$("#personalFinance").innerText.includes("未確認の予定"),"future recurring plan displayed");
 tab("docs");action("document");set("dTitle","TEST 領収書");set("dDate","2026-12-02");set("dTx","2");
 const dt=new DataTransfer();dt.items.add(new File(["%PDF-1.4 fixture"],"test.pdf",{type:"application/pdf"}));$("#dFile").files=dt.files;
 await save("document");
 assert(window.fixtureRecords.some(r=>r.kind==="document"&&r.file_data&&r.payload.filename==="test.pdf"),"evidence original saved");
 expand("一括出力");action("zip");await until(()=>window.fixtureDownloads.length>=1,"ZIP");
 const zip=await window.fixtureDownloads.at(-1).arrayBuffer();assert(new DataView(zip).getUint32(0,true)===0x04034b50,"evidence ZIP generated");
 tab("tax");set("pfCalendar","2026");expand("CSV出力");action("export");await until(()=>window.fixtureDownloads.length>=2,"CSV");
 assert((await window.fixtureDownloads.at(-1).text()).includes("源泉徴収"),"annual CSV generated");
 assert(!$("#personalFinance").innerText.includes("SHARED_SENTINEL"),"shared fixture not displayed");
 tab("activity");expand("予算・年度別集計");assert($("#personalFinance").innerText.includes("未設定")&&!$("#personalFinance").innerText.includes("¥-50,000"),"unset budget is not a negative balance");
 // Exercise the personal fixed-expense section using the actual HTML and dummy data only.
 for(const id of ["personalRecurringLedger","recurringSettingsButton","recurringListDialog","recurringFormDialog"]){
  document.body.appendChild(document.importNode(parsed.getElementById(id),true));
 }
 const fixedData={categories:[{name:"家賃"}],recurring_expenses:[]};let fixedRows=[],fixedMonth="2026-12",controller;
 const fixedDb={
  async saveRecurringExpense(input){
   if(window.KakeiboRecurring.validate(input,true))throw Error("invalid personal recurring input");
   const old=fixedData.recurring_expenses.find(t=>t.id===input.id);
   const t={...old,...input,id:input.id||1,start_month:input.start_month+"-01"};
   if(old)fixedData.recurring_expenses=fixedData.recurring_expenses.map(x=>x.id===t.id?t:x);else fixedData.recurring_expenses.push(t);
   return t;
  },
  async generateRecurringExpenses(){
   let count=0;
   for(const t of fixedData.recurring_expenses){
    for(const month of window.KakeiboRecurring.monthsToGenerate(t,fixedMonth)){
     fixedRows.push(window.KakeiboRecurring.transactionFor(t,month));t.last_generated_month=month+"-01";count++;
    }
   }
   return count;
  },
  async deleteRecurringExpense(id){fixedData.recurring_expenses=fixedData.recurring_expenses.filter(t=>t.id!==id);}
 };
 controller=window.KakeiboRecurringSettings.create({db:()=>fixedDb,data:()=>fixedData,currentMonth:()=>fixedMonth,reload:async()=>controller.renderSummary(false)});
 controller.renderSummary(false);
 assert($("#personalRecurringLedger").innerText.includes("毎月の固定費"),"personal fixed expenses section");
 assert(!$("#personalRecurringLedger details").open,"fixed expenses initially collapsed");
 click("#personalRecurringLedger summary");
 assert($("#personalRecurringLedger details").open,"fixed expenses expand on click");
 click("#personalRecurringLedger [data-add-fixed]");
 assert($("#recurringSplit").hidden,"personal recurring form does not show shared split");
 set("recurringName","TEST 家賃");set("recurringAmount",70000);set("recurringDay",27);set("recurringCategory","家賃");set("recurringStartMonth","2026-12");
 $("#recurringForm").requestSubmit();await until(()=>$("#recurringListDialog").open,"save recurring rent");
 assert(fixedRows.length===1&&fixedRows[0].scope==="mine"&&fixedRows[0].date==="2026-12-27","monthly personal expense enters ledger as mine");
 assert($("#personalRecurringLedger").innerText.includes("70,000")&&$("#personalRecurringLedger").innerText.includes("毎月27日"),"fixed expense amount and day visible");
 assert(await fixedDb.generateRecurringExpenses()===0,"no duplicate in the same month");
 fixedMonth="2027-01";assert(await fixedDb.generateRecurringExpenses()===1&&fixedRows.at(-1).date==="2027-01-27","next month generated once");
 $("#recurringListDialog").close();click("#personalRecurringLedger [data-edit-fixed]");
 assert($("#recurringAmount").value==="70000","fixed expense is editable");set("recurringAmount",71000);
 $("#recurringForm").requestSubmit();await until(()=>$("#recurringListDialog").open,"edit recurring rent");
 assert(fixedRows.length===2&&fixedRows[0].amount===70000&&$("#personalRecurringLedger").innerText.includes("71,000"),"edit does not change old expenses");
 $("#recurringListDialog").close();controller.renderSummary(true);
 assert($("#personalRecurringLedger [data-add-fixed]").disabled,"fixed expense offline control disabled");
 click("#personalRecurringLedger summary");
 assert(!$("#personalRecurringLedger details").open&&$("#personalRecurringLedger").innerText.includes("71,000")&&!$("#personalRecurringLedger").innerText.includes("毎月27日"),"collapsed fixed expenses show only total");
 // Tax deduction workflow: existing expense remains a single ledger item.
 window.fixtureTransactions.push({id:991,scope:"mine",status:"confirmed",date:"2026-12-30",merchant_name:"TEST ふるさと納税",amount:30000});
 window.KakeiboPersonalFinance.setTransactions(window.fixtureTransactions,"2026-12");
 await window.KakeiboPersonalFinance.show();tab("tax");set("pfCalendar","2026");
 expand("カード明細からの寄附候補");action("deductionCandidate");
 assert($("#tdAmount").value==="30000"&&$("#tdTx").value==="991","donation candidate prefills existing expense");
 set("tdTitle","TEST市");set("tdAddress","TEST県TEST市");set("tdOrder","TEST-1");set("tdCert","saved");
 await save("save donation");
 const donation=window.fixtureRecords.find(r=>r.payload?.deductionKind==="furusato");
 assert(donation.payload.amount===30000&&donation.payload.tx_id==="991"&&window.fixtureTransactions.filter(t=>t.id===991).length===1,"deduction stored without creating expense");
 assert(window.KakeiboPersonalFinance.expenseTypeLabel(window.fixtureTransactions.at(-1))==="ふるさと納税","linked donation classified in ledger");
 assert($("#personalFinance").innerText.includes("¥30,000")&&!$("#personalFinance [data-pf-action='deductionCandidate']"),"annual donation total and no re-import candidate");
 action("taxPlan");set("tpLimit",35000);await save("save annual donation limit");
 assert($("#personalFinance").innerText.includes("¥5,000"),"donation limit remaining");
 set("pfCalendar","2027");assert(!$("#personalFinance [data-pf-action='deduction'][data-id='"+donation.id+"']"),"donation not carried into next year");
 set("pfCalendar","2026");expand("ふるさと納税の明細");click("#personalFinance [data-id='"+donation.id+"']");
 assert($("#tdTitle").value==="TEST市"&&$("#tdOrder").value==="TEST-1","deduction can be opened and edited");
 click("#personalFinanceDialog [data-close]");action("deduction");set("tdKind","medical");set("tdTitle","TEST病院");set("tdDate","2026-12-30");set("tdAmount",10000);set("tdRefund",3000);await save("save medical deduction");
 assert(window.fixtureRecords.some(r=>r.payload?.deductionKind==="medical"&&r.payload.reimbursement===3000),"medical reimbursement saved");
 action("deductionExport");assert(window.fixtureDownloads.length>0,"deduction CSV download");
 result.textContent="TEST_PASS "+passed.length+" "+passed.join(" | ");
}catch(err){result.textContent="TEST_FAIL "+(err.stack||err)+" | "+passed.join(" | ");}
})();
