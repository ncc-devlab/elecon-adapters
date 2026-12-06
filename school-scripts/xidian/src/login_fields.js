// 🔒 Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0
// Hidden-field parsing shared by the protocol and saved-password login paths.
// Only the school's own login document is parsed; this deliberately uses a
// bounded tag scanner instead of a DOM so it also runs in the dependency-free
// HTTP login path. Nothing here is rendered or evaluated.
import { failure } from "./errors.js";

// Both transports classify only messages from IDS login error elements.
export const IDS_PASSWORD_REJECTED =
  /密码(?:有误|错误|不正确)|(?:用户名?|[账帐][号户])不存在|invalid username or password/i;
export const IDS_ACCOUNT_DISABLED =
  /[账帐][号户](?:已被|被|已)?(?:锁定|禁用|停用)|已冻结|禁止登录|登录失败次数过多|尝试次数过多|account disabled/i;

const ATTRIBUTE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const FORM = /<form\b[^>]*>[\s\S]*?<\/form\s*>/gi;
const INPUT = /<input\b[^>]*>/gi;

function attributes(tag) {
  const result = Object.create(null);
  ATTRIBUTE.lastIndex = 0;
  for (;;) {
    const match = ATTRIBUTE.exec(tag);
    if (!match) break;
    const name = match[1].toLowerCase();
    if (name === "input" || name === "form" || name === "/") continue;
    result[name] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return result;
}

function forms(html, id) {
  const matches = [];
  FORM.lastIndex = 0;
  for (;;) {
    const match = FORM.exec(html);
    if (!match) break;
    const open = match[0].slice(0, match[0].indexOf(">") + 1);
    if (attributes(open).id === id) matches.push(match[0]);
  }
  return matches;
}

function inputs(markup) {
  const result = [];
  INPUT.lastIndex = 0;
  for (;;) {
    const match = INPUT.exec(markup);
    if (!match) break;
    result.push(attributes(match[0]));
  }
  return result;
}

export function passwordFields(html) {
  const matches = forms(html, "pwdFromId");
  if (matches.length !== 1) throw failure("xidian_ids_form_invalid");
  const fields = inputs(matches[0]).filter((node) => node.type?.toLowerCase() === "hidden");
  const selected = {};
  for (const name of ["pwdEncryptSalt", "lt", "execution"]) {
    const found = fields.filter((node) => node.id === name || node.name === name);
    const value = found.length === 1 ? found[0].value : null;
    if (typeof value !== "string" || (name !== "lt" && !value.trim()))
      throw failure("xidian_ids_form_invalid");
    selected[name] = value;
  }
  return selected;
}

export function continuation(html) {
  const matches = forms(html, "continue");
  if (!matches.length) return null;
  if (matches.length !== 1) throw failure("xidian_ids_continue_invalid");
  const fields = {};
  for (const node of inputs(matches[0])) {
    if (!node.name || Object.hasOwn(fields, node.name)) throw failure("xidian_ids_continue_invalid");
    fields[node.name] = node.value ?? "";
  }
  if (!Object.keys(fields).length) throw failure("xidian_ids_continue_invalid");
  return fields;
}
