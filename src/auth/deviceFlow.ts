/**
 * GitHub OAuth Device Authorization Grant (works for GitHub Apps and OAuth Apps).
 * No client secret is involved: only the public client_id.
 *
 * Network access and sleeping are injected so the state machine is unit-testable.
 * In the app, `fetch` must be the Tauri HTTP plugin's fetch: these endpoints do
 * not send CORS headers, so the WebView's own fetch cannot call them.
 */

import { t } from "../i18n";

const DEVICE_CODE_URL = "https://github.com/login/device/code";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  /** Seconds until the codes expire. */
  expiresIn: number;
  /** Minimum seconds between polls. */
  interval: number;
}

export interface TokenResult {
  accessToken: string;
  /** Absent when the token does not expire. */
  expiresIn?: number;
  refreshToken?: string;
}

export type DeviceFlowFailure = "expired" | "denied" | "disabled" | "bad-client" | "cancelled" | "unknown";

export class DeviceFlowError extends Error {
  constructor(
    public kind: DeviceFlowFailure,
    message: string,
  ) {
    super(message);
    this.name = "DeviceFlowError";
  }
}

export interface FlowDeps {
  fetch: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Abort polling (e.g. user pressed cancel). */
  signal?: { aborted: boolean };
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function postForm(f: typeof fetch, url: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await f(url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
  } catch {
    // Connection failures surface as terse English errors from the HTTP plugin.
    throw new DeviceFlowError("unknown", t("网络请求失败,请检查网络后重试"));
  }
  // GitHub answers 200 with an `error` field for the expected pending/slow_down cases.
  if (!res.ok) throw new DeviceFlowError("unknown", t("GitHub 返回 {status}", { status: res.status }));
  return (await res.json()) as Record<string, unknown>;
}

function mapError(code: string, description?: string): DeviceFlowError {
  switch (code) {
    case "expired_token":
      return new DeviceFlowError("expired", t("验证码已过期,请重新开始"));
    case "access_denied":
      return new DeviceFlowError("denied", t("你在 GitHub 上拒绝了授权"));
    case "device_flow_disabled":
      return new DeviceFlowError("disabled", t("该应用没有开启 Device Flow,请在应用设置里勾选 Enable Device Flow"));
    case "incorrect_client_credentials":
      return new DeviceFlowError("bad-client", t("Client ID 不正确,请检查配置"));
    default:
      return new DeviceFlowError("unknown", description || code);
  }
}

export async function requestDeviceCode(clientId: string, deps: Pick<FlowDeps, "fetch">): Promise<DeviceCode> {
  const data = await postForm(deps.fetch, DEVICE_CODE_URL, { client_id: clientId });
  if (typeof data.error === "string") throw mapError(data.error, data.error_description as string | undefined);
  if (typeof data.device_code !== "string" || typeof data.user_code !== "string") {
    throw new DeviceFlowError("unknown", t("GitHub 返回了无法识别的数据"));
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: (data.verification_uri as string) ?? "https://github.com/login/device",
    expiresIn: Number(data.expires_in ?? 900),
    interval: Number(data.interval ?? 5),
  };
}

/** Polls until the user authorizes, denies, or the code expires. */
export async function pollForToken(clientId: string, code: DeviceCode, deps: FlowDeps): Promise<TokenResult> {
  const sleep = deps.sleep ?? defaultSleep;
  let interval = code.interval;
  let waited = 0;

  while (waited <= code.expiresIn) {
    await sleep(interval * 1000);
    waited += interval;
    if (deps.signal?.aborted) throw new DeviceFlowError("cancelled", t("已取消"));

    const data = await postForm(deps.fetch, TOKEN_URL, {
      client_id: clientId,
      device_code: code.deviceCode,
      grant_type: GRANT_TYPE,
    });

    if (typeof data.access_token === "string") {
      return {
        accessToken: data.access_token,
        expiresIn: data.expires_in !== undefined ? Number(data.expires_in) : undefined,
        refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : undefined,
      };
    }

    const err = data.error;
    if (err === "authorization_pending") continue;
    if (err === "slow_down") {
      // GitHub returns the new minimum interval; fall back to +5s per the spec.
      interval = data.interval !== undefined ? Number(data.interval) : interval + 5;
      continue;
    }
    throw mapError(String(err), data.error_description as string | undefined);
  }
  throw new DeviceFlowError("expired", t("验证码已过期,请重新开始"));
}
