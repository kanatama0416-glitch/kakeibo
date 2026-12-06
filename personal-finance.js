(function () {
  "use strict";
  if (!window.KAKEIBO_PERSONAL_MODE) return;
  var root = document.createElement("div");
  root.id = "personalFinance";
  document.querySelector('[data-screen="money"]').appendChild(root);
  document.querySelector('[data-go="money"] small').textContent = "事業管理";
  var dialog = document.createElement("dialog");
  dialog.id = "personalFinanceDialog";
  document.body.appendChild(dialog);
  var txs = [], records = [], loaded = false, loading = false, error = "", epoch = 0, tab = "overview";
  var now = new Date(), calendarYear = now.getFullYear(), fiscalYear = calendarYear - (now.getMonth() < 3 ? 1 : 0), activityMonth="", homeMonth="";
  var taxLabels = {private:"個人支出",business:"事業経費",social:"社会保険料控除",medical:"医療費控除候補",other:"その他所得控除候補",advance:"立替精算",review:"要確認"};
  var statusLabels = {unsubmitted:"未申請",submitted:"申請済み",partial:"一部入金",paid:"精算済み",rejected:"却下"};
  var receiptLabels = {missing:"未取得",saved:"別途保存済み",notneeded:"不要"};
  var activityLabels = {none:"対象外",advance:"立替精算",subsidy:"経費補助収入",review:"方式要確認"};
  function e(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (x) {return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x];}); }
  function n(v) { return Number.isFinite(Number(v)) ? Number(v) : 0; }
  function yen(v) { return "¥" + Math.round(n(v)).toLocaleString("ja-JP"); }
  function today() { var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
  function year(d) { return Number(String(d||"").slice(0,4)); }
  function fy(d) { return year(d)-(Number(String(d||"").slice(5,7))<4?1:0); }
  function db() { if(!window.kakeiboDb.hasPersonalUnlock()) throw Error("個人用家計簿の再認証が必要です。");return window.kakeiboDb.client.from("personal_finance_records"); }
  function data(r) { return r && r.payload || {}; }
  function record(id) {return records.find(function(r){return r.id===id;});}
  function info(t) { return data(record("tx:"+t.id)); }
  function option(values,selected) {return Object.keys(values).map(function(k){return '<option value="'+e(k)+'"'+(k===selected?" selected":"")+'>'+e(values[k])+'</option>';}).join("");}
  function value(id) {return document.getElementById(id).value;}
  function number(id) {return n(value(id));}
  function input(id,label,type,val,attrs) {return '<label>'+e(label)+'<input id="'+id+'" type="'+type+'" value="'+e(val)+'" '+(attrs||"")+'></label>';}
  function select(id,label,values,val) {return '<label>'+e(label)+'<select id="'+id+'">'+option(values,val)+'</select></label>';}
  function candidate(t) {
    var name=t.merchant_name||"", cat=t.category_name||"";
    if(/国民年金|国民健康保険/.test(name)) return "社会保険料控除候補";
    if(/税金・社会保険|保険料/.test(cat)) return "支払内容・契約を確認";
    if(/ウエルシア|ゲンキー|クスリのアオキ|病院|薬局/.test(name)) return "医療費候補・購入内容確認";
    if(/通信・サブスク|交通費|配送費|家具・家電|家賃|光熱費/.test(cat)) return "事業利用・精算対象を確認";
    return "";
  }
  function eligible(t){return t.status==="confirmed"||t.status==="refunded";}
  function docsFor(t){return records.filter(function(r){return r.kind==="document"&&String(data(r).tx_id)===String(t.id);});}
  function card(label,amount){return '<div class="pf-metric"><span>'+e(label)+'</span><strong>'+yen(amount)+'</strong></div>';}
  function line(title,subtitle,amount,action,id){return '<button type="button" class="pf-row" data-pf-action="'+action+'" data-id="'+e(id)+'"><span><strong>'+e(title)+'</strong><small>'+e(subtitle)+'</small></span><b>'+e(amount)+'</b><span aria-hidden="true">›</span></button>';}
  function periodSelect(id,y){var opts={};for(var i=calendarYear+1;i>=2020;i--)opts[i]=i+"年";opts[y]=y+"年";return '<select id="'+id+'" aria-label="対象年">'+option(opts,String(y))+'</select>';}
  function txLine(t){var p=info(t),doc=docsFor(t).length;return line(t.merchant_name||"利用先不明",t.date+" ・ "+(p.tax?taxLabels[p.tax]:candidate(t)||"未分類")+(p.activity&&p.activity!=="none"?" ・ "+(statusLabels[p.status]||"未申請"):"")+(doc?" ・ 証憑 "+doc+"件":""),yen(t.amount),"tx",t.id);}
  function sums(list,f){return list.reduce(function(s,t){return s+n(f(t));},0);}
  function activityEntries(){return txs.filter(function(t){var p=info(t);return eligible(t)&&fy(t.date)===fiscalYear&&p.activity&&p.activity!=="none";});}
  function taxEntries(){return txs.filter(function(t){return eligible(t)&&year(t.date)===calendarYear;});}
  function incomeEntries(){return records.filter(function(r){return r.kind==="income"&&year(data(r).date)===calendarYear;});}
  function business(t){var p=info(t);return p.tax==="business"&&p.activity!=="advance"?Math.round(n(t.amount)*n(p.percent)/100):0;}
  function syncHome(){var el=document.getElementById("personalFinanceHomeNet");if(!el)return;if(!loaded||!homeMonth){el.textContent="";return;}var list=txs.filter(function(t){return eligible(t)&&String(t.date||"").slice(0,7)===homeMonth;});var gross=sums(list,function(t){return t.amount;}),received=sums(list,function(t){return info(t).received;});el.textContent="活動経費の受取済み "+yen(received)+" ／ 実質自己負担 "+yen(gross-received);}
  function render(){
    syncHome();
    if(!root) return;
    if(dialog.open)return;
    var title='<div class="pf-heading"><h2>事業管理</h2><p>協力隊活動経費と確定申告の準備</p></div>';
    if(!loaded){root.innerHTML=title+'<p class="pf-note">'+e(error||"読み込み中…")+'</p>'+(error?'<button class="soft-button" data-pf-action="reload">再読み込み</button>':"");return;}
    var tabs={overview:"概要",activity:"立替・活動経費",income:"事業収支",tax:"確定申告",docs:"証憑",review:"要確認"};
    var html=title+'<div class="pf-tabs">'+Object.keys(tabs).map(function(k){return '<button type="button" data-pf-action="tab" data-id="'+k+'" aria-pressed="'+(tab===k)+'">'+tabs[k]+'</button>';}).join("")+'</div>';
    if(error)html+='<p class="pf-note">'+e(error)+'</p>';
    if(tab==="overview"){
      var al=activityEntries(), tl=taxEntries(), il=incomeEntries(), inc=sums(il.filter(function(r){return data(r).type==="business";}),function(r){return data(r).amount;}), sub=sums(txs.filter(function(t){var p=info(t);return p.activity==="subsidy"&&year(p.receivedDate)===calendarYear;}),function(t){return info(t).received;}), exp=sums(tl,business), outstanding=sums(al,function(t){return Math.max(0,n(info(t).expected)-n(info(t).received));});
      html+='<div class="pf-toolbar"><strong>申告年</strong>'+periodSelect("pfCalendar",calendarYear)+'</div><div class="pf-toolbar"><strong>活動経費年度</strong>'+periodSelect("pfFiscal",fiscalYear)+'</div><div class="pf-grid">'+card("事業収入・補助収入",inc+sub)+card("事業経費候補",exp)+card("事業所得概算",inc+sub-exp)+card("年度内の未精算予定",outstanding)+'</div><p class="pf-note">税務集計は暦年、活動経費は会計年度。所得は入金日基準の概算です。</p>';
    }else if(tab==="income"){
      html+='<div class="pf-toolbar"><strong>申告年</strong>'+periodSelect("pfCalendar",calendarYear)+'</div><div class="pf-toolbar"><h3>収入</h3><button class="soft-button" data-pf-action="income">＋ 収入</button></div>'+incomeEntries().map(function(r){var p=data(r);return line(p.title,p.date+" ・ "+({business:"事業収入",salary:"給与",other:"その他"}[p.type]),yen(p.amount),"income",r.id);}).join("");
    }
    if(tab==="income"){
      var el=taxEntries().filter(function(t){return info(t).tax==="business";});html+='<div class="pf-toolbar"><strong>申告年</strong>'+periodSelect("pfCalendar",calendarYear)+'</div><div class="pf-grid">'+card("事業経費候補",sums(el,business))+'</div><div class="pf-toolbar"><h3>事業経費明細</h3><button class="soft-button" data-pf-action="pick">＋ 明細を選ぶ</button></div>'+(el.map(txLine).join("")||'<p class="pf-note">事業経費の登録はありません。</p>');
    }else if(tab==="activity"){
      var list=activityEntries(),spent=sums(list,function(t){return t.amount;}),expected=sums(list,function(t){return info(t).expected;}),received=sums(list,function(t){return info(t).received;});
      var budgets=records.filter(function(r){return r.kind==="budget"&&n(data(r).year)===fiscalYear;});
      html+='<div class="pf-toolbar"><strong>会計年度（4月〜翌3月）</strong>'+periodSelect("pfFiscal",fiscalYear)+'</div><div class="pf-grid">'+card("活動経費支出",spent)+card("支給予定",expected)+card("受取済み",received)+card("未精算予定",expected-received)+card("実質自己負担（現時点）",spent-received)+card("予算残額（予定額基準）",sums(budgets,function(r){return data(r).amount;})-expected)+'</div>';
      html+='<div class="pf-toolbar"><h3>費目別予算</h3><button data-pf-action="budget" class="soft-button">＋ 予算</button></div>';
      html+=budgets.map(function(r){var p=data(r),used=sums(list.filter(function(t){return info(t).activityCategory===p.category;}),function(t){return info(t).expected;});return line(p.category,"支給予定 "+yen(used)+" / 予算 "+yen(p.amount),yen(n(p.amount)-used),"budget",r.id);}).join("")||'<p class="pf-note">予算未登録</p>';
      var monthOptions={"":"年度全体"};for(var i=0;i<12;i++){var m=(i+3)%12+1,y=fiscalYear+(i>=9?1:0),key=y+"-"+String(m).padStart(2,"0");monthOptions[key]=y+"年"+m+"月";}
      if(!(activityMonth in monthOptions))activityMonth="";
      html+='<div class="pf-toolbar"><h3>精算対象の明細</h3><button class="soft-button" data-pf-action="pick">＋ 明細を選ぶ</button></div><div class="pf-toolbar"><select id="pfActivityMonth" aria-label="精算対象月">'+option(monthOptions,activityMonth)+'</select></div>'+(list.filter(function(t){return !activityMonth||String(t.date||"").slice(0,7)===activityMonth;}).map(txLine).join("")||'<p class="pf-note">対象期間の活動経費明細はありません。</p>');
    }else if(tab==="tax"){
      var list=taxEntries(),income=incomeEntries(),bizIncome=sums(income.filter(function(r){return data(r).type==="business";}),function(r){return data(r).amount;}),subsidies=sums(txs.filter(function(t){var p=info(t);return p.activity==="subsidy"&&year(p.receivedDate)===calendarYear;}),function(t){return info(t).received;}),expenses=sums(list,business),social=sums(list,function(t){return info(t).tax==="social"?t.amount:0;});
      html+='<div class="pf-toolbar"><strong>申告年（1〜12月）</strong>'+periodSelect("pfCalendar",calendarYear)+'</div><div class="pf-grid">'+card("事業収入・補助収入",bizIncome+subsidies)+card("事業経費候補",expenses)+card("事業所得概算",bizIncome+subsidies-expenses)+card("社会保険料控除候補",social)+'</div><p class="pf-note">給与・雑所得は事業所得に含めません。入金日基準の概算です。確定申告上の最終金額ではありません。</p>';
      html+='<div class="pf-toolbar"><h3>収入</h3><button class="soft-button" data-pf-action="income">＋ 収入</button></div>'+income.map(function(r){var p=data(r);return line(p.title,p.date+" ・ "+({business:"事業収入",salary:"給与",other:"その他"}[p.type]),yen(p.amount),"income",r.id);}).join("");
      html+='<div class="pf-toolbar"><h3>申告対象明細</h3><button class="soft-button" data-pf-action="pick">＋ 明細を選ぶ</button></div>'+ (list.filter(function(t){var p=info(t);return p.tax&&p.tax!=="private";}).map(txLine).join("")||'<p class="pf-note">区分を登録した明細が表示されます。</p>');
    }else if(tab==="docs"){
      html+='<div class="pf-toolbar"><h3>領収書・証明書</h3><button class="soft-button" data-pf-action="document">＋ 書類</button></div><p class="pf-note">写真・PDFの原本データ（1ファイル5MBまで）。書類の原本も別途保管してください。</p>'+ (records.filter(function(r){return r.kind==="document";}).map(function(r){var p=data(r);return line(p.title,p.date+" ・ "+(p.filename||"ファイル未添付"),"開く","document",r.id);}).join("")||'<p class="pf-note">書類未登録</p>');
    }else{
      var list=taxEntries().filter(function(t){var p=info(t);return p.tax==="review"||(!p.tax&&candidate(t))||p.activity==="review"||(p.tax&&p.tax!=="private"&&p.receipt!=="saved"&&p.receipt!=="notneeded"&&!docsFor(t).length);});
      html+='<div class="pf-toolbar"><strong>申告年</strong>'+periodSelect("pfCalendar",calendarYear)+'</div><p class="pf-note">利用先から判断した候補です。自動で経費・控除には計上しません。</p>'+ (list.map(txLine).join("")||'<p class="pf-note">確認が必要な明細はありません。</p>')+'<button class="soft-button" data-pf-action="pick">すべての明細から選ぶ</button>';
    }
    html+='<div class="pf-toolbar pf-export"><h3>データ出力</h3><button class="soft-button" data-pf-action="export">CSV出力</button></div>';
    root.innerHTML=html;
  }
  async function load(){
    if(loading)return;var gen=epoch;loading=true;
    try{var all=[],from=0;while(true){var r=await db().select("id,kind,transaction_id,payload,updated_at").order("id").range(from,from+499);if(r.error)throw r.error;all=all.concat(r.data||[]);if((r.data||[]).length<500)break;from+=500;}if(gen!==epoch)return;records=all;loaded=true;error="";}
    catch(err){if(gen===epoch)error="事業管理の取得に失敗しました: "+(err.message||err);}
    finally{if(gen===epoch){loading=false;render();}}
  }
  async function save(row){
    row.updated_at=new Date().toISOString();var existing=record(row.id);var query=existing?db().update(row).eq("id",row.id):db().insert(row);var r=await query.select("id,kind,transaction_id,payload,updated_at").single();if(r.error)throw r.error;records=records.filter(function(x){return x.id!==r.data.id;}).concat(r.data);return r.data;
  }
  function openForm(title,body,onSave,remove){
    if(dialog.open)dialog.close();
    dialog.innerHTML='<form class="dialog-card pf-form"><div class="dialog-head"><h3>'+e(title)+'</h3><button type="button" data-pf-close>×</button></div>'+body+'<p class="pf-form-error" role="alert"></p><button type="submit" class="primary-button">保存</button>'+(remove?'<button type="button" class="soft-button" data-pf-remove>削除</button>':"")+'</form>';
    dialog.querySelector("[data-pf-close]").onclick=function(){dialog.close();render();};
    if(remove)dialog.querySelector("[data-pf-remove]").onclick=async function(){if(!confirm("この登録を削除しますか？"))return;try{await remove();dialog.close();render();}catch(err){dialog.querySelector(".pf-form-error").textContent=err.message||err;}};
    dialog.querySelector("form").onsubmit=async function(ev){ev.preventDefault();var btn=dialog.querySelector('[type="submit"]');btn.disabled=true;try{await onSave();dialog.close();render();}catch(err){dialog.querySelector(".pf-form-error").textContent=err.message||err;btn.disabled=false;}};
    dialog.showModal();
  }
  function id(){return crypto.randomUUID();}
  async function del(key){var r=await db().delete().eq("id",key).select("id");if(r.error)throw r.error;if(!r.data||!r.data.length)throw Error("削除を確認できませんでした。");records=records.filter(function(x){return x.id!==key;});}
  function editTx(txId){
    var t=txs.find(function(t){return String(t.id)===String(txId);});if(!t)return;
    var p=info(t);
    var body='<p class="pf-note">'+e(t.date)+" ・ "+yen(t.amount)+'</p>'+select("pfActivity","活動経費の扱い",activityLabels,p.activity||"none")+input("pfCategory","活動経費の費目","text",p.activityCategory||t.category_name||"")+select("pfStatus","精算状況",statusLabels,p.status||"unsubmitted")+input("pfExpected","支給予定額（円）","number",p.expected||0,'min="0" step="1" required')+input("pfReceived","実際の支給額（円）","number",p.received||0,'min="0" step="1" required')+input("pfReceivedDate","入金日","date",p.receivedDate||"")+input("pfSubmittedDate","申請日","date",p.submittedDate||"")+input("pfAccount","勘定科目","text",p.account||"")+select("pfTax","確定申告の区分",taxLabels,p.tax||"review")+input("pfPercent","事業利用割合（%）","number",p.percent==null?100:p.percent,'min="0" max="100" step="1" required')+select("pfReceipt","領収書の状況",receiptLabels,p.receipt||"missing")+input("pfMemo","用途・按分根拠・備考","text",p.memo||"")+'<button type="button" class="soft-button" id="pfAttach">領収書・証明書を添付（先に区分を保存）</button><p class="pf-note">立替精算は事業経費に重複計上しません。候補の区分は確認してから保存してください。</p>';
    openForm(t.merchant_name||"明細",body,async function(){
      var activity=value("pfActivity"),tax=value("pfTax"),received=number("pfReceived"),receivedDate=value("pfReceivedDate");
      if(received>0&&!receivedDate)throw Error("実際の支給額を入力した場合は入金日が必要です。");
      if(activity==="advance"&&tax==="business")throw Error("立替精算と事業経費を重複登録できません。");
      await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:Object.assign({},p,{submittedDate:value("pfSubmittedDate"),account:value("pfAccount"),activity:activity,activityCategory:value("pfCategory"),status:value("pfStatus"),expected:activity==="none"?0:number("pfExpected"),received:activity==="none"?0:received,receivedDate:activity==="none"?"":receivedDate,tax:tax,percent:number("pfPercent"),receipt:value("pfReceipt"),memo:value("pfMemo")})});
    });
    dialog.querySelector("#pfAttach").onclick=function(){editDocument(null,t.id);};
  }
  function editIncome(key){
    var p=data(record(key));openForm("収入の登録",input("pfTitle","内容","text",p.title||"",'required')+input("pfDate","入金日","date",p.date||today(),'required')+select("pfIncomeType","区分",{business:"事業収入",salary:"給与",other:"その他"},p.type||"business")+input("pfAmount","金額（円）","number",p.amount||0,'min="0" step="1" required')+input("pfMemo","備考","text",p.memo||""),async function(){await save({id:key||id(),kind:"income",payload:{title:value("pfTitle"),date:value("pfDate"),type:value("pfIncomeType"),amount:number("pfAmount"),memo:value("pfMemo")}});},key?function(){return del(key);}:null);
  }
  function editBudget(key){
    var p=data(record(key));openForm("活動経費の予算",input("pfCategory","費目","text",p.category||"",'required')+input("pfYear","会計年度","number",p.year||fiscalYear,'min="2020" max="2100" required')+input("pfAmount","予算額（円）","number",p.amount||0,'min="0" step="1" required'),async function(){await save({id:key||id(),kind:"budget",payload:{category:value("pfCategory"),year:number("pfYear"),amount:number("pfAmount")}});},key?function(){return del(key);}:null);
  }
  function fileData(file){return new Promise(function(resolve,reject){var reader=new FileReader();reader.onload=function(){resolve(String(reader.result).split(",")[1]);};reader.onerror=reject;reader.readAsDataURL(file);});}
  function editDocument(key,txId){
    var p=data(record(key));openForm("領収書・証明書",input("pfTitle","書類名","text",p.title||"",'required')+input("pfDate","書類の日付","date",p.date||today(),'required')+'<label>明細との紐づけ<select id="pfDocTx"><option value="">紐づけなし</option>'+txs.map(function(t){return '<option value="'+e(t.id)+'"'+(String(txId||p.tx_id)===String(t.id)?" selected":"")+'>'+e(t.date+" "+t.merchant_name+" "+yen(t.amount))+'</option>';}).join("")+'</select></label><label>添付ファイル（PDF・画像、5MBまで）<input id="pfFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"></label>'+(p.filename?'<p class="pf-note">'+e(p.filename)+'</p><button type="button" class="soft-button" id="pfDownload">ファイルを取得</button>':""),async function(){
      var file=document.getElementById("pfFile").files[0],payload={title:value("pfTitle"),date:value("pfDate"),tx_id:value("pfDocTx")||null,filename:p.filename||"",mime:p.mime||""},row={id:key||id(),kind:"document",payload:payload};
      if(file){if(file.size>5*1024*1024)throw Error("ファイルは5MB以内にしてください。");if(!/^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(file.type))throw Error("PDFまたは対応画像を選んでください。");payload.filename=file.name;payload.mime=file.type;row.file_data=await fileData(file);}
      else if(!key)row.file_data=null;
      await save(row);
    },key?function(){return del(key);}:null);
    var btn=dialog.querySelector("#pfDownload");if(btn)btn.onclick=async function(){try{var r=await db().select("file_data,payload").eq("id",key).single();if(r.error)throw r.error;var raw=atob(r.data.file_data||""),bytes=Uint8Array.from(raw,function(c){return c.charCodeAt(0);});download(new Blob([bytes],{type:p.mime||"application/octet-stream"}),p.filename);}catch(err){dialog.querySelector(".pf-form-error").textContent=err.message||err;}};
  }
  function pick(){
    openForm("明細を選ぶ",'<label>検索<input id="pfSearch" type="search" placeholder="利用先・費目・日付"></label><div id="pfPickList"></div>',async function(){throw Error("明細を選んでください。");});
    dialog.querySelector('[type="submit"]').hidden=true;
    function show(){var q=value("pfSearch").toLowerCase();dialog.querySelector("#pfPickList").innerHTML=txs.filter(function(t){return eligible(t)&&[t.merchant_name,t.category_name,t.date].join(" ").toLowerCase().indexOf(q)>=0;}).map(txLine).join("");}
    dialog.querySelector("#pfSearch").oninput=show;dialog.querySelector("#pfPickList").onclick=function(ev){var b=ev.target.closest("[data-pf-action=tx]");if(b)editTx(b.dataset.id);};show();
  }
  function download(blob,name){var u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},1000);}
  function csvCell(v){var s=String(v==null?"":v);if(/^[=+\-@\t\r]/.test(s)&&typeof v!=="number")s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  function exportCsv(){
    var activity=tab==="activity",list=activity?activityEntries().filter(function(t){return !activityMonth||String(t.date||"").slice(0,7)===activityMonth;}):taxEntries().filter(function(t){return !!info(t).tax&&info(t).tax!=="private";});
    var rows=[["種別","日付","利用先・内容","費目","支払額","活動区分","精算状況","支給予定","支給額","入金日","税務区分","事業割合","事業経費候補","領収書","備考","申請日","勘定科目"]];
    list.forEach(function(t){var p=info(t);rows.push(["支出",t.date,t.merchant_name,t.category_name,n(t.amount),activityLabels[p.activity]||"",statusLabels[p.status]||"",n(p.expected),n(p.received),p.receivedDate||"",taxLabels[p.tax]||"",n(p.percent),business(t),receiptLabels[p.receipt]||"",p.memo||"",p.submittedDate||"",p.account||""]);});
    if(!activity)incomeEntries().forEach(function(r){var p=data(r);rows.push(["収入",p.date,p.title,p.type,n(p.amount),"","","","","","","","","",p.memo||""]);});
    download(new Blob(["\ufeff"+rows.map(function(r){return r.map(csvCell).join(",");}).join("\r\n")],{type:"text/csv;charset=utf-8"}),(activity?(activityMonth||fiscalYear+"年度")+"_活動経費":calendarYear+"年_確定申告")+".csv");
  }
  root.addEventListener("click",function(ev){var b=ev.target.closest("[data-pf-action]");if(!b)return;var a=b.dataset.pfAction,k=b.dataset.id;if(a==="tab"){tab=k;render();}else if(a==="reload")load();else if(a==="tx")editTx(k);else if(a==="income")editIncome(k);else if(a==="budget")editBudget(k);else if(a==="document")editDocument(k);else if(a==="pick")pick();else if(a==="export")exportCsv();});
  root.addEventListener("change",function(ev){if(ev.target.id==="pfFiscal"){fiscalYear=n(ev.target.value);activityMonth="";render();}else if(ev.target.id==="pfActivityMonth"){activityMonth=ev.target.value;render();}else if(ev.target.id==="pfCalendar"){calendarYear=n(ev.target.value);render();}});
  dialog.addEventListener("close",render);
  window.KakeiboPersonalFinance={setTransactions:function(list,month){txs=(list||[]).filter(function(t){return t.scope==="mine";});homeMonth=month||"";if(loaded)render();else if(!loading&&window.kakeiboDb.hasPersonalUnlock())load();},show:function(){render();load();},edit:function(txId){if(!loaded){load().then(function(){if(loaded)editTx(txId);else alert(error||"事業管理の読み込みが完了していません。");});}else editTx(txId);},reset:function(){epoch++;txs=[];records=[];loaded=false;loading=false;error="";if(dialog.open)dialog.close();root.innerHTML="";}};
})();
