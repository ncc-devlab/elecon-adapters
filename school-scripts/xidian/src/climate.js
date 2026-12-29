/*! Copyright 2026 elecon contributors; 2026 Traintime PDA authors, originally aqqkad.
 * SPDX-License-Identifier: MPL-2.0
 * Protocol: PDA miscellaneous_session/aircon_session.dart and aircon_remote_page.dart.
 * ADR-040 §3 / ADR-046: bound device, one ordinary control POST, never retry.
 */

import { errors } from "@elecon/sdk";
import { climateBindingDataset } from "./datasets.js";
import { failure } from "./errors.js";
import { integer, number, text } from "./normalize.js";
import { undergraduateOnly } from "./school_auth.js";
import { parseUrl } from "./session.js";

export { climateBindingDataset };

const ORIGIN = "https://gxkt.juhaolian.cn";
const ADDRESS = { namespace: "xidian.climate" };
const MODES = ["fan", "heat", "cool", "dry", "auto"];
const FANS = ["auto", "silent", "low", "medium", "high"];
// Juhaolian cloud-to-MCU telemetry propagation window (PDA aircon_remote_page parity):
// one command POST, then bounded read-only state checks inside the same turn.
const CONFIRMATION_READS = 12;
const CONFIRMATION_INTERVAL_MS = 300;
const HEADERS = {
  "Content-Type": "application/json",
  "User-Agent":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.73(0x18004939) NetType/WIFI Language/zh_CN",
};

function deviceId(value) {
  if (typeof value !== "string" || !/^\d{15}$/.test(value)) throw new Error("climate_device_invalid");
  return value;
}
const label = (ctx, key, fallback) => ctx.i18n?.t(key) ?? fallback;
const invalidClimateQr = (ctx) =>
  errors.business(
    "climate_qr_invalid",
    label(
      ctx,
      "error.climate_qr_invalid",
      "未识别到有效的宿舍空调二维码，请扫描空调机身二维码或手动输入 15 位设备 IMEI",
    ),
  );

// Input only: never follow a scanned address. Only the fixed state/command
// endpoints below may receive the extracted identifier.
function scannedDeviceId(ctx, raw) {
  if (typeof raw !== "string" || raw.length > 4096) throw invalidClimateQr(ctx);
  const value = raw.trim();
  if (/^\d{15}$/.test(value)) return value;
  let url;
  try {
    url = parseUrl(value);
  } catch {
    throw invalidClimateQr(ctx);
  }
  if (url.origin !== ORIGIN) throw invalidClimateQr(ctx);
  const candidates = [];
  for (const query of [
    url.query.slice(1),
    url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?") + 1) : "",
  ]) {
    for (const pair of query.split("&")) {
      const split = pair.indexOf("=");
      if (split < 0) continue;
      try {
        const key = decodeURIComponent(pair.slice(0, split));
        if (key === "imei") candidates.push(decodeURIComponent(pair.slice(split + 1)));
      } catch {
        throw invalidClimateQr(ctx);
      }
    }
  }
  if (candidates.length !== 1 || !/^\d{15}$/.test(candidates[0])) throw invalidClimateQr(ctx);
  return candidates[0];
}

function normalizeBoundDevice(ctx, raw) {
  const id = deviceId(raw?.deviceId);
  const entry = {
    deviceId: id,
    label: text(raw?.label) || label(ctx, "climate.defaultLabel", "宿舍空调"),
  };
  if (typeof raw?.bindingVerifiedAt === "string" && raw.bindingVerifiedAt) {
    entry.bindingVerifiedAt = raw.bindingVerifiedAt;
  }
  return entry;
}

