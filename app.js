(function () {
  var core = window.KakeiboCore;
  var personalMode = window.KAKEIBO_PERSONAL_MODE === true;
  var OPERATION_START_MONTH = core.OPERATION_START_MONTH;
  var REPAYMENT_START_MONTH = core.REPAYMENT_START_MONTH;
  var monthKeyFromDate = core.monthKeyFromDate;
  var addMonths = core.addMonths;

  function monthLabel(monthKey) {
    var parts = monthKey.split("-");
    return Number(parts[1]) + "月";
  }

  function fullMonthLabel(monthKey) {
    var parts = monthKey.split("-");
    return Number(parts[0]) + "年" + Number(parts[1]) + "月";
  }

  function monthPeriodLabel(monthKey) {
    var parts = monthKey.split("-");
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return month + "/1〜" + month + "/" + lastDay;
  }

  function actualMonthKey() {
    if (window.KAKEIBO_TEST_MODE === true) return "2026-12";
    var now = new Date();
    var local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 7);
  }

  function maxSelectableMonth() {
    var actual = actualMonthKey();
    return actual < OPERATION_START_MONTH ? OPERATION_START_MONTH : actual;
  }

  function defaultMonthKey() {
    var key = actualMonthKey();
    return key < OPERATION_START_MONTH ? OPERATION_START_MONTH : key;
  }

  function earliestAvailableMonth() {
    var earliest = OPERATION_START_MONTH;
    var transactions = state && state.data && state.data.transactions
      ? state.data.transactions
      : [];

    transactions.forEach(function (tx) {
      var month = monthKeyFromDate(tx.date);
      if (month && month < earliest) earliest = month;
    });

    return earliest;
  }

  var state = {
    data: null,
    filter: "all",
    filterTouched: false,
    ledgerView: "list",
    currentClassifyId: null,
    csvRows: [],
    csvIgnoredCount: 0,
    importFileType: "csv",
    importFileName: "",
    started: false,
    currentMonth: defaultMonthKey(),
    analysisStartMonth: null,
    analysisEndMonth: null,
    analysisCategory: null,
    personalCostFilter: "all",
    ledgerCategory: null,
    ledgerCategoryStart: null,
    ledgerCategoryEnd: null,
    // オフライン対応：serverData は最後に読み込んだサーバーのデータ。state.data はそれに送信待ちの支出を足した表示用。
    serverData: null,
    offlineMode: false,
    snapshotSavedAt: null,
    syncing: false,
    syncNeedsLogin: false
  };

  function yen(value) {
    var number = Number(value || 0);
    return (number < 0 ? "-¥" : "¥") + Math.abs(number).toLocaleString("ja-JP");
  }

  function shortDate(value) {
    if (!value) return "";
    var p = value.split("-");
    return Number(p[1]) + "/" + Number(p[2]);
  }

  function scopeLabel(scope) {
    if (personalMode && scope === "mine") return "個人支出";
    if (scope === "shared") return "共同";
    if (scope === "advance") return "立替";
    return (scope === "mine" || scope === "partner") ? "対象外" : UNSORTED_LABEL;
  }

  // 画面上は「共同 / 立替 / 対象外」の3区分。
  // 対象外は支払った人に合わせて mine / partner で保存する。
  // 立替（advance）は支払った人が相手の分を全額立て替えた明細で、その月の精算に全額入る。
  function toUiScope(scope) {
    if (scope === "shared") return "shared";
    if (scope === "advance") return "advance";
    if (scope === "mine" || scope === "partner") return "excluded";
    return "";
  }

  function toDbScope(uiScope, payer) {
    if (uiScope === "shared") return "shared";
    if (uiScope === "advance") return "advance";
    if (uiScope === "excluded" || uiScope === "mine" || uiScope === "partner") {
      return payer === "partner" ? "partner" : "mine";
    }
    return null;
  }

  // 「払った人・誰の分？・分け方」の入力部品（split-editor.js）。支出の追加と明細の編集で共通。
  // 店舗ルールに保存できるのは「ふたり・いつもの割合」と「個人の分」だけ（立替・金額指定は今回だけ）。
  var splitEditors = {};

  function splitAllowsMerchantRule(splitState) {
    var kind = window.KakeiboSplit.kindOf(splitState);
    return kind === "personal" || (kind === "shared" && splitState.mode !== "amount");
  }

  function createSplitEditor(key, containerId, amountInputId, ruleModeId) {
    var container = document.getElementById(containerId);
    var amountInput = document.getElementById(amountInputId);
    var ruleMode = document.getElementById(ruleModeId);
    if (!container || !amountInput) return;
    splitEditors[key] = window.KakeiboSplitEditor.create({
      container:container,
      amountInput:amountInput,
      memberName:memberName,
      settings:function () { return (state.data && state.data.settings) || null; },
      onChange:function (splitState) {
        if (!ruleMode) return;
        var allowed = splitAllowsMerchantRule(splitState);
        if (!allowed) ruleMode.value = "once";
        ruleMode.disabled = !allowed;
      }
    });
  }

  // 入力部品の状態を、保存する明細の項目（scope / payer / me_share_amount）にする。
  function splitFieldsFor(key, amount) {
    return window.KakeiboSplit.toTransactionFields(amount, splitEditors[key].getState());
  }

  function splitMetaLabel(tx) {
    if (tx.scope === "advance") return "立替";
    if (tx.scope === "shared" && window.KakeiboSettlement.hasCustomSplit(tx)) {
      return "ふたり " + memberName("me") + " " + yen(tx.me_share_amount) + " / " +
        memberName("partner") + " " + yen(Number(tx.amount || 0) - Number(tx.me_share_amount || 0));
    }
    return "";
  }

  function isUnsortedTx(tx) {
    return tx.status === "unclassified" || !tx.scope;
  }

  // 仕分け前（共同・立替・対象外が決まっていない）の明細の呼び方。画面全体でこの言葉にそろえる。
  var UNSORTED_LABEL = "未仕分け";
  // 仕分け済みだが費目がない明細（費目を削除した場合など）の呼び方。
  var NO_CATEGORY_LABEL = window.KakeiboCategoryView.NO_CATEGORY_LABEL;

  function categoryLabel(tx) {
    if (isUnsortedTx(tx) && !tx.category_name) return UNSORTED_LABEL;
    return tx.category_name || NO_CATEGORY_LABEL;
  }

  function ledgerBucket(tx) {
    if (isUnsortedTx(tx)) return "unsorted";
    if (tx.scope === "shared") return "shared";
    if (tx.scope === "advance") return "advance";
    return "excluded";
  }

  var DEFAULT_MEMBER_NAMES = { me:"にゃち", partner:"うー" };

  // 表示名は DB の kakeibo_members() から取得する。取得できないときは従来の名前を使う。
  function memberName(key) {
    var members = (state.data && state.data.members) || [];
    var member = members.find(function (m) { return m.member_key === key; });
    return (member && member.display_name) || DEFAULT_MEMBER_NAMES[key] || "";
  }

  function payerLabel(payer) {
    return payer === "me" || payer === "partner" ? memberName(payer) : "未設定";
  }

  function currentMeSharePercent() {
    return window.KakeiboCore.sharePercent(state.data && state.data.settings);
  }

  function categoryIcon(categoryName) {
    var fallback = { "食費":"🛒", "日用品":"🧴", "光熱費":"💡", "外食":"☕", "家具・家電":"🪑", "交通":"🚃", "交通費":"🚃" };
    var category = (state.data && state.data.categories || []).find(function (item) {
      return item.name === categoryName;
    });
    var saved = category && String(category.icon || "").trim();
    return saved || fallback[categoryName] || "🏷️";
  }

  var CATEGORY_EMOJI_OPTIONS = [
    "🛒","🥦","🍚","🍔","☕","🧴","🧻","🧹","💡","💧",
    "🔥","📱","🏠","🪑","🚃","🚗","⛽","🏥","💊","👗",
    "🎁","🎮","✈️","🐶","🐱","💰","🧾","🏷️"
  ];
  var categoryEmojiTarget = null;

  function ensureCategoryEmojiPicker() {
    var dialog = document.getElementById("categoryEmojiPickerDialog");
    if (dialog) return dialog;

    dialog = document.createElement("dialog");
    dialog.id = "categoryEmojiPickerDialog";
    dialog.className = "category-emoji-picker-dialog";
    dialog.innerHTML =
      '<div class="category-emoji-picker-card">' +
        '<div class="dialog-head"><h3>絵文字を選ぶ</h3>' +
          '<button type="button" data-emoji-picker-close aria-label="閉じる">×</button></div>' +
        '<div class="category-emoji-grid">' +
          CATEGORY_EMOJI_OPTIONS.map(function (emoji) {
            return '<button type="button" class="category-emoji-option" data-category-emoji="' +
              escapeHtml(emoji) + '" aria-label="' + escapeHtml(emoji) + '">' +
              escapeHtml(emoji) + '</button>';
          }).join("") +
        '</div>' +
        '<label class="category-emoji-custom-label">好きな絵文字' +
          '<input id="categoryEmojiCustomInput" type="text" maxlength="16" placeholder="例：🍰" aria-label="好きな絵文字">' +
        '</label>' +
        '<div class="category-emoji-actions">' +
          '<button type="button" class="soft-button" data-emoji-clear>絵文字なし</button>' +
          '<button type="button" class="primary-button" data-emoji-apply>これにする</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(dialog);

    dialog.querySelectorAll("[data-category-emoji]").forEach(function (button) {
      button.addEventListener("click", function () {
        if (!categoryEmojiTarget) return;
        categoryEmojiTarget.value = button.getAttribute("data-category-emoji") || "";
        categoryEmojiTarget.dispatchEvent(new Event("input", { bubbles:true }));
        categoryEmojiTarget.dispatchEvent(new Event("change", { bubbles:true }));
        dialog.close();
      });
    });

    dialog.querySelector("[data-emoji-apply]").addEventListener("click", function () {
      if (!categoryEmojiTarget) return;
      var customInput = document.getElementById("categoryEmojiCustomInput");
      categoryEmojiTarget.value = customInput ? customInput.value.trim() : "";
      categoryEmojiTarget.dispatchEvent(new Event("input", { bubbles:true }));
      categoryEmojiTarget.dispatchEvent(new Event("change", { bubbles:true }));
      dialog.close();
    });

    dialog.querySelector("[data-emoji-clear]").addEventListener("click", function () {
      if (!categoryEmojiTarget) return;
      categoryEmojiTarget.value = "";
      categoryEmojiTarget.dispatchEvent(new Event("input", { bubbles:true }));
      categoryEmojiTarget.dispatchEvent(new Event("change", { bubbles:true }));
      dialog.close();
    });

    dialog.querySelector("[data-emoji-picker-close]").addEventListener("click", function () {
      dialog.close();
    });

    dialog.addEventListener("close", function () {
      categoryEmojiTarget = null;
    });

    return dialog;
  }

  function openCategoryEmojiPicker(input) {
    if (!input) return;
    categoryEmojiTarget = input;
    var dialog = ensureCategoryEmojiPicker();
    var customInput = dialog.querySelector("#categoryEmojiCustomInput");
    if (customInput) customInput.value = input.value || "";
    if (!dialog.open) dialog.showModal();
  }

  function bindCategoryEmojiInputs() {
    document.querySelectorAll(".category-icon-input").forEach(function (input) {
      input.readOnly = true;
      input.setAttribute("aria-haspopup", "dialog");
      input.title = "タップして絵文字を選ぶ";
      if (input.dataset.emojiPickerBound === "true") return;
      input.dataset.emojiPickerBound = "true";
      input.addEventListener("click", function () {
        openCategoryEmojiPicker(input);
      });
      input.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openCategoryEmojiPicker(input);
        }
      });
    });
  }

  function iconFor(tx) {
    if (tx.status === "refunded" || Number(tx.amount || 0) < 0) return "↩";
    if (tx.status === "unclassified" || !tx.category_name) return "?";
    return categoryIcon(tx.category_name);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (m) {
      return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" }[m];
    });
  }

  function auditActorLabel(log) {
    var email = String((log && log.actor_email) || "").toLowerCase();
    if (!email) return "システム";
    var member = ((state.data && state.data.members) || []).find(function (m) {
      return String(m.email || "").toLowerCase() === email;
    });
    return member ? memberName(member.member_key) : email;
  }

  function auditActionLabel(action) {
    return action === "INSERT" ? "追加" : action === "DELETE" ? "削除" : "変更";
  }

  function auditTableLabel(tableName) {
    var labels = {
      transactions:"支出明細",
      categories:"費目",
      merchant_rules:"店舗ルール",
      loans:"貸し借り",
      repayment_plans:"返済計画",
      repayments:"返済記録",
      initial_expenses:"立替金",
      monthly_carryovers:"翌月への繰越",
      app_settings:"共同費の基本負担",
      monthly_settlements:"支払い済み記録",
      monthly_repayment_amounts:"月ごとの返済額",
      recurring_expenses:"毎月の固定費"
    };
    return labels[tableName] || tableName || "データ";
  }

  function auditFieldLabel(field) {
    var labels = {
      transaction_date:"日付",
      expense_date:"日付",
      repayment_date:"返済日",
      repayment_month:"返済月",
      settlement_month:"精算月",
      from_month:"繰越元の月",
      to_month:"繰越先の月",
      merchant_name:"利用先",
      item_name:"項目名",
      description:"内容",
      title:"名称",
      amount:"金額",
      original_amount:"元の金額",
      remaining_amount:"残額",
      monthly_amount:"毎月の返済額",
      me_share_percent:DEFAULT_MEMBER_NAMES.me + "の負担割合",
      category_id:"費目",
      category:"区分",
      scope:"支出区分",
      payer:"支払った人",
      lender:"立て替えた人",
      borrower:"返す人",
      status:"状態",
      mode:"処理",
      memo:"メモ",
      paid_at:"支払日時",
      source:"取込元",
      card_provider:"カード会社",
      card_label:"カード名",
      icon:"絵文字",
      day_of_month:"毎月何日",
      start_month:"開始月",
      last_generated_month:"明細に入れ終わった月",
      active:"毎月入れる",
      name:"名前"
    };
    return labels[field] || field;
  }

  function auditPersonValue(value) {
    return value === "me" || value === "partner" ? memberName(value) : value;
  }

  function auditValueLabel(field, value) {
    if (value == null || value === "") return "なし";
    if (["amount","original_amount","remaining_amount","monthly_amount"].indexOf(field) !== -1) {
      return yen(value);
    }
    if (field === "me_share_percent") return String(value) + "%";
    if (["payer","lender","borrower"].indexOf(field) !== -1) return auditPersonValue(value);
    if (field === "scope") return scopeLabel(value);
    if (field === "status") {
      return value === "confirmed" ? "確定" : value === "unclassified" ? UNSORTED_LABEL : value === "refunded" ? "返金" : String(value);
    }
    if (field === "mode") return value === "auto" ? "自動分類" : value === "confirm" ? "毎回確認" : String(value);
    if (typeof value === "boolean") return value ? "はい" : "いいえ";
    return String(value);
  }

  function auditRecordLabel(log) {
    var row = log.action === "DELETE" ? (log.before_data || {}) : (log.after_data || log.before_data || {});
    if (log.table_name === "transactions") {
      return (row.merchant_name || "支出") + (row.amount != null ? " " + yen(row.amount) : "");
    }
    if (log.table_name === "initial_expenses") {
      return (row.item_name || "立替金") + (row.amount != null ? " " + yen(row.amount) : "");
    }
    if (log.table_name === "categories") return row.name || "費目";
    if (log.table_name === "merchant_rules") return row.merchant_name || "店舗ルール";
    if (log.table_name === "repayment_plans") return row.title || "返済計画";
    if (log.table_name === "monthly_repayment_amounts") {
      return (row.repayment_month ? fullMonthLabel(String(row.repayment_month).slice(0,7)) : "月ごと") + "の返済額";
    }
    if (log.table_name === "monthly_carryovers") {
      return (row.from_month ? fullMonthLabel(String(row.from_month).slice(0,7)) : "") + "の繰越";
    }
    if (log.table_name === "monthly_settlements") {
      return (row.settlement_month ? fullMonthLabel(String(row.settlement_month).slice(0,7)) : "") + "の支払い";
    }
    if (log.table_name === "repayments") {
      return (row.repayment_month ? fullMonthLabel(String(row.repayment_month).slice(0,7)) : "") + "の返済";
    }
    if (log.table_name === "app_settings") return "共同費の基本負担";
    if (log.table_name === "recurring_expenses") {
      return "毎月の固定費「" + (row.name || "") + "」" + (row.amount != null ? " " + yen(row.amount) : "");
    }
    if (log.table_name === "loans") return row.description || "貸し借り";
    return "ID " + (log.record_id || "-");
  }

  function auditChangedDetail(log) {
    if (log.action !== "UPDATE") return "";
    var ignored = { id:true, created_at:true, updated_at:true };
    var before = log.before_data || {};
    var after = log.after_data || {};
    var fields = (log.changed_fields || []).filter(function (field) {
      return !ignored[field];
    });
    if (!fields.length) return "内部データを更新";
    return fields.slice(0, 6).map(function (field) {
      return auditFieldLabel(field) + "：" +
        auditValueLabel(field, before[field]) + " → " +
        auditValueLabel(field, after[field]);
    }).join(" / ") + (fields.length > 6 ? " ほか" : "");
  }

  function auditTimeLabel(value) {
    if (!value) return "";
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return String(value);
    return date.toLocaleString("ja-JP", {
      timeZone:"Asia/Tokyo",
      year:"numeric",
      month:"numeric",
      day:"numeric",
      hour:"2-digit",
      minute:"2-digit",
      second:"2-digit"
    });
  }

  function renderAuditHistory(logs) {
    var list = document.getElementById("auditHistoryList");
    if (!list) return;
    if (!logs || !logs.length) {
      list.innerHTML = '<p class="audit-empty">まだ変更履歴はありません。</p>';
      return;
    }

    list.innerHTML = logs.map(function (log) {
      var action = auditActionLabel(log.action);
      var actionClass = log.action === "INSERT" ? "add" : log.action === "DELETE" ? "delete" : "update";
      var details = auditChangedDetail(log);
      return '<article class="audit-history-row">' +
        '<div class="audit-history-head">' +
          '<div><span class="audit-action ' + actionClass + '">' + escapeHtml(action) + '</span>' +
          '<strong>' + escapeHtml(auditTableLabel(log.table_name)) + '</strong></div>' +
          '<time>' + escapeHtml(auditTimeLabel(log.changed_at)) + '</time>' +
        '</div>' +
        '<p class="audit-history-actor">' + escapeHtml(auditActorLabel(log)) + ' が操作</p>' +
        '<p class="audit-history-target">' + escapeHtml(auditRecordLabel(log)) + '</p>' +
        (details ? '<p class="audit-history-detail">' + escapeHtml(details) + '</p>' : '') +
      '</article>';
    }).join("");
  }

  async function openAuditHistory() {
    var dialog = document.getElementById("auditHistoryDialog");
    var list = document.getElementById("auditHistoryList");
    if (!dialog || !list) return;
    list.innerHTML = '<p class="audit-empty">履歴を読み込んでいます…</p>';
    dialog.showModal();
    try {
      renderAuditHistory(await window.kakeiboDb.getAuditLogs());
    } catch (error) {
      console.error(error);
      list.innerHTML = '<p class="audit-empty audit-error">変更履歴を読み込めませんでした。</p>';
    }
  }

  var normalizeText = window.KakeiboCore.normalizeText;
  var normalizeMerchant = window.KakeiboCore.normalizeMerchant;

  function normalizeCsvHeader(value) {
    return normalizeText(value)
      .toLowerCase()
      .replace(/[\s　・･._\-—–ー\/\\（）()［\]\[\]]/g, "");
  }

  function parseCsvText(text) {
    var rows = [];
    var row = [];
    var field = "";
    var inQuotes = false;
    var source = String(text || "").replace(/^\uFEFF/, "");

    function pushField() {
      row.push(field);
      field = "";
    }

    function pushRow() {
      pushField();
      if (row.some(function (value) { return String(value).trim() !== ""; })) {
        rows.push(row);
      }
      row = [];
    }

    for (var i = 0; i < source.length; i += 1) {
      var ch = source[i];
      if (inQuotes) {
        if (ch === '"') {
          if (source[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        pushField();
      } else if (ch === "\n") {
        pushRow();
      } else if (ch !== "\r") {
        field += ch;
      }
    }

    if (field !== "" || row.length) pushRow();
    return rows;
  }

  function decodeCsvBuffer(buffer) {
    try {
      return new TextDecoder("utf-8", { fatal:true }).decode(buffer).replace(/^\uFEFF/, "");
    } catch (utf8Error) {
      try {
        return new TextDecoder("shift_jis").decode(buffer).replace(/^\uFEFF/, "");
      } catch (sjisError) {
        return new TextDecoder("utf-8").decode(buffer).replace(/^\uFEFF/, "");
      }
    }
  }

  function csvColumnIndex(headers, candidates, fallbackWords) {
    var normalized = headers.map(normalizeCsvHeader);
    var candidateMap = {};
    candidates.forEach(function (name) {
      candidateMap[normalizeCsvHeader(name)] = true;
    });

    for (var i = 0; i < normalized.length; i += 1) {
      if (candidateMap[normalized[i]]) return i;
    }

    for (var j = 0; j < normalized.length; j += 1) {
      if (fallbackWords.some(function (word) {
        return normalized[j].indexOf(normalizeCsvHeader(word)) !== -1;
      })) return j;
    }
    return -1;
  }

  function detectCsvHeader(rows) {
    var dateNames = ["利用日","ご利用日","利用年月日","ご利用年月日","売上日","取引日","年月日","利用日付"];
    var merchantNames = ["利用先","ご利用先","利用店名","ご利用店名","加盟店名","店名","摘要","内容","利用内容","ご利用内容"];
    var amountNames = ["利用金額","ご利用金額","利用額","ご利用額","金額","支払金額","支払総額","請求金額","ご請求金額"];

    for (var i = 0; i < Math.min(rows.length, 12); i += 1) {
      var headers = rows[i];
      var dateIndex = csvColumnIndex(headers, dateNames, ["利用日","利用年月日","取引日","売上日","年月日"]);
      var merchantIndex = csvColumnIndex(headers, merchantNames, ["利用先","利用店","加盟店","店名","摘要","内容"]);
      var amountIndex = csvColumnIndex(headers, amountNames, ["利用金額","利用額","請求金額","金額"]);

      if (dateIndex >= 0 && merchantIndex >= 0 && amountIndex >= 0) {
        return {
          rowIndex:i,
          dateIndex:dateIndex,
          merchantIndex:merchantIndex,
          amountIndex:amountIndex
        };
      }
    }
    return null;
  }

  function parseCsvDate(value) {
    var raw = normalizeText(value);
    if (!raw) return null;

    var year;
    var month;
    var day;
    var full = raw.match(/(\d{4})\D{0,3}(\d{1,2})\D{0,3}(\d{1,2})/);
    var short = raw.match(/^(\d{1,2})\D{1,3}(\d{1,2})(?:\D|$)/);

    if (full) {
      year = Number(full[1]);
      month = Number(full[2]);
      day = Number(full[3]);
    } else if (short) {
      month = Number(short[1]);
      day = Number(short[2]);
      var ref = state.currentMonth || actualMonthKey();
      var refParts = ref.split("-");
      var refYear = Number(refParts[0]);
      var refMonth = Number(refParts[1]);
      var refTime = Date.UTC(refYear, refMonth - 1, 15);
      var candidates = [refYear - 1, refYear, refYear + 1].map(function (candidateYear) {
        return {
          year:candidateYear,
          distance:Math.abs(Date.UTC(candidateYear, month - 1, day) - refTime)
        };
      }).sort(function (a,b) {
        return a.distance - b.distance;
      });
      year = candidates[0].year;
    } else {
      var digits = raw.replace(/\D/g, "");
      if (digits.length >= 8) {
        year = Number(digits.slice(0,4));
        month = Number(digits.slice(4,6));
        day = Number(digits.slice(6,8));
      } else {
        return null;
      }
    }

    var date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month ||
      date.getUTCDate() !== day
    ) return null;

    return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  }

  function parseCsvAmount(value) {
    var raw = normalizeText(value);
    if (!raw) return null;
    var negative = /^-/.test(raw) || /-$/.test(raw) || /^[▲△]/.test(raw) || /^\(.*\)$/.test(raw);
    var digits = raw.replace(/[^0-9]/g, "");
    if (!digits) return null;
    var amount = Number(digits);
    if (!Number.isFinite(amount) || amount === 0) return null;
    return negative ? -amount : amount;
  }

  function csvMerchantRule(merchantName) {
    var key = normalizeMerchant(merchantName);
    return (state.data.merchant_rules || []).find(function (rule) {
      return normalizeMerchant(rule.merchant_name) === key;
    }) || null;
  }

  function manualMerchantMatches(value) {
    var key = normalizeMerchant(value);
    if (!key) return [];

    return (state.data.merchant_rules || []).map(function (rule) {
      var ruleKey = normalizeMerchant(rule.merchant_name);
      return {
        rule:rule,
        ruleKey:ruleKey,
        starts:ruleKey.indexOf(key) === 0
      };
    }).filter(function (item) {
      return item.ruleKey.indexOf(key) !== -1;
    }).sort(function (a, b) {
      if (a.starts !== b.starts) return a.starts ? -1 : 1;
      return String(a.rule.merchant_name || "").localeCompare(String(b.rule.merchant_name || ""), "ja");
    }).slice(0, 6).map(function (item) {
      return item.rule;
    });
  }

  var manualMerchantSelectedValue = "";

  function hideManualMerchantSuggestions() {
    var list = document.getElementById("manualExpenseMerchantSuggestions");
    var input = document.getElementById("manualExpenseName");
    if (list) {
      list.classList.add("hidden");
      list.innerHTML = "";
    }
    if (input) input.setAttribute("aria-expanded", "false");
  }

  function renderManualMerchantSuggestions() {
    var input = document.getElementById("manualExpenseName");
    var list = document.getElementById("manualExpenseMerchantSuggestions");
    if (!input || !list) return;

    if (manualMerchantSelectedValue && normalizeMerchant(input.value) === manualMerchantSelectedValue) {
      hideManualMerchantSuggestions();
      return;
    }

    var matches = manualMerchantMatches(input.value);
    if (!matches.length) {
      hideManualMerchantSuggestions();
      return;
    }

    list.innerHTML = matches.map(function (rule) {
      var detail = rule.mode === "auto"
        ? escapeHtml(rule.category_name || NO_CATEGORY_LABEL) + " ・ " + scopeLabel(rule.scope)
        : "毎回確認";
      return '<button type="button" class="merchant-suggestion" role="option" data-manual-merchant-rule="' +
        rule.id + '"><strong>' + escapeHtml(rule.merchant_name) +
        '</strong><small>' + detail + '</small></button>';
    }).join("");
    list.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
  }

  function applyManualMerchantRule(id) {
    var rule = (state.data.merchant_rules || []).find(function (item) {
      return Number(item.id) === Number(id);
    });
    if (!rule) return;

    document.getElementById("manualExpenseName").value = rule.merchant_name || "";
    manualMerchantSelectedValue = normalizeMerchant(rule.merchant_name || "");
    if (rule.mode === "auto") {
      if (rule.category_name) document.getElementById("manualExpenseCategory").value = rule.category_name;
      var current = splitEditors.manual.getState();
      var personal = rule.scope === "mine" || rule.scope === "partner";
      splitEditors.manual.setState({
        payer:current.payer,
        forWhom:personal ? current.payer : "both",
        mode:"rate",
        meAmount:null
      });
    }
    hideManualMerchantSuggestions();
  }

  function pdfWorkerUrl() {
    return "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
  }

  function pdfDocumentOptions(buffer) {
    return {
      data:new Uint8Array(buffer.slice(0)),
      cMapUrl:"https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/",
      cMapPacked:true,
      standardFontDataUrl:"https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/standard_fonts/",
      useSystemFonts:true
    };
  }

  async function extractPdfRows(buffer) {
    if (!window.pdfjsLib) {
      throw new Error("PDF読み込み機能を起動できませんでした。");
    }

    window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl();

    var loadingTask = window.pdfjsLib.getDocument(pdfDocumentOptions(buffer));
    var pdf;

    try {
      pdf = await loadingTask.promise;
    } catch (error) {
      if (error && (error.name === "PasswordException" || /password/i.test(error.message || ""))) {
        throw new Error("パスワード付きPDFはそのまま読み込めません。パスワード保護を解除したPDFを使ってください。");
      }
      throw error;
    }

    var rows = [];
    var fullText = [];
    var pages = [];

    for (var pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      var page = await pdf.getPage(pageNumber);
      var content = await page.getTextContent();
      var items = (content.items || []).map(function (item) {
        return {
          text: normalizeText(item.str),
          x: item.transform ? Number(item.transform[4] || 0) : 0,
          y: item.transform ? Number(item.transform[5] || 0) : 0
        };
      }).filter(function (item) {
        return item.text;
      });

      items.forEach(function (item) {
        fullText.push(item.text);
      });

      pages.push({
        page:pageNumber,
        items:items.slice()
      });

      items.sort(function (a, b) {
        if (Math.abs(a.y - b.y) > 2.5) return b.y - a.y;
        return a.x - b.x;
      });

      var pageRows = [];
      items.forEach(function (item) {
        var target = null;
        for (var i = pageRows.length - 1; i >= 0; i -= 1) {
          if (Math.abs(pageRows[i].y - item.y) <= 2.5) {
            target = pageRows[i];
            break;
          }
          if (pageRows[i].y - item.y > 8) break;
        }

        if (!target) {
          target = { y:item.y, items:[] };
          pageRows.push(target);
        }
        target.items.push(item);
      });

      pageRows.forEach(function (row) {
        row.items.sort(function (a, b) { return a.x - b.x; });
        rows.push({
          page:pageNumber,
          items:row.items,
          text:row.items.map(function (item) { return item.text; }).join(" ")
        });
      });
    }

    return {
      rows:rows,
      text:fullText.join(" "),
      pages:pages
    };
  }

  async function loadPdfDocument(buffer) {
    if (!window.pdfjsLib) {
      throw new Error("PDF読み込み機能を起動できませんでした。");
    }

    window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl();
    var loadingTask = window.pdfjsLib.getDocument(pdfDocumentOptions(buffer));

    try {
      return await loadingTask.promise;
    } catch (error) {
      if (error && (error.name === "PasswordException" || /password/i.test(error.message || ""))) {
        throw new Error("パスワード付きPDFはそのまま読み込めません。パスワード保護を解除したPDFを使ってください。");
      }
      throw error;
    }
  }

  function ocrCandidateRows(lines, pageNumber) {
    var normalizedLines = (lines || []).map(function (line) {
      return normalizeText(line && line.text != null ? line.text : line);
    }).filter(Boolean);

    var rows = [];
    normalizedLines.forEach(function (line, index) {
      if (!pdfDateMatch(line)) return;

      var variants = [line];
      if (index + 1 < normalizedLines.length) variants.push(line + " " + normalizedLines[index + 1]);
      if (index + 2 < normalizedLines.length) variants.push(line + " " + normalizedLines[index + 1] + " " + normalizedLines[index + 2]);

      variants.forEach(function (text) {
        rows.push({
          page:pageNumber,
          items:[{ text:text, x:0, y:0 }],
          text:text
        });
      });
    });

    if (!rows.length) {
      normalizedLines.forEach(function (line) {
        rows.push({
          page:pageNumber,
          items:[{ text:line, x:0, y:0 }],
          text:line
        });
      });
    }

    return rows;
  }

  async function extractPdfRowsWithOcr(buffer, onProgress) {
    if (!window.Tesseract) {
      throw new Error("画像PDFの文字読み取り機能を起動できませんでした。");
    }

    var pdf = await loadPdfDocument(buffer);
    var rows = [];
    var fullText = [];
    var worker = null;

    try {
      if (window.Tesseract.createWorker) {
        worker = await window.Tesseract.createWorker("jpn+eng", 1, {
          logger:function (status) {
            if (!onProgress || !status) return;
            if (status.status === "recognizing text" && typeof status.progress === "number") {
              onProgress("画像PDFを読み取り中… " + Math.round(status.progress * 100) + "%");
            }
          }
        });
      }

      for (var pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
        if (onProgress) onProgress("画像PDFを読み取り中… " + pageNumber + "/" + pdf.numPages + "ページ");

        var page = await pdf.getPage(pageNumber);
        var viewport = page.getViewport({ scale:1.6 });
        var canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        var context = canvas.getContext("2d", { alpha:false });
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvasContext:context,
          viewport:viewport
        }).promise;

        var recognition;
        if (worker) {
          recognition = await worker.recognize(canvas);
        } else {
          recognition = await window.Tesseract.recognize(canvas, "jpn+eng");
        }

        var text = recognition && recognition.data ? (recognition.data.text || "") : "";
        fullText.push(text);

        var lines = recognition && recognition.data && recognition.data.lines
          ? recognition.data.lines
          : text.split(/\r?\n/).map(function (line) { return { text:line }; });

        rows = rows.concat(ocrCandidateRows(lines, pageNumber));

        canvas.width = 1;
        canvas.height = 1;
      }
    } finally {
      if (worker && worker.terminate) {
        await worker.terminate();
      }
    }

    return {
      rows:rows,
      text:fullText.join("\n")
    };
  }

  function pdfDateMatch(text) {
    return normalizeText(text).match(/(?:20\d{2}[\/\.\-年]\s*\d{1,2}[\/\.\-月]\s*\d{1,2}日?|\d{1,2}[\/\.\-]\d{1,2})/);
  }

  function parsePdfAmountToken(value) {
    var raw = normalizeText(value);
    if (!raw) return null;
    if (/[年月日/:]/.test(raw)) return null;
    if (/[%回]/.test(raw)) return null;
    if (!/^(?:-|▲|△|\()?\s*[¥￥]?\s*[0-9][0-9,]*\s*円?\)?-?$/.test(raw)) return null;
    return parseCsvAmount(raw);
  }

  function cleanPdfMerchant(value) {
    return normalizeText(value)
      .replace(/^[・:\-–—\s]+|[・:\-–—\s]+$/g, "")
      .replace(/\s{2,}/g, " ");
  }

  function isEposPdf(text) {
    return /エポスカード|EPOS|MARUI GROUP/i.test(normalizeText(text));
  }

  function parseEposPdfText(text) {
    var source = normalizeText(text).replace(/\s+/g, " ");
    var rows = [];
    var pattern = /(?:^|\s)(\d{2})\s+(\d{2})\s+(\d{2})\s+(.{2,120}?)\s+([▲△-]?[0-9][0-9,]*)\s+(?:１|1)回\s+(\d+)\s+([▲△-]?[0-9][0-9,]*)(?=\s|$)/g;
    var match;

    while ((match = pattern.exec(source)) !== null) {
      var year = Number(match[1]);
      var month = Number(match[2]);
      var day = Number(match[3]);
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;

      var merchant = cleanPdfMerchant(match[4]).replace(/\s{2,}/g, " ").trim();
      var amount = parsePdfAmountToken(match[5]);
      if (!merchant || merchant.length < 2 || amount == null) continue;

      var date = parseCsvDate(
        (2000 + year) + "/" +
        String(month).padStart(2, "0") + "/" +
        String(day).padStart(2, "0")
      );
      if (!date) continue;

      rows.push({
        date:date,
        merchant_name:merchant,
        merchant_raw:match[0].trim(),
        amount:amount
      });
    }
    return rows;
  }

  function parseEposPdfPages(pages) {
    var parsedRows = [];
    var candidateLines = 0;

    (pages || []).forEach(function (page) {
      var items = (page.items || []).slice().sort(function (a, b) {
        var ay = Number(a.y || 0);
        var by = Number(b.y || 0);
        if (Math.abs(ay - by) > 3) return by - ay;
        return Number(a.x || 0) - Number(b.x || 0);
      });

      var lines = [];
      items.forEach(function (item) {
        var y = Number(item.y || 0);
        var target = null;

        for (var i = 0; i < lines.length; i += 1) {
          if (Math.abs(Number(lines[i].y || 0) - y) <= 3) {
            target = lines[i];
            break;
          }
        }

        if (!target) {
          target = { y:y, items:[] };
          lines.push(target);
        }
        target.items.push(item);
      });

      lines.forEach(function (line) {
        line.items.sort(function (a, b) {
          return Number(a.x || 0) - Number(b.x || 0);
        });

        var dateTokens = line.items.filter(function (item) {
          var x = Number(item.x || 0);
          return x >= 45 && x < 90 && /^\d{2}$/.test(normalizeText(item.text));
        });

        if (dateTokens.length < 3) return;

        var year = Number(normalizeText(dateTokens[0].text));
        var month = Number(normalizeText(dateTokens[1].text));
        var day = Number(normalizeText(dateTokens[2].text));

        if (year < 0 || month < 1 || month > 12 || day < 1 || day > 31) return;
        candidateLines += 1;

        var amountItems = line.items.filter(function (item) {
          var x = Number(item.x || 0);
          return x >= 300 && x < 360;
        });

        var amount = null;
        for (var i = 0; i < amountItems.length; i += 1) {
          amount = parsePdfAmountToken(amountItems[i].text);
          if (amount) break;
        }
        if (!amount) return;

        var merchant = cleanPdfMerchant(line.items.filter(function (item) {
          var x = Number(item.x || 0);
          return x >= 80 && x < 300;
        }).map(function (item) {
          return normalizeText(item.text);
        }).join(" "))
          .replace(/\s{2,}/g, " ")
          .trim();

        if (!merchant || merchant.length < 2) return;

        var fullYear = 2000 + year;
        var date = parseCsvDate(
          fullYear + "/" +
          String(month).padStart(2, "0") + "/" +
          String(day).padStart(2, "0")
        );
        if (!date) return;

        parsedRows.push({
          date:date,
          merchant_name:merchant,
          merchant_raw:line.items.map(function (item) {
            return normalizeText(item.text);
          }).join(" "),
          amount:amount
        });
      });
    });

    return {
      rows:parsedRows,
      candidateLines:candidateLines
    };
  }

  function parseRakutenPdfPages(pages) {
    var parsedRows = [];
    var dateLines = 0;
    var amountLines = 0;
    var itemCount = 0;

    function parseDateFromLine(lineText) {
      var compact = normalizeText(lineText)
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/\s+/g, "");

      var separated = compact.match(/(20\d{2})[\/\.\-](\d{1,2})[\/\.\-](\d{1,2})/);
      if (separated) {
        return parseCsvDate(separated[1] + "/" + separated[2] + "/" + separated[3]);
      }

      var digits = compact.replace(/[^0-9]/g, "");
      var eight = digits.match(/(20\d{2})(\d{2})(\d{2})/);
      if (eight) {
        return parseCsvDate(eight[1] + "/" + eight[2] + "/" + eight[3]);
      }

      return null;
    }

    (pages || []).forEach(function (page) {
      var items = (page.items || []).slice();
      itemCount += items.length;

      items.sort(function (a, b) {
        var ay = Number(a.y || 0);
        var by = Number(b.y || 0);
        if (Math.abs(ay - by) > 10) return by - ay;
        return Number(a.x || 0) - Number(b.x || 0);
      });

      var lines = [];
      items.forEach(function (item) {
        var target = null;
        var y = Number(item.y || 0);

        for (var i = 0; i < lines.length; i += 1) {
          if (Math.abs(Number(lines[i].y || 0) - y) <= 10) {
            target = lines[i];
            break;
          }
        }

        if (!target) {
          target = { y:y, items:[] };
          lines.push(target);
        }
        target.items.push(item);
      });

      lines.forEach(function (line) {
        line.items.sort(function (a, b) {
          return Number(a.x || 0) - Number(b.x || 0);
        });

        var lineText = line.items.map(function (item) {
          return normalizeText(item.text);
        }).join(" ");

        var date = parseDateFromLine(lineText);
        if (!date) return;
        dateLines += 1;

        var amountColumnItems = line.items.filter(function (item) {
          var x = Number(item.x || 0);
          return x >= 265 && x <= 355;
        });

        var amount = null;
        for (var i = 0; i < amountColumnItems.length; i += 1) {
          amount = parsePdfAmountToken(amountColumnItems[i].text);
          if (amount) break;
        }

        if (!amount && amountColumnItems.length) {
          var combinedAmount = normalizeText(amountColumnItems.map(function (item) {
            return item.text;
          }).join(""))
            .replace(/[\u200B-\u200D\uFEFF]/g, "")
            .replace(/\s+/g, "");

          amount = parsePdfAmountToken(combinedAmount);
        }

        if (!amount) return;
        amountLines += 1;

        var merchantParts = line.items.filter(function (item) {
          var x = Number(item.x || 0);
          return x >= 58 && x < 265;
        }).map(function (item) {
          return normalizeText(item.text);
        }).filter(function (text) {
          if (!text) return false;
          if (/^(?:本人|家族)\*?$/.test(text)) return false;
          if (text === "*") return false;
          if (/^(?:1回払い|一括払い|分割払い|リボ払い|ボーナス払い|回払い)$/.test(text)) return false;
          if (text === "1") return false;
          return true;
        });

        var merchant = cleanPdfMerchant(merchantParts.join(" "))
          .replace(/利用国\s*[A-Z]{3}/g, "")
          .replace(/本人\s*\*?/g, "")
          .replace(/家族\s*\*?/g, "")
          .replace(/(?:1\s*)?回払い|一括払い|分割払い|リボ払い|ボーナス払い/g, "")
          .replace(/\s{2,}/g, " ")
          .trim();

        if (!merchant || merchant.length < 2) return;

        parsedRows.push({
          date:date,
          merchant_name:merchant,
          merchant_raw:lineText,
          amount:amount
        });
      });
    });

    return {
      rows:parsedRows,
      dateLines:dateLines,
      amountLines:amountLines,
      itemCount:itemCount
    };
  }

  function parseRakutenPdfText(text) {
    var source = normalizeText(text).replace(/\s+/g, " ");
    var rows = [];
    var pattern = /(20\d{2}[\/\.\-]\d{1,2}[\/\.\-]\d{1,2})\s+((?:(?!20\d{2}[\/\.\-]\d{1,2}[\/\.\-]\d{1,2}).){2,100}?)\s+(?:本人\*?|家族\*?)\s+(?:1回払い|一括払い|分割払い|リボ払い|ボーナス払い)\s+([▲△-]?[0-9][0-9,]*)/g;
    var match;

    while ((match = pattern.exec(source)) !== null) {
      var date = parseCsvDate(match[1]);
      var merchant = cleanPdfMerchant(match[2])
        .replace(/利用国[A-Z]{3}/g, "")
        .replace(/\s{2,}/g, " ")
        .trim();
      var amount = parseCsvAmount(match[3]);

      if (!date || !merchant || amount == null) continue;
      rows.push({
        date:date,
        merchant_name:merchant,
        merchant_raw:match[0],
        amount:amount
      });
    }
    return rows;
  }

  function parseRakutenPdfStatementRow(row) {
    if (!row || !row.items || !row.items.length) return null;

    var dateItem = row.items.find(function (item) {
      return item.x < 75 && /^20\d{2}[\/.\-]\d{1,2}[\/.\-]\d{1,2}$/.test(normalizeText(item.text));
    });
    if (!dateItem) return null;

    var date = parseCsvDate(dateItem.text);
    if (!date) return null;

    var merchantItems = row.items.filter(function (item) {
      return item.x >= 58 && item.x < 220;
    }).filter(function (item) {
      var text = normalizeText(item.text);
      if (!text) return false;
      if (/^(本人\*?|家族\*?)$/.test(text)) return false;
      if (/^(?:1回払い|一括払い|分割払い|リボ払い|ボーナス払い)$/.test(text)) return false;
      return true;
    });

    var merchant = cleanPdfMerchant(merchantItems.map(function (item) {
      return item.text;
    }).join(" "));

    merchant = merchant
      .replace(/利用国[A-Z]{3}/g, "")
      .replace(/本人\*?/g, "")
      .replace(/家族\*?/g, "")
      .replace(/1回払い|一括払い|分割払い|リボ払い|ボーナス払い/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    var amountCandidates = row.items.filter(function (item) {
      return item.x >= 270 && item.x < 345;
    }).map(function (item) {
      return parsePdfAmountToken(item.text);
    }).filter(function (value) {
      return value != null;
    });

    var amount = amountCandidates.length ? amountCandidates[0] : null;
    if (!amount || !merchant) return null;

    return {
      date:date,
      merchant_name:merchant,
      merchant_raw:normalizeText(row.text),
      amount:amount
    };
  }

  function parsePdfStatementRow(row, defaultYear) {
    var text = normalizeText(row.text);
    if (!text) return null;

    if (/(ご請求額|請求金額|お支払金額|今回のお支払い|合計|小計|ポイント|キャッシング|ご利用可能額)/.test(text)) {
      return null;
    }

    var dateMatch = pdfDateMatch(text);
    if (!dateMatch) return null;

    var dateText = dateMatch[0];
    var date = parseCsvDate(dateText);
    if (!date) return null;

    if (/^\d{1,2}[\/\.\-]\d{1,2}$/.test(dateText) && defaultYear) {
      var parts = dateText.split(/[\/\.\-]/);
      var month = Number(parts[0]);
      var day = Number(parts[1]);
      date = defaultYear + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    }

    var amount = null;
    var amountText = "";
    var amountItemIndex = -1;

    for (var i = row.items.length - 1; i >= 0; i -= 1) {
      var candidate = parsePdfAmountToken(row.items[i].text);
      if (candidate) {
        amount = candidate;
        amountText = row.items[i].text;
        amountItemIndex = i;
        break;
      }
    }

    if (!amount) {
      var numericMatches = [];
      var numberRegex = /[¥￥]?\s*(?:\d{1,3}(?:,\d{3})+|\d{2,})\s*円?/g;
      var match;
      while ((match = numberRegex.exec(text)) !== null) {
        if (match.index > dateMatch.index + dateMatch[0].length) {
          var parsedAmount = parsePdfAmountToken(match[0]);
          if (parsedAmount) numericMatches.push({ value:parsedAmount, text:match[0], index:match.index });
        }
      }
      if (numericMatches.length) {
        var picked = numericMatches[numericMatches.length - 1];
        amount = picked.value;
        amountText = picked.text;
      }
    }

    if (!amount) return null;

    var merchant = "";

    if (amountItemIndex >= 0) {
      var merchantParts = row.items.filter(function (item, index) {
        if (index === amountItemIndex) return false;
        if (pdfDateMatch(item.text)) return false;
        if (parsePdfAmountToken(item.text)) return false;
        return true;
      }).map(function (item) {
        return item.text;
      });
      merchant = cleanPdfMerchant(merchantParts.join(" "));
    }

    if (!merchant) {
      var start = dateMatch.index + dateMatch[0].length;
      var end = text.lastIndexOf(amountText);
      if (end <= start) end = text.length;
      merchant = cleanPdfMerchant(text.slice(start, end));
    }

    merchant = merchant
      .replace(/\b(?:1回払い|一括払い|分割払い|リボ払い|ボーナス払い)\b/g, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    if (!merchant || merchant.length < 2) return null;

    return {
      date:date,
      merchant_name:merchant,
      merchant_raw:text,
      amount:amount
    };
  }

  async function buildPdfRows(buffer, onProgress, cardCompany) {
    if (cardCompany !== "rakuten" && cardCompany !== "epos") {
      throw new Error("カード会社を選んでください。");
    }

    var extracted = await extractPdfRows(buffer);
    var yearMatch = extracted.text.match(/(20\d{2})\s*年/);
    var defaultYear = yearMatch ? Number(yearMatch[1]) : Number(state.currentMonth.split("-")[0]);

    var result = [];
    var ignored = 0;
    var duplicateContext = window.KakeiboCardImport.newDuplicateContext();

    function appendParsedPdfRow(parsed) {
      if (!parsed) return;

      var rule = csvMerchantRule(parsed.merchant_name);
      var autoRule = rule && rule.mode === "auto";
      var confirmRule = rule && rule.mode === "confirm";
      var row = {
        date:parsed.date,
        merchant_name:parsed.merchant_name,
        merchant_raw:parsed.merchant_raw,
        amount:parsed.amount,
        category_name:autoRule ? rule.category_name : null,
        scope:autoRule ? rule.scope : null,
        selected:true,
        duplicate:false,
        disabled:false,
        matchReason:confirmRule
          ? "店舗ルールが「毎回確認」です。反映後に分類してください。"
          : ""
      };

      window.KakeiboCardImport.applyDuplicateCheck(state.data.transactions, row, duplicateContext, "PDF");
      noteLateSettlement(row);
      result.push(row);
    }

    if (cardCompany === "epos") {
      if (/楽天カード株式会社|楽天カード/.test(extracted.text)) {
        throw new Error("このPDFは楽天カードの明細です。カード会社を「楽天カード」に変更してください。");
      }

      var eposTextRows = parseEposPdfText(extracted.text);
      var eposResult = parseEposPdfPages(extracted.pages);
      var eposRows = eposTextRows.length ? eposTextRows : eposResult.rows;

      if (!eposRows.length) {
        throw new Error(
          "エポスカードの明細として読み取れませんでした。" +
          "（テキスト候補 " + eposTextRows.length +
          "件 / 座標候補 " + eposResult.candidateLines + "件）"
        );
      }
      eposRows.forEach(appendParsedPdfRow);
    } else {
      if (isEposPdf(extracted.text)) {
        throw new Error("このPDFはエポスカードの明細です。カード会社を「エポスカード」に変更してください。");
      }

      var rakutenPageResult = parseRakutenPdfPages(extracted.pages);
      var rakutenRows = rakutenPageResult.rows.length
        ? rakutenPageResult.rows
        : parseRakutenPdfText(extracted.text);

      if (rakutenRows.length) {
        rakutenRows.forEach(appendParsedPdfRow);
      } else {
        extracted.rows.forEach(function (pdfRow) {
          var parsed = parseRakutenPdfStatementRow(pdfRow) ||
            parsePdfStatementRow(pdfRow, defaultYear);
          if (!parsed) {
            if (pdfDateMatch(pdfRow.text)) ignored += 1;
            return;
          }
          appendParsedPdfRow(parsed);
        });
      }

      if (!result.length) {
        if (onProgress) onProgress("画像PDFとして読み取りを試しています…");

        var ocrExtracted = await extractPdfRowsWithOcr(buffer, onProgress);
        var ocrYearMatch = ocrExtracted.text.match(/(20\d{2})\s*年/);
        var ocrDefaultYear = ocrYearMatch ? Number(ocrYearMatch[1]) : defaultYear;
        ignored = 0;
        seen = {};

        var ocrTextRows = parseRakutenPdfText(ocrExtracted.text);
        if (ocrTextRows.length) {
          ocrTextRows.forEach(appendParsedPdfRow);
        } else {
          ocrExtracted.rows.forEach(function (pdfRow) {
            var parsed = parseRakutenPdfStatementRow(pdfRow) ||
              parsePdfStatementRow(pdfRow, ocrDefaultYear);
            if (!parsed) {
              if (pdfDateMatch(pdfRow.text)) ignored += 1;
              return;
            }
            appendParsedPdfRow(parsed);
          });
        }

        if (!result.length) {
          throw new Error(
            "PDFの文字読み取りはできましたが、明細を判定できませんでした。" +
            "（文字 " + rakutenPageResult.itemCount +
            "個 / 日付候補 " + rakutenPageResult.dateLines +
            "件 / 金額行 " + rakutenPageResult.amountLines + "件）"
          );
        }
      }
    }

    return { rows:result, ignored:ignored };
  }

  function buildCsvRows(text) {
    var parsed = parseCsvText(text);
    var header = detectCsvHeader(parsed);
    if (!header) {
      throw new Error("CSVの「利用日・利用先・金額」の列を見つけられませんでした。");
    }

    var result = [];
    var ignored = 0;
    var duplicateContext = window.KakeiboCardImport.newDuplicateContext();

    parsed.slice(header.rowIndex + 1).forEach(function (values) {
      var date = parseCsvDate(values[header.dateIndex]);
      var merchant = normalizeText(values[header.merchantIndex]);
      var amount = parseCsvAmount(values[header.amountIndex]);

      if (!date || !merchant || amount == null) {
        ignored += 1;
        return;
      }

      var rule = csvMerchantRule(merchant);
      var autoRule = rule && rule.mode === "auto";
      var confirmRule = rule && rule.mode === "confirm";
      var row = {
        date:date,
        merchant_name:merchant,
        merchant_raw:merchant,
        amount:amount,
        category_name:autoRule ? rule.category_name : null,
        scope:autoRule ? rule.scope : null,
        selected:true,
        duplicate:false,
        disabled:false,
        matchReason:confirmRule
          ? "店舗ルールが「毎回確認」です。反映後に分類してください。"
          : ""
      };

      window.KakeiboCardImport.applyDuplicateCheck(state.data.transactions, row, duplicateContext, "CSV");
      noteLateSettlement(row);
      result.push(row);
    });

    return { rows:result, ignored:ignored };
  }

  function csvMatchedTxDetails(row) {
    var matches = row.matchedTxs || (row.matchedTx ? [row.matchedTx] : []);
    if (!matches.length) return "";

    var cards = matches.map(function (tx, matchIndex) {
      var txMeta = shortDate(tx.date) + " ・ " +
        categoryLabel(tx) + " ・ " + scopeLabel(tx.scope);
      var memo = normalizeText(tx.memo);

      return '<div class="csv-match-detail">' +
        '<div class="csv-match-detail-kicker">家計簿にある候補 ' + (matchIndex + 1) + '</div>' +
        '<div class="csv-match-detail-head"><strong>' +
        escapeHtml(tx.merchant_name || "利用先未設定") + '</strong><b>' + yen(tx.amount) + '</b></div>' +
        '<div class="csv-match-detail-meta">' + escapeHtml(txMeta) + '</div>' +
        (memo ? '<div class="csv-match-detail-memo">メモ：' + escapeHtml(memo) + '</div>' : '') +
        '</div>';
    }).join("");

    return '<details class="csv-match-compare">' +
      '<summary>似ている明細を見る（' + matches.length + '件）</summary>' +
      '<div class="csv-match-detail-list">' + cards + '</div></details>';
  }

  function csvReviewRow(row, index) {
    var meta = shortDate(row.date) + " ・ " +
      (row.category_name || UNSORTED_LABEL) + " ・ " +
      (row.scope ? scopeLabel(row.scope) : "要確認");

    return '<div class="csv-review-row' +
      (row.duplicate ? " duplicate" : "") +
      (row.disabled ? " disabled" : "") + '">' +
      '<input type="checkbox" data-csv-row="' + index + '" aria-label="この明細を反映する"' +
      (row.selected ? " checked" : "") +
      (row.disabled ? " disabled" : "") + '>' +
      '<div class="csv-review-main"><strong>' + escapeHtml(row.merchant_name) + '</strong>' +
      '<div class="csv-review-meta"><span>' + escapeHtml(meta) + '</span><b>' + yen(row.amount) + '</b></div>' +
      (row.matchReason ? '<div class="csv-match-reason">' + escapeHtml(row.matchReason) + '</div>' : '') +
      csvMatchedTxDetails(row) +
      '</div></div>';
  }

  function updateCsvImportButton() {
    var selected = state.csvRows.filter(function (row) { return row.selected; }).length;
    var button = document.getElementById("csvImportButton");
    button.disabled = selected === 0;
    button.textContent = selected ? selected + "件を家計簿に反映する" : "反映する明細を選んでください";
  }

  function renderCsvReview() {
    var newRows = [];
    var duplicateRows = [];
    state.csvRows.forEach(function (row, index) {
      var item = { row:row, index:index };
      (row.duplicate ? duplicateRows : newRows).push(item);
    });

    var readTotal = state.csvRows.reduce(function (sum, row) {
      return sum + Number(row.amount || 0);
    }, 0);
    document.getElementById("csvReadCount").textContent = state.csvRows.length + "件";
    document.getElementById("csvReadTotal").textContent = yen(readTotal);
    document.getElementById("csvNewCount").textContent = newRows.length;
    document.getElementById("csvDuplicateCount").textContent = duplicateRows.length;
    document.getElementById("csvNewList").innerHTML = newRows.length
      ? newRows.map(function (x) { return csvReviewRow(x.row, x.index); }).join("")
      : '<p class="csv-empty">未記入と思われる明細はありません。</p>';
    document.getElementById("csvDuplicateList").innerHTML = duplicateRows.length
      ? duplicateRows.map(function (x) { return csvReviewRow(x.row, x.index); }).join("")
      : '<p class="csv-empty">記入済み候補はありません。</p>';

    document.querySelectorAll("[data-csv-row]").forEach(function (checkbox) {
      checkbox.onchange = function () {
        var index = Number(checkbox.getAttribute("data-csv-row"));
        if (state.csvRows[index]) state.csvRows[index].selected = checkbox.checked;
        updateCsvSelectionButtons();
        updateCsvImportButton();
      };
    });

    updateCsvSelectionButtons();
    updateCsvImportButton();
  }

  function updateCsvSelectionButtons() {
    [
      { id:"csvSelectNewButton", duplicate:false },
      { id:"csvSelectDuplicateButton", duplicate:true }
    ].forEach(function (config) {
      var rows = state.csvRows.filter(function (row) {
        return row.duplicate === config.duplicate && !row.disabled;
      });
      var button = document.getElementById(config.id);

      if (!rows.length) {
        button.disabled = true;
        button.textContent = "すべて選択";
        return;
      }

      button.disabled = false;
      var allSelected = rows.every(function (row) { return row.selected; });
      button.textContent = allSelected ? "すべて外す" : "すべて選択";
    });
  }

  function setCsvGroupSelection(duplicate, selected) {
    state.csvRows.forEach(function (row) {
      if (row.duplicate === duplicate && !row.disabled) row.selected = selected;
    });
    renderCsvReview();
  }

  function resetCsvImport() {
    state.csvRows = [];
    state.csvIgnoredCount = 0;
    state.importFileName = "";
    var company = document.getElementById("csvCardCompany");
    if (company) company.value = "";
    syncCardCompanyChoice();
    var cardName = document.getElementById("csvCardName");
    if (cardName) cardName.value = "";
    var last4 = document.getElementById("csvCardLast4");
    if (last4) last4.value = "";
    var targetMonth = document.getElementById("csvTargetMonth");
    if (targetMonth) targetMonth.value = state.currentMonth;
    var input = document.getElementById("csvFileInput");
    if (input) input.value = "";
    var review = document.getElementById("csvReviewArea");
    if (review) review.classList.add("hidden");
    var message = document.getElementById("csvFileMessage");
    if (message) {
      message.classList.remove("error");
      message.textContent = "カード会社をタップすると、ファイルを選べるようになります。";
    }
  }

  function syncCardCompanyChoice() {
    var company = document.getElementById("csvCardCompany");
    var value = company ? company.value : "";
    document.querySelectorAll("[data-card-company]").forEach(function (button) {
      var active = button.getAttribute("data-card-company") === value;
      button.classList.toggle("active", active);
      button.setAttribute("aria-checked", active ? "true" : "false");
    });
    var input = document.getElementById("csvFileInput");
    if (input) input.disabled = !value;
  }

  // 送信待ちの支出は編集ではなく「取り消し」を開く（まだサーバーにないため）。
  function txRowTarget(tx) {
    return tx.pending
      ? 'data-pending-tx="' + escapeHtml(tx.client_request_id) + '"'
      : 'data-edit-tx="' + Number(tx.id) + '"';
  }

  function pendingLabel(tx) {
    if (!tx.pending) return "";
    return tx.pending_error ? "送信エラー" : "未送信";
  }

  function txSideLabel(tx) {
    return tx.pending ? "取消 ›" : "編集 ›";
  }

  function txRow(tx) {
    var pending = pendingLabel(tx);
    var sub = (pending ? escapeHtml(pending) + " ・ " : "") + shortDate(tx.date) + " ・ " + escapeHtml(categoryLabel(tx)) + " ・ " +
      scopeLabel(tx.scope) + " ・ 支払：" + payerLabel(tx.payer);
    return '<button type="button" class="transaction-row transaction-edit-row' + (tx.pending ? ' is-pending' : '') + '" ' + txRowTarget(tx) + '>' +
      '<div class="tx-icon">' + iconFor(tx) + '</div>' +
      '<div class="tx-main"><strong>' + escapeHtml(tx.merchant_name) + '</strong><small>' + sub + '</small></div>' +
      '<div class="tx-side"><div class="tx-amount">' + yen(tx.amount) + '</div>' +
      '<span class="tx-edit-label">' + txSideLabel(tx) + '</span></div></button>';
  }

  function cardForId(id) {
    return (state.data && state.data.cards || []).find(function (card) {
      return Number(card.id) === Number(id);
    }) || null;
  }

  function importBatchForId(id) {
    return (state.data && state.data.import_batches || []).find(function (batch) {
      return Number(batch.id) === Number(id);
    }) || null;
  }

  function cardDisplay(card, fallback) {
    if (!card) return fallback || "カード";
    return card.name + (card.last4 ? " ****" + card.last4 : "");
  }

  function sourceDisplay(tx) {
    if (tx.recurring_expense_id) return "毎月の固定費";
    if (tx.source === "manual") return "手入力";
    var card = cardForId(tx.card_id);
    if (card) return cardDisplay(card);
    if (tx.card_label) return tx.card_label;
    if (tx.source === "pdf") return "PDF取込";
    if (tx.source === "csv") return "CSV取込";
    return "取込";
  }

  function uploaderLabel(batch) {
    return auditActorLabel({ actor_email: batch && batch.uploader_email });
  }

  function compactDateTime(value) {
    if (!value) return "";
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return String(value);
    return date.toLocaleString("ja-JP", {
      timeZone:"Asia/Tokyo",
      month:"numeric",
      day:"numeric",
      hour:"2-digit",
      minute:"2-digit"
    });
  }

  function targetMonthDisplay(value) {
    var key = String(value || "").slice(0, 7);
    return /^\d{4}-\d{2}$/.test(key) ? fullMonthLabel(key) : "対象月不明";
  }

  // 利用月と違う月の精算に入った明細の目印（例：「11月精算」）。
  function lateSettlementLabel(tx) {
    var month = txSettlementMonth(tx);
    return month && month !== monthKeyFromDate(tx.date) ? monthLabel(month) + "精算" : "";
  }

  function ledgerTxRow(tx) {
    // 店名が長いときは店名だけを省略し、日付は常に見えるようにする。
    var title = tx.merchant_name + "（" + categoryLabel(tx) + "）";
    var splitLabel = splitMetaLabel(tx);
    var lateLabel = lateSettlementLabel(tx);
    var pending = pendingLabel(tx);
    var meta = (pending ? pending + " ｜ " : "") + (lateLabel ? lateLabel + " ｜ " : "") +
      (splitLabel ? splitLabel + " ｜ " : "") + payerLabel(tx.payer) + " ｜ " + sourceDisplay(tx);
    return '<button type="button" class="transaction-row transaction-edit-row ledger-transaction-row' +
      (tx.pending ? ' is-pending' : '') + '" ' + txRowTarget(tx) + '>' +
      '<div class="tx-icon">' + escapeHtml(iconFor(tx)) + '</div>' +
      '<div class="tx-main"><strong class="tx-title"><span class="tx-title-text">' + escapeHtml(title) +
      '</span><span class="tx-title-date">' + escapeHtml(shortDate(tx.date)) + '</span></strong><small>' +
      escapeHtml(meta) + '</small></div>' +
      '<div class="tx-side"><div class="tx-amount">' + yen(tx.amount) + '</div>' +
      '<span class="tx-edit-label">' + txSideLabel(tx) + '</span></div></button>';
  }

  function latestImportBatch() {
    var batches = (state.data && state.data.import_batches || []).slice();
    batches.sort(function (a,b) {
      return String(b.uploaded_at || "").localeCompare(String(a.uploaded_at || ""));
    });
    return batches[0] || null;
  }

  function renderLatestImportSummary() {
    var button = document.getElementById("latestImportSummary");
    if (!button) return;
    var batch = latestImportBatch();
    if (!batch) {
      button.classList.add("hidden");
      button.removeAttribute("data-import-batch");
      return;
    }
    var card = cardForId(batch.card_id);
    button.setAttribute("data-import-batch", String(batch.id));
    button.innerHTML =
      '<span>最終取込</span><strong>' + escapeHtml(compactDateTime(batch.uploaded_at)) + ' ' +
      escapeHtml(uploaderLabel(batch)) + '</strong><small>' +
      escapeHtml(cardDisplay(card)) + ' ｜ ' + escapeHtml(targetMonthDisplay(batch.target_month)) + '</small>';
    button.classList.remove("hidden");
  }

  function renderImportHistory() {
    var list = document.getElementById("importHistoryList");
    var empty = document.getElementById("importHistoryEmpty");
    if (!list || !empty) return;
    var batches = (state.data && state.data.import_batches || []).slice().sort(function (a,b) {
      return String(b.uploaded_at || "").localeCompare(String(a.uploaded_at || ""));
    });
    empty.classList.toggle("hidden", batches.length > 0);
    list.innerHTML = batches.map(function (batch) {
      var card = cardForId(batch.card_id);
      return '<button type="button" class="import-history-card" data-import-batch="' + batch.id + '">' +
        '<div class="import-history-head"><time>' + escapeHtml(compactDateTime(batch.uploaded_at)) + '</time>' +
        '<span>' + escapeHtml(uploaderLabel(batch)) + '</span></div>' +
        '<strong>' + escapeHtml(targetMonthDisplay(batch.target_month)) + '</strong>' +
        '<p>' + escapeHtml(cardDisplay(card)) + '</p>' +
        '<small>' + Number(batch.imported_count || 0) + '件 ｜ ' + yen(batch.total_amount) + '　詳細を見る ›</small>' +
      '</button>';
    }).join("");
  }

  function openImportBatchDetail(id) {
    var batch = importBatchForId(id);
    if (!batch) return;
    var card = cardForId(batch.card_id);
    var imported = (state.data.transactions || []).filter(function (tx) {
      return Number(tx.import_batch_id) === Number(batch.id);
    }).sort(function (a,b) {
      return String(b.date || "").localeCompare(String(a.date || ""));
    });
    var detail = document.getElementById("importBatchDetail");
    if (!detail) return;
    detail.innerHTML =
      '<div class="import-detail-hero"><strong>' + escapeHtml(targetMonthDisplay(batch.target_month)) + '</strong>' +
      '<span>' + escapeHtml(cardDisplay(card)) + '</span></div>' +
      '<dl class="import-detail-list">' +
        '<div><dt>アップロード</dt><dd>' + escapeHtml(auditTimeLabel(batch.uploaded_at)) + '</dd></div>' +
        '<div><dt>アップロードした人</dt><dd>' + escapeHtml(uploaderLabel(batch)) + '</dd></div>' +
        '<div><dt>カード所有者</dt><dd>' + escapeHtml(payerLabel(card && card.owner)) + '</dd></div>' +
        '<div><dt>ファイル</dt><dd>' + escapeHtml(batch.file_name || "-") + '</dd></div>' +
      '</dl>' +
      '<div class="import-result-grid">' +
        '<div><strong>' + Number(batch.imported_count || 0) + '件</strong><span>登録</span></div>' +
        '<div><strong>' + Number(batch.duplicate_count || 0) + '件</strong><span>重複除外</span></div>' +
        '<div><strong>' + Number(batch.error_count || 0) + '件</strong><span>エラー</span></div>' +
        '<div><strong>' + yen(batch.total_amount) + '</strong><span>合計</span></div>' +
      '</div>' +
      '<h4 class="import-detail-heading">取り込まれた明細</h4>' +
      (imported.length ? '<div class="import-detail-transactions">' + imported.map(function (tx) {
        return '<button type="button" data-edit-tx="' + tx.id + '"><span>' + escapeHtml(shortDate(tx.date)) + '　' +
          escapeHtml(tx.merchant_name) + '</span><strong>' + yen(tx.amount) + '</strong></button>';
      }).join("") + '</div>' : '<p class="ledger-empty">この取込に紐づく明細はありません。</p>');
    document.getElementById("importBatchDialog").showModal();
    bindCategoryEmojiInputs();
    bindDynamicButtons();
  }

  function renderTransactionSourceMeta(tx) {
    var box = document.getElementById("transactionSourceMeta");
    var button = document.getElementById("transactionImportHistoryButton");
    if (!box || !button) return;
    var batch = importBatchForId(tx.import_batch_id);
    var card = cardForId(tx.card_id);
    if (tx.source === "manual") {
      box.innerHTML = '<span>登録方法</span><strong>手入力</strong>';
      button.classList.add("hidden");
      return;
    }
    var html = '<span>登録方法</span><strong>' + escapeHtml(sourceDisplay(tx)) + '</strong>';
    if (batch) {
      html += '<small>' + escapeHtml(compactDateTime(batch.uploaded_at)) + '・' +
        escapeHtml(uploaderLabel(batch)) + 'がアップロード</small>' +
        '<small>' + escapeHtml(targetMonthDisplay(batch.target_month)) + 'として取込</small>';
    }
    box.innerHTML = html;
    button.classList.toggle("hidden", !batch);
  }

  var LEDGER_VIEW_TITLES = { list:"明細", category:"費目別", history:"取込履歴" };

  function setLedgerView(view) {
    state.ledgerView = LEDGER_VIEW_TITLES[view] ? view : "list";
    var listView = document.getElementById("ledgerListView");
    var categoryView = document.getElementById("ledgerCategoryView");
    var historyView = document.getElementById("importHistoryView");
    if (listView) listView.classList.toggle("hidden", state.ledgerView !== "list");
    if (categoryView) categoryView.classList.toggle("hidden", state.ledgerView !== "category");
    if (historyView) historyView.classList.toggle("hidden", state.ledgerView !== "history");
    document.querySelectorAll("[data-ledger-view]").forEach(function (button) {
      var active = button.getAttribute("data-ledger-view") === state.ledgerView;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });
    var shell = document.getElementById("appShell");
    if (shell) shell.setAttribute("data-ledger-view", state.ledgerView);
    var title = document.getElementById("topbarScreenTitle");
    if (title) title.textContent = LEDGER_VIEW_TITLES[state.ledgerView];
  }

  // 明細画面「費目別」：費目の選択肢。登録済みの費目の順に、期間内に明細があるのに一覧にない費目（費目なし等）を足す。
  function ledgerCategoryOptions(totals) {
    var names = (state.data && state.data.categories || []).map(function (category) {
      return String(category.name || "");
    }).filter(Boolean);
    Object.keys(totals).forEach(function (name) {
      if (names.indexOf(name) === -1) names.push(name);
    });
    return names;
  }

  function ledgerCategoryDefault(names, totals) {
    var used = sortedCategoryEntries(totals).filter(function (entry) {
      return names.indexOf(entry.name) !== -1;
    });
    return used.length ? used[0].name : (names[0] || "");
  }

  function renderLedgerCategoryView() {
    var categorySelect = document.getElementById("ledgerCategorySelect");
    var startSelect = document.getElementById("ledgerCategoryStart");
    var endSelect = document.getElementById("ledgerCategoryEnd");
    var summaryEl = document.getElementById("ledgerCategorySummary");
    var listEl = document.getElementById("ledgerCategoryList");
    var emptyEl = document.getElementById("ledgerCategoryEmpty");
    var emptyMessage = document.getElementById("ledgerCategoryEmptyMessage");
    if (!categorySelect || !startSelect || !endSelect || !summaryEl || !listEl || !emptyEl || !emptyMessage) return;

    var range = clampMonthRange(state.ledgerCategoryStart, state.ledgerCategoryEnd);
    state.ledgerCategoryStart = range.start;
    state.ledgerCategoryEnd = range.end;
    var monthOptions = analysisRangeOptions();
    if (startSelect.innerHTML !== monthOptions) startSelect.innerHTML = monthOptions;
    if (endSelect.innerHTML !== monthOptions) endSelect.innerHTML = monthOptions;
    startSelect.value = range.start;
    endSelect.value = range.end;

    var categoryView = window.KakeiboCategoryView;
    var transactions = state.data.transactions || [];
    var totals = categoryView.totalsInRange(transactions, range.start, range.end, personalMode);
    var names = ledgerCategoryOptions(totals);
    if (!state.ledgerCategory || names.indexOf(state.ledgerCategory) === -1) {
      state.ledgerCategory = ledgerCategoryDefault(names, totals);
    }
    categorySelect.disabled = names.length === 0;
    categorySelect.innerHTML = names.length
      ? names.map(function (name) {
        return '<option value="' + escapeHtml(name) + '">' + escapeHtml(categoryIcon(name) + " " + name) +
          '（' + escapeHtml(yen(totals[name] || 0)) + '）</option>';
      }).join("")
      : '<option value="">費目がありません</option>';
    categorySelect.value = state.ledgerCategory;

    var periodLabel = range.start === range.end
      ? fullMonthLabel(range.start)
      : fullMonthLabel(range.start) + "〜" + fullMonthLabel(range.end);
    var result = categoryView.summarize(transactions, {
      category:state.ledgerCategory, startMonth:range.start, endMonth:range.end, personal:personalMode
    });

    summaryEl.innerHTML =
      '<span class="ledger-category-summary-label">' + escapeHtml(categoryIcon(state.ledgerCategory) + " " +
        (state.ledgerCategory || "費目なし")) + '</span>' +
      '<strong id="ledgerCategoryTotal">' + escapeHtml(yen(result.total)) + '</strong>' +
      '<small><span id="ledgerCategoryPeriod">' + escapeHtml(periodLabel) + '</span> ・ ' + result.count + '件</small>' +
      '<p class="ledger-category-note">' + (personalMode ? "個人支出を利用日の月で集計" : "共同の生活費（仕分け済み）を利用日の月で集計") + '</p>';

    listEl.innerHTML = result.months.map(function (group) {
      return '<section class="ledger-category-month">' +
        '<div class="ledger-category-month-head"><h4>' + escapeHtml(fullMonthLabel(group.month)) + '</h4>' +
        '<span>' + group.count + '件 ・ <strong>' + escapeHtml(yen(group.total)) + '</strong></span></div>' +
        '<div class="transaction-list">' + group.transactions.map(ledgerTxRow).join("") + '</div>' +
      '</section>';
    }).join("");
    emptyMessage.textContent = state.ledgerCategory
      ? periodLabel + "の「" + state.ledgerCategory + "」の明細はありません。"
      : "費目がまだありません。設定から費目を追加してください。";
    emptyEl.classList.toggle("hidden", result.count > 0);
  }

  var CATEGORY_COLORS = [
    "#1f7a5a",
    "#4f8fa8",
    "#d09a45",
    "#9b78b4",
    "#d27575",
    "#6f9b70",
    "#7b838d"
  ];

  function normalizedCategory(tx) {
    return window.KakeiboCategoryView.categoryName(tx);
  }

  // 使い道・分析・費目別の集計対象は共同の生活費だけ（判定は lib/category-view.js）。
  function confirmedSpending(transactions) {
    return transactions.filter(function (tx) { return window.KakeiboCategoryView.isCategorySpending(tx, personalMode); });
  }

  function categoryTotals(transactions) {
    var totals = {};
    confirmedSpending(transactions).forEach(function (tx) {
      var category = normalizedCategory(tx);
      totals[category] = (totals[category] || 0) + Number(tx.amount || 0);
    });
    return totals;
  }

  function sortedCategoryEntries(totals) {
    return Object.keys(totals).map(function (name) {
      return { name:name, amount:totals[name] };
    }).sort(function (a,b) {
      return Math.abs(b.amount) - Math.abs(a.amount);
    });
  }

  function categoryColorMap(categories) {
    var map = {};
    categories.forEach(function (name, index) {
      map[name] = CATEGORY_COLORS[index % CATEGORY_COLORS.length];
    });
    return map;
  }

  function defaultAnalysisRange() {
    var end = state.currentMonth;
    var start = end;

    for (var i = 0; i < 5; i += 1) {
      var previous = addMonths(start, -1);
      if (previous < earliestAvailableMonth()) break;
      start = previous;
    }

    return { start:start, end:end };
  }

  // 期間（開始月〜終了月）を選べる範囲に収める。未設定なら直近の既定期間にする。
  function clampMonthRange(start, end) {
    var minMonth = earliestAvailableMonth();
    var maxMonth = maxSelectableMonth();
    var fallback = defaultAnalysisRange();
    function clamp(month) {
      return month < minMonth ? minMonth : (month > maxMonth ? maxMonth : month);
    }
    var clampedStart = clamp(start || fallback.start);
    var clampedEnd = clamp(end || fallback.end);
    if (clampedStart > clampedEnd) clampedStart = clampedEnd;
    return { start:clampedStart, end:clampedEnd };
  }

  function ensureAnalysisRange() {
    var range = clampMonthRange(state.analysisStartMonth, state.analysisEndMonth);
    state.analysisStartMonth = range.start;
    state.analysisEndMonth = range.end;
  }

  function analysisRangeOptions() {
    var options = [];
    var key = earliestAvailableMonth();
    var end = maxSelectableMonth();
    var guard = 0;

    while (key <= end && guard < 120) {
      options.push('<option value="' + key + '">' + fullMonthLabel(key) + '</option>');
      key = addMonths(key, 1);
      guard += 1;
    }
    return options.join("");
  }

  function syncAnalysisRangeControls() {
    ensureAnalysisRange();

    var startSelect = document.getElementById("analysisStartMonth");
    var endSelect = document.getElementById("analysisEndMonth");
    if (!startSelect || !endSelect) return;

    var options = analysisRangeOptions();
    if (startSelect.innerHTML !== options) startSelect.innerHTML = options;
    if (endSelect.innerHTML !== options) endSelect.innerHTML = options;

    startSelect.value = state.analysisStartMonth;
    endSelect.value = state.analysisEndMonth;
  }

  function analysisMonths() {
    ensureAnalysisRange();

    var months = [];
    var cursor = state.analysisStartMonth;
    var guard = 0;

    while (cursor <= state.analysisEndMonth && guard < 120) {
      months.push(cursor);
      cursor = addMonths(cursor, 1);
      guard += 1;
    }
    return months;
  }

  function renderHomeCategoryChart(summary) {
    var entries = sortedCategoryEntries(categoryTotals(summary.monthTransactions));
    var container = document.getElementById("homeCategoryBars");
    var empty = document.getElementById("homeCategoryEmpty");
    var title = document.getElementById("usageTitle");

    title.textContent = monthLabel(state.currentMonth) + "分の使い道";

    if (!entries.length) {
      container.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }

    empty.classList.add("hidden");
    var maxAmount = Math.max.apply(null, entries.map(function (x) { return Math.abs(x.amount); }).concat([1]));
    var colors = categoryColorMap(entries.map(function (x) { return x.name; }));
    container.innerHTML = entries.slice(0, 6).map(function (entry) {
      var width = Math.max(4, Math.round(Math.abs(entry.amount) / maxAmount * 100));
      return '<div class="category-bar-row">' +
        '<div class="category-bar-head"><span>' + escapeHtml(entry.name) + '</span><strong>' +
        yen(entry.amount) + '</strong></div>' +
        '<div class="category-bar-track"><span style="width:' + width + '%;background:' +
        colors[entry.name] + '"></span></div></div>';
    }).join("");
  }

  function renderCategoryTrend(rows, categories, colorMap) {
    var select = document.getElementById("analysisCategorySelect");
    var chart = document.getElementById("categoryTrendChart");
    var empty = document.getElementById("categoryTrendEmpty");
    var summary = document.getElementById("categoryTrendSummary");
    if (!select || !chart || !empty || !summary) return;

    if (!categories.length) {
      select.innerHTML = '<option value="">費目なし</option>';
      select.disabled = true;
      chart.innerHTML = "";
      summary.textContent = "";
      empty.classList.remove("hidden");
      return;
    }

    select.disabled = false;
    if (!state.analysisCategory || categories.indexOf(state.analysisCategory) === -1) {
      state.analysisCategory = categories[0];
    }

    select.innerHTML = categories.map(function (category) {
      return '<option value="' + escapeHtml(category) + '"' +
        (category === state.analysisCategory ? ' selected' : '') + '>' +
        escapeHtml(category) + '</option>';
    }).join("");

    var amounts = rows.map(function (row) {
      return Number(row.totals[state.analysisCategory] || 0);
    });
    var total = amounts.reduce(function (sum, amount) { return sum + amount; }, 0);
    summary.textContent = state.analysisCategory + "・期間合計 " + yen(total);

    var width = Math.max(300, rows.length * 96);
    var height = 184;
    var left = 34;
    var right = width - 24;
    var top = 30;
    var bottom = 132;
    var minValue = Math.min.apply(null, amounts.concat([0]));
    var maxValue = Math.max.apply(null, amounts.concat([0]));
    if (minValue === maxValue) {
      maxValue = minValue + 1;
    }

    function yFor(value) {
      return top + (maxValue - value) / (maxValue - minValue) * (bottom - top);
    }

    var step = rows.length > 1 ? (right - left) / (rows.length - 1) : 0;
    var points = rows.map(function (row, index) {
      return {
        month:row.month,
        amount:amounts[index],
        x:rows.length === 1 ? (left + right) / 2 : left + step * index,
        y:yFor(amounts[index])
      };
    });
    var color = colorMap[state.analysisCategory] || CATEGORY_COLORS[0];
    var zeroY = yFor(0);
    var polyline = points.map(function (point) {
      return point.x.toFixed(1) + "," + point.y.toFixed(1);
    }).join(" ");

    var pointMarkup = points.map(function (point) {
      var valueY = point.y < 48 ? point.y + 24 : point.y - 12;
      return '<g>' +
        '<circle cx="' + point.x + '" cy="' + point.y + '" r="5.5" fill="' + color + '" />' +
        '<circle cx="' + point.x + '" cy="' + point.y + '" r="9" fill="transparent" stroke="' + color + '" stroke-opacity=".16" stroke-width="7" />' +
        '<text x="' + point.x + '" y="' + valueY + '" text-anchor="middle" class="trend-value">' +
          escapeHtml(yen(point.amount)) + '</text>' +
        '<text x="' + point.x + '" y="164" text-anchor="middle" class="trend-month">' +
          escapeHtml(monthLabel(point.month)) + '</text>' +
        '</g>';
    }).join("");

    chart.style.minWidth = width + "px";
    chart.innerHTML =
      '<svg viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height +
        '" role="img" aria-label="' + escapeHtml(state.analysisCategory) + 'の月別推移">' +
        '<line x1="' + left + '" y1="' + zeroY + '" x2="' + right + '" y2="' + zeroY +
          '" class="trend-zero-line" />' +
        (points.length > 1
          ? '<polyline points="' + polyline + '" fill="none" stroke="' + color +
            '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />'
          : '') +
        pointMarkup +
      '</svg>';
    empty.classList.add("hidden");
  }

  function renderPersonalCostAnalysis(months) {
    var api = window.KakeiboCategoryView;
    var range = {fixed:0, variable:0};
    var monthRows = months.map(function (month) {
      var totals = api.personalCostTotals(state.data.transactions.filter(function (tx) { return monthKeyFromDate(tx.date) === month; }));
      range.fixed += totals.fixed;
      range.variable += totals.variable;
      return '<div class="personal-cost-month"><span>' + escapeHtml(fullMonthLabel(month)) + '</span><strong>' + yen(totals.fixed) + '</strong><strong>' + yen(totals.variable) + '</strong></div>';
    });
    document.getElementById("personalAnalysisFixed").textContent = yen(range.fixed);
    document.getElementById("personalAnalysisVariable").textContent = yen(range.variable);
    document.getElementById("personalCostMonthly").innerHTML = monthRows.join("");
    document.getElementById("personalCostFilter").value = state.personalCostFilter;
    document.querySelectorAll("[data-personal-cost]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.personalCost === state.personalCostFilter));
    });
  }

  // Friendly, monochrome category pictograms; custom categories fall back to a tag.
  function personalAnalysisIcon(category) {
    var icons = {
      "税金・社会保険": '<path d="M3 9l9-5 9 5v2H3zM5 20h14M7 11v7m5-7v7m5-7v7M3 20v1h18v-1"/>',
      "家賃": '<path d="M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6"/>',
      "食費": '<path d="M3 9h18l-2 11H5zM7 9l4-6m6 6-4-6M9 13v3m6-3v3"/>',
      "外食": '<path d="M5 3v6c0 3 4 3 4 0V3M7 3v18M15 3v18M15 3c-3 3-3 8 0 9h3V3z"/>',
      "日用品": '<path d="M9 8V5h6M12 5V3h5M10 8h4l4 4v8H6v-8zM9 15h6"/>',
      "交通費": '<rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 10h14M8 18l-2 3m10-3 2 3M9 14h.1m5.9 0h.1M9 6h6"/>',
      "保険料": '<path d="M12 3l8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6zM12 8v7m-3.5-3.5h7"/>',
      "家具・家電": '<rect x="3" y="5" width="18" height="13" rx="2"/><path d="M8 21h8m-4-3v3M8 9h8"/>',
      "趣味・娯楽": '<path d="M7 7h10a4 4 0 014 3l1 5a3 3 0 01-5 3l-3-3h-4l-3 3a3 3 0 01-5-3l1-5a4 4 0 014-3zM7 10v4m-2-2h4m6 0h.1m3-2h.1"/>',
      "送金": '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18m-5 5h2M7 3h10"/>',
      "通信・サブスク": '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10 5h4m-3 13h2"/>',
      "光熱費": '<path d="M13 2L5 13h6l-1 9 9-12h-7z"/>',
      "医療費": '<rect x="3" y="6" width="18" height="15" rx="3"/><path d="M9 6V3h6v3m-3 4v7m-3.5-3.5h7"/>',
      "衣服": '<path d="M8 3l4 3 4-3 6 4-3 5-3-2v11H8V10l-3 2-3-5z"/>'
    };
    var pictogram=Object.prototype.hasOwnProperty.call(icons,category)?icons[category]:'<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="8" cy="9" r="1"/>';
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+pictogram+'</svg>';
  }

  function renderPersonalAnalysisDetails(months, categories, colorMap, rows) {
    var section = document.getElementById("personalAnalysisDetails");
    if (!section) return;
    var list = document.getElementById("personalAnalysisDetailsList");
    var heading = document.getElementById("personalAnalysisDetailsTitle");
    var summary = document.getElementById("personalAnalysisDetailsSummary");
    var api = window.KakeiboCategoryView;
    var transactions = state.data.transactions.filter(function (tx) {
      return state.personalCostFilter === "all" || api.personalCostType(tx) === state.personalCostFilter;
    });
    var openNames = Array.prototype.map.call(list.querySelectorAll("details[open]"), function (el) { return el.dataset.category; });
    var results = categories.map(function (category) {
      return api.summarize(transactions, {category:category,startMonth:months[0],endMonth:months[months.length - 1],personal:true});
    });
    var positiveTotal = results.reduce(function(sum,r){return sum+Math.max(0,r.total);},0);
    var netTotal = results.reduce(function(sum,r){return sum+r.total;},0);
    heading.textContent = "費目別の内訳";
    summary.textContent = results.reduce(function (sum, r) { return sum + r.count; }, 0) + "件 ・ " + yen(results.reduce(function (sum, r) { return sum + r.total; }, 0));
    list.innerHTML = results.map(function (result, index) {
      var groups = new Map();
      result.months.forEach(function (month) {
        month.transactions.forEach(function (tx) {
          var name = tx.merchant_name || "利用先不明";
          var key = JSON.stringify([name, api.personalCostType(tx)]);
          if (!groups.has(key)) groups.set(key, {name:name,type:api.personalCostType(tx),total:0,items:[]});
          var group = groups.get(key);
          group.total += Number(tx.amount || 0);
          group.items.push(tx);
        });
      });
      var merchants = Array.from(groups.values()).sort(function (a,b) { return b.total - a.total; });
      var category = categories[index];
      var expanded = openNames.indexOf(category) !== -1;
      var percent = positiveTotal ? Math.max(0,result.total)/positiveTotal*100 : 0;
      var color = colorMap[category];
      return '<details class="personal-category-accordion" data-category="' + escapeHtml(category) + '"' + (expanded ? ' open' : '') + '>' +
        '<summary class="personal-category-summary" style="--category-color:' + color + '"><span class="personal-category-pictogram" aria-hidden="true">' + personalAnalysisIcon(category) + '</span><strong>' + escapeHtml(category) + '</strong><span class="personal-category-value"><b>' + yen(result.total) + '</b><span class="personal-category-percent">' + (result.total < 0 ? '—' : percent.toFixed(1) + '%') + '</span></span><span class="personal-category-chevron" aria-hidden="true"></span></summary>' +
        '<div class="personal-category-body">' + merchants.map(function (group) {
          var fixed = group.type === "fixed";
          return '<article class="personal-merchant-card"><span class="personal-analysis-cost-label ' + (fixed ? 'is-fixed' : 'is-variable') + '">' + (fixed ? "固定費" : "固定費以外") + '</span>' +
            '<div class="personal-analysis-tx-main"><strong class="personal-analysis-merchant">' + escapeHtml(group.name) + '</strong><strong class="personal-analysis-amount">' + yen(group.total) + '</strong></div>' +
            '<span class="personal-merchant-count">' + group.items.length + '件</span><div class="personal-merchant-items">' +
            group.items.map(function (tx) {
              var date = String(tx.date || "").replace(/-/g,"/");
              var payment = String(tx.memo || "").match(/(?:[1-9０-９][0-9０-９]*回払い|一括払い|分割払い|リボ払い|ボーナス払い)/);
              return '<button type="button" class="personal-merchant-item" ' + txRowTarget(tx) + '><span>' + escapeHtml(date + (payment ? "　" + payment[0] : "")) + '</span><strong>' + yen(tx.amount) + '</strong><span aria-hidden="true">›</span></button>';
            }).join("") + '</div></article>';
        }).join("") + '</div></details>';
    }).join("");
    document.getElementById("personalAnalysisDetailsEmpty").classList.toggle("hidden", results.length > 0);
    function drawDonut(category) {
      var offset=0;
      var segments=results.map(function(r){
        var p=positiveTotal?Math.max(0,r.total)/positiveTotal*100:0;
        if(!p)return "";
        var circle='<circle cx="100" cy="100" r="76" fill="none" stroke="'+colorMap[r.category]+'" stroke-width="30" pathLength="100" stroke-dasharray="'+p+' '+(100-p)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 100 100)" opacity="'+(!category||category===r.category?1:.22)+'"/>';
        offset+=p;
        return circle;
      }).join("");
      var active=results.find(function(r){return r.category===category;});
      document.getElementById("personalAnalysisDonut").innerHTML='<div class="personal-donut-ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="76" fill="none" stroke="#ebe5ef" stroke-width="30"/>'+segments+'</svg><div class="personal-donut-center"><span>'+escapeHtml(active?active.category:"支出合計")+'</span><strong>'+yen(active?active.total:netTotal)+'</strong></div></div>'+(results.some(function(r){return r.total<0;})?'<p class="personal-donut-note">割合はプラスの費目合計を基準に表示（返金は支出合計に反映）</p>':'');
    }
    drawDonut(openNames.indexOf(state.analysisCategory)!==-1?state.analysisCategory:"");
    list.querySelectorAll("details").forEach(function(detail){
      detail.querySelector("summary").addEventListener("click",function(){
        if(detail.open){drawDonut("");return;}
        state.analysisCategory=detail.dataset.category;
        renderCategoryTrend(rows,categories,colorMap);
        drawDonut(detail.dataset.category);
      });
    });
    list.querySelectorAll("[data-edit-tx]").forEach(function (button) {
      button.onclick = function () { openTransactionEditor(Number(button.getAttribute("data-edit-tx")), "edit"); };
    });
  }

  function preparePersonalAnalysisLayout(dataMonths) {
    var screen=document.querySelector('[data-screen="analysis"]');
    if(!document.getElementById("personalAnalysisDonut")){
      var summary=screen.querySelector(".analysis-summary-card");
      var details=document.getElementById("personalAnalysisDetails");
      var fixed=document.getElementById("personalCostMonthly").closest("section");
      var tabs=screen.querySelector(".personal-cost-segments:not(.personal-details-tabs)");
      summary.before(tabs);
      tabs.classList.add("personal-analysis-main-tabs");
      var donut=document.createElement("div");donut.id="personalAnalysisDonut";summary.appendChild(donut);
      summary.after(details);
      screen.appendChild(fixed);fixed.classList.add("personal-analysis-fixed-breakdown");
      var trend=document.getElementById("categoryTrendChart").closest("article");
      trend.previousElementSibling.classList.add("personal-analysis-trend-head");
      var chart=document.getElementById("monthlyStackedChart").closest("article");
      chart.previousElementSibling.classList.add("personal-analysis-monthly-head");
      chart.previousElementSibling.textContent="月別の支出推移";
    }
    screen.classList.toggle("personal-analysis-single-month",dataMonths<2);
  }

  function renderAnalysisChart() {
    syncAnalysisRangeControls();
    var months = analysisMonths();
    if (personalMode) renderPersonalCostAnalysis(months);
    var rows = months.map(function (month) {
      var txs = state.data.transactions.filter(function (t) {
        return monthKeyFromDate(t.date) === month && (!personalMode || state.personalCostFilter === "all" || window.KakeiboCategoryView.personalCostType(t) === state.personalCostFilter);
      });
      return { month:month, totals:categoryTotals(txs) };
    });

    var categorySet = {};
    rows.forEach(function (row) {
      Object.keys(row.totals).forEach(function (name) {
        categorySet[name] = true;
      });
    });

    var categories = Object.keys(categorySet).sort(function (a,b) {
      var totalA = rows.reduce(function (sum,row) { return sum + Number(row.totals[a] || 0); }, 0);
      var totalB = rows.reduce(function (sum,row) { return sum + Number(row.totals[b] || 0); }, 0);
      return Math.abs(totalB) - Math.abs(totalA);
    });

    var colorMap = categoryColorMap(categories);
    if (personalMode) {
      var palette=["#80659c","#a28ab9","#648f7b","#cc9555","#c17f8c","#59869d","#808da4","#a38b58","#a16fa3","#78947f","#8583b5","#bf8265","#5d9a9e","#969097"];
      categories.forEach(function(name,i){colorMap[name]=palette[i%palette.length];});
      preparePersonalAnalysisLayout(rows.filter(function(row){return Object.keys(row.totals).length>0;}).length);
    }
    renderCategoryTrend(rows, categories, colorMap);
    if (personalMode) renderPersonalAnalysisDetails(months, categories, colorMap, rows);
    var totalsByMonth = rows.map(function (row) {
      return Object.keys(row.totals).reduce(function (sum,key) {
        return sum + Number(row.totals[key] || 0);
      }, 0);
    });
    var maxTotal = Math.max.apply(null, totalsByMonth.map(function (x) { return Math.abs(x); }).concat([1]));
    var rangeTotal = totalsByMonth.reduce(function (sum,x) { return sum + x; }, 0);

    document.getElementById("analysisRangeLabel").textContent =
      months.length > 1
        ? fullMonthLabel(months[0]) + "〜" + fullMonthLabel(months[months.length - 1])
        : (months[0] ? fullMonthLabel(months[0]) : "");
    document.getElementById("analysisRangeTotal").textContent = yen(rangeTotal);
    if (personalMode) document.getElementById("analysisRangeTotal").nextElementSibling.textContent = state.personalCostFilter === "fixed" ? "表示期間の固定費合計" : state.personalCostFilter === "variable" ? "表示期間の変動費合計" : "表示期間の支出合計";

    var chart = document.getElementById("monthlyStackedChart");
    chart.style.minWidth = Math.max(100, months.length * 74) + "px";
    var empty = document.getElementById("monthlyStackedEmpty");
    var legend = document.getElementById("analysisLegend");

    if (!categories.length) {
      chart.innerHTML = "";
      legend.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }

    empty.classList.add("hidden");

    chart.innerHTML = rows.map(function (row, index) {
      var monthTotal = totalsByMonth[index];
      var height = monthTotal ? Math.max(8, Math.round(Math.abs(monthTotal) / maxTotal * 100)) : 0;
      var positiveTotal = categories.reduce(function (sum, category) {
        return sum + Math.max(0, Number(row.totals[category] || 0));
      }, 0);
      var segments = categories.map(function (category) {
        var amount = Number(row.totals[category] || 0);
        if (amount <= 0 || positiveTotal <= 0) return "";
        var segmentHeight = amount / positiveTotal * 100;
        return '<span class="stack-segment" title="' + escapeHtml(category) + ' ' + yen(amount) +
          '" style="height:' + segmentHeight + '%;background:' + colorMap[category] + '">' +
          '<b class="stack-segment-value">' + yen(amount) + '</b></span>';
      }).join("");

      return '<div class="stack-month">' +
        '<div class="stack-total">' + (monthTotal ? yen(monthTotal) : "¥0") + '</div>' +
        '<div class="stack-column-wrap"><div class="stack-column" style="height:' + height + '%">' +
        segments + '</div></div>' +
        '<div class="stack-month-label">' + monthLabel(row.month) + '</div></div>';
    }).join("");

    legend.innerHTML = categories.map(function (category) {
      return '<span><i style="background:' + colorMap[category] + '"></i>' +
        escapeHtml(category) + '</span>';
    }).join("");
  }

  // 精算の計算は lib/settlement.js（画面に依存しない・単体テストあり）。
  function carryOutRecord(category, monthKey) {
    return window.KakeiboSettlement.carryOutRecord(state.data, category, monthKey || state.currentMonth);
  }

  function calculateSummary(monthKey) {
    return window.KakeiboSettlement.calculateSummary(state.data, monthKey || state.currentMonth);
  }

  function directionText(amount) {
    return amount >= 0
      ? memberName("partner") + " → " + memberName("me") + "へ支払い"
      : memberName("me") + " → " + memberName("partner") + "へ支払い";
  }

  var CARD_PROVIDER_LABELS = window.KakeiboCardImport.CARD_PROVIDER_LABELS;

  function cardImportStatus(monthKey) {
    return window.KakeiboCardImport.cardImportStatus(state.data || {}, monthKey);
  }

  function importCardLabel(card) {
    var owner = card.owner ? memberName(card.owner) + "の" : "";
    return owner + cardDisplay(card, CARD_PROVIDER_LABELS[card.provider] || "カード");
  }

  // 精算するとその月の精算に入った明細は変更できなくなる。
  // カード明細は翌月中旬に届くため、精算後に取り込んだ分は翌月の精算に入ることを伝える。
  function settlementReadinessWarning(monthKey) {
    var monthTx = (state.data.transactions || []).filter(function (tx) {
      return monthKeyFromDate(tx.date) === monthKey;
    });
    var cardLines = cardImportStatus(monthKey).map(function (status) {
      return importCardLabel(status.card) + "：" +
        (status.imported ? status.count + "件取込済み" : "未取込");
    });
    var unclassified = monthTx.filter(function (tx) {
      return tx.status === "unclassified";
    }).length;

    return "\n\n【精算前の確認】" +
      "\nカード明細 " + cardLines.join(" / ") +
      (unclassified ? "\n" + UNSORTED_LABEL + " " + unclassified + "件（精算額に入っていません）" : "") +
      "\n精算後に追加したこの月の明細は、翌月の精算に入ります。" +
      "\nこの月の精算に入った明細の金額・日付などは変更できなくなります。";
  }

  // ホームのリマインド：前月分のカード明細で、まだ取り込んでいないものを出す。
  function importReminderMonth() {
    var month = addMonths(actualMonthKey(), -1);
    // 前月を精算済みにした後も、明細を取り込むまでリマインドを出す（取り込んだ分は次の精算に入る）。
    if (month < OPERATION_START_MONTH) return null;
    return month;
  }

  function renderImportReminder() {
    var card = document.getElementById("importReminderCard");
    if (!card) return;
    var month = importReminderMonth();
    var pending = month
      ? cardImportStatus(month).filter(function (status) { return !status.imported; })
      : [];
    card.classList.toggle("hidden", pending.length === 0);
    if (!pending.length) return;

    document.getElementById("importReminderTitle").textContent =
      monthLabel(month) + "分のカード明細を読み込みましょう";
    document.getElementById("importReminderList").innerHTML = pending.map(function (status) {
      return '<li>' + escapeHtml(importCardLabel(status.card)) + '</li>';
    }).join("");
    var button = document.getElementById("importReminderButton");
    button.setAttribute("data-reminder-month", month);
    button.setAttribute("data-reminder-card", pending.length === 1 && pending[0].card.id ? pending[0].card.id : "");
  }

  function openImportForReminder(month, cardId) {
    resetCsvImport();
    var card = cardId ? cardForId(cardId) : null;
    if (card) {
      var companyButton = document.querySelector('[data-card-company="' + card.provider + '"]');
      if (companyButton) companyButton.click();
      document.getElementById("csvCardName").value = card.name;
      document.getElementById("csvCardLast4").value = card.last4 || "";
      document.getElementById("csvPayer").value = card.owner === "partner" ? "partner" : "me";
    }
    document.getElementById("csvTargetMonth").value = month;
    document.getElementById("csvImportDialog").showModal();
  }

  function paidSettlementRecord(monthKey) {
    return (state.data.settlements || []).find(function (x) {
      return monthKeyFromDate(x.settlement_month) === monthKey;
    }) || null;
  }

  // 明細が入る精算月（利用月とは別）。精算済みの月に後から入った明細は次の未精算月になる。
  function txSettlementMonth(tx) {
    return window.KakeiboSettlement.settlementMonthOf(tx);
  }

  // これから登録する明細がどの月の精算に入るか（DB の判定と同じ）。
  function settlementMonthForNewDate(date) {
    return window.KakeiboSettlement.openSettlementMonth(monthKeyFromDate(date), state.data.settlements);
  }

  // ---------- オフライン対応（端末保存・送信待ち・自動送信） ----------
  // 端末の保存領域。本番とテスト環境で保存場所を分ける。使えない端末では null（保存せずに動く）。
  var offlineStore = window.KakeiboOffline.createStore(safeLocalStorage(), window.KAKEIBO_TEST_MODE ? "test" : (window.KAKEIBO_PERSONAL_MODE ? "personal" : "prod"));

  function safeLocalStorage() {
    if (window.KAKEIBO_PERSONAL_MODE === true) return null;
    try {
      return window.localStorage;
    } catch (error) {
      return null;
    }
  }

  function isOffline() {
    return state.offlineMode || navigator.onLine === false;
  }

  // サーバーのデータに、端末に残っている送信待ちの支出を足して表示用のデータを作り直す。
  function rebuildData() {
    if (!state.serverData) return;
    var settlements = state.serverData.settlements;
    state.data = window.KakeiboOffline.mergeData(state.serverData, offlineStore.loadQueue(), function (date) {
      return window.KakeiboSettlement.openSettlementMonth(monthKeyFromDate(date), settlements);
    });
  }

  // サーバーから読み直し、端末にも保存する（次にオフラインで開いたときに表示するため）。
  async function reloadData() {
    var data = await window.kakeiboDb.getInitialData();
    var savedAt = new Date().toISOString();
    state.serverData = data;
    state.offlineMode = false;
    state.snapshotSavedAt = savedAt;
    offlineStore.saveSnapshot(data, savedAt);
    rebuildData();
  }

  function useOfflineSnapshot() {
    var snapshot = offlineStore.loadSnapshot();
    if (!snapshot) return false;
    state.serverData = snapshot.data;
    state.snapshotSavedAt = snapshot.saved_at;
    state.offlineMode = true;
    rebuildData();
    return true;
  }

  // 送信待ちの支出を古い順に送る。通信できなければ途中で止め、次の機会（オンライン復帰など）に続きから送る。
  // 内容が DB に拒否された支出は「送信エラー」として残し、ほかの支出の送信は続ける。
  async function syncPending() {
    var result = { sent:[], failed:[] };
    if (state.syncing) return result;
    if (navigator.onLine === false) {
      state.offlineMode = true;
      if (state.started) render();
      return result;
    }
    var queue = offlineStore.loadQueue().filter(function (entry) { return !entry.last_error; });
    state.syncing = true;
    if (queue.length && state.started) renderOfflineState();
    try {
      if (queue.length) {
        var session = await window.kakeiboDb.getSession();
        state.syncNeedsLogin = !session;
        if (!session) return result;
      }
      for (var i = 0; i < queue.length; i += 1) {
        var entry = queue[i];
        try {
          await window.kakeiboDb.addManualTransaction(entry.tx, entry.remember, entry.id);
          offlineStore.remove(entry.id);
          result.sent.push(entry.id);
        } catch (error) {
          if (window.KakeiboOffline.isNetworkError(error, navigator.onLine)) throw error;
          console.error(error);
          offlineStore.markError(entry.id, (error && error.message) || "送信できませんでした");
          result.failed.push(entry.id);
        }
      }
      if (state.offlineMode || result.sent.length || result.failed.length) await reloadData();
    } catch (error) {
      if (!window.KakeiboOffline.isNetworkError(error, navigator.onLine)) throw error;
      state.offlineMode = true;
    } finally {
      state.syncing = false;
      rebuildData();
      if (state.started) render();
    }
    return result;
  }

  function runSync() {
    syncPending().catch(function (error) {
      console.error(error);
    });
  }

  // 送信待ちの支出を取り消す（まだサーバーにないので、端末から消すだけ）。
  function cancelPendingTransaction(id) {
    var entry = offlineStore.loadQueue().find(function (x) { return x.id === id; });
    if (!entry) return;
    var message = "未送信の支出「" + entry.tx.merchant_name + "」" + yen(entry.tx.amount) + " を取り消しますか？" +
      (entry.last_error ? "\n送信できなかった理由：" + entry.last_error : "") +
      "\n取り消すと、この端末から消えます。";
    if (!window.confirm(message)) return;
    offlineStore.remove(id);
    rebuildData();
    render();
  }

  function snapshotTimeLabel() {
    if (!state.snapshotSavedAt) return "";
    var date = new Date(state.snapshotSavedAt);
    if (!Number.isFinite(date.getTime())) return "";
    return date.toLocaleString("ja-JP", {
      month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", timeZone:"Asia/Tokyo"
    });
  }

  // オフライン中・送信待ちの状態を画面上部に出す。オフライン中は通信が必要な操作を押せない見た目にする。
  function renderOfflineState() {
    var shell = document.getElementById("appShell");
    var banner = document.getElementById("offlineBanner");
    var text = document.getElementById("offlineBannerText");
    if (shell) shell.classList.toggle("is-offline", isOffline());
    if (!banner || !text) return;

    var queue = offlineStore.loadQueue();
    var errors = queue.filter(function (entry) { return !!entry.last_error; }).length;
    var waiting = queue.length - errors;
    var message = "";
    var tone = "info";
    if (isOffline()) {
      var time = snapshotTimeLabel();
      message = "オフライン中です。" + (time ? time + "時点の" : "最後に読み込んだ") + "データを表示しています。" +
        "支出の追加はでき、通信が戻ると自動で送信します。";
      if (window.KAKEIBO_PERSONAL_MODE === true) message = "オフライン中です。個人用家計簿の追加・変更には通信が必要です。";
      if (waiting) message += "（未送信 " + waiting + "件）";
      tone = "offline";
    } else if (state.syncing && waiting) {
      message = "未送信の支出 " + waiting + "件を送信しています…";
    } else if (state.syncNeedsLogin && waiting) {
      message = "ログインし直すと、未送信の支出 " + waiting + "件を送信します。";
      tone = "offline";
    } else if (waiting) {
      message = "未送信の支出が " + waiting + "件あります。";
    }
    if (errors) {
      message += (message ? " " : "") + "送信できなかった支出が " + errors + "件あります（明細一覧の「送信エラー」）。";
      tone = "error";
    }
    text.textContent = message;
    banner.setAttribute("data-tone", tone);
    banner.classList.toggle("hidden", !message);
  }

  // 通信が必要な操作（編集・削除・仕分け・精算・取込・設定など）は、オフライン中は押せないようにする。
  // 画面側の制限は案内のためで、データの保護は DB 側（RLS・精算ロック）が担う。
  var ONLINE_ONLY_SELECTOR = "[data-online-only], [data-edit-tx], [data-classify], [data-edit-initial-expense], [data-edit-merchant-rule]";

  function blockOfflineAction(event) {
    if (!isOffline()) return;
    var target = event.target && event.target.closest ? event.target.closest(ONLINE_ONLY_SELECTOR) : null;
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    alert("オフライン中はこの操作はできません。通信できる場所でもう一度お試しください。" + (window.KAKEIBO_PERSONAL_MODE === true ? "" : "\n（支出の追加はオフラインでもできます）"));
  }

  // 精算済みの月の取込行に、どの月の精算に入るかを添える（運用開始前の月は対象外）。
  function noteLateSettlement(row) {
    if (row.duplicate) return row;
    var usedMonth = monthKeyFromDate(row.date);
    if (usedMonth < OPERATION_START_MONTH) return row;
    var target = settlementMonthForNewDate(row.date);
    if (target === usedMonth) return row;
    row.matchReason = (row.matchReason ? row.matchReason + " " : "") +
      monthLabel(usedMonth) + "分は精算済みのため、" + monthLabel(target) + "の精算に入ります（分析は" +
      monthLabel(usedMonth) + "のまま）。";
    return row;
  }

  function paidDateLabel(value) {
    if (!value) return "支払い済み";
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "支払い済み";
    return date.toLocaleDateString("ja-JP", {
      month:"numeric",
      day:"numeric",
      timeZone:"Asia/Tokyo"
    }) + "に支払い済み";
  }

  // その月の分は、その月末に精算する（例：10月分を10月末に）。
  function renderPaymentDueCard() {
    var paymentMonth = state.currentMonth;
    var sourceMonth = paymentMonth;
    var paidRecord = paidSettlementRecord(sourceMonth);
    var hasSourceMonth = (sourceMonth >= OPERATION_START_MONTH && sourceMonth <= actualMonthKey()) || !!paidRecord;
    var sourceSummary = hasSourceMonth ? calculateSummary(sourceMonth) : null;
    var amount = paidRecord
      ? Number(paidRecord.amount || 0)
      : (sourceSummary ? Number(sourceSummary.finalSettlement || 0) : 0);
    var isPaid = !!paidRecord;

    var card = document.getElementById("paymentDueCard");
    var status = document.getElementById("paymentDueStatus");
    var payButton = document.getElementById("payCurrentSettlementButton");
    var undoButton = document.getElementById("undoPaymentButton");

    document.getElementById("paymentDueTitle").textContent = monthLabel(paymentMonth) + "末に払う額";
    document.getElementById("paymentDueSource").textContent = monthLabel(sourceMonth) + "分の精算";
    document.getElementById("paymentDueAmount").textContent = yen(Math.abs(amount));

    card.classList.toggle("paid", isPaid);
    status.classList.remove("unpaid", "paid", "none");

    var hasRepaymentToSettle = !!(sourceSummary && Number(sourceSummary.monthlyRepayment || 0) > 0);

    if (!hasSourceMonth || (amount === 0 && !hasRepaymentToSettle)) {
      status.classList.add("none");
      status.textContent = "支払いなし";
      document.getElementById("paymentDueDirection").textContent =
        hasSourceMonth ? "精算する差額はありません" : monthLabel(sourceMonth) + "分の精算はありません";
      document.getElementById("paymentDueMeta").textContent =
        hasSourceMonth ? "この月に支払う精算額は0円です。" : "この月の精算はまだできません。";
      payButton.classList.add("hidden");
      undoButton.classList.add("hidden");
      return;
    }

    document.getElementById("paymentDueDirection").textContent =
      amount === 0 && hasRepaymentToSettle
        ? "生活費と返済を相殺して、支払いは0円です"
        : directionText(amount);

    if (isPaid) {
      status.classList.add("paid");
      status.textContent = "支払済み";
      document.getElementById("paymentDueMeta").textContent = paidDateLabel(paidRecord.paid_at);
      payButton.classList.remove("hidden");
      payButton.disabled = true;
      payButton.textContent = "支払済み ✓";
      undoButton.classList.remove("hidden");
    } else {
      status.classList.add("unpaid");
      status.textContent = "未払い";
      document.getElementById("paymentDueMeta").textContent =
        monthLabel(sourceMonth) + "分を" + monthLabel(paymentMonth) + "末に精算します。精算後に届いた" +
        monthLabel(sourceMonth) + "分の明細は、翌月の精算に入ります。" +
        (sourceSummary && sourceSummary.monthlyRepayment
          ? " 返済 " + yen(sourceSummary.monthlyRepayment) + " を含みます。"
          : "");
      payButton.classList.remove("hidden");
      payButton.disabled = false;
      payButton.textContent = "払ったよー";
      undoButton.classList.add("hidden");
    }
  }

  function render() {
    var summary = calculateSummary();
    renderOfflineState();

    var selectedMonthLabel = monthLabel(state.currentMonth);
    renderImportReminder();
    renderPaymentDueCard();
    if (personalMode) {
      document.getElementById("importReminderCard").classList.add("hidden");
      document.getElementById("paymentDueCard").classList.add("hidden");
    }
    document.getElementById("settlementTitle").textContent = selectedMonthLabel + "分の精算見込み";
    document.getElementById("breakdownTitle").textContent = selectedMonthLabel + "分の精算内訳";
    document.getElementById("settlementTiming").textContent =
      fullMonthLabel(state.currentMonth) + "末に精算";
    document.getElementById("settlementNote").textContent =
      monthPeriodLabel(state.currentMonth) + "に使った共同支出・立替・返済・繰越を集計しています。" +
      (summary.lateTransactions.length
        ? "前月までの精算後に追加された " + summary.lateTransactions.length + "件も含みます。"
        : "");
    document.getElementById("monthlyTotalTitle").textContent = selectedMonthLabel + "分の生活費";
    document.getElementById("monthlyRepaymentTitle").textContent = selectedMonthLabel + "分の返済";
    document.getElementById("monthlyShareTitle").textContent = selectedMonthLabel + "分の負担";
    document.getElementById("monthlySpendingTitle").textContent = selectedMonthLabel + "分の支出";

    var personalTotal = personalMode ? confirmedSpending(summary.monthTransactions).reduce(function (sum, tx) { return sum + Number(tx.amount || 0); }, 0) : 0;
    document.getElementById("monthlyTotal").textContent = yen(personalMode ? personalTotal : summary.total);
    document.getElementById("myShare").textContent = yen(summary.myShare);
    document.getElementById("partnerShare").textContent = yen(summary.partnerShare);
    document.getElementById("monthlyRepayment").textContent = yen(summary.monthlyRepayment);
    document.getElementById("remainingDebt").textContent = "残り " + yen(summary.plan.remaining_amount);
    document.getElementById("debtRemaining").textContent = yen(summary.plan.remaining_amount);
    document.getElementById("repaymentBadge").textContent = selectedMonthLabel + "分 " + yen(summary.monthlyRepayment);
    document.getElementById("debtMeta").textContent =
      "総額 " + yen(summary.plan.original_amount) + " ・ 返済済 " +
      yen(summary.plan.original_amount - summary.plan.remaining_amount) +
      " ・ " + monthLabel(REPAYMENT_START_MONTH) + "分から返済";

    var progress = summary.plan.original_amount
      ? ((summary.plan.original_amount - summary.plan.remaining_amount) / summary.plan.original_amount * 100)
      : 0;
    document.getElementById("debtProgress").style.width =
      Math.max(0, Math.min(100, progress)) + "%";

    var recent = summary.monthTransactions.slice()
      .sort(function (a,b) { return b.date.localeCompare(a.date); }).slice(0,5);
    document.getElementById("recentTransactions").innerHTML = recent.map(txRow).join("");

    var ledgerTx = summary.monthTransactions.slice()
      .sort(function (a,b) { return b.date.localeCompare(a.date); });
    var bucketCounts = { all:ledgerTx.length, unsorted:0, shared:0, advance:0, excluded:0 };
    ledgerTx.forEach(function (t) { bucketCounts[ledgerBucket(t)] += 1; });
    if (!state.filterTouched) state.filter = "all";
    var filtered = state.filter === "all" ? ledgerTx : ledgerTx.filter(function (t) {
      return ledgerBucket(t) === state.filter;
    });
    var chipLabels = { all:"すべて", unsorted:"未仕分け", shared:"共同", advance:"立替", excluded:personalMode ? "個人支出" : "対象外" };
    document.querySelectorAll(".chip[data-filter]").forEach(function (chip) {
      var key = chip.getAttribute("data-filter");
      chip.classList.toggle("active", key === state.filter);
      chip.textContent = chipLabels[key] + " " + Number(bucketCounts[key] || 0);
    });
    document.getElementById("allTransactions").innerHTML = filtered.map(ledgerTxRow).join("");
    var emptyMessages = {
      all:fullMonthLabel(state.currentMonth) + "の明細はまだありません。",
      unsorted:ledgerTx.length ? "仕分けが必要な明細はありません。" : fullMonthLabel(state.currentMonth) + "の明細はまだありません。",
      shared:"共同の生活費として仕分けた明細はありません。",
      advance:"立替にした明細はありません。",
      excluded:personalMode ? "個人支出の明細はありません。" : "対象外にした明細はありません。"
    };
    var emptyEl = document.getElementById("ledgerEmpty");
    var emptyMessage = document.getElementById("ledgerEmptyMessage");
    if (emptyMessage) emptyMessage.textContent = emptyMessages[state.filter] || "";
    if (emptyEl) emptyEl.classList.toggle("hidden", filtered.length > 0);
    document.querySelectorAll(".ledger-empty-actions").forEach(function (actions) {
      actions.classList.add("hidden");
    });
    document.querySelectorAll(".ledger-actions").forEach(function (actions) {
      actions.classList.remove("hidden");
    });
    renderLatestImportSummary();
    renderLedgerCategoryView();
    renderImportHistory();
    setLedgerView(state.ledgerView);

    var nextMonth = addMonths(state.currentMonth, 1);
    var livingOut = carryOutRecord("living");

    document.getElementById("livingCarryoverAmount").textContent =
      yen(Math.abs(summary.livingSettlement));
    document.getElementById("livingCarryoverMeta").textContent =
      summary.livingSettlement === 0
        ? "繰越する差額はありません"
        : directionText(summary.livingSettlement).replace("へ支払い","") +
          (summary.carryInLiving !== 0 ? " ・ 前月繰越含む" : "");

    var livingButton = document.querySelector('[data-carryover="living"]');
    var livingInput = document.getElementById("livingCarryoverInput");
    var livingAvailable = Math.abs(summary.livingSettlement);
    var livingPreset = livingOut ? Math.abs(Number(livingOut.amount || 0)) : 0;
    livingInput.max = String(livingAvailable);
    livingInput.value = String(Math.min(livingAvailable, livingPreset));
    var livingLocked = !!paidSettlementRecord(state.currentMonth);
    livingInput.disabled = livingAvailable === 0 || livingLocked;
    livingButton.disabled = livingAvailable === 0 || livingLocked;

    document.getElementById("livingCarryoverSourceLabel").textContent =
      selectedMonthLabel + "の精算差額";
    document.getElementById("livingNextMonthLabel").textContent =
      monthLabel(nextMonth) + "へ繰越";
    document.getElementById("livingPayNowAmount").textContent =
      yen(Math.max(0, livingAvailable - Math.min(livingAvailable, livingPreset)));
    document.getElementById("livingNextMonthAmount").textContent =
      yen(Math.min(livingAvailable, livingPreset));
    livingButton.textContent = livingLocked
      ? "精算済みのため変更不可"
      : (livingOut ? "繰越額を更新" : "繰越額を保存");
    document.getElementById("cancelLivingCarryoverButton").classList.toggle("hidden", !livingOut || livingLocked);

    var initialExpenses = state.data.initial_expenses || [];
    var initialTotal = initialExpenses.reduce(function (sum, x) {
      return sum + Number(x.amount || 0);
    }, 0);
    var initialMe = initialExpenses.filter(function (x) { return x.payer === "me"; })
      .reduce(function (sum, x) { return sum + Number(x.amount || 0); }, 0);
    var initialPartner = initialExpenses.filter(function (x) { return x.payer === "partner"; })
      .reduce(function (sum, x) { return sum + Number(x.amount || 0); }, 0);

    document.getElementById("initialExpenseTotal").textContent = yen(initialTotal);
    document.getElementById("initialExpenseSplit").textContent =
      memberName("me") + " " + yen(initialMe) + " / " + memberName("partner") + " " + yen(initialPartner);

    var initialDirection = "返済なし";
    if (Number(summary.plan.original_amount || 0) > 0) {
      var lenderName = memberName(summary.plan.lender === "me" ? "me" : "partner");
      var borrowerName = memberName(summary.plan.borrower === "me" ? "me" : "partner");
      initialDirection = "返済：" + borrowerName + " → " + lenderName;
    }
    document.getElementById("initialExpenseDirection").textContent = initialDirection;

    document.getElementById("initialExpensesList").innerHTML =
      initialExpenses.map(function (x) {
        var detail = shortDate(x.date) + " ・ " +
          (memberName(x.payer === "me" ? "me" : "partner") + "が支払い");
        return '<button type="button" class="transaction-row transaction-edit-row" data-edit-initial-expense="' + x.id + '">' +
          '<div class="tx-icon">↔</div>' +
          '<div class="tx-main"><strong>' + escapeHtml(x.item_name) + '</strong><small>' +
          detail + (x.memo ? " ・ " + escapeHtml(x.memo) : "") +
          '</small></div><div class="tx-side"><div class="tx-amount">' + yen(x.amount) + '</div>' +
          '<span class="tx-edit-label">編集 ›</span></div></button>';
      }).join("");

    document.getElementById("merchantRules").innerHTML =
      state.data.merchant_rules.length
        ? state.data.merchant_rules.map(function (r) {
            return '<button type="button" class="merchant-row merchant-row-button" data-edit-merchant-rule="' + r.id + '">' +
              '<div><strong>' + escapeHtml(r.merchant_name) +
              '</strong><small>' + (r.mode === "confirm" ? "毎回確認" :
              escapeHtml(r.category_name || NO_CATEGORY_LABEL) + " ・ " + scopeLabel(r.scope)) +
              '</small></div><b>›</b></button>';
          }).join("")
        : '<p class="muted">店舗ルールはまだありません。</p>';

    document.getElementById("categorySettingsList").innerHTML =
      state.data.categories.map(function (category) {
        return '<div class="settings-manage-row category-manage-row">' +
          '<input class="category-icon-input" type="text" maxlength="16" value="' + escapeHtml(category.icon || categoryIcon(category.name)) +
          '" data-category-icon="' + category.id + '" aria-label="' + escapeHtml(category.name) + 'の絵文字">' +
          '<input type="text" maxlength="40" value="' + escapeHtml(category.name) +
          '" data-category-input="' + category.id + '" aria-label="費目名">' +
          '<button type="button" class="settings-mini-button" data-category-save="' + category.id + '">保存</button>' +
          '<button type="button" class="settings-mini-button danger" data-category-delete="' + category.id + '">削除</button>' +
          '</div>';
      }).join("");

    renderCardSettings();

    var categoryOptions = state.data.categories.map(function (c) {
      return '<option value="' + escapeHtml(c.name) + '">' +
        escapeHtml(c.name) + '</option>';
    }).join("");
    document.getElementById("classifyCategory").innerHTML = categoryOptions;
    document.getElementById("manualExpenseCategory").innerHTML = categoryOptions;
    document.getElementById("merchantRuleCategory").innerHTML = categoryOptions;

    document.getElementById("settlementAmount").textContent =
      yen(Math.abs(summary.finalSettlement));
    document.getElementById("settlementDirection").textContent =
      directionText(summary.finalSettlement);
    if (personalMode) {
      document.getElementById("settlementTitle").textContent = selectedMonthLabel + "分の合計額";
      document.querySelector(".settlement-cycle").textContent = "月間支出";
      document.getElementById("settlementTiming").textContent = fullMonthLabel(state.currentMonth);
      document.querySelector(".settlement-amount-label").textContent = "支出合計";
      document.getElementById("settlementAmount").textContent = yen(personalTotal);
      document.getElementById("settlementDirection").classList.add("hidden");
      document.getElementById("settlementNote").textContent = monthPeriodLabel(state.currentMonth) + "の個人支出を利用日で集計しています。";
      var costs = window.KakeiboCategoryView.personalCostTotals(summary.monthTransactions);
      document.getElementById("personalHomeFixed").textContent = yen(costs.fixed);
      document.getElementById("personalHomeVariable").textContent = yen(costs.variable);
      document.getElementById("monthlyTotalTitle").textContent = selectedMonthLabel + "分の支出";
      document.querySelector("#monthlyTotal + small").textContent = "個人支出";
    }

    // 入力部品の表示名・負担率を最新にする（入力中のダイアログは描き直さない）。
    Object.keys(splitEditors).forEach(function (key) {
      var dialog = document.getElementById(key === "manual" ? "manualExpenseDialog" : "classifyDialog");
      if (!dialog || !dialog.open) splitEditors[key].render();
    });

    renderHomeCategoryChart(summary);
    renderAnalysisChart();
    if (personalMode && window.KakeiboPersonalFinance) window.KakeiboPersonalFinance.setTransactions(state.data.transactions, state.currentMonth);

    var carryoverNet = Number(summary.carryInLiving || 0) - Number(summary.livingCarryOut || 0);
    var livingBreakdownDirection = summary.sharedDiff === 0
      ? "なし"
      : directionText(summary.sharedDiff).replace("へ支払い","");
    var advanceBreakdownDirection = summary.advanceNet === 0
      ? "なし"
      : directionText(summary.advanceNet).replace("へ支払い","");
    var repaymentBreakdownDirection = summary.repaymentNet === 0
      ? "なし"
      : directionText(summary.repaymentNet).replace("へ支払い","");
    var carryoverBreakdownMeta;
    if (summary.carryInLiving !== 0 && summary.livingCarryOut !== 0) {
      carryoverBreakdownMeta =
        "前月から " + yen(Math.abs(summary.carryInLiving)) +
        " / 翌月へ " + yen(Math.abs(summary.livingCarryOut));
    } else if (summary.carryInLiving !== 0) {
      carryoverBreakdownMeta =
        "前月から・" + directionText(summary.carryInLiving).replace("へ支払い","");
    } else if (summary.livingCarryOut !== 0) {
      carryoverBreakdownMeta = "翌月へ繰越";
    } else {
      carryoverBreakdownMeta = "なし";
    }

    document.getElementById("breakdownList").innerHTML =
      '<div class="breakdown-row"><span>生活費の差額<small>' +
      livingBreakdownDirection +
      '</small></span><strong>' + yen(Math.abs(summary.sharedDiff)) + '</strong></div>' +
      '<div class="breakdown-row"><span>個人間の立替<small>' +
      escapeHtml(advanceBreakdownDirection) +
      '</small></span><strong>' + yen(Math.abs(summary.advanceNet)) + '</strong></div>' +
      '<div class="breakdown-row"><span>立替金返済<small>' +
      repaymentBreakdownDirection +
      '</small></span><strong>' + yen(Math.abs(summary.repaymentNet)) + '</strong></div>' +
      '<div class="breakdown-row"><span>繰越金<small>' +
      carryoverBreakdownMeta +
      '</small></span><strong>' + yen(Math.abs(carryoverNet)) + '</strong></div>' +
      lateBreakdownRow(summary);

    bindDynamicButtons();
  }

  // 前月までの精算後に追加され、この月の精算に入った明細（生活費の差額・立替に含まれている分の参考表示）。
  function lateBreakdownRow(summary) {
    var late = summary.lateTransactions || [];
    if (!late.length) return "";
    var months = late.map(function (tx) { return monthKeyFromDate(tx.date); })
      .filter(function (month, index, list) { return list.indexOf(month) === index; })
      .sort()
      .map(monthLabel);
    return '<div class="breakdown-row breakdown-note-row"><span>うち前月までの追加分<small>' +
      escapeHtml(months.join("・") + "利用 " + late.length + "件（差額・立替に含む）") +
      '</small></span><strong>' + yen(summary.lateTotal) + '</strong></div>';
  }

  function openTransactionEditor(id, mode) {
    var tx = state.data.transactions.find(function (x) {
      return Number(x.id) === Number(id);
    });
    if (!tx) return;

    state.currentClassifyId = Number(id);
    document.getElementById("classifyId").value = Number(id);
    document.getElementById("classifyTitle").textContent =
      tx.merchant_name + (mode === "classify" ? " を分類" : " を編集");
    document.getElementById("classifyDate").value = tx.date || "";
    document.getElementById("classifyMerchantName").value = tx.merchant_name || "";
    document.getElementById("classifyAmount").value = String(tx.amount == null ? "" : tx.amount);
    document.getElementById("classifyCategory").value = tx.category_name || "";
    splitEditors.classify.setState(window.KakeiboSplit.fromTransaction(tx));
    document.getElementById("classifyMemo").value = tx.memo || "";
    document.getElementById("ruleMode").value = "once";
    renderTransactionSourceMeta(tx);
    document.getElementById("classifyDialog").showModal();
    if (personalMode && window.KakeiboPersonalFinance) {
      var financeButton = document.getElementById("personalFinanceEditButton");
      if (!financeButton) {
        financeButton = document.createElement("button");
        financeButton.id = "personalFinanceEditButton"; financeButton.type = "button"; financeButton.className = "soft-button"; financeButton.textContent = "経費・申告の設定";
        document.querySelector("#classifyDialog form").appendChild(financeButton);
      }
      financeButton.onclick = function () { document.getElementById("classifyDialog").close(); window.KakeiboPersonalFinance.edit(id); };
    }
  }

  function openInitialExpenseEditor(id) {
    var expense = (state.data.initial_expenses || []).find(function (x) {
      return Number(x.id) === Number(id);
    });
    if (!expense) return;

    document.getElementById("initialExpenseId").value = expense.id;
    document.getElementById("initialExpenseDialogTitle").textContent = expense.item_name + " を編集";
    document.getElementById("initialExpenseItem").value = expense.item_name || "";
    document.getElementById("initialExpenseAmount").value = expense.amount || "";
    document.getElementById("initialExpensePayer").value = expense.payer || "me";
    document.getElementById("initialExpenseDate").value = expense.date || "";
    document.getElementById("initialExpenseMemo").value = expense.memo || "";
    document.getElementById("initialExpenseSaveButton").textContent = "変更を保存";
    document.getElementById("deleteInitialExpenseButton").classList.remove("hidden");
    document.getElementById("moveToTransactionButton").classList.remove("hidden");
    document.getElementById("initialExpenseDialog").showModal();
  }

  function openInitialExpenseAdd() {
    document.getElementById("initialExpenseForm").reset();
    document.getElementById("initialExpenseId").value = "";
    document.getElementById("initialExpenseDialogTitle").textContent = "立替金を追加";
    document.getElementById("initialExpenseSaveButton").textContent = "保存する";
    document.getElementById("deleteInitialExpenseButton").classList.add("hidden");
    document.getElementById("moveToTransactionButton").classList.add("hidden");
    setDefaultEntryDates(true);
    document.getElementById("initialExpenseDialog").showModal();
  }

  function updateSharePreview(value) {
    var percent = Number(value);
    if (!Number.isFinite(percent)) percent = currentMeSharePercent();
    percent = Math.max(0, Math.min(100, Math.round(percent)));
    document.getElementById("meSharePreview").textContent = percent + "%";
    document.getElementById("partnerSharePreview").textContent = (100 - percent) + "%";
  }

  function openShareSettings() {
    var percent = currentMeSharePercent();
    document.getElementById("meSharePercent").value = String(percent);
    updateSharePreview(percent);
    document.getElementById("shareSettingsDialog").showModal();
  }

  function syncMerchantRuleFields() {
    var auto = document.getElementById("merchantRuleMode").value === "auto";
    document.getElementById("merchantRuleCategoryLabel").classList.toggle("hidden", !auto);
    document.getElementById("merchantRuleCategory").required = auto;
  }

  function openMerchantRuleAdd() {
    document.getElementById("merchantRuleForm").reset();
    document.getElementById("merchantRuleId").value = "";
    document.getElementById("merchantRuleDialogTitle").textContent = "店舗ルールを追加";
    document.getElementById("merchantRuleSaveButton").textContent = "保存する";
    document.getElementById("deleteMerchantRuleButton").classList.add("hidden");
    document.getElementById("merchantRuleMode").value = "auto";
    document.getElementById("merchantRuleScope").value = "shared";
    syncMerchantRuleFields();
    document.getElementById("merchantRuleDialog").showModal();
  }

  function openMerchantRuleEditor(id) {
    var rule = state.data.merchant_rules.find(function (x) {
      return Number(x.id) === Number(id);
    });
    if (!rule) return;

    document.getElementById("merchantRuleId").value = String(rule.id);
    document.getElementById("merchantRuleDialogTitle").textContent = rule.merchant_name + " のルール";
    document.getElementById("merchantRuleName").value = rule.merchant_name || "";
    document.getElementById("merchantRuleMode").value = rule.mode || "auto";
    document.getElementById("merchantRuleScope").value = toUiScope(rule.scope) || "shared";
    if (rule.category_name) {
      document.getElementById("merchantRuleCategory").value = rule.category_name;
    }
    document.getElementById("merchantRuleSaveButton").textContent = "変更を保存";
    document.getElementById("deleteMerchantRuleButton").classList.remove("hidden");
    syncMerchantRuleFields();
    document.getElementById("merchantRuleDialog").showModal();
  }

  function cardBatchCount(cardId) {
    return (state.data.import_batches || []).filter(function (batch) {
      return Number(batch.card_id) === Number(cardId);
    }).length;
  }

  function renderCardSettings() {
    var list = document.getElementById("cardSettingsList");
    if (!list) return;
    var cards = (state.data.cards || []).slice().sort(function (a, b) {
      return Number(a.id) - Number(b.id);
    });
    list.innerHTML = cards.length
      ? cards.map(function (card) {
          var batches = cardBatchCount(card.id);
          return '<div class="settings-manage-row card-manage-row">' +
            '<div class="card-manage-meta"><strong>' + escapeHtml(CARD_PROVIDER_LABELS[card.provider] || card.provider) + '</strong>' +
            '<small>' + escapeHtml(memberName(card.owner)) + 'のカード ・ 取込 ' + batches + '回</small></div>' +
            '<input type="text" maxlength="40" value="' + escapeHtml(card.name) + '" data-card-name="' + card.id + '" aria-label="カード名">' +
            '<input type="text" inputmode="numeric" maxlength="4" placeholder="下4桁" value="' + escapeHtml(card.last4 || "") + '" data-card-last4="' + card.id + '" aria-label="カード番号下4桁">' +
            '<button type="button" class="settings-mini-button" data-card-save="' + card.id + '">保存</button>' +
            '<button type="button" class="settings-mini-button danger" data-card-delete="' + card.id + '"' +
            (batches ? ' disabled title="取込履歴があるカードは削除できません"' : '') + '>削除</button>' +
            '</div>';
        }).join("") +
        '<p class="settings-help">取込履歴があるカードは削除できません。名前を変えると、取込済みの明細の表示も変わります。</p>'
      : '<p class="muted">カードはまだありません。カード明細を読み込むと登録されます。</p>';
  }

  function bindDynamicButtons() {
    document.querySelectorAll("[data-classify]").forEach(function (button) {
      button.onclick = function () {
        openTransactionEditor(Number(button.getAttribute("data-classify")), "classify");
      };
    });

    document.querySelectorAll("[data-pending-tx]").forEach(function (button) {
      button.onclick = function () {
        cancelPendingTransaction(button.getAttribute("data-pending-tx"));
      };
    });

    document.querySelectorAll("[data-edit-tx]").forEach(function (button) {
      button.onclick = function () {
        var parentDialog = button.closest("dialog");
        if (parentDialog && parentDialog.open) parentDialog.close();
        openTransactionEditor(Number(button.getAttribute("data-edit-tx")), "edit");
      };
    });

    document.querySelectorAll(".import-history-card[data-import-batch]").forEach(function (button) {
      button.onclick = function () {
        openImportBatchDetail(Number(button.getAttribute("data-import-batch")));
      };
    });

    document.querySelectorAll("[data-edit-initial-expense]").forEach(function (button) {
      button.onclick = function () {
        openInitialExpenseEditor(Number(button.getAttribute("data-edit-initial-expense")));
      };
    });

    document.querySelectorAll("[data-edit-merchant-rule]").forEach(function (button) {
      button.onclick = function () {
        openMerchantRuleEditor(Number(button.getAttribute("data-edit-merchant-rule")));
      };
    });

    document.querySelectorAll("[data-card-save]").forEach(function (button) {
      button.onclick = async function () {
        var id = Number(button.getAttribute("data-card-save"));
        var name = document.querySelector('[data-card-name="' + id + '"]').value.trim();
        var last4 = document.querySelector('[data-card-last4="' + id + '"]').value.trim();
        if (!name) {
          alert("カード名を入力してください。");
          return;
        }
        if (last4 && !/^\d{4}$/.test(last4)) {
          alert("カード番号下4桁は4桁の数字で入力してください。");
          return;
        }
        button.disabled = true;
        try {
          await window.kakeiboDb.updateCard(id, { name:name, last4:last4 });
          await reloadData();
          render();
        } catch (error) {
          console.error(error);
          alert(error && error.code === "23505"
            ? "同じ持ち主・カード会社・名前・下4桁のカードがすでにあります。"
            : "カードを変更できませんでした。");
        } finally {
          button.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-card-delete]").forEach(function (button) {
      button.onclick = async function () {
        var id = Number(button.getAttribute("data-card-delete"));
        var card = cardForId(id);
        if (!card) return;
        if (!window.confirm(cardDisplay(card) + " を削除しますか？")) return;
        button.disabled = true;
        try {
          await window.kakeiboDb.deleteCard(id);
          await reloadData();
          render();
        } catch (error) {
          console.error(error);
          button.disabled = false;
          alert(error && error.code === "23503"
            ? "取込履歴があるカードは削除できません。"
            : "カードを削除できませんでした。");
        }
      };
    });

    document.querySelectorAll("[data-category-save]").forEach(function (button) {
      button.onclick = async function () {
        var id = Number(button.getAttribute("data-category-save"));
        var input = document.querySelector('[data-category-input="' + id + '"]');
        var iconInput = document.querySelector('[data-category-icon="' + id + '"]');
        var value = input ? input.value.trim() : "";
        var icon = iconInput ? iconInput.value.trim() : "";
        if (!value) return;
        button.disabled = true;
        try {
          await window.kakeiboDb.updateCategory(id, value, icon);
          await reloadData();
          render();
        } catch (error) {
          console.error(error);
          alert(error && error.code === "23505"
            ? "同じ名前の費目がすでにあります。"
            : "費目を変更できませんでした。");
        } finally {
          button.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-category-delete]").forEach(function (button) {
      button.onclick = async function () {
        var id = Number(button.getAttribute("data-category-delete"));
        var category = state.data.categories.find(function (x) {
          return Number(x.id) === id;
        });
        if (!category) return;
        var ok = window.confirm(
          "「" + category.name + "」を削除しますか？\n" +
          "この費目を使っている明細や店舗ルールは「" + NO_CATEGORY_LABEL + "」になります。"
        );
        if (!ok) return;

        button.disabled = true;
        try {
          await window.kakeiboDb.deleteCategory(id);
          await reloadData();
          render();
        } catch (error) {
          console.error(error);
          alert("費目を削除できませんでした。");
        } finally {
          button.disabled = false;
        }
      };
    });

  }

  function initMonthSelect() {
    var select = document.getElementById("monthSelect");
    if (!select) return;

    var startMonth = earliestAvailableMonth();
    var endMonth = maxSelectableMonth();
    var options = [];
    var key = startMonth;
    var guard = 0;

    while (key <= endMonth && guard < 120) {
      options.push('<option value="' + key + '">' +
        key.split("-")[0] + "年" + Number(key.split("-")[1]) + "月分</option>");
      key = addMonths(key, 1);
      guard += 1;
    }

    select.innerHTML = options.join("");
    if (state.currentMonth < startMonth || state.currentMonth > endMonth) {
      state.currentMonth = endMonth;
    }
    select.value = state.currentMonth;
  }

  function isIOSViewport() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  var floatingUiFrame = null;

  function syncFloatingUi() {
    floatingUiFrame = null;
    if (!isIOSViewport()) return;

    var shell = document.getElementById("appShell");
    if (!shell || shell.classList.contains("hidden")) return;

    var viewport = window.visualViewport;
    var pageTop = viewport ? viewport.pageTop : window.scrollY;
    var viewportHeight = viewport ? viewport.height : window.innerHeight;
    var shellPageTop = shell.getBoundingClientRect().top + window.scrollY;

    var nav = document.querySelector(".bottom-nav");
    var fab = document.querySelector(".fab");
    var navHeight = 0;

    // Keep the bottom navigation CSS-fixed; scroll-driven top updates flicker on iOS.
    if (nav) {
      navHeight = nav.offsetHeight || 64;
    }

    if (fab) {
      fab.style.position = "absolute";
      fab.style.bottom = "auto";
      var fabHeight = fab.offsetHeight || 56;
      fab.style.top = Math.max(
        0,
        pageTop + viewportHeight - navHeight - fabHeight - 12 - shellPageTop
      ) + "px";
      fab.style.right = "18px";
    }
  }

  function scheduleFloatingUiSync() {
    if (floatingUiFrame != null) return;
    floatingUiFrame = window.requestAnimationFrame(syncFloatingUi);
  }

  window.addEventListener("scroll", scheduleFloatingUiSync, { passive:true });
  window.addEventListener("resize", scheduleFloatingUiSync, { passive:true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("scroll", scheduleFloatingUiSync, { passive:true });
    window.visualViewport.addEventListener("resize", scheduleFloatingUiSync, { passive:true });
  }

  var personalRefreshPending = false;
  async function refreshPersonalData() {
    if (!personalMode || !state.started || personalRefreshPending || navigator.onLine === false || document.querySelector("dialog[open]")) return;
    personalRefreshPending = true;
    try {
      if (!(await window.kakeiboDb.checkAccess())) throw new Error("個人用家計簿の再認証が必要です。");
      var data = await window.kakeiboDb.getInitialData();
      if (!state.started || !window.kakeiboDb.hasPersonalUnlock()) return;
      state.serverData = data;
      state.snapshotSavedAt = new Date().toISOString();
      state.offlineMode = false;
      rebuildData();
      initMonthSelect();
      render();
    } catch (error) {
      console.error("個人用家計簿の再取得に失敗しました。", error);
    } finally { personalRefreshPending = false; }
  }

  function go(screen) {
    document.querySelectorAll(".screen").forEach(function (x) {
      x.classList.toggle("active", x.getAttribute("data-screen") === screen);
    });
    document.querySelectorAll(".nav-item").forEach(function (x) {
      x.classList.toggle("active", x.getAttribute("data-go") === screen);
    });
    var shell = document.getElementById("appShell");
    if (shell) shell.setAttribute("data-current-screen", screen);
    var title = document.getElementById("topbarScreenTitle");
    if (title) {
      title.classList.toggle("hidden", screen !== "transactions");
      if (screen === "transactions") title.textContent = state.ledgerView === "history" ? "取込履歴" : "明細";
    }
    window.scrollTo({ top:0, behavior:"smooth" });
    window.setTimeout(scheduleFloatingUiSync, 0);
    window.setTimeout(scheduleFloatingUiSync, 250);
    if (personalMode && screen === "money" && window.KakeiboPersonalFinance) window.KakeiboPersonalFinance.show();
    if (personalMode && (screen === "home" || screen === "transactions" || screen === "analysis" || screen === "settings" || screen === "money")) refreshPersonalData();
  }

  document.querySelectorAll("[data-go]").forEach(function (button) {
    button.addEventListener("click", function () {
      if (button.classList.contains("nav-item")) {
        button.classList.remove("nav-bounce");
        void button.offsetWidth;
        button.classList.add("nav-bounce");
        window.setTimeout(function () {
          button.classList.remove("nav-bounce");
        }, 360);
      }
      go(button.getAttribute("data-go"));
    });
  });

  // 保存ボタンの二度押しで、閉じた直後に同じ位置の「＋ 支出を追加」などが開くのを防ぐ。
  // close イベントは閉じた後に遅れて届くため、ダイアログが開いている間のタップの時刻も記録する。
  var DIALOG_REOPEN_GUARD_MS = 600;
  var lastDialogActiveAt = 0;
  document.querySelectorAll("dialog").forEach(function (dialog) {
    dialog.addEventListener("close", function () {
      lastDialogActiveAt = Date.now();
    });
  });
  document.addEventListener("pointerdown", function () {
    if (document.querySelector("dialog[open]")) lastDialogActiveAt = Date.now();
  }, true);

  document.querySelectorAll("[data-open]").forEach(function (button) {
    button.addEventListener("click", function () {
      // 保存中（ダイアログがまだ開いている）か、閉じた直後のタップは無視する。
      if (document.querySelector("dialog[open]")) return;
      if (Date.now() - lastDialogActiveAt < DIALOG_REOPEN_GUARD_MS) return;
      var dialog = document.getElementById(button.getAttribute("data-open"));
      if (personalMode && dialog && dialog.id === "breakdownDialog") {
        state.analysisStartMonth = state.currentMonth;
        state.analysisEndMonth = state.currentMonth;
        state.personalCostFilter = "all";
        renderAnalysisChart();
        go("analysis");
        return;
      }
      if (dialog && dialog.id === "manualExpenseDialog") {
        var ruleMode = document.getElementById("manualExpenseRuleMode");
        if (ruleMode) ruleMode.value = "once";
      }
      if (dialog && dialog.id === "csvImportDialog") {
        var targetMonth = document.getElementById("csvTargetMonth");
        if (targetMonth && !targetMonth.value) targetMonth.value = state.currentMonth;
      }
      if (dialog) dialog.showModal();
    });
  });

  document.querySelectorAll("[data-open-initial-expense]").forEach(function (button) {
    button.addEventListener("click", function () {
      openInitialExpenseAdd();
    });
  });

  document.querySelectorAll("[data-close-dialog]").forEach(function (button) {
    button.addEventListener("click", function () {
      var dialog = button.closest("dialog");
      if (dialog) dialog.close();
    });
  });

  document.querySelectorAll("[data-switch-dialog]").forEach(function (button) {
    button.addEventListener("click", function () {
      var currentDialog = button.closest("dialog");
      if (currentDialog) currentDialog.close();
      var target = document.getElementById(button.getAttribute("data-switch-dialog"));
      if (target) target.showModal();
    });
  });

  document.getElementById("shareSettingsButton").addEventListener("click", openShareSettings);
  document.getElementById("cardSettingsButton").addEventListener("click", function () {
    document.getElementById("cardSettingsDialog").showModal();
  });
  document.getElementById("categorySettingsButton").addEventListener("click", function () {
    document.getElementById("categorySettingsDialog").showModal();
  });
  document.getElementById("merchantSettingsButton").addEventListener("click", openMerchantRuleAdd);
  document.getElementById("addMerchantRuleButton").addEventListener("click", openMerchantRuleAdd);
  document.getElementById("auditHistoryButton").addEventListener("click", openAuditHistory);

  document.querySelectorAll("[data-ledger-view]").forEach(function (button) {
    button.addEventListener("click", function () {
      setLedgerView(button.getAttribute("data-ledger-view"));
    });
  });

  document.getElementById("latestImportSummary").addEventListener("click", function () {
    var id = Number(this.getAttribute("data-import-batch") || 0);
    if (id) openImportBatchDetail(id);
  });

  document.getElementById("transactionImportHistoryButton").addEventListener("click", function () {
    var tx = (state.data.transactions || []).find(function (row) {
      return Number(row.id) === Number(state.currentClassifyId);
    });
    if (!tx || !tx.import_batch_id) return;
    document.getElementById("classifyDialog").close();
    openImportBatchDetail(tx.import_batch_id);
  });

  document.getElementById("importCompleteTransactionsButton").addEventListener("click", function () {
    document.getElementById("importCompleteDialog").close();
    state.ledgerView = "list";
    state.filter = "all";
    state.filterTouched = true;
    render();
    go("transactions");
  });

  document.getElementById("importCompleteHistoryButton").addEventListener("click", function () {
    document.getElementById("importCompleteDialog").close();
    state.ledgerView = "history";
    render();
    go("transactions");
  });

  document.getElementById("meSharePercent").addEventListener("input", function (event) {
    updateSharePreview(event.target.value);
  });

  document.getElementById("shareSettingsForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    var input = document.getElementById("meSharePercent");
    var percent = Number(input.value);
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      alert("0〜100の整数で入力してください。");
      return;
    }

    var button = event.submitter;
    if (button) button.disabled = true;
    try {
      await window.kakeiboDb.saveAppSettings(percent);
      await reloadData();
      document.getElementById("shareSettingsDialog").close();
      render();
    } catch (error) {
      console.error(error);
      alert(
        String((error && error.message) || "").indexOf("SETTLED_HISTORY_SHARE_LOCKED") !== -1
          ? "精算済みの履歴があるため負担割合は変更できません。変更する場合は、先に支払済み記録を取り消してください。"
          : "負担割合を保存できませんでした。"
      );
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.getElementById("categoryAddForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    var input = document.getElementById("newCategoryName");
    var iconInput = document.getElementById("newCategoryIcon");
    var name = input.value.trim();
    var icon = iconInput ? iconInput.value.trim() : "";
    if (!name) return;

    var button = event.submitter;
    if (button) button.disabled = true;
    try {
      await window.kakeiboDb.addCategory(name, icon);
      await reloadData();
      input.value = "";
      if (iconInput) iconInput.value = "";
      render();
    } catch (error) {
      console.error(error);
      alert(error && error.code === "23505"
        ? "同じ名前の費目がすでにあります。"
        : "費目を追加できませんでした。");
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.getElementById("merchantRuleMode").addEventListener("change", syncMerchantRuleFields);

  document.getElementById("merchantRuleForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    var mode = document.getElementById("merchantRuleMode").value;
    var rule = {
      id:Number(document.getElementById("merchantRuleId").value || 0) || null,
      merchant_name:document.getElementById("merchantRuleName").value.trim(),
      mode:mode,
      category_name:mode === "auto" ? document.getElementById("merchantRuleCategory").value : null,
      scope:toDbScope(document.getElementById("merchantRuleScope").value, "me")
    };
    if (!rule.merchant_name || (mode === "auto" && !rule.category_name)) return;

    var button = event.submitter;
    if (button) button.disabled = true;
    try {
      await window.kakeiboDb.saveMerchantRule(rule);
      await reloadData();
      document.getElementById("merchantRuleDialog").close();
      render();
    } catch (error) {
      console.error(error);
      alert("店舗ルールを保存できませんでした。");
    } finally {
      if (button) button.disabled = false;
    }
  });

  document.getElementById("deleteMerchantRuleButton").addEventListener("click", async function () {
    var id = Number(document.getElementById("merchantRuleId").value || 0);
    var rule = state.data.merchant_rules.find(function (x) {
      return Number(x.id) === id;
    });
    if (!id || !rule) return;
    if (!window.confirm("「" + rule.merchant_name + "」の店舗ルールを削除しますか？")) return;

    try {
      await window.kakeiboDb.deleteMerchantRule(id);
      await reloadData();
      document.getElementById("merchantRuleDialog").close();
      render();
    } catch (error) {
      console.error(error);
      alert("店舗ルールを削除できませんでした。");
    }
  });

  document.getElementById("importReminderButton").addEventListener("click", function () {
    openImportForReminder(
      this.getAttribute("data-reminder-month") || state.currentMonth,
      this.getAttribute("data-reminder-card")
    );
  });

  document.querySelectorAll("[data-card-company]").forEach(function (button) {
    button.addEventListener("click", function () {
      var company = document.getElementById("csvCardCompany");
      var value = button.getAttribute("data-card-company");
      if (company.value === value) return;
      company.value = value;
      company.dispatchEvent(new Event("change"));
    });
  });
  syncCardCompanyChoice();

  document.getElementById("csvCardCompany").addEventListener("change", function () {
    syncCardCompanyChoice();
    state.csvRows = [];
    state.csvIgnoredCount = 0;
    state.importFileName = "";
    var input = document.getElementById("csvFileInput");
    var review = document.getElementById("csvReviewArea");
    var message = document.getElementById("csvFileMessage");
    var cardName = document.getElementById("csvCardName");
    if (cardName) {
      cardName.value = this.value === "rakuten" ? "楽天カード" : this.value === "epos" ? "エポスカード" : "";
    }
    if (input) input.value = "";
    if (review) review.classList.add("hidden");
    if (message) {
      message.classList.remove("error");
      message.textContent = this.value
        ? (this.value === "rakuten"
          ? "楽天カードの明細ファイル（PDF・CSV）を選んでください。"
          : "エポスカードの明細ファイル（PDF・CSV）を選んでください。")
        : "カード会社をタップすると、ファイルを選べるようになります。";
    }
  });

  document.getElementById("csvCardLast4").addEventListener("input", function () {
    this.value = this.value.replace(/\D/g, "").slice(0, 4);
  });

  document.getElementById("csvFileInput").addEventListener("change", async function (event) {
    var file = event.target.files && event.target.files[0];
    var message = document.getElementById("csvFileMessage");
    var review = document.getElementById("csvReviewArea");
    var cardCompany = document.getElementById("csvCardCompany").value;

    state.csvRows = [];
    state.csvIgnoredCount = 0;
    state.importFileName = file ? file.name : "";
    review.classList.add("hidden");
    message.classList.remove("error");

    if (!file) {
      message.textContent = "まだファイルは選ばれていません。";
      return;
    }

    if (!cardCompany) {
      message.classList.add("error");
      message.textContent = "先にカード会社を選んでください。";
      event.target.value = "";
      return;
    }

    var isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    var isCsv = file.type === "text/csv" || /\.csv$/i.test(file.name);

    if (!isPdf && !isCsv) {
      message.classList.add("error");
      message.textContent = "PDFまたはCSVファイルを選んでください。";
      return;
    }

    state.importFileType = isPdf ? "pdf" : "csv";
    message.textContent = isPdf ? "PDFを確認しています…" : "CSVを確認しています…";

    try {
      var buffer = await file.arrayBuffer();
      var parsed;

      if (isPdf) {
        parsed = await buildPdfRows(buffer, function (progressText) {
          message.textContent = progressText;
        }, cardCompany);
      } else {
        var decoded = decodeCsvBuffer(buffer);
        parsed = buildCsvRows(decoded);
      }

      state.csvRows = parsed.rows;
      state.csvIgnoredCount = Number(parsed.ignored || 0);

      if (!state.csvRows.length) {
        throw new Error("登録できる明細が見つかりませんでした。");
      }

      message.textContent = file.name + " ・ " + state.csvRows.length + "件を読み込み" +
        (parsed.ignored ? "（" + parsed.ignored + "行は自動判定できず除外）" : "");
      review.classList.remove("hidden");
      renderCsvReview();
      window.setTimeout(scheduleFloatingUiSync, 0);
      window.setTimeout(scheduleFloatingUiSync, 300);
    } catch (error) {
      console.error(error);
      message.classList.add("error");
      message.textContent = error && error.message
        ? error.message
        : "明細ファイルを読み込めませんでした。";
    }
  });

  document.getElementById("csvSelectNewButton").addEventListener("click", function () {
    var rows = state.csvRows.filter(function (row) { return !row.duplicate; });
    var allSelected = rows.length && rows.every(function (row) { return row.selected; });
    setCsvGroupSelection(false, !allSelected);
  });

  document.getElementById("csvSelectDuplicateButton").addEventListener("click", function () {
    var rows = state.csvRows.filter(function (row) { return row.duplicate; });
    var allSelected = rows.length && rows.every(function (row) { return row.selected; });
    setCsvGroupSelection(true, !allSelected);
  });

  document.getElementById("csvImportButton").addEventListener("click", async function () {
    var selected = state.csvRows.filter(function (row) { return row.selected && !row.disabled; });
    if (!selected.length) return;

    var payer = document.getElementById("csvPayer").value;
    var provider = document.getElementById("csvCardCompany").value;
    var cardName = document.getElementById("csvCardName").value.trim();
    var cardLast4 = document.getElementById("csvCardLast4").value.trim();
    var targetMonth = document.getElementById("csvTargetMonth").value;
    if (!provider || !cardName || !targetMonth) {
      alert("カード会社・カード名・何月分かを確認してください。");
      return;
    }
    if (cardLast4 && !/^\d{4}$/.test(cardLast4)) {
      alert("カード番号下4桁は4桁の数字で入力してください。");
      return;
    }

    var button = document.getElementById("csvImportButton");
    var originalText = button.textContent;
    button.disabled = true;
    button.textContent = "反映しています…";

    var payload = selected.map(function (row) {
      return {
        date:row.date,
        merchant_name:row.merchant_name,
        merchant_raw:row.merchant_raw,
        amount:row.amount,
        category_name:row.category_name,
        scope:row.scope ? toDbScope(row.scope, payer) : null,
        payer:payer,
        memo:state.importFileType === "pdf" ? "PDF取込" : "CSV取込",
        source:state.importFileType === "pdf" ? "pdf" : "csv",
        card_provider:provider,
        card_label:cardName
      };
    });

    var duplicateExcluded = state.csvRows.filter(function (row) {
      return row.duplicate && !(row.selected && !row.disabled);
    }).length;
    var totalAmount = selected.reduce(function (sum, row) {
      return sum + Number(row.amount || 0);
    }, 0);
    var batchMeta = {
      target_month:targetMonth,
      file_name:state.importFileName || "card-statement." + state.importFileType,
      source_format:state.importFileType,
      read_count:state.csvRows.length + state.csvIgnoredCount,
      duplicate_count:duplicateExcluded,
      error_count:state.csvIgnoredCount,
      total_amount:totalAmount,
      card:{
        owner:payer,
        provider:provider,
        name:cardName,
        last4:cardLast4 || null
      }
    };

    try {
      var importResult = await window.kakeiboDb.importCsvTransactions(payload, batchMeta);

      var importedMonths = selected.map(function (row) {
        return monthKeyFromDate(row.date);
      }).filter(Boolean).sort();
      var latestImportedMonth = importedMonths.length
        ? importedMonths[importedMonths.length - 1]
        : targetMonth;

      await reloadData();
      state.currentMonth = latestImportedMonth;
      state.filter = "all";
      state.filterTouched = true;
      state.ledgerView = "list";
      initMonthSelect();
      setDefaultEntryDates(true);
      render();

      var batch = importResult && importResult.batch;
      var complete = document.getElementById("importCompleteContent");
      if (complete) {
        complete.innerHTML =
          '<div class="import-detail-hero"><strong>' + escapeHtml(targetMonthDisplay(batch && batch.target_month || targetMonth)) + '</strong>' +
          '<span>' + escapeHtml(cardDisplay(batch && batch.card, cardName + (cardLast4 ? " ****" + cardLast4 : ""))) + '</span></div>' +
          '<div class="import-result-grid">' +
            '<div><strong>' + selected.length + '件</strong><span>登録</span></div>' +
            '<div><strong>' + duplicateExcluded + '件</strong><span>重複除外</span></div>' +
            '<div><strong>' + state.csvIgnoredCount + '件</strong><span>エラー</span></div>' +
            '<div><strong>' + yen(totalAmount) + '</strong><span>合計</span></div>' +
          '</div>';
      }

      document.getElementById("csvImportDialog").close();
      resetCsvImport();
      go("transactions");
      document.getElementById("importCompleteDialog").showModal();
    } catch (error) {
      console.error(error);
      button.disabled = false;
      button.textContent = originalText;
      var importMessage = String((error && error.message) || "");
      alert(importMessage.indexOf("SETTLED_MONTH_LOCKED") !== -1
        ? "精算済みの月の明細が含まれているため、保存できませんでした（1件も反映されていません）。画面を再読み込みすると対象の明細が選択不可になります。"
        : (importMessage || "カード明細を保存できませんでした。"));
    }
  });

  document.getElementById("monthSelect").addEventListener("change", function (event) {
    state.currentMonth = event.target.value;
    state.filter = "all";
    state.filterTouched = false;
    setDefaultEntryDates(true);
    render();
    if (personalMode) refreshPersonalData();
  });

  document.getElementById("analysisStartMonth").addEventListener("change", function (event) {
    state.analysisStartMonth = event.target.value;
    if (state.analysisStartMonth > state.analysisEndMonth) {
      state.analysisEndMonth = state.analysisStartMonth;
    }
    renderAnalysisChart();
  });

  document.getElementById("analysisEndMonth").addEventListener("change", function (event) {
    state.analysisEndMonth = event.target.value;
    if (state.analysisEndMonth < state.analysisStartMonth) {
      state.analysisStartMonth = state.analysisEndMonth;
    }
    renderAnalysisChart();
  });

  if (personalMode) document.querySelectorAll("[data-personal-cost]").forEach(function (button) {
    button.addEventListener("click", function () {
      var select = document.getElementById("personalCostFilter");
      select.value = button.dataset.personalCost;
      select.dispatchEvent(new Event("change"));
    });
  });
  if (personalMode) document.getElementById("personalCostFilter").addEventListener("change", function (event) {
    state.personalCostFilter = event.target.value;
    state.analysisCategory = null;
    renderAnalysisChart();
  });

  document.getElementById("analysisCategorySelect").addEventListener("change", function (event) {
    state.analysisCategory = event.target.value;
    renderAnalysisChart();
  });

  function refreshLedgerCategoryView() {
    renderLedgerCategoryView();
    bindDynamicButtons();
  }

  document.getElementById("ledgerCategorySelect").addEventListener("change", function (event) {
    state.ledgerCategory = event.target.value;
    refreshLedgerCategoryView();
  });

  document.getElementById("ledgerCategoryStart").addEventListener("change", function (event) {
    state.ledgerCategoryStart = event.target.value;
    if (state.ledgerCategoryStart > state.ledgerCategoryEnd) state.ledgerCategoryEnd = state.ledgerCategoryStart;
    refreshLedgerCategoryView();
  });

  document.getElementById("ledgerCategoryEnd").addEventListener("change", function (event) {
    state.ledgerCategoryEnd = event.target.value;
    if (state.ledgerCategoryEnd < state.ledgerCategoryStart) state.ledgerCategoryStart = state.ledgerCategoryEnd;
    refreshLedgerCategoryView();
  });

  document.getElementById("payCurrentSettlementButton").addEventListener("click", async function () {
    var sourceMonth = state.currentMonth;
    if (sourceMonth < OPERATION_START_MONTH || state.currentMonth > actualMonthKey()) return;
    if (paidSettlementRecord(sourceMonth)) return;
    // 送信待ち・送信エラーの支出は画面の精算額には入っているが DB にはまだないので、先に片付けてもらう。
    if (pendingCount() > 0) {
      alert("未送信の支出があります。送信が終わるか、明細一覧で取り消してから精算してください。");
      return;
    }

    var summary = calculateSummary(sourceMonth);
    var amount = Number(summary.finalSettlement || 0);
    var repaymentAmount = Number(summary.monthlyRepayment || 0);
    if (!amount && !repaymentAmount) return;

    var settlementDirection = amount === 0
      ? "生活費と返済を相殺して、支払いは0円"
      : directionText(amount);

    var ok = window.confirm(
      monthLabel(sourceMonth) + "分 " + yen(Math.abs(amount)) + "\n" +
      settlementDirection +
      (repaymentAmount ? "\n返済 " + yen(repaymentAmount) + " を含みます" : "") +
      settlementReadinessWarning(sourceMonth) +
      "\n\n精算済みにしますか？"
    );
    if (!ok) return;

    var button = document.getElementById("payCurrentSettlementButton");
    button.disabled = true;
    button.textContent = "保存しています…";

    try {
      await window.kakeiboDb.markSettlementPaid(
        sourceMonth,
        amount,
        summary.plan ? summary.plan.id : null,
        repaymentAmount
      );
      await reloadData();
      render();
    } catch (e) {
      console.error(e);
      button.disabled = false;
      button.textContent = "払ったよー";
      var payMessage = String((e && (e.message || e.details)) || "");
      if (payMessage.indexOf("SETTLEMENT_AMOUNT_MISMATCH") !== -1) {
        alert("画面の精算額が最新ではありません。相手が明細を変更した可能性があります。画面を更新してから、もう一度お試しください。");
        try {
          await reloadData();
          render();
        } catch (reloadError) {
          console.error(reloadError);
        }
      } else {
        alert("支払い済みにできませんでした。");
      }
    }
  });

  document.getElementById("undoPaymentButton").addEventListener("click", async function () {
    var sourceMonth = state.currentMonth;
    var record = paidSettlementRecord(sourceMonth);
    if (!record) return;

    var ok = window.confirm(
      monthLabel(sourceMonth) + "分の支払い済み記録を取り消しますか？" +
      "\n（精算後に追加されて翌月の精算に入った明細は、翌月のままです）"
    );
    if (!ok) return;

    try {
      await window.kakeiboDb.undoSettlementPaid(sourceMonth);
      await reloadData();
      render();
    } catch (e) {
      console.error(e);
      alert("支払い済み記録を取り消せませんでした。");
    }
  });

  document.getElementById("livingCarryoverInput").addEventListener("input", function (event) {
    var summary = calculateSummary();
    var available = Math.abs(summary.livingSettlement);
    var selected = Number(event.target.value || 0);
    if (!Number.isFinite(selected) || selected < 0) selected = 0;
    selected = Math.min(available, selected);
    document.getElementById("livingPayNowAmount").textContent = yen(available - selected);
    document.getElementById("livingNextMonthAmount").textContent = yen(selected);
  });

  document.getElementById("cancelLivingCarryoverButton").addEventListener("click", async function () {
    var livingOut = carryOutRecord("living");
    if (!livingOut) return;
    if (paidSettlementRecord(state.currentMonth)) {
      alert("この月は精算済みです。繰越を取り消す場合は、先にこの月の支払済み記録を取り消してください。");
      return;
    }

    var nextMonth = addMonths(state.currentMonth, 1);
    var ok = window.confirm(
      monthLabel(state.currentMonth) + "から" + monthLabel(nextMonth) + "への繰越 " +
      yen(Math.abs(Number(livingOut.amount || 0))) + " を取り消しますか？\n" +
      "取り消した分は " + monthLabel(state.currentMonth) + " の精算額に戻ります。"
    );
    if (!ok) return;

    try {
      await window.kakeiboDb.deleteCarryover("living", state.currentMonth);
      await reloadData();
      render();
    } catch (e) {
      console.error(e);
      alert("繰越を取り消せませんでした。");
    }
  });

  document.querySelectorAll("[data-carryover]").forEach(function (button) {
    button.addEventListener("click", async function () {
      var category = button.getAttribute("data-carryover");
      if (category !== "living") return;
      var summary = calculateSummary();
      var available = Math.abs(summary.livingSettlement);
      if (!available) return;
      if (paidSettlementRecord(state.currentMonth)) {
        alert("この月は精算済みです。繰越を変更する場合は、先にこの月の支払済み記録を取り消してください。");
        return;
      }

      var selectedAmount = Number(document.getElementById("livingCarryoverInput").value || 0);
      if (!Number.isFinite(selectedAmount) || selectedAmount < 0) {
        alert("繰越する金額を入力してください。");
        return;
      }
      if (selectedAmount > available) {
        alert("繰越できるのは " + yen(available) + " までです。");
        return;
      }

      var baseAmount = summary.livingSettlement;
      var amount = baseAmount < 0 ? -selectedAmount : selectedAmount;
      var label = "生活費の精算差額";
      var nextMonth = addMonths(state.currentMonth, 1);
      var payNow = available - selectedAmount;
      var ok = window.confirm(
        monthLabel(state.currentMonth) + "の" + label + " " + yen(available) + " のうち\n" +
        "今月支払う：" + yen(payNow) + "\n" +
        monthLabel(nextMonth) + "へ繰越：" + yen(selectedAmount) + "\n\n" +
        "この内容で保存しますか？"
      );
      if (!ok) return;

      try {
        await window.kakeiboDb.saveCarryover(category, state.currentMonth, amount);
        await reloadData();
        render();
      } catch (e) {
        console.error(e);
        alert("繰越を保存できませんでした。");
      }
    });
  });

  document.querySelectorAll(".chip[data-filter]").forEach(function (button) {
    button.addEventListener("click", function () {
      document.querySelectorAll(".chip").forEach(function (x) {
        x.classList.remove("active");
      });
      button.classList.add("active");
      state.filter = button.getAttribute("data-filter");
      state.filterTouched = true;
      render();
    });
  });

  document.getElementById("deleteTransactionButton").addEventListener("click", async function () {
    var id = Number(document.getElementById("classifyId").value);
    var tx = state.data.transactions.find(function (x) {
      return Number(x.id) === id;
    });
    if (!tx) return;

    var deleteSettlementMonth = txSettlementMonth(tx);
    if (paidSettlementRecord(deleteSettlementMonth)) {
      alert(monthLabel(deleteSettlementMonth) + "の精算に入っている明細です。削除する場合は、先に" +
        monthLabel(deleteSettlementMonth) + "の「支払いを取り消す」を実行してください。");
      return;
    }

    var ok = window.confirm(
      "「" + tx.merchant_name + "」" + yen(tx.amount) +
      " を削除しますか？\nこの操作は元に戻せません。"
    );
    if (!ok) return;

    try {
      await window.kakeiboDb.deleteTransaction(id);
      document.getElementById("classifyDialog").close();
      state.currentClassifyId = null;
      await reloadData();
      render();
    } catch (e) {
      console.error(e);
      alert("明細を削除できませんでした。");
    }
  });

  document.getElementById("classifyForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    var id = Number(document.getElementById("classifyId").value);
    var existing = state.data.transactions.find(function (x) {
      return Number(x.id) === id;
    });
    if (!existing) return;

    var tx = {
      date:document.getElementById("classifyDate").value,
      merchant_name:document.getElementById("classifyMerchantName").value.trim(),
      amount:Number(document.getElementById("classifyAmount").value || 0),
      category_name:document.getElementById("classifyCategory").value,
      memo:document.getElementById("classifyMemo").value.trim()
    };
    var classifySplitError = splitEditors.classify.errorMessage();
    if (classifySplitError) {
      alert(classifySplitError);
      return;
    }
    Object.assign(tx, splitFieldsFor("classify", tx.amount));
    var remember = document.getElementById("ruleMode").value === "merchant" &&
      splitAllowsMerchantRule(splitEditors.classify.getState());

    if (!tx.date || !tx.merchant_name || tx.amount === 0 || !tx.category_name) return;
    if (
      monthKeyFromDate(tx.date) < OPERATION_START_MONTH &&
      monthKeyFromDate(existing.date) >= OPERATION_START_MONTH
    ) {
      alert(monthLabel(OPERATION_START_MONTH) + "運用開始後の明細を開始前の日付には変更できません。");
      return;
    }

    var sensitiveChanged =
      existing.date !== tx.date ||
      Number(existing.amount) !== Number(tx.amount) ||
      (existing.scope || "") !== tx.scope ||
      (existing.payer || "") !== tx.payer ||
      (existing.me_share_amount == null ? null : Number(existing.me_share_amount)) !== tx.me_share_amount;

    // ロックは明細が入っている精算月で判定する。日付を別の月へ変えた場合は、DB が改めて精算月を決める。
    var existingSettlementMonth = txSettlementMonth(existing);
    if (sensitiveChanged && paidSettlementRecord(existingSettlementMonth)) {
      alert(monthLabel(existingSettlementMonth) + "の精算に入っている明細の金額・日付・支払者・支出区分・分け方は変更できません。先に" +
        monthLabel(existingSettlementMonth) + "の支払済み記録を取り消してください。");
      return;
    }

    try {
      await window.kakeiboDb.updateTransaction(id, tx, remember);
      await reloadData();
      document.getElementById("classifyDialog").close();
      render();
    } catch (e) {
      console.error(e);
      var message = String((e && e.message) || "");
      alert(
        message.indexOf("SETTLED_MONTH_LOCKED") !== -1
          ? "精算済みの月は変更できません。先に支払済み記録を取り消してください。"
          : "明細の変更を保存できませんでした。"
      );
    }
  });

  createSplitEditor("manual", "manualExpenseSplit", "manualExpenseAmount", "manualExpenseRuleMode");
  createSplitEditor("classify", "classifySplit", "classifyAmount", "ruleMode");

  // 明細 ⇄ 立替金（毎月返していく立替）を移す（move-expense-dialogs.js）。
  window.KakeiboMoveExpenseDialogs.create({
    db:function () { return window.kakeiboDb; },
    data:function () { return state.data; },
    memberName:memberName,
    settings:function () { return (state.data && state.data.settings) || null; },
    isSettledMonth:function (monthKey) { return !!paidSettlementRecord(monthKey); },
    txSettlementMonth:txSettlementMonth,
    monthLabel:monthLabel,
    operationStartMonth:OPERATION_START_MONTH,
    reload:async function () {
      await reloadData();
      render();
    },
    goTo:function (screen) { go(screen); }
  });

  // 設定 →「毎月の固定費」（recurring-settings.js）。
  window.KakeiboRecurringSettings.create({
    db:function () { return window.kakeiboDb; },
    data:function () { return state.data; },
    memberName:memberName,
    settings:function () { return (state.data && state.data.settings) || null; },
    currentMonth:actualMonthKey,
    reload:async function () {
      await reloadData();
      render();
    }
  });

  var manualExpenseNameInput = document.getElementById("manualExpenseName");
  var manualExpenseMerchantSuggestions = document.getElementById("manualExpenseMerchantSuggestions");

  if (manualExpenseNameInput && manualExpenseMerchantSuggestions) {
    manualExpenseNameInput.addEventListener("input", function () {
      if (normalizeMerchant(this.value) !== manualMerchantSelectedValue) {
        manualMerchantSelectedValue = "";
      }
      renderManualMerchantSuggestions();
    });
    manualExpenseNameInput.addEventListener("focus", function () {
      if (this.value.trim()) renderManualMerchantSuggestions();
    });
    manualExpenseNameInput.addEventListener("keydown", function (event) {
      if (event.key === "Escape") hideManualMerchantSuggestions();
    });

    manualExpenseMerchantSuggestions.addEventListener("click", function (event) {
      var button = event.target.closest("[data-manual-merchant-rule]");
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      applyManualMerchantRule(Number(button.getAttribute("data-manual-merchant-rule")));
    });

    document.addEventListener("click", function (event) {
      if (!event.target.closest(".merchant-autocomplete")) hideManualMerchantSuggestions();
    });
  }

  // 保存中の二重送信（素早い2回タップ）で同じ支出が2件登録されるのを防ぐ。
  var manualExpenseSaving = false;

  // オフライン中に通信が必要な操作を止める（各ボタンの処理より先に判定するため capture で受ける）。
  document.addEventListener("click", blockOfflineAction, true);

  window.addEventListener("offline", function () {
    state.offlineMode = true;
    if (state.started) render();
  });

  // 通信が戻ったら、送信待ちを送って最新のデータを読み直す。
  window.addEventListener("online", function () {
    if (state.started) { if (personalMode) refreshPersonalData(); else runSync(); }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible" || !state.started || navigator.onLine === false) return;
    if (personalMode) refreshPersonalData();
    else if (state.offlineMode || pendingCount() > 0) runSync();
  });

  document.getElementById("manualExpenseForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    if (manualExpenseSaving) return;

    var tx = {
      date:document.getElementById("manualExpenseDate").value,
      merchant_name:document.getElementById("manualExpenseName").value.trim(),
      amount:Number(document.getElementById("manualExpenseAmount").value || 0),
      category_name:document.getElementById("manualExpenseCategory").value,
      memo:document.getElementById("manualExpenseMemo").value.trim()
    };
    var manualSplitError = splitEditors.manual.errorMessage();
    if (manualSplitError) {
      alert(manualSplitError);
      return;
    }
    Object.assign(tx, splitFieldsFor("manual", tx.amount));
    var remember = document.getElementById("manualExpenseRuleMode").value === "merchant" &&
      splitAllowsMerchantRule(splitEditors.manual.getState());

    if (!tx.date || !tx.merchant_name || tx.amount === 0 || !tx.category_name) return;
    if (monthKeyFromDate(tx.date) < OPERATION_START_MONTH) {
      alert(monthLabel(OPERATION_START_MONTH) + "運用開始前の支出は追加できません。");
      return;
    }
    var manualUsedMonth = monthKeyFromDate(tx.date);
    var manualSettlementMonth = settlementMonthForNewDate(tx.date);
    if (manualSettlementMonth !== manualUsedMonth) {
      var lateOk = window.confirm(
        monthLabel(manualUsedMonth) + "分は精算済みです。\nこの支出は" + monthLabel(manualSettlementMonth) +
        "の精算に入ります（分析・明細一覧は" + monthLabel(manualUsedMonth) + "のまま）。\n追加しますか？"
      );
      if (!lateOk) return;
    }

    var saveButton = event.submitter || this.querySelector('button[value="save"]');
    manualExpenseSaving = true;
    if (saveButton) saveButton.disabled = true;
    try {
      // まず端末に「送信待ち」として残し、それから送る。通信が切れていても入力は消えず、
      // 戻ったときに同じ送信IDで送り直す（DB 側で二重登録にならない）。
      var entry = window.KakeiboOffline.createEntry(tx, {
        id:window.KakeiboOffline.newRequestId(),
        remember:remember
      });
      if (window.KAKEIBO_PERSONAL_MODE === true) {
        if (isOffline()) throw new Error("個人用家計簿の保存には通信が必要です。");
        await window.kakeiboDb.addManualTransaction(entry.tx, entry.remember, entry.id);
      } else {
        offlineStore.enqueue(entry);
      }
      document.getElementById("manualExpenseForm").reset();
      splitEditors.manual.setState({ payer:"me", forWhom:"both", mode:"rate", meAmount:null });
      manualMerchantSelectedValue = "";
      hideManualMerchantSuggestions();
      setDefaultEntryDates();
      document.getElementById("manualExpenseDialog").close();
      if (window.KAKEIBO_PERSONAL_MODE === true) {
        try { await reloadData(); render(); }
        catch (error) { console.error(error); alert("支出は保存しましたが、画面の更新に失敗しました。再読み込みしてください。"); }
        return;
      }
      rebuildData();
      render();
      var result = await syncPending().catch(function (error) {
        console.error(error);
        return { sent:[], failed:[] };
      });
      if (result.failed.indexOf(entry.id) !== -1) {
        alert("支出を送信できませんでした。明細一覧の「送信エラー」から内容を確認してください。");
      }
    } catch (e) {
      console.error(e);
      alert("支出を保存できませんでした。" + (e && e.message ? "\n" + e.message : ""));
    } finally {
      manualExpenseSaving = false;
      if (saveButton) saveButton.disabled = false;
    }
  });

  document.getElementById("initialExpenseForm").addEventListener("submit", async function (event) {
    event.preventDefault();

    var id = Number(document.getElementById("initialExpenseId").value || 0);
    var expense = {
      item_name:document.getElementById("initialExpenseItem").value.trim(),
      amount:Number(document.getElementById("initialExpenseAmount").value || 0),
      payer:document.getElementById("initialExpensePayer").value,
      date:document.getElementById("initialExpenseDate").value,
      memo:document.getElementById("initialExpenseMemo").value.trim()
    };

    if (!expense.item_name || !expense.date || expense.amount <= 0) return;

    try {
      if (id) await window.kakeiboDb.updateInitialExpense(id, expense);
      else await window.kakeiboDb.addInitialExpense(expense);

      await reloadData();
      document.getElementById("initialExpenseForm").reset();
      document.getElementById("initialExpenseId").value = "";
      document.getElementById("deleteInitialExpenseButton").classList.add("hidden");
      document.getElementById("moveToTransactionButton").classList.add("hidden");
      setDefaultEntryDates();
      document.getElementById("initialExpenseDialog").close();
      render();
    } catch (e) {
      console.error(e);
      var message = String((e && e.message) || "");
      alert(
        message.indexOf("REPAYMENT_DIRECTION_LOCKED") !== -1
          ? "返済済み記録があるため、貸し借りの向きが逆転する変更はできません。先に該当月の支払済み記録を取り消してください。"
          : message.indexOf("REPAYMENT_PRINCIPAL_BELOW_PAID") !== -1
            ? "すでに返済した合計額より立替金総額を小さくできません。先に該当月の支払済み記録を取り消してください。"
            : "立替金を保存できませんでした。"
      );
    }
  });

  document.getElementById("deleteInitialExpenseButton").addEventListener("click", async function () {
    var id = Number(document.getElementById("initialExpenseId").value || 0);
    var expense = (state.data.initial_expenses || []).find(function (x) {
      return Number(x.id) === id;
    });
    if (!id || !expense) return;

    var ok = window.confirm("「" + expense.item_name + "」" + yen(expense.amount) + " を削除しますか？\n返済残高も再計算されます。");
    if (!ok) return;

    try {
      await window.kakeiboDb.deleteInitialExpense(id);
      document.getElementById("initialExpenseDialog").close();
      document.getElementById("initialExpenseForm").reset();
      document.getElementById("initialExpenseId").value = "";
      await reloadData();
      render();
    } catch (e) {
      console.error(e);
      alert("立替金を削除できませんでした。");
    }
  });

  function setDefaultEntryDates(force) {
    var now = new Date();
    var local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    var today = local.toISOString().slice(0, 10);
    var actualMonth = today.slice(0, 7);
    var defaultDate = actualMonth === state.currentMonth
      ? today
      : state.currentMonth + "-01";

    ["manualExpenseDate", "initialExpenseDate"].forEach(function (id) {
      var input = document.getElementById(id);
      if (input && (force || !input.value)) input.value = defaultDate;
    });
  }

  var repaymentOpenButton = document.querySelector('[data-open="repaymentDialog"]');
  if (repaymentOpenButton) {
    repaymentOpenButton.addEventListener("click", function () {
      document.getElementById("repaymentInput").value =
        String(calculateSummary().monthlyRepayment || 0);
    });
  }

  document.getElementById("repaymentForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    var amount = Number(document.getElementById("repaymentInput").value || 0);
    if (!Number.isFinite(amount) || amount < 0 || !state.data.repayment_plan) return;
    if (paidSettlementRecord(state.currentMonth)) {
      alert("この月は精算済みです。返済額を変更する場合は、先にこの月の支払済み記録を取り消してください。");
      return;
    }

    var button = event.submitter;
    if (button) button.disabled = true;
    try {
      await window.kakeiboDb.saveMonthlyRepaymentAmount(
        state.data.repayment_plan.id,
        state.currentMonth,
        amount
      );
      await reloadData();
      document.getElementById("repaymentDialog").close();
      render();
    } catch (e) {
      console.error(e);
      alert("この月の返済額を保存できませんでした。");
    } finally {
      if (button) button.disabled = false;
    }
  });

  async function start() {
    if (state.started) return;
    state.started = true;

    try {
      try {
        await reloadData();
      } catch (error) {
        // 通信できないときは、最後に読み込んだデータで起動する（閲覧と支出の追加だけできる）。
        if (!window.KakeiboOffline.isNetworkError(error, navigator.onLine) || !useOfflineSnapshot()) throw error;
      }
      // まだ入れていない月の固定費（家賃など）を明細に入れる。入れたら読み直す。
      if (!state.offlineMode && await window.KakeiboRecurringSettings.generateOnStart(window.kakeiboDb) > 0) {
        await reloadData();
      }
      // 前回「送信エラー」になった支出も、起動のたびに一度送り直す（一時的な障害だった場合に届くように）。
      offlineStore.clearErrors();
      rebuildData();
      initMonthSelect();
      syncAnalysisRangeControls();
      setDefaultEntryDates();
      render();
      if (!state.offlineMode) runSync();
    } catch (error) {
      state.started = false;
      console.error(error);
      throw error;
    }
  }

  // ログイン状態をサーバーに確かめられないとき（オフライン起動）に、端末のデータだけで始める。
  async function startOffline() {
    if (state.started) return;
    if (!useOfflineSnapshot()) throw new Error("端末に保存されたデータがありません。");
    state.started = true;
    initMonthSelect();
    syncAnalysisRangeControls();
    setDefaultEntryDates();
    render();
  }

  function hasOfflineSnapshot() {
    return !!offlineStore.loadSnapshot();
  }

  function pendingCount() {
    return offlineStore.loadQueue().length;
  }

  // ログアウト時に端末の家計データと送信待ちを消す。
  function clearOfflineData() {
    offlineStore.clearAll();
  }

  function reset() {
    if (personalMode && window.KakeiboPersonalFinance) window.KakeiboPersonalFinance.reset();
    state.data = null;
    state.started = false;
    state.filter = "all";
    state.filterTouched = false;
    state.ledgerView = "list";
    state.currentClassifyId = null;
    state.csvRows = [];
    state.csvIgnoredCount = 0;
    state.importFileType = "csv";
    state.importFileName = "";
    state.currentMonth = defaultMonthKey();
    state.analysisStartMonth = null;
    state.analysisEndMonth = null;
    state.analysisCategory = null;
    state.personalCostFilter = "all";
    state.ledgerCategory = null;
    state.ledgerCategoryStart = null;
    state.ledgerCategoryEnd = null;
    state.serverData = null;
    state.offlineMode = false;
    state.snapshotSavedAt = null;
    state.syncing = false;
    state.syncNeedsLogin = false;
  }

  window.KakeiboApp = {
    start: start,
    startOffline: startOffline,
    reset: reset,
    hasOfflineSnapshot: hasOfflineSnapshot,
    pendingCount: pendingCount,
    clearOfflineData: clearOfflineData
  };
})();


