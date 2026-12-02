import { networkInterfaces } from "node:os";
import { isIPv4 } from "node:net";
import { translator } from "../i18n";
import messages from "../i18n/messages/remoteConnections";
import {
  defaultPrivateHttpsPort,
  isTailscaleHttpsPort,
  tailscaleFunnelPorts,
} from "./types";

const t = translator(messages);

export function isLanAddress(address: string) {
  if (!isIPv4(address)) return false;
  const [a, b] = address.split(".").map(Number);
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

export function lanAddresses() {
  return Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses ?? [])
      .filter((entry) => !entry.internal && isLanAddress(entry.address))
      .map(({ address }) => ({ name, address })),
  );
}

type ServeConfig = {
  TCP?: Record<string, unknown>;
  Foreground?: Record<string, ServeConfig>;
};

export function tailscalePort(
  config: ServeConfig,
  provider: "tailscale-private" | "tailscale",
  preferred?: number,
) {
  const occupied = new Set<number>();
  function collect(value: ServeConfig) {
    for (const port of Object.keys(value.TCP ?? {})) occupied.add(Number(port));
    for (const child of Object.values(value.Foreground ?? {})) collect(child);
  }
  collect(config);
  if (
    preferred !== undefined &&
    isTailscaleHttpsPort(provider, preferred) &&
    !occupied.has(preferred)
  )
    return preferred;
  if (provider === "tailscale") {
    const port = tailscaleFunnelPorts.find(
      (candidate) => !occupied.has(candidate),
    );
    if (port === undefined) throw new Error(t("funnelPortsBusy"));
    return port;
  }
  let port = defaultPrivateHttpsPort;
  while (occupied.has(port)) {
    port = port === 65535 ? 1024 : port + 1;
    if (port === defaultPrivateHttpsPort)
      throw new Error(t("privatePortsBusy"));
  }
  return port;
}
