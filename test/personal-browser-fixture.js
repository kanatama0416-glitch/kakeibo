/* Browser regression: dummy records only; no live Supabase access. */
window.KAKEIBO_PERSONAL_MODE=true;
window.fixtureTransactions=[
 {id:1,scope:"mine",status:"confirmed",date:"2026-12-01",merchant_name:"TEST 家賃",amount:65000,category_name:"家賃",created_at:"2026-12-01T01:00:00Z"},
 {id:2,scope:"mine",status:"confirmed",date:"2026-12-02",merchant_name:"TEST 文具",amount:12000,category_name:"日用品",created_at:"2026-12-02T01:00:00Z"},
 {id:3,scope:"shared",status:"confirmed",date:"2026-12-02",merchant_name:"SHARED_SENTINEL",amount:99999}
];
window.fixtureRecords=[];
function copy(x){return JSON.parse(JSON.stringify(x));}
function query(op,row){
 var filters=[];
 var q={eq(k,v){filters.push([k,v]);return q;},select(){return q;},order(){return q;},range(from,to){return Promise.resolve({data:copy(window.fixtureRecords.slice(from,to+1)),error:null});},single(){return Promise.resolve(run(true));},then(resolve,reject){return Promise.resolve(run(false)).then(resolve,reject);}};
 function matches(r){return filters.every(([k,v])=>String(r[k])===String(v));}
 function run(single){
  var rs=window.fixtureRecords, selected=rs.filter(matches);
  if(op==="insert"){if(rs.some(r=>r.id===row.id))return {error:{message:"duplicate"}};rs.push(copy(row));selected=[row];}
  if(op==="update"){selected.forEach(r=>Object.assign(r,copy(row)));}
  if(op==="delete"){window.fixtureRecords=rs.filter(r=>!matches(r));}
  return {data:copy(single?selected[0]||null:selected),error:single&&!selected.length?{message:"not found"}:null};
 }
 return q;
}
window.kakeiboDb={hasPersonalUnlock:()=>true,client:{from(name){if(name!=="personal_finance_records")throw Error("Unexpected table "+name);return {select:()=>query("select"),insert:row=>query("insert",row),update:row=>query("update",row),delete:()=>query("delete")};}},getInitialData:async()=>({transactions:copy(window.fixtureTransactions)})};
window.fixtureDownloads=[];
URL.createObjectURL=function(blob){window.fixtureDownloads.push(blob);return "blob:fixture-download";};
URL.revokeObjectURL=function(){};
HTMLAnchorElement.prototype.click=function(){};
window.alert=function(message){throw Error("Unexpected alert: "+message);};
window.confirm=()=>true;
