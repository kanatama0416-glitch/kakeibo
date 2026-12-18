/* Personal ledger CSV schema recognition; no transaction contents are persisted. */
(function(root,factory){
  if(typeof module==="object"&&module.exports)module.exports=factory();
  else root.KakeiboCsvFormat=factory();
})(typeof self!=="undefined"?self:this,function(){
  "use strict";
  function norm(v){return String(v==null?"":v).normalize("NFKC").trim();}
  function header(v){return norm(v).toLowerCase().replace(/[\s・._\-—–ー\/\\()\[\]「」]/g,"");}
  function parse(text,delimiter){
    var s=String(text||"").replace(/^\uFEFF/,""), rows=[],row=[],field="",quoted=false;
    function finish(){row.push(field);field="";if(row.some(function(x){return x.trim()!=="";}))rows.push(row);row=[];}
    for(var i=0;i<s.length;i++){
      var c=s[i];
      if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else quoted=false;}else field+=c;}
      else if(c==='"'&&field==="")quoted=true;
      else if(c===delimiter){row.push(field);field="";}
      else if(c==="\n"||c==="\r"){if(c==="\r"&&s[i+1]==="\n")i++;finish();}
      else field+=c;
    }
    if(quoted)throw new Error("CSVの引用符が閉じられていません。");
    if(field!==""||row.length)finish();
    return rows;
  }
  function score(rows){
    var counts={};rows.slice(0,40).forEach(function(r){if(r.length>1)counts[r.length]=(counts[r.length]||0)+1;});
    return Math.max(0,...Object.keys(counts).map(function(k){return counts[k]*Math.min(Number(k),20);}));
  }
  function read(text){
    var options=[",","\t",";"].map(function(d){try{var rows=parse(text,d);return {delimiter:d,rows:rows,score:score(rows)};}catch(e){return null;}}).filter(Boolean).sort(function(a,b){return b.score-a.score;});
    if(!options.length||!options[0].score)throw new Error("複数列のCSVを読み込めませんでした。");
    return options[0];
  }
  var aliases={
    date:["利用日","ご利用日","利用年月日","取引日","取引年月日","年月日","日付","売上日","お取引日","処理日","date","transaction date","purchase date","利用日付"],
    merchant:["利用先","ご利用先","利用店名","ご利用店名","加盟店名","店名","摘要","内容","利用内容","ご利用内容","取引内容","お取引内容","取引先","店舗名","支払先","merchant","description","payee","details","transaction description"],
    amount:["利用金額","ご利用金額","利用額","ご利用額","取引金額","金額","支払金額","支払い金額","お支払金額","利用金額円","金額円","amount","transaction amount","charge amount"],
    debit:["出金額","出金","お支払金額","お支払い金額","支払額","払出金額","引出金額","引落金額","お引出し","お引出し金額","お支払","出金金額","debit","withdrawal","withdrawal amount"],
    credit:["入金額","入金","お預り金額","お預り","預入金額","入金金額","お預入","お預入金額","入金額円","credit","deposit","deposit amount"]
  };
  function exact(h,labels){
    var keys=labels.map(header);var matches=[];
    h.forEach(function(v,i){if(keys.includes(header(v)))matches.push(i);});
    return matches.length===1?matches[0]:-1;
  }
  function infer(h,bank){
    var d=exact(h,aliases.date),m=exact(h,aliases.merchant),a=exact(h,bank?aliases.debit:aliases.amount),c=exact(h,aliases.credit),mode=bank?"debit":"charge";
    // A bank's single generic amount has an ambiguous sign convention: require confirmation.
    if(bank&&a<0){a=exact(h,aliases.amount);mode="";}
    if(!bank&&c>=0&&a<0)mode="";
    return {dateIndex:d,merchantIndex:m,amountIndex:a,mode:mode};
  }
  function valid(p,n,bank){
    return !!p&&["dateIndex","merchantIndex","amountIndex"].every(function(k){return Number.isInteger(p[k])&&p[k]>=0&&p[k]<n;})&&new Set([p.dateIndex,p.merchantIndex,p.amountIndex]).size===3&&(bank?["debit","debitnegative"].includes(p.mode):["charge","negativecharge"].includes(p.mode));
  }
  function candidateRows(rows,bank){
    return rows.slice(0,30).map(function(h,i){var p=infer(h,bank);return {rowIndex:i,headers:h,mapping:p,score:[p.dateIndex,p.merchantIndex,p.amountIndex].filter(function(x){return x>=0;}).length};}).filter(function(x){return x.headers.length>=3;});
  }
  function descriptor(headers,delimiter){
    return JSON.stringify([1,delimiter,headers.map(function(x){return norm(x).toLowerCase();})]);
  }
  async function signature(headers,delimiter){
    var bytes=new TextEncoder().encode(descriptor(headers,delimiter));
    var hash=await globalThis.crypto.subtle.digest("SHA-256",bytes);
    return Array.from(new Uint8Array(hash),function(b){return b.toString(16).padStart(2,"0");}).join("");
  }
  function parseDate(value,target){
    var s=norm(value),m=s.match(/^(\d{4})[\/\.\-年]?(\d{1,2})[\/\.\-月](\d{1,2})(?:日)?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/),y,mo,d;
    if(!m&&/^\d{8}$/.test(s))m=[s,s.slice(0,4),s.slice(4,6),s.slice(6,8)];
    if(m){y=+m[1];mo=+m[2];d=+m[3];}
    else {m=s.match(/^(\d{1,2})[\/\.\-月](\d{1,2})(?:日)?$/);if(!m||!/^\d{4}-\d{2}$/.test(target||""))return null;
      mo=+m[1];d=+m[2];var base=+target.slice(0,4),ref=Date.UTC(base,+target.slice(5)-1,15);
      y=[base-1,base,base+1].sort(function(a,b){return Math.abs(Date.UTC(a,mo-1,d)-ref)-Math.abs(Date.UTC(b,mo-1,d)-ref);})[0];
    }
    if(y<1900||y>2200)return null;
    var dt=new Date(Date.UTC(y,mo-1,d));if(dt.getUTCFullYear()!==y||dt.getUTCMonth()+1!==mo||dt.getUTCDate()!==d)return null;
    return dt.toISOString().slice(0,10);
  }
  function parseAmount(value){
    var s=norm(value).replace(/^[¥￥]/,"").replace(/円$/,"").trim();
    if(!s||s==="-"||s==="—")return null;
    var neg=/^[\-−▲△]/.test(s)||/^\(.*\)$/.test(s)||/-$/.test(s);
    s=s.replace(/^[\-−▲△+]/,"").replace(/^\(|\)$|-$|^[¥￥]/g,"").trim();
    // Fractions, invalid grouping, mixed currencies, and embedded text are never guessed.
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0{1,2})?$/.test(s))return null;
    var n=Number(s.replace(/,/g,""));return Number.isSafeInteger(n)&&n!==0?(neg?-n:n):null;
  }
  function convert(rows,rowIndex,mapping,target,bank){
    var h=rows[rowIndex];if(!h||!valid(mapping,h.length,bank))throw new Error("利用日・利用先・金額の列と金額の読み方を確認してください。");
    var out=[],ignored=0,excluded=0;
    rows.slice(rowIndex+1).forEach(function(values){
      var date=parseDate(values[mapping.dateIndex],target),merchant=norm(values[mapping.merchantIndex]),amount=parseAmount(values[mapping.amountIndex]);
      if(!date||!merchant){ignored++;return;}
      if(bank&&amount==null&&norm(values[mapping.amountIndex])&&!/^(?:[0０]+(?:\.0+)?|[-—])$/.test(norm(values[mapping.amountIndex]))){ignored++;return;}
      if(bank&&(amount==null||(mapping.mode==="debit"&&amount<0)||(mapping.mode==="debitnegative"&&amount>0))){excluded++;return;}
      if(amount==null){ignored++;return;}
      if(mapping.mode==="negativecharge"||mapping.mode==="debitnegative")amount=-amount;
      out.push({date:date,merchant:merchant,amount:amount,needsBankReview:bank&&/カード|クレジット|口座振替|振込|振替|引落|自動送金|楽天|エポス|paypay/i.test(merchant)});
    });
    return {rows:out,ignored:ignored,excluded:excluded};
  }
  return {read:read,parse:parse,header:header,infer:infer,valid:valid,candidateRows:candidateRows,descriptor:descriptor,signature:signature,parseDate:parseDate,parseAmount:parseAmount,convert:convert};
});
