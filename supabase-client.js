(function () {
  var config = window.KAKEIBO_CONFIG || {};
  if (!config.supabaseUrl || !config.supabaseAnonKey || !window.supabase) {
    throw new Error("Supabase configuration is missing.");
  }

  var personal = window.KAKEIBO_PERSONAL_MODE === true;
  var personalToken = null;
  function personalFetch(input, init) {
    var url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (personalToken && url.origin === new URL(config.supabaseUrl).origin && url.pathname.indexOf("/rest/v1/") === 0) {
      var headers = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
      headers.set("x-kakeibo-personal-token", personalToken);
      return window.fetch(input, Object.assign({}, init, { headers:headers, cache:"no-store" }));
    }
    return window.fetch(input, init);
  }

  var client = window.supabase.createClient(
    config.supabaseUrl,
    config.supabaseAnonKey,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      },
      global: personal ? { fetch: personalFetch } : {}
    }
  );

  function ledgerTable(name) { return client.from(personal ? "personal_" + name : name); }
  function ledgerRpc(name, args) { return client.rpc(personal ? name.replace(/^kakeibo_/, "personal_") : name, args); }
  function ledgerColumns(columns) { return personal ? columns.replace(/categories\(/g, "categories:personal_categories(") : columns; }
  async function unlockPersonal(pin) {
    if (!personal) throw new Error("PERSONAL_MODE_REQUIRED");
    var result = await client.rpc("personal_unlock", { pin:pin });
    if (result.error) throw result.error;
    personalToken = typeof result.data === "string" ? result.data : null;
    return !!personalToken;
  }
  function hasPersonalUnlock() { return !!personalToken; }
  function clearPersonalUnlock() { personalToken = null; }
  async function lockPersonal() {
    if (!personalToken) return;
    try { await client.rpc("personal_lock"); } finally { clearPersonalUnlock(); }
  }

  function categoryName(row) {
    return row && row.categories ? row.categories.name : null;
  }

  async function getSession() {
    var result = await client.auth.getSession();
    if (result.error) throw result.error;
    return result.data.session;
  }

  async function signInWithPassword(email, password) {
    var result = await client.auth.signInWithPassword({
      email: email,
      password: password
    });
    if (result.error) throw result.error;
    return result.data;
  }

  async function signUpWithPassword(email, password) {
    var redirectTo = window.location.origin + window.location.pathname;
    var result = await client.auth.signUp({
      email: email,
      password: password,
      options: {
        emailRedirectTo: redirectTo
      }
    });
    if (result.error) throw result.error;
    return result.data;
  }

  async function sendPasswordReset(email) {
    var redirectTo = window.location.origin + window.location.pathname;
    var result = await client.auth.resetPasswordForEmail(email, {
      redirectTo: redirectTo
    });
    if (result.error) throw result.error;
    return result.data;
  }

  async function updatePassword(password) {
    var result = await client.auth.updateUser({ password: password });
    if (result.error) throw result.error;
    return result.data;
  }

  async function signOut() {
    if (personal) { try { await lockPersonal(); } catch (error) { clearPersonalUnlock(); } }
    var result = await client.auth.signOut();
    if (result.error) throw result.error;
  }

  function onAuthStateChange(callback) {
    return client.auth.onAuthStateChange(function (event, session) {
      callback(event, session);
    });
  }

  async function checkAccess() {
    var result = await ledgerTable("app_settings").select("id").eq("id", 1).limit(1);
    if (result.error) throw result.error;
    return (result.data || []).length > 0;
  }

  async function fetchAllTransactions() {
    var pageSize = 1000;
    var from = 0;
    var all = [];

    while (true) {
      var result = await ledgerTable("transactions")
        .select(ledgerColumns("id,transaction_date,settlement_month,merchant_name,merchant_raw,amount,scope,payer,me_share_amount,status,source,memo,is_demo,card_provider,card_label,card_id,import_batch_id,recurring_expense_id,created_at,categories(name)"))
        .eq("is_demo", false)
        .order("transaction_date", { ascending:false })
        .order("id", { ascending:false })
        .range(from, from + pageSize - 1);
      if (result.error) throw result.error;
      var rows = result.data || [];
      all = all.concat(rows);
      if (rows.length < pageSize) break;
      from += pageSize;
    }
    return all;
  }

  async function getInitialData() {
    var session = await getSession();
    if (!session) throw new Error("Not authenticated");

    var results = await Promise.all([
      ledgerTable("categories").select("id,name,icon").order("id"),
      ledgerTable("merchant_rules").select(ledgerColumns("id,merchant_name,scope,mode,is_demo,categories(name)")).order("id"),
      fetchAllTransactions(),
      ledgerTable("repayment_plans")
        .select("id,title,original_amount,remaining_amount,monthly_amount,lender,borrower,is_demo")
        .eq("is_demo", false)
        .order("id")
        .limit(1),
      ledgerTable("initial_expenses")
        .select("id,expense_date,item_name,amount,payer,memo,created_at")
        .order("expense_date", { ascending:false })
        .order("id", { ascending:false }),
      ledgerTable("monthly_carryovers")
        .select("id,from_month,to_month,category,amount,updated_at")
        .order("from_month", { ascending:true }),
      ledgerTable("app_settings")
        .select("id,me_share_percent,updated_at")
        .eq("id", 1)
        .limit(1),
      ledgerTable("monthly_settlements")
        .select("id,settlement_month,amount,paid_at,created_at,updated_at")
        .order("settlement_month", { ascending:true }),
      ledgerTable("monthly_repayment_amounts")
        .select("id,repayment_plan_id,repayment_month,amount,updated_at")
        .order("repayment_month", { ascending:true }),
      ledgerTable("repayments")
        .select("id,repayment_plan_id,repayment_date,repayment_month,amount,is_demo,created_at")
        .eq("is_demo", false)
        .order("repayment_month", { ascending:true }),
      ledgerTable("cards")
        .select("id,owner,provider,name,last4,created_at")
        .order("created_at", { ascending:false }),
      ledgerTable("import_batches")
        .select("id,uploader_user_id,uploader_email,uploaded_at,target_month,card_id,file_name,source_format,read_count,imported_count,duplicate_count,error_count,total_amount,created_at")
        .order("uploaded_at", { ascending:false }),
      ledgerTable("recurring_expenses")
        .select(RECURRING_COLUMNS)
        .order("day_of_month", { ascending:true })
        .order("id", { ascending:true })
    ]);

    results.forEach(function (r, index) {
      if (index !== 2 && r.error) throw r.error;
    });

    // メンバー表（表示名とメールの対応）。未設定・取得失敗でもアプリは既定の名前で動かす。
    var members = [];
    try {
      var memberResult = await ledgerRpc("kakeibo_members");
      if (!memberResult.error) members = memberResult.data || [];
    } catch (error) {
      console.warn(error);
    }

    return {
      categories: results[0].data || [],
      merchant_rules: (results[1].data || []).map(function (r) {
        return {
          id:r.id,
          merchant_name:r.merchant_name,
          category_name:categoryName(r),
          scope:r.scope,
          mode:r.mode
        };
      }),
      transactions: (results[2] || []).map(function (t) {
        return {
          id:t.id,
          date:t.transaction_date,
          // 精算月（DB が決める）。利用日の月と違えば、精算済みの月に後から追加された明細。
          settlement_month:t.settlement_month || null,
          merchant_name:t.merchant_name,
          merchant_raw:t.merchant_raw,
          amount:t.amount,
          category_name:categoryName(t),
          scope:t.scope,
          payer:t.payer,
          me_share_amount:t.me_share_amount == null ? null : Number(t.me_share_amount),
          status:t.status,
          source:t.source,
          memo:t.memo,
          card_provider:t.card_provider,
          card_label:t.card_label,
          card_id:t.card_id,
          import_batch_id:t.import_batch_id,
          // 毎月の固定費から自動で入れた支出なら、元の固定費の id。
          recurring_expense_id:t.recurring_expense_id == null ? null : Number(t.recurring_expense_id),
          created_at:t.created_at
        };
      }),
      repayment_plan: (results[3].data || [])[0] || null,
      initial_expenses: (results[4].data || []).map(function (x) {
        return {
          id:x.id,
          date:x.expense_date,
          item_name:x.item_name,
          amount:x.amount,
          payer:x.payer,
          memo:x.memo
        };
      }),
      carryovers: (results[5].data || []).map(function (x) {
        return {
          id:x.id,
          from_month:x.from_month,
          to_month:x.to_month,
          category:x.category,
          amount:x.amount,
          updated_at:x.updated_at
        };
      }),
      settings: (results[6].data || [])[0] || { id:1, me_share_percent:50, updated_at:null },
      settlements: (results[7].data || []).map(function (x) {
        return {
          id:x.id,
          settlement_month:x.settlement_month,
          amount:Number(x.amount || 0),
          paid_at:x.paid_at,
          created_at:x.created_at,
          updated_at:x.updated_at
        };
      }),
      repayment_amounts: (results[8].data || []).map(function (x) {
        return {
          id:x.id,
          repayment_plan_id:Number(x.repayment_plan_id),
          repayment_month:x.repayment_month,
          amount:Number(x.amount || 0),
          updated_at:x.updated_at
        };
      }),
      repayments: (results[9].data || []).map(function (x) {
        return {
          id:x.id,
          repayment_plan_id:Number(x.repayment_plan_id),
          repayment_date:x.repayment_date,
          repayment_month:x.repayment_month,
          amount:Number(x.amount || 0),
          created_at:x.created_at
        };
      }),
      cards: results[10].data || [],
      import_batches: results[11].data || [],
      recurring_expenses: (results[12].data || []).map(mapRecurringExpense),
      members: members
    };
  }

  // ---------- 毎月の固定費 ----------
  var RECURRING_COLUMNS = ledgerColumns("id,name,amount,day_of_month,scope,payer,me_share_amount,memo,start_month,last_generated_month,active,created_at,updated_at,categories(name)");

  function mapRecurringExpense(r) {
    return {
      id:r.id,
      name:r.name,
      amount:Number(r.amount),
      day_of_month:Number(r.day_of_month),
      category_name:categoryName(r),
      scope:r.scope,
      payer:r.payer,
      me_share_amount:r.me_share_amount == null ? null : Number(r.me_share_amount),
      memo:r.memo || "",
      start_month:r.start_month,
      last_generated_month:r.last_generated_month,
      active:r.active !== false,
      created_at:r.created_at,
      updated_at:r.updated_at
    };
  }

  // 固定費の追加・変更。id があれば変更（開始月は変えない）。入力は lib/recurring.js の validate() と同じ形。
  async function saveRecurringExpense(input) {
    var error = window.KakeiboRecurring.validate(input, personal);
    if (error) throw new Error("固定費の入力を確認してください。（" + error + "）");

    var categoryId = null;
    if (input.category_name) {
      var categoryResult = await ledgerTable("categories")
        .select("id").eq("name", input.category_name).limit(1);
      if (categoryResult.error) throw categoryResult.error;
      categoryId = categoryResult.data[0] ? categoryResult.data[0].id : null;
    }

    var payload = {
      name:window.KakeiboCore.normalizeText(input.name),
      amount:Number(input.amount),
      day_of_month:Number(input.day_of_month),
      category_id:categoryId,
      scope:input.scope,
      payer:input.payer,
      me_share_amount:input.scope === "shared" && input.me_share_amount != null ? Number(input.me_share_amount) : null,
      memo:String(input.memo || "").trim() || null,
      active:input.active !== false
    };

    var result = input.id
      ? await ledgerTable("recurring_expenses").update(payload).eq("id", Number(input.id)).select(RECURRING_COLUMNS).single()
      : await ledgerTable("recurring_expenses")
          .insert(Object.assign({ start_month:input.start_month + "-01" }, payload))
          .select(RECURRING_COLUMNS).single();
    if (result.error) throw result.error;
    return mapRecurringExpense(result.data);
  }

  // 固定費を消す。これまでに入れた支出は明細に残る（元の固定費との対応だけ外れる）。
  async function deleteRecurringExpense(id) {
    var result = await ledgerTable("recurring_expenses").delete().eq("id", Number(id));
    if (result.error) throw result.error;
  }

  // 開始月〜今月のまだ入れていない月の支出を入れる。入れた件数を返す。
  async function generateRecurringExpenses() {
    var result = await ledgerRpc("kakeibo_generate_recurring_expenses");
    if (result.error) throw result.error;
    return Number(result.data || 0);
  }

  function normalizeMerchantKey(value) {
    return String(value || "").normalize("NFKC").toLowerCase()
      .replace(/[\s　]/g, "")
      .replace(/[・･._\-—–ー\/\\（）()［\]\[\]「」『』]/g, "");
  }

  async function upsertMerchantRuleForTransaction(merchantName, categoryId, scope) {
    // 立替は店舗ルールにしない（merchant_rules の scope は shared / mine / partner のみ）。
    if (scope === "advance") return;
    var rulesResult = await ledgerTable("merchant_rules")
      .select("id,merchant_name")
      .eq("is_demo", false);
    if (rulesResult.error) throw rulesResult.error;

    var key = normalizeMerchantKey(merchantName);
    var existing = (rulesResult.data || []).find(function (row) {
      return normalizeMerchantKey(row.merchant_name) === key;
    });

    var payload = {
      merchant_name:merchantName,
      category_id:categoryId,
      scope:scope,
      mode:"auto",
      is_demo:false
    };

    var result = existing
      ? await ledgerTable("merchant_rules").update(payload).eq("id", existing.id)
      : await ledgerTable("merchant_rules").insert(payload);
    if (result.error) throw result.error;
  }

  // 金額を指定して分けた共同支出の、にゃちの負担額。共同以外・未指定は null（DB の制約と同じ）。
  function splitAmountFor(tx) {
    if (tx.scope !== "shared" || tx.me_share_amount === null || tx.me_share_amount === undefined) return null;
    var value = Number(tx.me_share_amount);
    if (!Number.isInteger(value)) throw new Error("負担額は整数で指定してください。");
    return value;
  }

  async function updateTransaction(id, tx, rememberMerchant) {
    var categoryResult = await ledgerTable("categories")
      .select("id")
      .eq("name", tx.category_name)
      .limit(1);
    if (categoryResult.error) throw categoryResult.error;

    var categoryId = categoryResult.data[0] ? categoryResult.data[0].id : null;
    if (!categoryId) throw new Error("費目を選んでください。");

    var amount = Number(tx.amount || 0);
    if (!Number.isFinite(amount) || amount === 0) {
      throw new Error("金額は0円以外で指定してください。");
    }

    var updateResult = await ledgerTable("transactions")
      .update({
        transaction_date:tx.date,
        merchant_name:String(tx.merchant_name || "").trim(),
        amount:Math.round(amount),
        category_id:categoryId,
        scope:tx.scope,
        payer:tx.payer,
        me_share_amount:splitAmountFor(tx),
        status:amount < 0 ? "refunded" : "confirmed",
        memo:tx.memo || null
      })
      .eq("id", id)
      .eq("is_demo", false);
    if (updateResult.error) throw updateResult.error;

    if (rememberMerchant) {
      await upsertMerchantRuleForTransaction(
        String(tx.merchant_name || "").trim(),
        categoryId,
        tx.scope
      );
    }
  }

  async function savePersonalExpense(id, tx, payload, requestId, expectedUpdatedAt) {
    if(!personal||!hasPersonalUnlock())throw new Error("個人用家計簿の再認証が必要です。");
    var result=await client.rpc("personal_save_expense",{p_id:id||null,p_entry:tx,p_finance:payload,p_request_id:requestId||null,p_expected_updated_at:expectedUpdatedAt||null});
    if(result.error)throw result.error;
    if(!result.data||!result.data.id||!result.data.finance)throw new Error("保存結果を確認できません。");
    return result.data;
  }

  async function deleteTransaction(id) {
    var result = await ledgerTable("transactions")
      .delete()
      .eq("id", id)
      .eq("is_demo", false);
    if (result.error) throw result.error;
  }

  var MANUAL_TX_COLUMNS = "id,transaction_date,merchant_name,amount,scope,payer,me_share_amount,status,source,memo,client_request_id";

  // 支出の手入力。clientRequestId（端末で発行した送信ID）を付けると、同じ送信IDでの再送は
  // 新しく登録せずに登録済みの1件を返す（オフライン追加の再送・応答が届かなかった場合の二重登録防止）。
  async function addManualTransaction(tx, rememberMerchant, clientRequestId) {
    var categoryResult = await ledgerTable("categories")
      .select("id").eq("name", tx.category_name).limit(1);
    if (categoryResult.error) throw categoryResult.error;
    var categoryId = categoryResult.data[0] ? categoryResult.data[0].id : null;

    var amount = Number(tx.amount || 0);
    if (!Number.isFinite(amount) || amount === 0) {
      throw new Error("金額は0円以外で指定してください。");
    }

    var result = await ledgerTable("transactions").insert({
      transaction_date:tx.date,
      merchant_name:tx.merchant_name,
      amount:Math.round(amount),
      category_id:categoryId,
      scope:tx.scope,
      payer:tx.payer,
      me_share_amount:splitAmountFor(tx),
      status:amount < 0 ? "refunded" : "confirmed",
      source:"manual",
      memo:tx.memo || null,
      is_demo:false,
      client_request_id:clientRequestId || null
    }).select(MANUAL_TX_COLUMNS).single();

    if (result.error && clientRequestId && isDuplicateRequest(result.error)) {
      result = await ledgerTable("transactions")
        .select(MANUAL_TX_COLUMNS)
        .eq("client_request_id", clientRequestId)
        .single();
    }
    if (result.error) throw result.error;

    if (rememberMerchant) {
      await upsertMerchantRuleForTransaction(
        String(tx.merchant_name || "").trim(),
        categoryId,
        tx.scope
      );
    }

    return result.data;
  }

  function isDuplicateRequest(error) {
    return error.code === "23505" &&
      /client_request_id/.test(String(error.message || "") + " " + String(error.details || ""));
  }

  async function findOrCreateCard(card) {
    var owner = card && card.owner === "partner" ? "partner" : "me";
    var provider = String((card && card.provider) || "").trim();
    var name = String((card && card.name) || "").trim();
    var last4 = String((card && card.last4) || "").trim() || null;
    if (!provider || !name) throw new Error("カード情報を確認してください。");
    if (last4 && !/^\d{4}$/.test(last4)) throw new Error("カード番号下4桁は4桁の数字で入力してください。");

    function baseLookup() {
      var query = ledgerTable("cards")
        .select("id,owner,provider,name,last4,created_at")
        .eq("owner", owner)
        .eq("provider", provider)
        .eq("name", name);
      return last4 ? query.eq("last4", last4) : query.is("last4", null);
    }

    var existing = await baseLookup().limit(1);
    if (existing.error) throw existing.error;
    if ((existing.data || [])[0]) return existing.data[0];

    var inserted = await ledgerTable("cards")
      .insert({ owner:owner, provider:provider, name:name, last4:last4 })
      .select("id,owner,provider,name,last4,created_at")
      .single();

    if (inserted.error && inserted.error.code === "23505") {
      existing = await baseLookup().limit(1);
      if (existing.error) throw existing.error;
      if ((existing.data || [])[0]) return existing.data[0];
    }
    if (inserted.error) throw inserted.error;
    return inserted.data;
  }

  async function getCsvFormats(sourceKey) {
    if (!personal || !personalToken) throw new Error("個人用家計簿のロックを解除してください。");
    var result = await ledgerTable("csv_formats").select("signature,mapping").eq("source_key", sourceKey);
    if (result.error) throw result.error;
    return result.data || [];
  }
  async function saveCsvFormat(sourceKey, signature, mapping) {
    if (!personal || !personalToken) throw new Error("個人用家計簿のロックを解除してください。");
    var result = await ledgerTable("csv_formats").upsert({
      source_key:sourceKey, signature:signature, mapping:mapping, updated_at:new Date().toISOString()
    }, {onConflict:"source_key,signature"}).select("signature").single();
    if (result.error) throw result.error;
    return result.data;
  }
  async function suggestCsvFormat(headers, bank) {
    if (!personal || !personalToken) throw new Error("個人用家計簿のロックを解除してください。");
    var result = await client.functions.invoke("csv-format-suggest", {
      headers:{"x-kakeibo-personal-token":personalToken}, body:{headers:headers, bank:bank}
    });
    if (result.error) throw new Error("AI提案を利用できません。API設定を確認するか、列を手動で選択してください。");
    return result.data;
  }

  async function importCsvTransactions(rows, batchMeta) {
    if (!rows || !rows.length) return { transactions:[], batch:null };

    var categoryResult = await ledgerTable("categories").select("id,name");
    if (categoryResult.error) throw categoryResult.error;
    var categoryIds = {};
    (categoryResult.data || []).forEach(function (category) {
      categoryIds[category.name] = category.id;
    });

    var card = await findOrCreateCard((batchMeta && batchMeta.card) || {});
    var targetMonth = String((batchMeta && batchMeta.target_month) || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(targetMonth)) throw new Error("対象月を選んでください。");

    var batchInsert = await ledgerTable("import_batches")
      .insert({
        target_month:targetMonth + "-01",
        card_id:card.id,
        file_name:String((batchMeta && batchMeta.file_name) || "card-statement"),
        source_format:(batchMeta && batchMeta.source_format) === "pdf" ? "pdf" : "csv",
        read_count:Number((batchMeta && batchMeta.read_count) || rows.length),
        imported_count:rows.length,
        duplicate_count:Number((batchMeta && batchMeta.duplicate_count) || 0),
        error_count:Number((batchMeta && batchMeta.error_count) || 0),
        total_amount:Math.round(Number((batchMeta && batchMeta.total_amount) || 0))
      })
      .select("id,uploader_user_id,uploader_email,uploaded_at,target_month,card_id,file_name,source_format,read_count,imported_count,duplicate_count,error_count,total_amount,created_at")
      .single();
    if (batchInsert.error) throw batchInsert.error;
    var batch = batchInsert.data;

    var payload = rows.map(function (tx) {
      var amount = Number(tx.amount || 0);
      var categoryId = tx.category_name ? (categoryIds[tx.category_name] || null) : null;
      return {
        transaction_date:tx.date,
        merchant_name:tx.merchant_name,
        merchant_raw:tx.merchant_raw || tx.merchant_name,
        amount:Math.round(amount),
        category_id:categoryId,
        scope:categoryId ? (tx.scope || "shared") : null,
        payer:tx.payer || "me",
        status:categoryId ? (amount < 0 ? "refunded" : "confirmed") : "unclassified",
        source:tx.source === "pdf" ? "pdf" : "csv",
        memo:tx.memo || null,
        card_provider:card.provider,
        card_label:card.name,
        card_id:card.id,
        import_batch_id:batch.id,
        is_demo:false
      };
    }).filter(function (row) {
      return row.amount !== 0;
    });

    if (!payload.length) {
      await ledgerTable("import_batches").delete().eq("id", batch.id);
      return { transactions:[], batch:null };
    }

    var result = await ledgerTable("transactions")
      .insert(payload)
      .select("id,transaction_date,merchant_name,amount,scope,payer,status,source,memo,card_provider,card_label,card_id,import_batch_id,created_at");
    if (result.error) {
      await ledgerTable("import_batches").delete().eq("id", batch.id);
      throw result.error;
    }

    batch.card = card;
    return { transactions:result.data || [], batch:batch };
  }

  async function addInitialExpense(expense) {
    var result = await ledgerTable("initial_expenses")
      .insert({
        expense_date: expense.date,
        item_name: expense.item_name,
        amount: expense.amount,
        payer: expense.payer,
        memo: expense.memo || null
      })
      .select("id,expense_date,item_name,amount,payer,memo")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function updateInitialExpense(id, expense) {
    var result = await ledgerTable("initial_expenses")
      .update({
        expense_date: expense.date,
        item_name: expense.item_name,
        amount: expense.amount,
        payer: expense.payer,
        memo: expense.memo || null
      })
      .eq("id", id)
      .select("id,expense_date,item_name,amount,payer,memo")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function deleteInitialExpense(id) {
    var result = await ledgerTable("initial_expenses")
      .delete()
      .eq("id", id);
    if (result.error) throw result.error;
  }

  function nextMonthFirst(monthKey) {
    var parts = monthKey.split("-");
    var year = Number(parts[0]);
    var month = Number(parts[1]) + 1;
    if (month > 12) {
      year += 1;
      month = 1;
    }
    return year + "-" + String(month).padStart(2, "0") + "-01";
  }

  async function saveCarryover(category, fromMonth, amount) {
    var row = {
      from_month: fromMonth + "-01",
      to_month: nextMonthFirst(fromMonth),
      category: category,
      amount: Number(amount),
      updated_at: new Date().toISOString()
    };

    var result = await ledgerTable("monthly_carryovers")
      .upsert(row, { onConflict: "from_month,category" })
      .select("id,from_month,to_month,category,amount,updated_at")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function deleteCarryover(category, fromMonth) {
    var result = await ledgerTable("monthly_carryovers")
      .delete()
      .eq("from_month", fromMonth + "-01")
      .eq("category", category);
    if (result.error) throw result.error;
  }

  async function saveAppSettings(meSharePercent) {
    var percent = Number(meSharePercent);
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      throw new Error("負担割合は0〜100の整数で指定してください。");
    }

    var result = await ledgerTable("app_settings")
      .upsert({
        id:1,
        me_share_percent:percent,
        updated_at:new Date().toISOString()
      }, { onConflict:"id" })
      .select("id,me_share_percent,updated_at")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function addCategory(name, icon) {
    var value = String(name || "").trim();
    var iconValue = String(icon || "").trim() || null;
    if (!value) throw new Error("費目名を入力してください。");

    var result = await ledgerTable("categories")
      .insert({ name:value, icon:iconValue, is_demo:false })
      .select("id,name,icon")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function updateCategory(id, name, icon) {
    var value = String(name || "").trim();
    var iconValue = String(icon || "").trim() || null;
    if (!value) throw new Error("費目名を入力してください。");

    var result = await ledgerTable("categories")
      .update({ name:value, icon:iconValue })
      .eq("id", Number(id))
      .select("id,name,icon")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function deleteCategory(id) {
    var result = await ledgerTable("categories")
      .delete()
      .eq("id", Number(id));
    if (result.error) throw result.error;
  }

  async function saveMerchantRule(rule) {
    var categoryId = null;
    if (rule.mode === "auto") {
      var categoryResult = await ledgerTable("categories")
        .select("id")
        .eq("name", rule.category_name)
        .limit(1);
      if (categoryResult.error) throw categoryResult.error;
      categoryId = categoryResult.data[0] ? categoryResult.data[0].id : null;
      if (!categoryId) throw new Error("費目を選んでください。");
    }

    var payload = {
      merchant_name:String(rule.merchant_name || "").trim(),
      category_id:categoryId,
      scope:rule.scope || "shared",
      mode:rule.mode || "auto",
      is_demo:false
    };
    if (!payload.merchant_name) throw new Error("店舗名を入力してください。");

    var rulesResult = await ledgerTable("merchant_rules")
      .select("id,merchant_name")
      .eq("is_demo", false);
    if (rulesResult.error) throw rulesResult.error;

    var key = normalizeMerchantKey(payload.merchant_name);
    var duplicate = (rulesResult.data || []).find(function (row) {
      return normalizeMerchantKey(row.merchant_name) === key &&
        Number(row.id) !== Number(rule.id || 0);
    });

    var targetId = rule.id || (duplicate && duplicate.id) || null;
    var query = targetId
      ? ledgerTable("merchant_rules").update(payload).eq("id", Number(targetId))
      : ledgerTable("merchant_rules").insert(payload);

    var result = await query
      .select(ledgerColumns("id,merchant_name,scope,mode,is_demo,categories(name)"))
      .single();
    if (result.error) throw result.error;

    return {
      id:result.data.id,
      merchant_name:result.data.merchant_name,
      category_name:categoryName(result.data),
      scope:result.data.scope,
      mode:result.data.mode
    };
  }

  async function deleteMerchantRule(id) {
    var result = await ledgerTable("merchant_rules")
      .delete()
      .eq("id", Number(id));
    if (result.error) throw result.error;
  }

  async function saveMonthlyRepaymentAmount(planId, repaymentMonth, amount) {
    var value = Number(amount);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error("返済額は0円以上で指定してください。");
    }

    var result = await ledgerTable("monthly_repayment_amounts")
      .upsert({
        repayment_plan_id:Number(planId),
        repayment_month:repaymentMonth + "-01",
        amount:Math.round(value),
        updated_at:new Date().toISOString()
      }, { onConflict:"repayment_plan_id,repayment_month" })
      .select("id,repayment_plan_id,repayment_month,amount,updated_at")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function updateCard(id, fields) {
    var name = String((fields && fields.name) || "").trim();
    var last4 = String((fields && fields.last4) || "").trim();
    if (!name) throw new Error("CARD_NAME_REQUIRED");
    if (last4 && !/^\d{4}$/.test(last4)) throw new Error("CARD_LAST4_INVALID");
    var result = await ledgerTable("cards")
      .update({ name:name, last4:last4 || null })
      .eq("id", id)
      .select("id,owner,provider,name,last4,created_at")
      .single();
    if (result.error) throw result.error;
    return result.data;
  }

  async function deleteCard(id) {
    var result = await ledgerTable("cards").delete().eq("id", id);
    if (result.error) throw result.error;
  }

  async function markSettlementPaid(settlementMonth, amount, planId, repaymentAmount) {
    var result = await ledgerRpc("kakeibo_mark_settlement_paid", {
      p_settlement_month:settlementMonth + "-01",
      p_settlement_amount:Math.round(Number(amount || 0)),
      p_plan_id:planId ? Number(planId) : null,
      p_repayment_amount:Math.round(Number(repaymentAmount || 0))
    });
    if (result.error) throw result.error;
  }

  async function undoSettlementPaid(settlementMonth) {
    var result = await ledgerRpc("kakeibo_undo_settlement_paid", {
      p_settlement_month:settlementMonth + "-01"
    });
    if (result.error) throw result.error;
  }

  async function getAuditLogs() {
    var pageSize = 1000;
    var from = 0;
    var all = [];

    while (true) {
      var result = await ledgerTable("audit_logs")
        .select("id,changed_at,actor_user_id,actor_email,action,table_name,record_id,changed_fields,before_data,after_data")
        .order("changed_at", { ascending:false })
        .range(from, from + pageSize - 1);
      if (result.error) throw result.error;
      var rows = result.data || [];
      all = all.concat(rows);
      if (rows.length < pageSize) break;
      from += pageSize;
    }
    return all;
  }

  window.kakeiboDb = {
    client: client,
    unlockPersonal: unlockPersonal,
    hasPersonalUnlock: hasPersonalUnlock,
    clearPersonalUnlock: clearPersonalUnlock,
    lockPersonal: lockPersonal,
    getSession: getSession,
    signInWithPassword: signInWithPassword,
    signUpWithPassword: signUpWithPassword,
    sendPasswordReset: sendPasswordReset,
    updatePassword: updatePassword,
    signOut: signOut,
    onAuthStateChange: onAuthStateChange,
    checkAccess: checkAccess,
    getInitialData: getInitialData,
    getAuditLogs: getAuditLogs,
    updateTransaction: updateTransaction,
    savePersonalExpense: savePersonalExpense,
    deleteTransaction: deleteTransaction,
    addManualTransaction: addManualTransaction,
    importCsvTransactions: importCsvTransactions,
    getCsvFormats: getCsvFormats,
    saveCsvFormat: saveCsvFormat,
    suggestCsvFormat: suggestCsvFormat,
    addInitialExpense: addInitialExpense,
    updateInitialExpense: updateInitialExpense,
    deleteInitialExpense: deleteInitialExpense,
    saveCarryover: saveCarryover,
    deleteCarryover: deleteCarryover,
    saveAppSettings: saveAppSettings,
    addCategory: addCategory,
    updateCategory: updateCategory,
    deleteCategory: deleteCategory,
    saveMerchantRule: saveMerchantRule,
    deleteMerchantRule: deleteMerchantRule,
    saveMonthlyRepaymentAmount: saveMonthlyRepaymentAmount,
    updateCard: updateCard,
    deleteCard: deleteCard,
    markSettlementPaid: markSettlementPaid,
    undoSettlementPaid: undoSettlementPaid,
    saveRecurringExpense: saveRecurringExpense,
    deleteRecurringExpense: deleteRecurringExpense,
    generateRecurringExpenses: generateRecurringExpenses
  };
})();
