/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */
import { errors } from "@elecon/sdk";

export const PHONE_DIRECTORY_ASSET = "data/phone_directory.json";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// Read-only public data loaded lazily from the signed package asset:
// no credentials, authentication, browser, or network.
export async function phoneDirectory(ctx, params = {}) {
  if (!isPlainObject(params) || Object.keys(params).length) {
    throw new Error("invalid_params");
  }
  let raw;
  try {
    raw = await ctx.assets.readJSON(PHONE_DIRECTORY_ASSET);
  } catch (error) {
    if (errors.isHostError(error) || error?.code === "asset_not_found") throw error;
    throw errors.invalidResponse("phone_directory_asset_invalid");
  }
  if (
    !isPlainObject(raw) ||
    typeof raw.sourceUrl !== "string" ||
    !raw.sourceUrl.trim() ||
    typeof raw.verifiedDate !== "string" ||
    !Array.isArray(raw.items) ||
    (raw.sources !== undefined && !Array.isArray(raw.sources))
  ) {
    throw errors.invalidResponse("phone_directory_asset_invalid");
  }
  const sources = raw.sources ?? [];
  const items = raw.items.map((entry) => {
    if (!isPlainObject(entry)) throw errors.invalidResponse("phone_directory_asset_invalid");
    const { source, ...rest } = entry;
    let sourceUrl;
    if (source === undefined) {
      sourceUrl = raw.sourceUrl;
    } else if (Number.isInteger(source) && source >= 0 && typeof sources[source] === "string" && sources[source]) {
      sourceUrl = sources[source];
    } else {
      throw errors.invalidResponse("phone_directory_asset_invalid");
    }
    return { ...rest, sourceUrl };
  });
  return {
    sourceUrl: raw.sourceUrl,
    verifiedDate: raw.verifiedDate,
    items,
  };
}
