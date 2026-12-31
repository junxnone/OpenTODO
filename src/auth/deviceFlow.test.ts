import { describe, expect, it, vi } from "vitest";
import { DeviceFlowError, pollForToken, requestDeviceCode, type DeviceCode } from "./deviceFlow";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

const code: DeviceCode = {
  deviceCode: "dc",
  userCode: "ABCD-1234",
  verificationUri: "https://github.com/login/device",
  expiresIn: 900,
  interval: 5,
};

const noSleep = (_ms?: number) => Promise.resolve();

describe("requestDeviceCode", () => {
  it("posts the client id as a form body and parses the response", async () => {
    const f = vi.fn().mockResolvedValue(
      json({ device_code: "dc", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 }),
    );
    const r = await requestDeviceCode("Iv1.abc", { fetch: f as unknown as typeof fetch });
    expect(r).toEqual(code);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://github.com/login/device/code");
    expect(init.method).toBe("POST");
    expect(init.headers.Accept).toBe("application/json");
    expect(init.body).toBe("client_id=Iv1.abc");
  });

  it("maps device_flow_disabled and bad client errors", async () => {
    const disabled = vi.fn().mockResolvedValue(json({ error: "device_flow_disabled" }));
    await expect(requestDeviceCode("x", { fetch: disabled as unknown as typeof fetch })).rejects.toMatchObject({ kind: "disabled" });
    const bad = vi.fn().mockResolvedValue(json({ error: "incorrect_client_credentials" }));
    await expect(requestDeviceCode("x", { fetch: bad as unknown as typeof fetch })).rejects.toMatchObject({ kind: "bad-client" });
  });

  it("rejects malformed responses", async () => {
    const f = vi.fn().mockResolvedValue(json({ nope: true }));
    await expect(requestDeviceCode("x", { fetch: f as unknown as typeof fetch })).rejects.toBeInstanceOf(DeviceFlowError);
  });

  it("fails on non-2xx", async () => {
    const f = vi.fn().mockResolvedValue(json({}, 500));
    await expect(requestDeviceCode("x", { fetch: f as unknown as typeof fetch })).rejects.toMatchObject({ kind: "unknown" });
  });
});

describe("pollForToken", () => {
  it("keeps polling while pending, then returns a non-expiring token", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ error: "authorization_pending" }))
      .mockResolvedValueOnce(json({ error: "authorization_pending" }))
      .mockResolvedValueOnce(json({ access_token: "ghu_x", token_type: "bearer" }));
    const sleep = vi.fn(noSleep);
    const t = await pollForToken("cid", code, { fetch: f as unknown as typeof fetch, sleep });
    expect(t).toEqual({ accessToken: "ghu_x", expiresIn: undefined, refreshToken: undefined });
    expect(f).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(5000);
    const body = new URLSearchParams(f.mock.calls[0][1].body);
    expect(body.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(body.get("device_code")).toBe("dc");
    expect(body.get("client_id")).toBe("cid");
  });

  it("returns expiry info for expiring tokens", async () => {
    const f = vi.fn().mockResolvedValue(json({ access_token: "ghu_x", expires_in: 28800, refresh_token: "ghr_y" }));
    const t = await pollForToken("cid", code, { fetch: f as unknown as typeof fetch, sleep: noSleep });
    expect(t).toEqual({ accessToken: "ghu_x", expiresIn: 28800, refreshToken: "ghr_y" });
  });

  it("slows down when asked", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ error: "slow_down", interval: 10 }))
      .mockResolvedValueOnce(json({ error: "slow_down" }))
      .mockResolvedValueOnce(json({ access_token: "t" }));
    const sleep = vi.fn(noSleep);
    await pollForToken("cid", code, { fetch: f as unknown as typeof fetch, sleep });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([5000, 10000, 15000]);
  });

  it("surfaces denied and expired errors", async () => {
    const denied = vi.fn().mockResolvedValue(json({ error: "access_denied" }));
    await expect(pollForToken("c", code, { fetch: denied as unknown as typeof fetch, sleep: noSleep })).rejects.toMatchObject({ kind: "denied" });
    const expired = vi.fn().mockResolvedValue(json({ error: "expired_token" }));
    await expect(pollForToken("c", code, { fetch: expired as unknown as typeof fetch, sleep: noSleep })).rejects.toMatchObject({ kind: "expired" });
  });

  it("gives up after the code's lifetime", async () => {
    const f = vi.fn().mockImplementation(() => Promise.resolve(json({ error: "authorization_pending" })));
    const short: DeviceCode = { ...code, expiresIn: 20, interval: 5 };
    await expect(pollForToken("c", short, { fetch: f as unknown as typeof fetch, sleep: noSleep })).rejects.toMatchObject({ kind: "expired" });
    expect(f.mock.calls.length).toBeLessThanOrEqual(5);
  });

  it("stops when cancelled", async () => {
    const f = vi.fn().mockResolvedValue(json({ error: "authorization_pending" }));
    const signal = { aborted: false };
    const sleep = vi.fn(async () => {
      signal.aborted = true;
    });
    await expect(pollForToken("c", code, { fetch: f as unknown as typeof fetch, sleep, signal })).rejects.toMatchObject({ kind: "cancelled" });
    expect(f).not.toHaveBeenCalled();
  });
});
