/* Personal ledger-only CSV format editor and remembered mapping flow. */
(function(){
  "use strict";
  var labels={rakuten:"楽天カード",epos:"エポスカード",paypay:"PayPayカード","rakuten-bank":"楽天銀行","hokuriku-bank":"北國銀行","other-card":"その他カード","other-bank":"その他銀行"};
  function el(id){return document.getElementById(id);}
  function isBank(provider){return /-bank$/.test(provider);}
  function defaultName(provider){return /^other-/.test(provider)?"":labels[provider]||"";}
  function init(options){
    var F=window.KakeiboCsvFormat, db=options.database, company=el("csvCardCompany"), name=el("csvCardName"), fileInput=el("csvFileInput"), month=el("csvTargetMonth"), message=el("csvFileMessage");
    var choice=company.previousElementSibling;
    if(!choice||!choice.classList.contains("card-company-choice"))choice=document.querySelector(".card-company-choice");
    ["paypay","rakuten-bank","hokuriku-bank","other-card","other-bank"].forEach(function(key){
      var b=document.createElement("button");b.type="button";b.className="card-company-option";b.setAttribute("role","radio");b.setAttribute("aria-checked","false");b.setAttribute("data-card-company",key);b.textContent=labels[key];choice.appendChild(b);
    });
    el("csvPayer").value="me";el("csvPayer").closest("label").style.display="none";
    var dialog=el("csvImportDialog");
    dialog.querySelector("h3").textContent="明細を読み込む";
    dialog.querySelector(".card-company-title").textContent="取り込み元";
    choice.setAttribute("aria-label","取り込み元");
    dialog.querySelector(".csv-help").textContent="初めてのCSVは列を確認し、次回から同じ形式を自動で読み込みます。登録は確認後にだけ行います。";
    var nameLabel=name.closest("label");nameLabel.firstChild.textContent="カード・口座名";
    name.placeholder="例：PayPayカード";
    var action=document.querySelector(".latest-import-action-copy");if(action)action.textContent="明細を読み込む";
    var panel=document.createElement("section");panel.className="csv-format-panel hidden";panel.setAttribute("aria-label","CSV形式の確認");
    panel.style.cssText="margin:14px 0;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--green-soft);display:grid;gap:8px";
    panel.innerHTML='<strong id="csvFormatStatus">CSVの列を確認</strong><p id="csvFormatNote" class="csv-help" style="margin:0"></p>'+
      '<label>見出しの行<select id="csvFormatHeader"></select></label>'+
      '<label>利用日・取引日<select id="csvFormatDate"></select></label>'+
      '<label>利用先・摘要<select id="csvFormatMerchant"></select></label>'+
      '<label>金額・出金額<select id="csvFormatAmount"></select></label>'+
      '<label>金額の読み方<select id="csvFormatMode"></select></label>'+
      '<p class="csv-help" id="csvFormatExample" style="margin:0;overflow-wrap:anywhere"></p>'+
      '<button type="button" id="csvFormatAi" class="secondary-button">AIで列を提案</button>'+
      '<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="csvFormatRemember" checked style="width:20px;height:20px;min-height:0;margin:0">この形式を次回のために記憶</label>'+
      '<button type="button" id="csvFormatPreview" class="primary-button">この設定で明細を確認する</button>';
    message.after(panel);
    var session=null, rev=0;
    function status(text,error){message.textContent=text;message.classList.toggle("error",!!error);}
    function reset(){rev++;session=null;panel.classList.add("hidden");panel.style.display="none";options.clear();}
    function invalidate(){reset();fileInput.value="";status("取り込み元・対象月を変更しました。ファイルを選び直してください。");}
    name.addEventListener("change",function(){if(session||fileInput.value)invalidate();});
    month.addEventListener("change",function(){if(session||fileInput.value)invalidate();});
    el("csvCardLast4").addEventListener("change",function(){if(session||fileInput.value)invalidate();});
    function sourceKey(){
      var provider=company.value,label=name.value.normalize("NFKC").trim();
      if(!label)throw new Error("カード・口座名を入力してからファイルを選んでください。");
      return provider+"|"+label;
    }
    function selectOption(select,value,text){var o=document.createElement("option");o.value=String(value);o.textContent=text;select.appendChild(o);}
    function currentHeader(){return Number(el("csvFormatHeader").value);}
    function currentMapping(){return {dateIndex:Number(el("csvFormatDate").value),merchantIndex:Number(el("csvFormatMerchant").value),amountIndex:Number(el("csvFormatAmount").value),mode:el("csvFormatMode").value};}
    function updateExample(){
      if(!session)return;
      var row=session.rows[currentHeader()+1]||[],m=currentMapping();
      el("csvFormatExample").textContent="次の行の例："+[m.dateIndex,m.merchantIndex,m.amountIndex].map(function(i){return i>=0?String(row[i]||"—").slice(0,45):"—";}).join(" ／ ");
    }
    function setMapping(p){
      var h=session.rows[currentHeader()];
      ["Date","Merchant","Amount"].forEach(function(k){
        var select=el("csvFormat"+k);select.textContent="";selectOption(select,-1,"選択してください");
        h.forEach(function(v,i){selectOption(select,i,(i+1)+"列目： "+String(v||"（空欄）").slice(0,100));});
        var key=k.toLowerCase()+"Index";select.value=p&&Number.isInteger(p[key])?String(p[key]):"-1";
      });
      var mode=el("csvFormatMode");mode.textContent="";
      selectOption(mode,"","選択してください");
      if(session.bank){
        selectOption(mode,"debit","出金がプラス（入金・空欄は除外）");
        selectOption(mode,"debitnegative","出金がマイナス（入金・空欄は除外）");
      }else{
        selectOption(mode,"charge","利用がプラス、返金がマイナス");
        selectOption(mode,"negativecharge","利用がマイナス、返金がプラス");
      }
      mode.value=p&&p.mode||"";
      updateExample();
    }
    function showPanel(candidates,rowIndex,mapping,title,note){
      var hSelect=el("csvFormatHeader");hSelect.textContent="";
      candidates.forEach(function(c){selectOption(hSelect,c.rowIndex,"行 "+(c.rowIndex+1)+"： "+c.headers.slice(0,4).join(" / ").slice(0,100));});
      hSelect.value=String(rowIndex);panel.classList.remove("hidden");panel.style.display="grid";
      el("csvFormatStatus").textContent=title;el("csvFormatNote").textContent=note;
      el("csvFormatRemember").checked=true;setMapping(mapping);
    }
    function preview(mapping,rowIndex,note){
      if(!session)return;
      options.clear();
      var parsed=F.convert(session.rows,rowIndex,mapping,month.value,session.bank);
      options.preview(parsed,session.fileName,note);
      message.classList.remove("error");
    }
    async function load(file,decode){
      var token=++rev;
      try{
        var key=sourceKey(),bank=isBank(company.value);
        if(file.size>8*1024*1024)throw new Error("CSVは8MB以下に分けてください。");
        if(!month.value)throw new Error("対象月を選んでください。");
        status("CSVの形式を確認しています…");
        var parsed=F.read(decode(await file.arrayBuffer()));if(token!==rev)return;
        var candidates=F.candidateRows(parsed.rows,bank);
        if(!candidates.length)throw new Error("3列以上の見出しを先頭30行から見つけられませんでした。");
        session={rows:parsed.rows,delimiter:parsed.delimiter,bank:bank,key:key,fileName:file.name,candidates:candidates};
        var saved=[],storageWarning="";
        try{saved=await db.getCsvFormats(key);}catch(e){storageWarning="形式の記憶を読み込めませんでした。";}
        if(token!==rev)return;
        var matches=[];
        for(var c of candidates){
          if(!saved.length)break;
          var sig=await F.signature(c.headers,parsed.delimiter);
          if(token!==rev)return;
          var match=saved.find(function(item){return item.signature===sig&&F.valid(item.mapping,c.headers.length,bank);});
          if(match&&!matches.some(function(item){return item.signature===sig;}))matches.push({rowIndex:c.rowIndex,signature:sig,mapping:match.mapping});
        }
        if(matches.length===1){
          var found=matches[0];
          showPanel(candidates,found.rowIndex,found.mapping,"記憶したCSV形式を適用","AIは使っていません。必要なら列を変更して再確認できます。");
          try{preview(found.mapping,found.rowIndex,"記憶した形式（AI未使用）");return;}catch(e){options.clear();status(e.message,true);}
        }
        var best=candidates.slice().sort(function(a,b){return b.score-a.score||a.rowIndex-b.rowIndex;})[0];
        showPanel(candidates,best.rowIndex,best.mapping,"初めてのCSV形式","日付・利用先・金額の列と、支出の符号を確認してください。"+(storageWarning?" "+storageWarning:""));
        status("列を確認して「この設定で明細を確認する」を押してください。");
      }catch(e){if(token===rev){status(e.message||"CSVを読み込めませんでした。",true);options.clear();}}
    }
    el("csvFormatHeader").addEventListener("change",function(){
      if(!session)return;options.clear();setMapping(F.infer(session.rows[currentHeader()],session.bank));
      el("csvFormatStatus").textContent="CSVの列を確認";status("新しい列の設定を確認してください。");
    });
    ["csvFormatDate","csvFormatMerchant","csvFormatAmount","csvFormatMode"].forEach(function(id){
      el(id).addEventListener("change",function(){options.clear();updateExample();status("変更後の設定で明細を確認してください。");});
    });
    el("csvFormatPreview").addEventListener("click",async function(){
      if(!session)return;
      var current=session,token=rev,rowIndex=currentHeader(),mapping=currentMapping(),button=this,remember=el("csvFormatRemember").checked;
      try{
        if(current.key!==sourceKey())throw new Error("取り込み元が変わりました。ファイルを選び直してください。");
        preview(mapping,rowIndex,"列の設定を確認済み");
        if(!remember)return;
        button.disabled=true;
        var sig=await F.signature(current.rows[rowIndex],current.delimiter);
        if(token!==rev)return;
        await db.saveCsvFormat(current.key,sig,mapping);
        if(token===rev){el("csvFormatStatus").textContent="CSV形式を記憶しました";el("csvFormatNote").textContent="次回、同じ見出しのCSVはAIなしで読み込みます。";}
      }catch(e){
        if(token===rev){status(e.message||"設定を保存できませんでした。",true);el("csvFormatNote").textContent="形式を記憶できない場合も、表示された明細は確認して登録できます。";}
      }finally{button.disabled=false;}
    });
    el("csvFormatAi").addEventListener("click",async function(){
      if(!session)return;
      var current=session,token=rev,rowIndex=currentHeader(),headers=current.rows[rowIndex].map(function(x){return String(x).trim();});
      if(headers.length>48||headers.some(function(x){return x.length>80||/\d{5,}|@/.test(x);})){status("個人情報や長い項目が含まれる見出しは送信できません。手動で列を選択してください。",true);return;}
      if(!window.confirm("選択中の見出し名だけをAIに送信して列を提案します。日付・金額・取引データ・口座名は送信しません。見出しが正しいことを確認しましたか？"))return;
      var button=this;button.disabled=true;status("AIに列を問い合わせています…");
      try{
        var proposal=await db.suggestCsvFormat(headers,current.bank);
        if(token!==rev||rowIndex!==currentHeader())return;
        if(!F.valid(proposal,headers.length,current.bank))throw new Error("AIが列を確定できませんでした。手動で確認してください。");
        options.clear();setMapping(proposal);
        el("csvFormatStatus").textContent="AIの提案を確認";status("提案された列と金額の読み方を必ず確認してください。");
      }catch(e){if(token===rev)status(e.message||"AI提案に失敗しました。",true);}finally{button.disabled=false;}
    });
    dialog.addEventListener("close",function(){if(session||fileInput.value){reset();fileInput.value="";status("取り込み元を選んで、ファイルを読み込んでください。");}});
    return {load:load,reset:reset};
  }
  window.KakeiboCsvFormatUi={init:init,defaultName:defaultName};
})();
