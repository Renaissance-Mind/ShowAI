import { expect, test } from "vitest";
import { isLanAddress, tailscalePort } from "./network";
import { validateRemoteMcpConfig } from "./manager";
import { defaultRemoteMcpConfig } from "./types";

test("LAN listeners accept private interface addresses and preserve existing Funnel configurations", () => {
  for (const address of [
    "10.0.0.2",
    "172.16.0.1",
    "192.168.50.12",
    "169.254.1.2",
  ])
    expect(isLanAddress(address)).toBe(true);
  for (const address of [
    "127.0.0.1",
    "0.0.0.0",
    "100.83.192.74",
    "8.8.8.8",
    "192.168.999.1",
    "device.local",
  ])
    expect(isLanAddress(address)).toBe(false);
  const saved = {
    provider: "tailscale",
    publicUrl: "",
    port: 0,
    executable: "",
    projects: [],
  };
  expect(validateRemoteMcpConfig(saved).provider).toBe("tailscale");
  expect(
    validateRemoteMcpConfig({ ...saved, provider: "tailscale-private" })
      .provider,
  ).toBe("tailscale-private");
  expect(() =>
    validateRemoteMcpConfig({
      ...saved,
      provider: "lan",
      bindAddress: "0.0.0.0",
    }),
  ).toThrow();
});

test("private HTTPS reuses the saved port or finds another when Funnel and Serve routes occupy the defaults", () => {
  const routes = {
    TCP: { "8444": { HTTPS: true } },
    Foreground: {
      a: { TCP: { "443": { HTTPS: true } } },
      b: { TCP: { "8443": { HTTPS: true } } },
      c: { TCP: { "10000": { HTTPS: true } } },
    },
  };
  expect(tailscalePort({}, "tailscale-private")).toBe(8443);
  expect(tailscalePort(routes, "tailscale-private", 8443)).toBe(8445);
  expect(tailscalePort(routes, "tailscale-private", 18443)).toBe(18443);
  expect(() => tailscalePort(routes, "tailscale")).toThrow(/443.*8443.*10000/);
});

test("Funnel uses only its three supported HTTPS ports", () => {
  expect(tailscalePort({}, "tailscale")).toBe(443);
  expect(tailscalePort({}, "tailscale", 10000)).toBe(10000);
  expect(tailscalePort({}, "tailscale", 18443)).toBe(443);
  expect(tailscalePort({ TCP: { "443": {} } }, "tailscale")).toBe(8443);
  expect(
    tailscalePort(
      {
        TCP: { "443": {} },
        Foreground: { existing: { TCP: { "8443": {} } } },
      },
      "tailscale",
    ),
  ).toBe(10000);
});

test("the settings accept private HTTPS ports for both authentication methods and reject invalid or unsupported ports", () => {
  const config = defaultRemoteMcpConfig("tailscale-private");
  for (const privateAuth of ["device", "oauth"]) {
    for (const httpsPort of [1, 443, 8443, 18443, 65535]) {
      expect(
        validateRemoteMcpConfig({ ...config, privateAuth, httpsPort })
          .httpsPort,
      ).toBe(httpsPort);
    }
  }
  for (const httpsPort of [0, -1, 65536, 8443.5, "8443"]) {
    expect(() => validateRemoteMcpConfig({ ...config, httpsPort })).toThrow();
  }
  expect(() =>
    validateRemoteMcpConfig({
      ...defaultRemoteMcpConfig("tailscale"),
      httpsPort: 18443,
    }),
  ).toThrow();
});
