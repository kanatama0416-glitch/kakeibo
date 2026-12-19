(function () {
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  var data = {
    categories: [
      { id:1, name:"食費", icon:"🛒" },
      { id:2, name:"日用品", icon:"🧴" },
      { id:3, name:"光熱費", icon:"💡" },
      { id:4, name:"外食", icon:"☕" },
      { id:5, name:"家具・家電", icon:"🪑" },
      { id:6, name:"交通", icon:"🚃" }
    ],
    merchant_rules: [
      { id:1, merchant_name:"スーパー", category_name:"食費", scope:"shared", mode:"auto" },
      { id:2, merchant_name:"ドラッグストア", category_name:"日用品", scope:"shared", mode:"auto" }
    ],
    transactions: [
      { id:101, date:"2026-10-03", merchant_name:"スーパー", amount:4200, category_name:"食費", scope:"shared", payer:"me", status:"confirmed", source:"csv", memo:"CSV取込", card_provider:"rakuten", card_label:"楽天カード", card_id:1, import_batch_id:1, created_at:"2026-10-03T00:42:00.000Z" },
      { id:102, date:"2026-10-08", merchant_name:"電気", amount:6800, category_name:"光熱費", scope:"shared", payer:"partner", status:"confirmed", source:"pdf", memo:"PDF取込", card_provider:"epos", card_label:"エポスカード", card_id:2, import_batch_id:2, created_at:"2026-10-12T12:18:00.000Z" },
      { id:103, date:"2026-10-13", merchant_name:"カフェ", amount:1800, category_name:"外食", scope:"mine", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },
      { id:104, date:"2026-10-21", merchant_name:"ドラッグストア", amount:2600, category_name:"日用品", scope:"shared", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },
      { id:105, date:"2026-10-26", merchant_name:"家具", amount:9500, category_name:"家具・家電", scope:"shared", payer:"partner", status:"confirmed", source:"manual", memo:"テスト" },

      { id:201, date:"2026-11-02", merchant_name:"スーパー", amount:5100, category_name:"食費", scope:"shared", payer:"partner", status:"confirmed", source:"manual", memo:"テスト" },
      { id:202, date:"2026-11-07", merchant_name:"ガス", amount:4300, category_name:"光熱費", scope:"shared", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },
      { id:203, date:"2026-11-14", merchant_name:"ランチ", amount:3200, category_name:"外食", scope:"shared", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },
      { id:204, date:"2026-11-20", merchant_name:"ドラッグストア", amount:2100, category_name:"日用品", scope:"shared", payer:"partner", status:"confirmed", source:"manual", memo:"テスト" },
      { id:205, date:"2026-11-27", merchant_name:"電車", amount:1600, category_name:"交通", scope:"mine", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },

      { id:301, date:"2026-12-01", merchant_name:"スーパー", amount:7600, category_name:"食費", scope:"shared", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },
      { id:302, date:"2026-12-05", merchant_name:"電気", amount:8200, category_name:"光熱費", scope:"shared", payer:"partner", status:"confirmed", source:"manual", memo:"テスト" },
      { id:303, date:"2026-12-12", merchant_name:"ディナー", amount:6200, category_name:"外食", scope:"shared", payer:"partner", status:"confirmed", source:"manual", memo:"テスト" },
      { id:304, date:"2026-12-18", merchant_name:"日用品", amount:3400, category_name:"日用品", scope:"shared", payer:"me", status:"confirmed", source:"manual", memo:"テスト" },
      { id:305, date:"2026-12-24", merchant_name:"家電", amount:12800, category_name:"家具・家電", scope:"shared", payer:"me", status:"confirmed", source:"manual", memo:"テスト" }
    ],
    repayment_plan: {
      id:1,
      title:"テスト立替金",
      original_amount:120000,
      remaining_amount:105000,
      monthly_amount:5000,
      lender:"me",
      borrower:"partner"
    },
    initial_expenses: [
      { id:1, date:"2026-10-01", item_name:"テスト初期費用", amount:120000, payer:"me", memo:"テスト環境" }
    ],
    carryovers: [],
    settings: { id:1, me_share_percent:50, updated_at:null },
    settlements: [],
    repayment_amounts: [
      { id:1, repayment_plan_id:1, repayment_month:"2026-10-01", amount:5000 },
      { id:2, repayment_plan_id:1, repayment_month:"2026-11-01", amount:5000 },
      { id:3, repayment_plan_id:1, repayment_month:"2026-12-01", amount:5000 }
    ],
    repayments: [],
    cards: [
      { id:1, owner:"me", provider:"rakuten", name:"楽天カード", last4:"1234", created_at:"2026-10-03T00:42:00.000Z" },
      { id:2, owner:"partner", provider:"epos", name:"エポスカード", last4:"5678", created_at:"2026-10-12T12:18:00.000Z" }
    ],
    members: [
      { member_key:"me", display_name:"にゃち", email:"me@example.com" },
      { member_key:"partner", display_name:"うー", email:"partner@example.com" }
    ],
    // 毎月の固定費。既存の確認用の金額が変わらないよう、最初は空にしておく。
    recurring_expenses: [],
    import_batches: [
      { id:2, uploader_user_id:"test-partner", uploader_email:"partner@example.com", uploaded_at:"2026-10-12T12:18:00.000Z", target_month:"2026-10-01", card_id:2, file_name:"epos_202610.pdf", source_format:"pdf", read_count:12, imported_count:10, duplicate_count:1, error_count:1, total_amount:48320, created_at:"2026-10-12T12:18:00.000Z" },
      { id:1, uploader_user_id:"test-me", uploader_email:"me@example.com", uploaded_at:"2026-10-03T00:42:00.000Z", target_month:"2026-10-01", card_id:1, file_name:"rakuten_202610.csv", source_format:"csv", read_count:9, imported_count:8, duplicate_count:1, error_count:0, total_amount:32180, created_at:"2026-10-03T00:42:00.000Z" }
    ]
  };

  // Portfolio sample only. Multiple merchants and repeated visits in every month.
  data.transactions=[];
  data.categories=[
    {id:1,name:"食費",icon:"🛒"},{id:2,name:"家賃",icon:"🏠"},{id:3,name:"交通費",icon:"🚃"},{id:4,name:"日用品",icon:"🧴"},{id:5,name:"通信・サブスク",icon:"📱"},{id:6,name:"外食",icon:"☕"},{id:7,name:"仕事",icon:"💼"},{id:8,name:"光熱費",icon:"💡"},{id:9,name:"趣味・娯楽",icon:"🎨"},{id:10,name:"医療費",icon:"🏥"},{id:11,name:"衣服・美容",icon:"👕"},{id:12,name:"保険料",icon:"🛡️"}
  ];
  data.merchant_rules=[];data.cards=[];data.import_batches=[];data.initial_expenses=[];data.repayment_plan=null;data.repayment_amounts=[];data.members=[{member_key:"me",display_name:"デモユーザー",email:"demo@example.com"}];
  var demoItems=[
    [1,"家賃",62000,"家賃",1],
    [2,"まちのスーパー",4800,"食費",2],
    [3,"出張交通費",8500,"交通費",3],
    [4,"制作用品店",3200,"仕事",4],
    [5,"携帯電話",2980,"通信・サブスク",5],
    [6,"喫茶こもれび",1200,"外食",6],
    [7,"暮らしの雑貨店",2300,"日用品",7],
    [8,"まちのスーパー",5600,"食費",8],
    [9,"青果店",1380,"食費",3],
    [10,"駅前ベーカリー",760,"食費",5],
    [11,"青果店",920,"食費",9],
    [12,"コンビニ",540,"食費",7],
    [13,"定食屋",980,"外食",2],
    [14,"喫茶こもれび",680,"外食",9],
    [15,"パスタ店",1480,"外食",8],
    [16,"ドラッグストア",1680,"日用品",2],
    [17,"ドラッグストア",960,"日用品",8],
    [18,"ホームセンター",1320,"日用品",5],
    [19,"鉄道",840,"交通費",2],
    [20,"路線バス",480,"交通費",6],
    [21,"鉄道",1260,"交通費",9],
    [22,"電気料金",4200,"光熱費",4],
    [23,"ガス料金",2800,"光熱費",7],
    [24,"水道料金",1900,"光熱費",8],
    [25,"インターネット",3980,"通信・サブスク",1],
    [26,"音楽サブスク",980,"通信・サブスク",6],
    [27,"映画館",1800,"趣味・娯楽",3],
    [28,"書店",1650,"趣味・娯楽",5],
    [29,"美術館",1200,"趣味・娯楽",9],
    [30,"印刷サービス",2400,"仕事",6],
    [31,"制作用品店",1800,"仕事",9],
    [32,"クリニック",1500,"医療費",4],
    [33,"薬局",820,"医療費",4],
    [34,"衣料品店",3900,"衣服・美容",8],
    [35,"美容室",4800,"衣服・美容",5],
    [36,"医療保険",3100,"保険料",1]
  ];
  for(var m=-2;m<=0;m++){
    var d=new Date();d.setDate(1);d.setMonth(d.getMonth()+m);
    var prefix=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0");
    var last=m===0?new Date().getDate():new Date(d.getFullYear(),d.getMonth()+1,0).getDate();
    demoItems.forEach(function(x){
      var day=Math.min(last,x[4]+(m<0?(x[0]%4)*5:0));
      var amount=x[2];
      if(m<0&&["家賃","通信・サブスク","保険料"].indexOf(x[3])===-1&&x[0]!==3&&x[0]!==4)amount=Math.round(amount*(1+m*.06+(x[0]%3)*.04)/10)*10;
      data.transactions.push({id:900+m*100+x[0],date:prefix+"-"+String(day).padStart(2,"0"),merchant_name:x[1],amount:amount,category_name:x[3],scope:"mine",payer:"me",status:"confirmed",source:"manual",memo:"サンプル"});
    });
  }
  var auditLogs = [];
  var ids = { transaction:1000, initial:100, category:100, rule:100, carry:100, settlement:100, repaymentAmount:100, repayment:100, card:10, batch:10, recurring:10 };

  function now() { return new Date().toISOString(); }
  function monthFirst(month) { return month + "-01"; }
  function addMonth(month) {
    var p = month.split("-");
    var d = new Date(Date.UTC(Number(p[0]), Number(p[1]), 1));
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth()+1).padStart(2,"0") + "-01";
  }
  function log(action, table, recordId, beforeData, afterData) {
    auditLogs.unshift({
      id:auditLogs.length+1,
      changed_at:now(),
      actor_email:"test@example.com",
      action:action,
      table_name:table,
      record_id:String(recordId || ""),
      changed_fields:afterData && beforeData ? Object.keys(afterData).filter(function(k){ return JSON.stringify(beforeData[k]) !== JSON.stringify(afterData[k]); }) : [],
      before_data:beforeData || null,
      after_data:afterData || null
    });
  }

  // 本番DBのトリガーと同じく、精算月は利用日の月から見て最初の未精算月にする。
  function settlementMonthFor(date) {
    return window.KakeiboSettlement.openSettlementMonth(String(date).slice(0,7), data.settlements) + "-01";
  }
  function settlementMonthOfRow(row) {
    return String(row.settlement_month || row.date).slice(0,7);
  }
  function isSettled(month) {
    return data.settlements.some(function(x){return String(x.settlement_month).slice(0,7)===month;});
  }
  function lockedError() { return new Error("SETTLED_MONTH_LOCKED"); }

  async function getInitialData() { return clone(data); }
  async function getAuditLogs() { return clone(auditLogs); }

  async function updateTransaction(id, tx) {
    var row=data.transactions.find(function(x){return Number(x.id)===Number(id);});
    if(!row) return;
    var before=clone(row);
    var sensitive=row.date!==tx.date||Number(row.amount)!==Number(tx.amount)||row.scope!==tx.scope||row.payer!==tx.payer;
    if(sensitive && isSettled(settlementMonthOfRow(row))) throw lockedError();
    var nextSettlementMonth=String(row.date).slice(0,7)!==String(tx.date).slice(0,7)
      ? settlementMonthFor(tx.date)
      : (row.settlement_month || null);
    Object.assign(row,{settlement_month:nextSettlementMonth,date:tx.date,merchant_name:tx.merchant_name,amount:Number(tx.amount),category_name:tx.category_name,scope:tx.scope,payer:tx.payer,me_share_amount:tx.scope==="shared"&&tx.me_share_amount!=null?Number(tx.me_share_amount):null,memo:tx.memo,status:Number(tx.amount)<0?"refunded":"confirmed"});
    log("UPDATE","transactions",id,before,clone(row));
  }
  async function deleteTransaction(id) {
    var i=data.transactions.findIndex(function(x){return Number(x.id)===Number(id);});
    if(i>=0 && isSettled(settlementMonthOfRow(data.transactions[i]))) throw lockedError();
    if(i>=0){var before=data.transactions[i];data.transactions.splice(i,1);log("DELETE","transactions",id,clone(before),null);}
  }
  // 本番と同じく、同じ送信ID（clientRequestId）の再送は登録済みの1件を返す。
  async function addManualTransaction(tx, rememberMerchant, clientRequestId) {
    if(clientRequestId){var sent=data.transactions.find(function(x){return x.client_request_id===clientRequestId;}); if(sent) return clone(sent);}
    var row={client_request_id:clientRequestId||null,id:++ids.transaction,date:tx.date,settlement_month:settlementMonthFor(tx.date),merchant_name:tx.merchant_name,amount:Number(tx.amount),category_name:tx.category_name,scope:tx.scope,payer:tx.payer,me_share_amount:tx.scope==="shared"&&tx.me_share_amount!=null?Number(tx.me_share_amount):null,status:Number(tx.amount)<0?"refunded":"confirmed",source:"manual",memo:tx.memo||""};
    data.transactions.push(row); log("INSERT","transactions",row.id,null,clone(row)); return clone(row);
  }
  async function importCsvTransactions(rows, batchMeta) {
    var meta=batchMeta||{};
    var cardMeta=meta.card||{};
    var card=data.cards.find(function(x){
      return x.owner===(cardMeta.owner||"me") &&
        x.provider===cardMeta.provider &&
        x.name===cardMeta.name &&
        String(x.last4||"")===String(cardMeta.last4||"");
    });
    if(!card){
      card={id:++ids.card,owner:cardMeta.owner||"me",provider:cardMeta.provider||"",name:cardMeta.name||"カード",last4:cardMeta.last4||null,created_at:now()};
      data.cards.push(card);
    }
    var batch={
      id:++ids.batch,
      uploader_user_id:"test-me",
      uploader_email:"me@example.com",
      uploaded_at:now(),
      target_month:String(meta.target_month||"2026-10").slice(0,7)+"-01",
      card_id:card.id,
      file_name:meta.file_name||"test.csv",
      source_format:meta.source_format==="pdf"?"pdf":"csv",
      read_count:Number(meta.read_count||rows.length),
      imported_count:rows.length,
      duplicate_count:Number(meta.duplicate_count||0),
      error_count:Number(meta.error_count||0),
      total_amount:Number(meta.total_amount||0),
      created_at:now()
    };
    data.import_batches.unshift(batch);
    var inserted=[];
    for (var i=0;i<rows.length;i++) {
      var r=rows[i];
      var row={id:++ids.transaction,date:r.date,settlement_month:settlementMonthFor(r.date),merchant_name:r.merchant_name,merchant_raw:r.merchant_raw||r.merchant_name,amount:Number(r.amount),category_name:r.category_name||null,scope:"mine",payer:"me",status:r.category_name?(Number(r.amount)<0?"refunded":"confirmed"):"unclassified",source:r.source||"csv",memo:r.memo||"",card_provider:card.provider,card_label:card.name,card_id:card.id,import_batch_id:batch.id,created_at:now()};
      data.transactions.push(row);
      inserted.push(row);
    }
    return {transactions:clone(inserted),batch:Object.assign(clone(batch),{card:clone(card)})};
  }

  async function addInitialExpense(expense) {
    var row={id:++ids.initial,date:expense.date,item_name:expense.item_name,amount:Number(expense.amount),payer:expense.payer,memo:expense.memo||""};
    data.initial_expenses.push(row); log("INSERT","initial_expenses",row.id,null,clone(row)); return clone(row);
  }
  async function updateInitialExpense(id, expense) {
    var row=data.initial_expenses.find(function(x){return Number(x.id)===Number(id);}); if(!row)return;
    var before=clone(row); Object.assign(row,{date:expense.date,item_name:expense.item_name,amount:Number(expense.amount),payer:expense.payer,memo:expense.memo||""});
    log("UPDATE","initial_expenses",id,before,clone(row)); return clone(row);
  }
  async function deleteInitialExpense(id) {
    data.initial_expenses=data.initial_expenses.filter(function(x){return Number(x.id)!==Number(id);});
  }

  async function saveCarryover(category, fromMonth, amount) {
    var row=data.carryovers.find(function(x){return x.category===category && String(x.from_month).slice(0,7)===fromMonth;});
    if(!row){row={id:++ids.carry,from_month:monthFirst(fromMonth),to_month:addMonth(fromMonth),category:category,amount:Number(amount),updated_at:now()};data.carryovers.push(row);}
    else {row.amount=Number(amount);row.updated_at=now();}
    return clone(row);
  }
  async function deleteCarryover(category, fromMonth) {
    data.carryovers=data.carryovers.filter(function(x){return !(x.category===category && String(x.from_month).slice(0,7)===fromMonth);});
  }

  async function saveAppSettings(percent) { data.settings.me_share_percent=Number(percent);data.settings.updated_at=now();return clone(data.settings); }
  async function addCategory(name,icon) { var row={id:++ids.category,name:String(name),icon:String(icon||"").trim()||null};data.categories.push(row);return clone(row); }
  async function updateCategory(id,name,icon) {
    var row=data.categories.find(function(x){return Number(x.id)===Number(id);}); if(row){var old=row.name;row.name=String(name);row.icon=String(icon||"").trim()||null;data.transactions.forEach(function(t){if(t.category_name===old)t.category_name=row.name;});data.merchant_rules.forEach(function(r){if(r.category_name===old)r.category_name=row.name;});} return clone(row);
  }
  async function deleteCategory(id) {
    var row=data.categories.find(function(x){return Number(x.id)===Number(id);});
    if(row){data.categories=data.categories.filter(function(x){return Number(x.id)!==Number(id);});data.transactions.forEach(function(t){if(t.category_name===row.name)t.category_name=null;});}
  }
  async function saveMerchantRule(rule) {
    var row=rule.id?data.merchant_rules.find(function(x){return Number(x.id)===Number(rule.id);}):null;
    if(!row){row={id:++ids.rule};data.merchant_rules.push(row);}
    Object.assign(row,{merchant_name:rule.merchant_name,category_name:rule.mode==="auto"?rule.category_name:null,scope:"mine",mode:rule.mode||"auto"});return clone(row);
  }
  async function deleteMerchantRule(id) { data.merchant_rules=data.merchant_rules.filter(function(x){return Number(x.id)!==Number(id);}); }

  async function saveMonthlyRepaymentAmount(planId, repaymentMonth, amount) {
    var row=data.repayment_amounts.find(function(x){return Number(x.repayment_plan_id)===Number(planId)&&String(x.repayment_month).slice(0,7)===repaymentMonth;});
    if(!row){row={id:++ids.repaymentAmount,repayment_plan_id:Number(planId),repayment_month:monthFirst(repaymentMonth),amount:Number(amount),updated_at:now()};data.repayment_amounts.push(row);}
    else {row.amount=Number(amount);row.updated_at=now();}
    return clone(row);
  }
  async function updateCard(id, fields) {
    var card=data.cards.find(function(x){return Number(x.id)===Number(id);});
    if(!card) throw new Error("not found");
    var name=String((fields&&fields.name)||"").trim();
    var last4=String((fields&&fields.last4)||"").trim();
    if(!name) throw new Error("CARD_NAME_REQUIRED");
    if(last4 && !/^\d{4}$/.test(last4)) throw new Error("CARD_LAST4_INVALID");
    var before=clone(card);
    card.name=name; card.last4=last4||null;
    data.transactions.forEach(function(t){ if(Number(t.card_id)===Number(id)) t.card_label=name; });
    log("UPDATE","cards",id,before,clone(card));
    return clone(card);
  }
  async function deleteCard(id) {
    if(data.import_batches.some(function(b){return Number(b.card_id)===Number(id);})){
      var err=new Error('update or delete on table "cards" violates foreign key constraint');
      err.code="23503"; throw err;
    }
    var i=data.cards.findIndex(function(x){return Number(x.id)===Number(id);});
    if(i>=0){var before=data.cards[i];data.cards.splice(i,1);log("DELETE","cards",id,clone(before),null);}
  }
  async function markSettlementPaid(settlementMonth, amount, planId, repaymentAmount) {
    data.settlements=data.settlements.filter(function(x){return String(x.settlement_month).slice(0,7)!==settlementMonth;});
    data.settlements.push({id:++ids.settlement,settlement_month:monthFirst(settlementMonth),amount:Number(amount),paid_at:now(),created_at:now(),updated_at:now()});
    if(planId && Number(repaymentAmount)>0){
      data.repayments=data.repayments.filter(function(x){return !(Number(x.repayment_plan_id)===Number(planId)&&String(x.repayment_month).slice(0,7)===settlementMonth);});
      data.repayments.push({id:++ids.repayment,repayment_plan_id:Number(planId),repayment_date:monthFirst(settlementMonth),repayment_month:monthFirst(settlementMonth),amount:Number(repaymentAmount),created_at:now()});
    }
  }
  async function undoSettlementPaid(settlementMonth) {
    data.settlements=data.settlements.filter(function(x){return String(x.settlement_month).slice(0,7)!==settlementMonth;});
    data.repayments=data.repayments.filter(function(x){return String(x.repayment_month).slice(0,7)!==settlementMonth;});
  }

  // ---------- 毎月の固定費（本番の recurring_expenses と kakeibo_generate_recurring_expenses と同じ動き） ----------
  // 今月。テスト環境の画面は今日を 2026年12月として動く（app.js の actualMonthKey）ので、それに合わせる。
  var TEST_CURRENT_MONTH = new Date().getFullYear()+"-"+String(new Date().getMonth()+1).padStart(2,"0");
  function currentMonthJst() {
    return TEST_CURRENT_MONTH;
  }
  async function saveRecurringExpense(input) {
    var error = window.KakeiboRecurring.validate(input);
    if (error) throw new Error("固定費の入力を確認してください。（" + error + "）");
    var fields = {
      name:String(input.name).trim(), amount:Number(input.amount), day_of_month:Number(input.day_of_month),
      category_name:input.category_name || null, scope:input.scope, payer:input.payer,
      me_share_amount:input.scope === "shared" && input.me_share_amount != null ? Number(input.me_share_amount) : null,
      memo:String(input.memo || "").trim(), active:input.active !== false, updated_at:now()
    };
    if (input.id) {
      var row = data.recurring_expenses.find(function(x){ return Number(x.id) === Number(input.id); });
      if (!row) throw new Error("固定費が見つかりません。");
      var before = clone(row);
      if (!row.active && fields.active) {
        var resumeMonth = window.KakeiboRecurring.lastGeneratedAfterResume(row, currentMonthJst());
        row.last_generated_month = resumeMonth ? resumeMonth + "-01" : row.last_generated_month;
      }
      Object.assign(row, fields);
      log("UPDATE","recurring_expenses",row.id,before,clone(row));
      return clone(row);
    }
    var created = Object.assign({ id:++ids.recurring, start_month:input.start_month + "-01", last_generated_month:null, created_at:now() }, fields);
    data.recurring_expenses.push(created);
    log("INSERT","recurring_expenses",created.id,null,clone(created));
    return clone(created);
  }
  async function deleteRecurringExpense(id) {
    var i = data.recurring_expenses.findIndex(function(x){ return Number(x.id) === Number(id); });
    if (i < 0) return;
    var before = data.recurring_expenses[i];
    data.recurring_expenses.splice(i, 1);
    data.transactions.forEach(function(tx){ if (Number(tx.recurring_expense_id) === Number(id)) tx.recurring_expense_id = null; });
    log("DELETE","recurring_expenses",id,clone(before),null);
  }
  async function generateRecurringExpenses() {
    var month = currentMonthJst();
    var inserted = 0;
    data.recurring_expenses.forEach(function (template) {
      var months = window.KakeiboRecurring.monthsToGenerate(template, month);
      if (!months.length) return;
      months.forEach(function (m) {
        var exists = data.transactions.some(function(tx){
          return Number(tx.recurring_expense_id) === Number(template.id) && tx.recurring_month === m + "-01";
        });
        if (exists) return;
        var row = window.KakeiboRecurring.transactionFor(template, m);
        row.id = ++ids.transaction;
        row.settlement_month = settlementMonthFor(row.date);
        row.created_at = now();
        data.transactions.push(row);
        log("INSERT","transactions",row.id,null,clone(row));
        inserted += 1;
      });
      template.last_generated_month = month + "-01";
    });
    return inserted;
  }

  // テスト環境でも通信が切れた状態を再現する（端末をオフラインにすると、本番の通信失敗と同じ形の失敗を返す）。
  function networkFailure() {
    return { message:"TypeError: Failed to fetch", details:"テスト環境：オフライン", hint:"", code:"" };
  }

  var api = {
    getSession:async function(){ return { user:{ id:"test-me", email:"me@example.com" } }; },
    getInitialData:getInitialData,
    getAuditLogs:getAuditLogs,
    updateTransaction:updateTransaction,
    deleteTransaction:deleteTransaction,
    addManualTransaction:addManualTransaction,
    importCsvTransactions:importCsvTransactions,
    addInitialExpense:addInitialExpense,
    updateInitialExpense:updateInitialExpense,
    deleteInitialExpense:deleteInitialExpense,
    saveCarryover:saveCarryover,
    deleteCarryover:deleteCarryover,
    saveAppSettings:saveAppSettings,
    addCategory:addCategory,
    updateCategory:updateCategory,
    deleteCategory:deleteCategory,
    saveMerchantRule:saveMerchantRule,
    deleteMerchantRule:deleteMerchantRule,
    saveMonthlyRepaymentAmount:saveMonthlyRepaymentAmount,
    updateCard:updateCard,
    deleteCard:deleteCard,
    markSettlementPaid:markSettlementPaid,
    undoSettlementPaid:undoSettlementPaid,
    saveRecurringExpense:saveRecurringExpense,
    deleteRecurringExpense:deleteRecurringExpense,
    generateRecurringExpenses:generateRecurringExpenses
  };

  window.kakeiboDb = {};
  Object.keys(api).forEach(function (name) {
    window.kakeiboDb[name] = async function () {
      if (navigator.onLine === false) throw networkFailure();
      return api[name].apply(null, arguments);
    };
  });
})();

