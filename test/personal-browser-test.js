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
 tab("activity");action("application");set("batchDate","2026-12-03");set("batch0",50000);await save("application");
 assert(window.fixtureRecords.some(r=>r.kind==="batch"&&r.payload.type==="application"),"application stored");
 action("payment");set("batchDate","2026-12-04");set("batch0",20000);await save("payment");
 assert($("#personalFinance").innerText.includes("30,000"),"partial balance displayed");
 action("payment");set("batchDate","2027-01-05");set("batch0",10000);await save("next-year payment");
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
 tab("income");set("pfCalendar","2026");action("income");
 set("iTitle","TEST 報酬");set("iType","business");set("iAccrual","2026-12-01");set("iDate","2026-12-05");set("iAmount",300000);set("iWithholding",10000);
 await save("income");
 assert(window.fixtureRecords.some(r=>r.kind==="income"&&r.payload.withholding===10000),"income and withholding stored");
 assert($("#personalFinance").innerText.includes("294,000"),"annual profit after allocation");
 tab("business");set("pfBusinessMonth","2026-12");assert($("#personalFinance").innerText.includes("6,000")&&$("#personalFinance").innerText.includes("消耗品費"),"business expense monthly amount and category");expand("毎月の予定");action("recurring");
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
 result.textContent="TEST_PASS "+passed.length+" "+passed.join(" | ");
}catch(err){result.textContent="TEST_FAIL "+(err.stack||err)+" | "+passed.join(" | ");}
})();
