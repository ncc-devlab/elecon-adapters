import { defineAdapter } from "@elecon/sdk";
import {
  campusTunnel,
  noticeList,
  SERVICE_ORIGIN,
  VPN_ORIGIN,
  vpnAccount,
} from "./src/index.js";

export default defineAdapter({
  id: "example.tunnel-account",
  schoolId: "example",
  version: "1.0.0",
  name: "Declared tunnel template",
  school: {
    id: "example",
    name: "Example University",
    type: {
      id: "student",
      name: "Student",
    },
  },
  origins: [VPN_ORIGIN, SERVICE_ORIGIN],
  permissions: { browser: true },
  accounts: [vpnAccount],
  tunnels: [campusTunnel],
  capabilities: {
    "notice.list": {
      tunnel: campusTunnel,
      run: noticeList,
    },
  },
});