(function(){
const db=window.kakeiboDb; db.hasPersonalUnlock=()=>true;db.checkAccess=async()=>true;
const rows=[]; const stamp=new Date().toISOString();
const add=(id,kind,payload,transaction_id=null)=>rows.push({id,kind,payload,transaction_id,updated_at:stamp});
const date=(offset,day)=>{const d=new Date();d.setDate(1);d.setMonth(d.getMonth()+offset);const last=offset===0?new Date().getDate():new Date(d.getFullYear(),d.getMonth()+1,0).getDate();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(Math.min(last,day)).padStart(2,"0");};
for(let m=-2;m<=0;m++){add("income:"+m,"income",{title:"制作業務",type:"business",amount:240000+m*5000,date:date(m,1),accrualDate:date(m,1),project:"デザイン制作"});}
// Sample reimbursement lifecycle: all names, dates and amounts are fictional.
function samplePart(id,offset,day,amount,category,submitted){
 const p={id:"activity",amount,activity:"advance",tax:"advance",expected:amount,activityCategory:category,project:"地域おこし協力隊（サンプル）",percent:100,receipt:"saved",status:submitted?"submitted":"unsubmitted",expenseDate:date(offset,day),paidDate:date(offset,day)};
 add("tx:"+id,"transaction",{parts:[p]},id);
}
samplePart(903,0,3,8500,"旅費交通費",false);
samplePart(930,0,6,2400,"印刷費",true);
samplePart(803,-1,18,8500,"旅費交通費",true);
samplePart(703,-2,18,8500,"旅費交通費",true);
add("batch:application-current","batch",{type:"application",title:"今月の活動経費申請",date:date(0,8),items:[{key:"930:activity",amount:2400}]});
add("batch:application-previous","batch",{type:"application",title:"前月の出張経費申請",date:date(-1,20),items:[{key:"803:activity",amount:8500}]});
add("batch:payment-partial","batch",{type:"payment",title:"出張経費の一部入金",date:date(-1,25),items:[{key:"803:activity",amount:3000}]});
add("batch:application-old","batch",{type:"application",title:"活動経費の申請",date:date(-2,20),items:[{key:"703:activity",amount:8500}]});
add("batch:payment-paid","batch",{type:"payment",title:"活動経費の精算入金",date:date(-2,25),items:[{key:"703:activity",amount:8500}]});
add("tx:904","transaction",{tax:"business",activity:"none",expected:0,percent:100,account:"消耗品費",receipt:"saved",project:"デザイン制作"},904);
add("tx:931","transaction",{tax:"business",activity:"none",expected:0,percent:100,account:"消耗品費",receipt:"saved",project:"デザイン制作"},931);
const fiscalYear=new Date().getFullYear()-(new Date().getMonth()<3?1:0);
[["旅費交通費",120000],["印刷費",50000],["消耗品費",80000],["研修費",60000]].forEach(([category,amount],i)=>add("budget:"+i,"budget",{year:fiscalYear,category,amount}));
db.client={from(table){if(table!=="personal_finance_records")throw Error("Demo only");let op="select",value,filters=[],single=false,range=null;const q={select(){return q},order(){return q},range(a,b){range=[a,b];return q},eq(k,v){filters.push([k,v]);return q},single(){single=true;return q},insert(v){op="insert";value=v;return q},update(v){op="update";value=v;return q},delete(){op="delete";return q},then(resolve,reject){try{let found=rows.filter(r=>filters.every(([k,v])=>r[k]===v));if(op==="insert"){found=[JSON.parse(JSON.stringify(value))];rows.push(...found)}if(op==="update")found.forEach(r=>Object.assign(r,JSON.parse(JSON.stringify(value))));if(op==="delete")found.forEach(r=>rows.splice(rows.indexOf(r),1));if(range)found=found.slice(range[0],range[1]+1);return Promise.resolve({data:JSON.parse(JSON.stringify(single?found[0]||null:found)),error:single&&!found.length?{message:"明細なし"}:null}).then(resolve,reject)}catch(e){return Promise.reject(e).then(resolve,reject)}}};return q;}};
/* Demo CSV mappings are in-memory only; never call external AI or production storage. */
const demoCsvFormats = new Map();
db.getCsvFormats = async function(key){return JSON.parse(JSON.stringify(demoCsvFormats.get(key)||[]));};
db.saveCsvFormat = async function(key,signature,mapping){
  const rows=(demoCsvFormats.get(key)||[]).filter(x=>x.signature!==signature);
  rows.push({signature,mapping:JSON.parse(JSON.stringify(mapping))});demoCsvFormats.set(key,rows);
};
db.suggestCsvFormat = async function(){throw Error("デモではAIを利用しません。列は手動で選択してください。");};

})();