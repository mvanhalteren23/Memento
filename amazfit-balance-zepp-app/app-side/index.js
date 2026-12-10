import { BaseSideService } from "@zeppos/zml/base-side";

const DEFAULT_BASE_URL = "https://memento-matts-projects-b6f720bc.vercel.app";

function getToken() {
  const raw = (settings.settingsStorage.getItem("memento_token") || "").trim();
  if (!raw) return "";
  // Support pasting either raw 'mdt1_...' or full 'memento://link?token=mdt1_...'
  const match = raw.match(/mdt1_[A-Za-z0-9_-]{43}/);
  return match ? match[0] : raw;
}

function getBaseUrl() {
  const raw = (settings.settingsStorage.getItem("memento_base_url") || DEFAULT_BASE_URL).trim();
  return raw.replace(/\/+$/, "");
}

function getPresets() {
  return [
    settings.settingsStorage.getItem("preset_1") || "Call back: ",
    settings.settingsStorage.getItem("preset_2") || "Buy / Order: "
  ];
}

function parseBody(res) {
  if (!res || res.body === undefined || res.body === null) return {};
  return typeof res.body === "string" ? JSON.parse(res.body) : res.body;
}

async function handleGetFocus(res) {
  const token = getToken();
  if (!token) {
    return res(null, { ok: false, error: "MISSING_TOKEN" });
  }
  try {
    const response = await fetch({
      url: `${getBaseUrl()}/api/android/focus`,
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json"
      }
    });
    const data = parseBody(response);
    return res(null, {
      ok: true,
      title: data.title || "All clear — tap + to capture",
      count: Number(data.count || 0),
      presets: getPresets()
    });
  } catch (err) {
    return res(null, { ok: false, error: String(err) });
  }
}

async function handleFocusAction(params, res) {
  const token = getToken();
  if (!token) {
    return res(null, { ok: false, error: "MISSING_TOKEN" });
  }
  try {
    const response = await fetch({
      url: `${getBaseUrl()}/api/android/focus/action`,
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        action: params.action,
        source: "amazfit_balance_watch"
      })
    });
    const data = parseBody(response);
    const focus = data.focus || data;
    return res(null, {
      ok: true,
      title: focus.title || "All clear — tap + to capture",
      count: Number(focus.count || 0)
    });
  } catch (err) {
    return res(null, { ok: false, error: String(err) });
  }
}

async function postSingleCapture(token, item) {
  const response = await fetch({
    url: `${getBaseUrl()}/api/captures`,
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      clientId: item.clientId || `watch_${Date.now()}`,
      text: item.text,
      source: "amazfit_balance",
      capturedAt: item.capturedAt || new Date().toISOString(),
      context: {
        app: "zepp_os_balance",
        autoSplit: true
      }
    })
  });
  return parseBody(response);
}

async function handleCaptureText(params, res) {
  const token = getToken();
  if (!token) {
    return res(null, { ok: false, error: "MISSING_TOKEN" });
  }
  try {
    const data = await postSingleCapture(token, params);
    return res(null, {
      ok: true,
      focus: data.focus || null
    });
  } catch (err) {
    return res(null, { ok: false, error: String(err) });
  }
}

async function handleFlushQueue(params, res) {
  const token = getToken();
  if (!token) {
    return res(null, { ok: false, error: "MISSING_TOKEN" });
  }
  try {
    const items = Array.isArray(params.items) ? params.items : [];
    for (const item of items) {
      await postSingleCapture(token, item);
    }
    return res(null, { ok: true, count: items.length });
  } catch (err) {
    return res(null, { ok: false, error: String(err) });
  }
}

AppSideService(
  BaseSideService({
    onInit() {},
    onRequest(req, res) {
      switch (req.method) {
        case "GET_FOCUS":
          return handleGetFocus(res);
        case "FOCUS_ACTION":
          return handleFocusAction(req.params || {}, res);
        case "CAPTURE_TEXT":
          return handleCaptureText(req.params || {}, res);
        case "FLUSH_OFFLINE_QUEUE":
          return handleFlushQueue(req.params || {}, res);
        default:
          return res(null, { ok: false, error: "UNKNOWN_METHOD" });
      }
    },
    onRun() {},
    onDestroy() {}
  })
);