async function configureBinding(ctx, existing) {
  if (!ctx.ui) throw new Error("input_unavailable");
  const title = label(ctx, "climate.bindTitle", "绑定宿舍空调");
  const message = label(ctx, "climate.bindHint", "扫码后请核对宿舍空调的 15 位设备 IMEI。");
  const hasScanner = typeof ctx.ui.scanQRCode === "function";
  let scanned;
  if (hasScanner || existing.length > 0) {
    const options = [
      ...(hasScanner ? [{ value: "scan", label: label(ctx, "climate.scan", "扫描设备二维码") }] : []),
      { value: "manual", label: label(ctx, "climate.manual", "手动输入 IMEI") },
      ...existing.map((d) => ({
        value: `remove:${d.deviceId}`,
        label: `${label(ctx, "climate.unbindDevice", "移除设备")}：${d.label} · ••••${d.deviceId.slice(-4)}`,
      })),
    ];
    const choice = await ctx.ui.requestInput({
      title,
      message,
      fields: [
        {
          id: "method",
          type: "select",
          label: label(ctx, "climate.inputMethod", "绑定方式"),
          initialValue: hasScanner ? "scan" : "manual",
          options,
        },
      ],
    });
    if (choice === null) throw errors.cancelled();
    if (typeof choice.method === "string" && choice.method.startsWith("remove:")) {
      const removeId = deviceId(choice.method.slice("remove:".length));
      const remaining = existing.filter((d) => d.deviceId !== removeId);
      if (remaining.length === existing.length) throw new Error("climate_binding_method_invalid");
      const state = climateBindingDataset.open(ctx);
      await ctx.credentials.delete("device", ADDRESS);
      if (remaining.length === 0) {
        await state.delete("devices");
        await state.delete("device");
        return [];
      }
      await state.set("device", remaining[0]);
      await state.set("devices", remaining);
      return remaining;
    }
    if (choice.method === "scan") {
      if (!hasScanner) throw new Error("climate_binding_method_invalid");
      const result = await ctx.ui.scanQRCode();
      if (result === null) throw errors.cancelled();
      if (result.format !== "qrCode") throw invalidClimateQr(ctx);
      scanned = scannedDeviceId(ctx, result.text);
    } else if (choice.method !== "manual") {
      throw new Error("climate_binding_method_invalid");
    }
  }
  const input = await ctx.ui.requestInput({
    title,
    message,
    fields: [
      {
        id: "deviceId",
        label: label(ctx, "climate.deviceId", "设备 IMEI"),
        maxLength: 15,
        ...(scanned ? { initialValue: scanned } : {}),
      },
      { id: "label", label: label(ctx, "climate.deviceLabel", "设备名称"), required: false, maxLength: 120 },
    ],
  });
  if (input === null) throw errors.cancelled();
  const submittedDeviceId = text(input.deviceId);
  if (!/^\d{15}$/.test(submittedDeviceId)) {
    throw errors.business(
      "climate_device_invalid",
      label(ctx, "error.climate_device_invalid", "请输入有效的 15 位数字空调设备 IMEI"),
    );
  }
  const device = {
    deviceId: submittedDeviceId,
    label: text(input.label) || label(ctx, "climate.defaultLabel", "宿舍空调"),
  };
  await status(ctx, device.deviceId);
  device.bindingVerifiedAt = new Date(ctx.now()).toISOString();
  const existingIndex = existing.findIndex((d) => d.deviceId === device.deviceId);
  let nextDevices;
  if (existingIndex >= 0) {
    nextDevices = existing.map((d, index) => (index === existingIndex ? device : d));
  } else {
    if (existing.length >= 20) {
      throw errors.business(
        "climate_device_limit",
        label(ctx, "error.climate_device_limit", "最多可同时绑定 20 台空调设备，请先移除不再使用的设备"),
      );
    }
    nextDevices = [...existing, device];
  }
  const state = climateBindingDataset.open(ctx);
  await state.set("device", device);
  await state.set("devices", nextDevices);
  return nextDevices;
}
async function bindings(ctx) {
  const state = climateBindingDataset.open(ctx);
  const savedList = await state.get("devices");
  if (Array.isArray(savedList)) {
    await ctx.credentials.delete("device", ADDRESS);
    const seen = new Set();
    const list = [];
    for (const raw of savedList) {
      const entry = normalizeBoundDevice(ctx, raw);
      if (!seen.has(entry.deviceId)) {
        seen.add(entry.deviceId);
        list.push(entry);
      }
    }
    return list;
  }
  let value = await state.get("device");
  if (value === null) {
    // Current identity only; retain the legacy copy until the host commits.
    const record = await ctx.credentials.get("device", ADDRESS);
    if (!record) return [];
    value = normalizeBoundDevice(ctx, JSON.parse(record.value));
    await state.set("device", value);
    await state.set("devices", [value]);
    return [value];
  }
  // A later invocation can retire the legacy copy after durable state exists.
  // The first migration never removes the only committed copy.
  await ctx.credentials.delete("device", ADDRESS);
  return [normalizeBoundDevice(ctx, value)];
}
async function bound(ctx, id) {
  const target = deviceId(id);
  const list = await bindings(ctx);
  const device = list.find((item) => item.deviceId === target);
  if (!device) {
    throw errors.business(
      "climate_device_not_bound",
      label(ctx, "error.climate_device_not_bound", "当前空调设备尚未绑定，请先绑定宿舍空调"),
    );
  }
  return device;
}
async function responseJSON(response) {
  if (!response.ok) throw errors.unavailable({ reason: "climate_request_failed" });
  const data = await response.json();
  if (!data || typeof data !== "object" || Array.isArray(data) || data.success !== true)
    throw errors.invalidResponse("climate_response_invalid");
  return data;
}
async function status(ctx, id) {
  const data = await responseJSON(
    await ctx.fetch(`${ORIGIN}/api/device/direct/state?imei=${encodeURIComponent(id)}`, {
      method: "GET",
      headers: HEADERS,
      redirect: "error",
    }),
  );
  const raw = data.result;
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || (raw.imei != null && raw.imei !== id))
    throw errors.invalidResponse("climate_state_invalid");
  const output = { deviceId: id };
  const flags = {
    switchStatus: "power",
    verticalSwing: "verticalSwing",
    strongMode: "turbo",
    electricHeating: "auxiliaryHeat",
    indoorClean: "indoorClean",
    outdoorClean: "outdoorClean",
  };
  for (const [key, target] of Object.entries(flags)) {
    if (raw[key] != null) {
      const value = integer(raw[key], "climate_flag");
      if (value !== 0 && value !== 1) throw errors.invalidResponse("climate_state_invalid");
      output[target] = value === 1;
    }
  }
  for (const [key, target, values] of [
    ["runMode", "mode", MODES],
    ["windSpeed", "fanSpeed", FANS],
  ]) {
    if (raw[key] != null) {
      const index = integer(raw[key], "climate_enum");
      if (!values[index]) throw errors.invalidResponse("climate_state_invalid");
      output[target] = values[index];
    }
  }
  if (raw.tempSet != null) {
    const value = integer(raw.tempSet, "climate_temperature");
    if (value < 18 || value > 32) throw errors.invalidResponse("climate_state_invalid");
    output.targetTemperature = value;
  }
  if (raw.indoorTemp != null) output.indoorTemperature = number(raw.indoorTemp, "climate_indoor_temperature");
  if (raw.timestamp != null) {
    const seconds = integer(raw.timestamp, "climate_timestamp");
    if (seconds <= 0 || seconds * 1000 > ctx.now() + 300000) {
      throw errors.invalidResponse("climate_state_invalid");
    }
    output.observedAt = new Date(seconds * 1000).toISOString();
  }
  if (typeof raw.online === "boolean") output.online = raw.online;
  if (text(raw.errCode) && text(raw.errCode) !== "0") output.errorCode = "device_error";
  // electricAmount's remaining/cumulative semantics are not evidenced: omit it.
  if (Object.keys(output).length === 1) throw errors.invalidResponse("climate_state_invalid");
  return output;
}

