// Standard Web globals and @elecon/sdk errors in an ordinary ES module.
import { errors } from "@elecon/sdk";

export const SCHOOL_ORIGIN = "https://school.example";
const headers = new Headers({ accept: "application/json" });

export async function noticeList() {
  const request = new Request(`${SCHOOL_ORIGIN}/notices`, { headers });
  const response = await fetch(request);
  if (response.status >= 500) throw errors.unavailable();
  if (!response.ok) throw errors.business("notices_unavailable", "学校通知服务暂未开放");
  const data = await response.json();
  return { items: data.items.map(notice) };
}

// Private helpers need no capability, manifest entry or dedicated syntax.
function notice(item) {
  return { id: String(item.id), title: item.title, source: "Campus", category: "unknown" };
}