// Personal finance workspace (personal mode only).
(function () {
  "use strict";
  if (!window.KAKEIBO_PERSONAL_MODE) return;
  var root = document.createElement("div");
  root.id = "personalFinance";
  document.querySelector('[data-screen="money"]').appendChild(root);
  document.querySelector('[data-go="money"] small').textContent = "経費・申告";
  var dialog = document.createElement("dialog");
  dialog.id = "personalFinanceDialog";
  document.body.appendChild(dialog);
  var txs = [], records = [], loaded = false, loading = false, error = "", epoch = 0, tab = "activity";
  var now = new Date(), calendarYear = now.getFullYear(), fiscalYear = calendarYear - (now.getMonth() < 3 ? 1 : 0), activityMonth="", homeMonth="";
  var taxLabels = {private:"個人支出",business:"事業経費",social:"社会保険料控除",medical:"医療費控除候補",other:"その他所得控除候補",advance:"立替精算",review:"要確認"};
  var statusLabels = {unsubmitted:"未申請",submitted:"申請済み",paid:"入金済み"};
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
    var title='<div class="pf-heading"><h2>経費・申告</h2><p>協力隊活動経費と確定申告の準備</p></div>';
    if(!loaded){root.innerHTML=title+'<p class="pf-note">'+e(error||"読み込み中…")+'</p>'+(error?'<button class="soft-button" data-pf-action="reload">再読み込み</button>':"");return;}
    var tabs={activity:"活動経費",tax:"確定申告",docs:"証憑",review:"要確認"};
    var html=title+'<div class="pf-tabs">'+Object.keys(tabs).map(function(k){return '<button type="button" data-pf-action="tab" data-id="'+k+'" aria-pressed="'+(tab===k)+'">'+tabs[k]+'</button>';}).join("")+'</div>';
    if(error)html+='<p class="pf-note">'+e(error)+'</p>';
    if(tab==="activity"){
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
    catch(err){if(gen===epoch)error="経費・申告の取得に失敗しました: "+(err.message||err);}
    finally{if(gen===epoch){loading=false;render();}}
  }
  async function save(row){
    row.updated_at=new Date().toISOString();var existing=record(row.id);var query=existing?db().update(row).eq("id",row.id):db().insert(row);var r=await query.select("id,kind,transaction_id,payload,updated_at").single();if(r.error)throw r.error;records=records.filter(function(x){return x.id!==r.data.id;}).concat(r.data);return r.data;
  }
  function openForm(title,body,onSave,remove){
    if(dialog.open)dialog.close();
    dialog.innerHTML='<form class="dialog-card pf-form"><div class="dialog-head"><h3>'+e(title)+'</h3><button type="button" data-pf-close autofocus aria-label="閉じる">×</button></div><div class="pf-form-body">'+body+'</div><div class="pf-form-footer"><p class="pf-form-error" role="alert"></p><div class="pf-form-actions"><button type="submit" class="primary-button">保存</button>'+(remove?'<button type="button" class="soft-button" data-pf-remove>削除</button>':"")+'</div></div></form>';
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
    var body='<div class="pf-tx-context"><span>'+e(t.date)+'</span><strong>'+yen(t.amount)+'</strong></div>'+
      '<section class="pf-edit-section"><h4>活動経費・精算</h4>'+
      select("pfActivity","活動経費の扱い",activityLabels,p.activity||"none")+
      '<div class="pf-edit-pair">'+input("pfCategory","活動経費の費目","text",p.activityCategory||t.category_name||"")+select("pfStatus","精算状況",statusLabels,p.status||"unsubmitted")+'</div>'+
      '<div class="pf-edit-pair">'+input("pfExpected","支給予定額（円）","number",p.expected||0,'min="0" step="1" required inputmode="numeric"')+input("pfReceived","実際の支給額（円）","number",p.received||0,'min="0" step="1" required inputmode="numeric"')+'</div>'+
      input("pfReceivedDate","入金日","date",p.receivedDate||"")+'</section>'+
      '<section class="pf-edit-section"><h4>確定申告</h4>'+
      select("pfTax","確定申告の区分",taxLabels,p.tax||"review")+
      '<div class="pf-edit-pair">'+input("pfPercent","事業利用割合（%）","number",p.percent==null?100:p.percent,'min="0" max="100" step="1" required inputmode="numeric"')+select("pfReceipt","領収書の状況",receiptLabels,p.receipt||"missing")+'</div>'+
      input("pfMemo","用途・按分根拠・備考","text",p.memo||"")+
      '<button type="button" class="soft-button" id="pfAttach">領収書・証明書を添付（先に区分を保存）</button></section>'+
      '<p class="pf-note">立替精算は事業経費に重複計上しません。候補の区分は確認してから保存してください。</p>';
    openForm(t.merchant_name||"明細",body,async function(){
      var activity=value("pfActivity"),tax=value("pfTax"),received=number("pfReceived"),receivedDate=value("pfReceivedDate");
      if(received>0&&!receivedDate)throw Error("実際の支給額を入力した場合は入金日が必要です。");
      if(activity==="advance"&&tax==="business")throw Error("立替精算と事業経費を重複登録できません。");
      await save({id:"tx:"+t.id,kind:"transaction",transaction_id:t.id,payload:{activity:activity,activityCategory:value("pfCategory"),status:value("pfStatus"),expected:activity==="none"?0:number("pfExpected"),received:activity==="none"?0:received,receivedDate:activity==="none"?"":receivedDate,tax:tax,percent:number("pfPercent"),receipt:value("pfReceipt"),memo:value("pfMemo")}});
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
    dialog.querySelector(".pf-form-footer").hidden=true;
    function show(){var q=value("pfSearch").toLowerCase();dialog.querySelector("#pfPickList").innerHTML=txs.filter(function(t){return eligible(t)&&[t.merchant_name,t.category_name,t.date].join(" ").toLowerCase().indexOf(q)>=0;}).map(txLine).join("");}
    dialog.querySelector("#pfSearch").oninput=show;dialog.querySelector("#pfPickList").onclick=function(ev){var b=ev.target.closest("[data-pf-action=tx]");if(b)editTx(b.dataset.id);};show();
  }
  function download(blob,name){var u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(u);},1000);}
  function csvCell(v){var s=String(v==null?"":v);if(/^[=+\-@\t\r]/.test(s)&&typeof v!=="number")s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
  function exportCsv(){
    var activity=tab==="activity",list=activity?activityEntries().filter(function(t){return !activityMonth||String(t.date||"").slice(0,7)===activityMonth;}):taxEntries().filter(function(t){return !!info(t).tax&&info(t).tax!=="private";});
    var rows=[["種別","日付","利用先・内容","費目","支払額","活動区分","精算状況","支給予定","支給額","入金日","税務区分","事業割合","事業経費候補","領収書","備考"]];
    list.forEach(function(t){var p=info(t);rows.push(["支出",t.date,t.merchant_name,t.category_name,n(t.amount),activityLabels[p.activity]||"",statusLabels[p.status]||"",n(p.expected),n(p.received),p.receivedDate||"",taxLabels[p.tax]||"",n(p.percent),business(t),receiptLabels[p.receipt]||"",p.memo||""]);});
    if(!activity)incomeEntries().forEach(function(r){var p=data(r);rows.push(["収入",p.date,p.title,p.type,n(p.amount),"","","","","","","","","",p.memo||""]);});
    download(new Blob(["\ufeff"+rows.map(function(r){return r.map(csvCell).join(",");}).join("\r\n")],{type:"text/csv;charset=utf-8"}),(activity?(activityMonth||fiscalYear+"年度")+"_活動経費":calendarYear+"年_確定申告")+".csv");
  }
  root.addEventListener("click",function(ev){var b=ev.target.closest("[data-pf-action]");if(!b)return;var a=b.dataset.pfAction,k=b.dataset.id;if(a==="tab"){tab=k;render();}else if(a==="reload")load();else if(a==="tx")editTx(k);else if(a==="income")editIncome(k);else if(a==="budget")editBudget(k);else if(a==="document")editDocument(k);else if(a==="pick")pick();else if(a==="export")exportCsv();});
  root.addEventListener("change",function(ev){if(ev.target.id==="pfFiscal"){fiscalYear=n(ev.target.value);activityMonth="";render();}else if(ev.target.id==="pfActivityMonth"){activityMonth=ev.target.value;render();}else if(ev.target.id==="pfCalendar"){calendarYear=n(ev.target.value);render();}});
  dialog.addEventListener("close",render);
  window.KakeiboPersonalFinance={setTransactions:function(list,month){txs=(list||[]).filter(function(t){return t.scope==="mine";});homeMonth=month||"";if(loaded)render();else if(!loading&&window.kakeiboDb.hasPersonalUnlock())load();},show:function(){render();load();},edit:function(txId){if(!loaded){load().then(function(){if(loaded)editTx(txId);else alert(error||"経費・申告の読み込みが完了していません。");});}else editTx(txId);},reset:function(){epoch++;txs=[];records=[];loaded=false;loading=false;error="";if(dialog.open)dialog.close();root.innerHTML="";}};
})();