export const climateDevices = undergraduateOnly(async (ctx, params = {}) => {
  let devices = await bindings(ctx);
  if (!devices.length && params.configure !== true) throw failure("configuration_required");
  if (params.configure === true) {
    devices = await configureBinding(ctx, devices);
  }
  return {
    bindingMode: "deviceCode",
    items: devices.map((device) => ({
      ...device,
      minTemperature: 18,
      maxTemperature: 32,
      modes: MODES,
      fanSpeeds: FANS,
      commands: ["power", "temperature", "mode", "fanSpeed", "verticalSwing", "turbo", "auxiliaryHeat"],
      modeDefaults: MODES.map((mode) => ({
        mode,
        targetTemperature: mode === "heat" ? 23 : mode === "cool" ? 26 : 25,
        fanSpeed: mode === "fan" ? "medium" : "auto",
        turbo: false,
        auxiliaryHeat: false,
        indoorClean: false,
        outdoorClean: false,
      })),
      powerOffClearsAuxiliaryHeat: true,
      powerOffClearsCleaning: true,
      fanSpeedClearsTurbo: true,
      turboUsesAutoFan: true,
    })),
  };
});
export const climateStatus = undergraduateOnly(async (ctx, params = {}) => {
  const device = await bound(ctx, params.deviceId);
  return status(ctx, device.deviceId);
});

