// 起動スクリプト：本番とテスト環境（?mode=test）で読み込むスクリプトと画面の違いをここで切り替える。
// HTML は本番・テストで1つだけにし、環境ごとの違いはこのファイルの設定で表す。
(function () {
  "use strict";

  var VERSION = "20261228-NEXTMONTHINCOME1";

  // 画面に依存しない計算・判定（単体テストあり）。app.js より先に読み込む。
  var LOGIC_SCRIPTS = ["./lib/core.js", "./lib/settlement.js", "./lib/split.js", "./lib/card-import.js", "./lib/csv-format.js", "./lib/csv-format-ui.js", "./lib/category-view.js", "./lib/offline.js", "./lib/recurring.js", "./lib/move-expense.js"].map(function (src) {
    return src + "?v=" + VERSION;
  });

  var ENVIRONMENTS = {
    production: {
      scripts: [
        "./supabase-client.js?v=" + VERSION
      ].concat(LOGIC_SCRIPTS, [
        "./split-editor.js?v=" + VERSION,
        "./recurring-settings.js?v=" + VERSION,
        "./move-expense-dialogs.js?v=" + VERSION,
        "./app.js?v=" + VERSION,
        "./auth.js?v=" + VERSION
      ]),
      startApp: false
    },
    test: {
      scripts: [
        "./test/test-db.js?v=" + VERSION
      ].concat(LOGIC_SCRIPTS, [
        "./split-editor.js?v=" + VERSION,
        "./recurring-settings.js?v=" + VERSION,
        "./move-expense-dialogs.js?v=" + VERSION,
        "./app.js?v=" + VERSION
      ]),
      startApp: true,
      title: "うーにゃち家計｜テスト環境",
      environmentLink: { href: "./", label: "本番へ戻る" }
    }
  };

  function currentMode() {
    var params = new URLSearchParams(window.location.search);
    var value = params.get("mode");
    return value === "test" || value === "personal" ? value : "production";
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = function () { reject(new Error("読み込みに失敗しました: " + src)); };
      document.body.appendChild(script);
    });
  }

  function loadInOrder(sources) {
    return sources.reduce(function (chain, src) {
      return chain.then(function () { return loadScript(src); });
    }, Promise.resolve());
  }

  function show(id, visible) {
    var element = document.getElementById(id);
    if (element) element.classList.toggle("hidden", !visible);
  }

  function applyTestModeScreen(env) {
    document.title = env.title;
    show("authGate", false);
    show("appShell", true);
    show("testModeBadge", true);
    show("testModeBanner", true);
    show("logoutButton", false);
    var link = document.getElementById("environmentLink");
    if (link) {
      link.href = env.environmentLink.href;
      link.querySelector("strong").textContent = env.environmentLink.label;
    }
  }

  var mode = currentMode();
  var env = ENVIRONMENTS[mode === "personal" ? "production" : mode];
  window.KAKEIBO_PERSONAL_MODE = mode === "personal";
  window.KAKEIBO_TEST_MODE = mode === "test";

  if (mode === "test") {
    applyTestModeScreen(env);
    show("personalLedgerLink", false);
  }
  if (mode === "personal") {
    document.documentElement.classList.add("personal-ledger");
    document.title = "にゃちよう家計簿";
    document.querySelector('meta[name="theme-color"]').setAttribute("content", "#f6f1f9");
    document.querySelectorAll("h1").forEach(function (el) {
      if (el.textContent.indexOf("うーにゃち家計") !== -1) el.textContent = "にゃちよう家計簿";
    });
    show("environmentLink", false);
    var personalLink = document.getElementById("personalLedgerLink");
    personalLink.href = "./";
    personalLink.querySelector("strong").textContent = "うーにゃち家計に戻る";
    window.addEventListener("pageshow", function (event) { if (event.persisted) window.location.reload(); });
  }

  // オフライン起動用の Service Worker（sw.js）。画面が読み込んだ部品を保存させる。
  // 登録できない環境（古いブラウザ・プライベートモード等）でも、アプリはこれまでどおり動く。
  function resourceUrls() {
    var urls = [];
    function add(value) {
      if (value && /^https?:/.test(value) && urls.indexOf(value) === -1) urls.push(value);
    }
    Array.prototype.forEach.call(document.scripts, function (script) { add(script.src); });
    Array.prototype.forEach.call(document.querySelectorAll("link[href]"), function (link) { add(link.href); });
    Array.prototype.forEach.call(document.images, function (img) { add(img.currentSrc || img.src); });
    if (window.performance && performance.getEntriesByType) {
      performance.getEntriesByType("resource").forEach(function (entry) {
        if (entry.initiatorType === "css" || entry.initiatorType === "img") add(entry.name);
      });
    }
    return urls;
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("./sw.js?v=" + VERSION)
      .then(function () { return navigator.serviceWorker.ready; })
      .then(function (registration) {
        if (registration.active) registration.active.postMessage({ type: "cache-urls", urls: resourceUrls() });
      })
      .catch(function (error) { console.warn("オフライン用の保存を準備できませんでした。", error); });
  }

  loadInOrder(mode === "personal" ? env.scripts.flatMap(function(src){return src.indexOf("./auth.js?")===0 ? ["./lib/personal-business.js?v="+VERSION,"./personal-finance.js?v="+VERSION,src] : [src];}) : env.scripts)
    .then(function () {
      registerServiceWorker();
      if (env.startApp) return window.KakeiboApp.start();
    })
    .catch(function (error) {
      console.error(error);
      alert(mode === "test"
        ? "テスト環境を起動できませんでした。"
        : "アプリを読み込めませんでした。通信状況を確認して再読み込みしてください。");
    });
})();
