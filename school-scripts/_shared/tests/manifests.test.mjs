import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compilePackageProject } from "@elecon/cli";

test("compiled university packages isolate public notices, service credentials and schedule settings", async () => {
  const schools = new Set();
  for (const project of ["fudan", "xjt", "thu"]) {
    const dir = fileURLToPath(new URL("../../" + project + "/", import.meta.url));
    const compiled = await compilePackageProject(dir);
    assert.equal(compiled.length, 2);
    for (const { source: { manifest }, permissions } of compiled) {
      const { accounts, network, capabilities, schoolId } = manifest;
      assert.ok(!schools.has(schoolId));
      schools.add(schoolId);
      assert.deepEqual(permissions, ["browser"]);
      assert.ok(network.origins.every(url => /^https:\/\/[a-z0-9.-]+\.edu\.cn$/.test(url)));
      const keys = new Map(accounts.map(({ id }) => [id, manifest.school.id + ".auth/" + id]));
      const find = id => capabilities.find(c => c.id === id);
      for (const name of ["notice.list", "notice.detail"]) {
        assert.equal(find(name).accountId, undefined);
        assert.deepEqual(find(name).credentials, []);
      }
      assert.deepEqual(find("account.session").credentials.toSorted(), [...keys.values()].sort());
      for (const capability of capabilities) {
        if (capability.id.startsWith("notice.") || capability.id === "account.session") continue;
        const account = manifest.school.id === "fudan" && capability.id === "grades.list" ? "grades" : "academic";
        assert.equal(capability.accountId, account);
        assert.deepEqual(capability.credentials, [keys.get(account)]);
        if (capability.dataAccess?.length) {
          assert.equal(capability.id, "schedule.week");
          assert.deepEqual(capability.dataAccess, ["schedule_prefs"]);
        }
      }
      const cards = new Set(manifest.cards.map(c => c.type));
      for (const [card, id] of [["grades", "grades.list"], ["schedule", "schedule.week"], ["exam", "exam.list"]]) {
        assert.equal(cards.has(card), Boolean(find(id)));
      }
    }
  }
  assert.deepEqual([...schools].sort(), ["fudan", "fudan_postgraduate", "thu", "thu_postgraduate", "xjtu", "xjtu_postgraduate"]);
});
