import { defineAdapter } from "@elecon/sdk";
import {
  campusAccount,
  campusCapabilities,
  dormLedgerCred,
  dormPageRouter,
  prefsDataset,
  portalCred,
  portalSession,
  roomSetting,
} from "./src/index.js";

export default defineAdapter({
  id: "example-sandbox-campus",
  version: "1.0.0",
  schoolId: "sandbox_campus",
  name: "示例综合大学（Sandbox 3）",
  school: {
    id: "sandbox_campus",
    name: "示例综合大学（Sandbox 3）",
    type: { id: "general", name: "网页登录+写操作+本地页示例" },
  },
  origins: ["https://example3.sandbox.elecon.app"],
  permissions: {
    browser: true,
  },
  defaultLocale: "zh",
  accounts: [campusAccount],
  datasets: [prefsDataset],
  settings: [roomSetting],
  pages: [
    {
      id: "dorm-panel",
      title: "宿舍能源与空调面板",
      template: "package",
      asset: "assets/dorm.html",
    },
  ],
  capabilities: {
    "card.balance": {
      session: portalSession,
      run: campusCapabilities["card.balance"],
    },
    "card.transactions": {
      session: portalSession,
      run: campusCapabilities["card.transactions"],
    },
    "card.qr": {
      session: portalSession,
      run: campusCapabilities["card.qr"],
    },
    "energy.meters": {
      session: portalSession,
      datasets: [prefsDataset],
      run: campusCapabilities["energy.meters"],
    },
    "energy.usage": {
      session: portalSession,
      datasets: [prefsDataset],
      run: campusCapabilities["energy.usage"],
    },
    "climate.devices": {
      session: portalSession,
      datasets: [prefsDataset],
      run: campusCapabilities["climate.devices"],
    },
    "climate.status": {
      session: portalSession,
      datasets: [prefsDataset],
      run: campusCapabilities["climate.status"],
    },
    "climate.command": {
      session: portalSession,
      credentials: [portalCred, dormLedgerCred],
      datasets: [prefsDataset],
      run: campusCapabilities["climate.command"],
    },
    "page.query": {
      session: portalSession,
      datasets: [prefsDataset],
      run: dormPageRouter.query,
    },
    "page.action": {
      session: portalSession,
      credentials: [portalCred, dormLedgerCred],
      datasets: [prefsDataset],
      run: dormPageRouter.action,
    },
  },
  cards: [
    { type: "card", defaultVariant: "regular" },
    { type: "energy", defaultVariant: "regular" },
    { type: "climate", defaultVariant: "regular" },
  ],
});
