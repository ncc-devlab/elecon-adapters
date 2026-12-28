/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

import { defineDataset, defineSetting } from "@elecon/sdk";

export const checkinPreferencesDataset = defineDataset({
  id: "checkin-preferences",
  kind: "storage",
  maxEntries: 8,
  maxBytes: 32768,
});

export const checkinDeviceCodeSetting = defineSetting({
  id: "checkinDeviceCode",
  dataset: checkinPreferencesDataset,
  key: "checkinDeviceCode",
  kind: "text",
  label: {
    zh: "签到设备码",
    en: "Attendance device code",
  },
  description: {
    zh: "签到使用的设备标识，与签到页同步；留空则自动生成。",
    en: "Device code used for check-ins, synced with the attendance page. Leave blank to auto-generate.",
  },
  maxBytes: 1024,
});

export const locationPreviewDataset = defineDataset({
  id: "location-preview",
  kind: "storage",
  maxEntries: 16,
  maxBytes: 8192,
});

export const commandDetailsDataset = defineDataset({
  id: "command-details",
  kind: "cache",
  ttlSeconds: 86400,
  maxEntries: 128,
  maxBytes: 524288,
});

export const chatEnrichmentDataset = defineDataset({
  id: "chat-enrichment",
  kind: "cache",
  ttlSeconds: 300,
  maxEntries: 128,
  maxBytes: 1048576,
});

export const imageLocatorsDataset = defineDataset({
  id: "image_locators",
  kind: "cache",
  ttlSeconds: 86400,
  maxEntries: 128,
  maxBytes: 524288,
});
