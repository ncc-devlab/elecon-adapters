// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// Hidden-field parsing shared by the protocol and saved-password login paths.
// Parsed in memory via host built-in `elecon:html`; nothing is rendered or evaluated.
import { loadHtml } from "elecon:html";
import { failure } from "./errors.js";

// Both transports classify only messages from IDS login error elements.
export const IDS_PASSWORD_REJECTED =
  /密码(?:有误|错误|不正确)|(?:用户名?|[账帐][号户])不存在|invalid username or password/i;
export const IDS_ACCOUNT_DISABLED =
  /[账帐][号户](?:已被|被|已)?(?:锁定|禁用|停用)|已冻结|禁止登录|登录失败次数过多|尝试次数过多|account disabled/i;

export function passwordFields(html) {
  const doc = loadHtml(html);
  let matches = doc.forms("form#pwdFromId");
  if (!matches.length) {
    // Mobile IDS serves two #loginFromId forms (SMS and password); only the
    // password form inside #pwdLoginDiv declares cllt="userNameLogin".
    matches = doc
      .forms("form#loginFromId")
      .filter((form) =>
        form.inputs.some(
          (node) =>
            node.tag === "input" &&
            node.type === "hidden" &&
            (node.id === "cllt" || node.name === "cllt") &&
            node.value === "userNameLogin",
        ),
      );
  }
  if (matches.length !== 1) throw failure("xidian_ids_form_invalid");
  const fields = matches[0].inputs.filter((node) => node.tag === "input" && node.type === "hidden");
  const selected = {};
  for (const name of ["pwdEncryptSalt", "lt", "execution"]) {
    const found = fields.filter((node) => node.id === name || node.name === name);
    const value = found.length === 1 && found[0].node.hasAttr("value") ? found[0].value : null;
    if (typeof value !== "string" || (name !== "lt" && !value.trim()))
      throw failure("xidian_ids_form_invalid");
    selected[name] = value;
  }
  return selected;
}

export function continuation(html) {
  const matches = loadHtml(html).forms("form#continue");
  if (!matches.length) return null;
  if (matches.length !== 1) throw failure("xidian_ids_continue_invalid");
  const fields = {};
  for (const node of matches[0].inputs) {
    if (node.tag !== "input") continue;
    if (!node.name || Object.hasOwn(fields, node.name)) throw failure("xidian_ids_continue_invalid");
    fields[node.name] = node.value;
  }
  if (!Object.keys(fields).length) throw failure("xidian_ids_continue_invalid");
  return fields;
}
