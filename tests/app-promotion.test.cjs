const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const ts = require("typescript");

function load(file, deps = {}, configure = source => source) {
  const source = configure(fs.readFileSync(file, "utf8"));
  const {outputText} = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
  });
  const module = {exports: {}};
  new Function("require", "module", "exports", outputText)(
    name => Object.hasOwn(deps, name) ? deps[name] : require(name), module, module.exports
  );
  return module.exports;
}

const policy = load("client/src/lib/appPromotion.ts");
const play = "https://play.google.com/store/apps/details?id=com.example.fixture";
const android = "Mozilla/5.0 (Linux; Android 14; Pixel 8)";

test("Play CTA requires enablement and a direct HTTPS Play listing", () => {
  assert.equal(policy.publicPlayListing("true", play + "&ignored=1"), play);
  for (const [flag, url] of [["false", play], ["true", undefined], ["true", "https://example.test/store/apps/details?id=a.b"],
    ["true", play + "&id=a.b"], ["true", "https://play.google.com/store/apps/details"], ["true", play.replace("https:", "http:")]]) {
    assert.equal(policy.publicPlayListing(flag, url), null);
  }
});

test("device hints allow Android phones and tablets, and exclude iOS, desktop, unknown and standalone", () => {
  assert.equal(policy.supportsAppPromotion(android, undefined, false, ""), true);
  assert.equal(policy.supportsAppPromotion("Android Tablet", "Android", false, ""), true);
  for (const args of [[android, undefined, true, ""], [android, undefined, false, "android-app://fixture"],
    ["iPhone", undefined, false, ""], ["Macintosh", "macOS", false, ""], ["", undefined, false, ""]]) {
    assert.equal(policy.supportsAppPromotion(...args), false);
  }
});

test("dismissal persists for seven days with safe malformed-value handling", () => {
  const now = Date.now(), until = policy.appPromotionDismissedUntil(now);
  assert.equal(policy.isAppPromotionDismissed(until, now), true);
  assert.equal(policy.isAppPromotionDismissed(until, Number(until)), false);
  assert.equal(policy.isAppPromotionDismissed("invalid", now), false);
  assert.equal(policy.isAppPromotionDismissed(null, now), false);
});

function renderBanner({blocked = false, ua = android, storageThrows = false, returning = false, url = play} = {}) {
  let visible = false, cleanup, effect, timer;
  const mocks = {
    react: {useState: () => [visible, value => { visible = value; }], useEffect: fn => { effect = fn; }},
    "@/lib/appPromotion": policy,
    "@/components/ui/button": {Button: "Button"},
  };
  const saved = new Map(returning ? [[policy.appPromotionDismissalKey, policy.appPromotionDismissedUntil(Date.now())]] : []);
  const restore = new Map(["window", "document", "navigator"].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const globals = {
    navigator: {userAgent: ua},
    document: {referrer: ""},
    window: {
      matchMedia: () => ({matches: false}),
      setTimeout: fn => { timer = fn; return 1; }, clearTimeout: () => { timer = undefined; },
      localStorage: {
        getItem(key) { if (storageThrows) throw Error("locked"); return saved.get(key) ?? null; },
        setItem(key, value) { if (storageThrows) throw Error("locked"); saved.set(key, value); },
      },
    },
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, {value, configurable: true});
  try {
    const {InstallPrompt} = load("client/src/components/InstallPrompt.tsx", mocks,
      s => s.replaceAll("import.meta.env", JSON.stringify({VITE_ANDROID_APP_PROMOTION_ENABLED:"true", VITE_ANDROID_PLAY_STORE_URL:url})));
    assert.equal(InstallPrompt({blocked}), null);
    cleanup = effect();
    timer?.();
    const element = InstallPrompt({blocked});
    const dismiss = onClick => {
      const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
      Object.defineProperty(globalThis, "window", {value: globals.window, configurable: true});
      try {
        cleanup?.();
        onClick();
        assert.equal(InstallPrompt({blocked:false}), null);
        effect();
        assert.equal(timer, undefined);
      } finally {
        if (previous) Object.defineProperty(globalThis, "window", previous);
        else delete globalThis.window;
      }
    };
    return {element, dismiss, hideWhenBlocked: () => InstallPrompt({blocked:true}), saved};
  } finally {
    cleanup?.();
    for (const [key, descriptor] of restore) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

function find(element, predicate) {
  if (!element || typeof element !== "object") return;
  if (predicate(element)) return element;
  const children = element.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const result = find(child, predicate);
    if (result) return result;
  }
}

test("banner stays out of blocked flows and returning, iPhone and unconfigured sessions", () => {
  for (const args of [{blocked:true},{returning:true},{ua:"iPhone"},{ua:"desktop"},{ua:""},{url:""}]) {
    assert.equal(renderBanner(args).element, null);
  }
});

test("Android banner survives denied storage and exposes real accessible controls", () => {
  const {element, hideWhenBlocked} = renderBanner({storageThrows:true});
  assert.equal(element.type, "aside");
  assert.equal(find(element, node => node.type === "a").props.href, play);
  assert.equal(typeof find(element, node => node.props?.["aria-label"] === "Dismiss app promotion").props.onClick, "function");
  assert.equal(typeof find(element, node => node.props?.children === "Continue on Web").props.onClick, "function");
  assert.equal(hideWhenBlocked(), null);
});

test("close, continue, and Get the App suppress the banner on return", () => {
  const actions = [
    node => node.props?.["aria-label"] === "Dismiss app promotion",
    node => node.props?.children === "Continue on Web",
    node => node.type === "a",
  ];
  for (const storageThrows of [false, true]) {
    for (const predicate of actions) {
      const {element, dismiss, saved} = renderBanner({storageThrows});
      dismiss(find(element, predicate).props.onClick);
      assert.equal(saved.has(policy.appPromotionDismissalKey), !storageThrows);
    }
  }
});