function matchesExpectedSettings(observed, command, settings) {
  const primary = command === "temperature" ? "targetTemperature" : command;
  if (!observed || observed[primary] !== settings[primary]) return false;
  return Object.entries(settings).every(
    ([key, value]) => key === primary || observed[key] === undefined || observed[key] === value,
  );
}

export const climateCommand = undergraduateOnly(async (ctx, params = {}) => {
  const device = await bound(ctx, params.deviceId);
  const settings = params.settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings))
    throw new Error("climate_command_invalid");
  const mapping = {
    power: "switchStatus",
    mode: "runMode",
    fanSpeed: "windSpeed",
    targetTemperature: "tempSet",
    verticalSwing: "verticalSwing",
    turbo: "strongMode",
    auxiliaryHeat: "electricHeating",
    indoorClean: "indoorClean",
    outdoorClean: "outdoorClean",
  };
  const allowed = {
    power: ["power", "auxiliaryHeat", "indoorClean", "outdoorClean"],
    temperature: ["targetTemperature"],
    mode: ["mode", "targetTemperature", "fanSpeed", "turbo", "auxiliaryHeat", "indoorClean", "outdoorClean"],
    fanSpeed: ["fanSpeed", "turbo"],
    verticalSwing: ["verticalSwing"],
    turbo: ["turbo", "fanSpeed"],
    auxiliaryHeat: ["auxiliaryHeat"],
  }[params.command];
  if (
    !allowed ||
    !Object.keys(settings).length ||
    Object.keys(settings).some((key) => !allowed.includes(key))
  )
    throw new Error("climate_command_invalid");
  let expected;
  if (params.command === "mode") {
    const mode = settings.mode;
    expected = {
      mode,
      targetTemperature: mode === "heat" ? 23 : mode === "cool" ? 26 : 25,
      fanSpeed: mode === "fan" ? "medium" : "auto",
      turbo: false,
      auxiliaryHeat: false,
      indoorClean: false,
      outdoorClean: false,
    };
  } else if (params.command === "power") {
    expected = {
      power: settings.power,
      ...(settings.power === false ? { auxiliaryHeat: false, indoorClean: false, outdoorClean: false } : {}),
    };
  } else if (params.command === "fanSpeed") expected = { fanSpeed: settings.fanSpeed, turbo: false };
  else if (params.command === "turbo")
    expected = { turbo: settings.turbo, ...(settings.turbo === true ? { fanSpeed: "auto" } : {}) };
  else
    expected = {
      [params.command === "temperature" ? "targetTemperature" : params.command]:
        settings[params.command === "temperature" ? "targetTemperature" : params.command],
    };
  if (
    Object.keys(expected).length !== Object.keys(settings).length ||
    Object.entries(expected).some(([key, value]) => value === undefined || value !== settings[key])
  )
    throw new Error("climate_command_invalid");
  const payload = { imei: device.deviceId };
  for (const [key, value] of Object.entries(settings)) {
    if (key === "mode" || key === "fanSpeed") {
      const index = (key === "mode" ? MODES : FANS).indexOf(value);
      if (index < 0) throw new Error("climate_command_invalid");
      payload[mapping[key]] = key === "mode" || params.command === "fanSpeed" ? String(index) : index;
    } else if (key === "targetTemperature") {
      if (!Number.isInteger(value) || value < 18 || value > 32) throw new Error("climate_command_invalid");
      payload.tempSet = value;
      if (params.command === "mode") payload.tempView = value;
    } else {
      if (typeof value !== "boolean") throw new Error("climate_command_invalid");
      payload[mapping[key]] = value ? 1 : 0;
    }
  }
  const response = await ctx.fetch(`${ORIGIN}/api/device/direct/command`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify(payload),
    redirect: "error",
  });
  if (!response.ok)
    return {
      status:
        response.status >= 400 && response.status < 500 && response.status !== 408 ? "rejected" : "unknown",
    };
  const data = await response.json();
  if (data?.success === false) return { status: "rejected" };
  if (data?.success !== true) return { status: "unknown" };
  for (let attempt = 0; attempt < CONFIRMATION_READS; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, CONFIRMATION_INTERVAL_MS));
    }
    try {
      const observed = await status(ctx, device.deviceId);
      if (matchesExpectedSettings(observed, params.command, settings)) {
        return { status: "applied" };
      }
    } catch {
      // A failed state read never justifies resending the command; stop polling.
      break;
    }
  }
  return { status: "accepted" };
});
