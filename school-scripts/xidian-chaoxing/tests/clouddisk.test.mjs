import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  computeChaoxingCrc,
  normalizeCloudItem,
  normalizeTransferUrl,
  parsePanJson,
  quoteUnsafeJsonIntegers,
  runCloudDiskPageAction,
  runCloudDiskPageQuery,
  sanitizeRemoteFilename,
} from "../src/clouddisk.js";
import { chaoxingPageAction } from "../src/page_dispatch.js";

function makeResponse(body, { status = 200, url = "https://pan-yz.chaoxing.com/", headers = {} } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    url,
    headers: {
      get: (name) => headers[name.toLowerCase()] ?? null,
      getSetCookie: () => [],
      raw: () => headers,
    },
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

function makeCtx(fetchHandler, extras = {}) {
  const creds = new Map([
    [
      "xidian.services/chaoxing",
      {
        value: JSON.stringify({
          version: 1,
          serviceId: "chaoxing",
          accountId: "100001",
          accountLabel: "Synthetic User",
          cookies: [
            {
              name: "_uid",
              value: "100001",
              domain: "chaoxing.com",
              path: "/",
              expiresDate: null,
            },
            {
              name: "uf",
              value: "synthetic_cookie_val",
              domain: "chaoxing.com",
              path: "/",
              expiresDate: null,
            },
          ],
        }),
      },
    ],
  ]);
  const calls = [];
  const ctx = {
    now: () => 1760000000000,
    log() {},
    credentials: {
      async get(key, opts) {
        return creds.get(`${opts?.namespace ?? "default"}/${key}`) ?? null;
      },
      async set(key, value, opts) {
        creds.set(`${opts?.namespace ?? "default"}/${key}`, { value });
      },
      async delete(key, opts) {
        creds.delete(`${opts?.namespace ?? "default"}/${key}`);
      },
    },
    async fetch(url, init = {}) {
      calls.push({ url, init });
      if (url === "https://learn.chaoxing.com/apis/user/getUserImToken") {
        return makeResponse({
          msg: {
            puid: 100001,
            uid: 200002,
            fid: 3003,
            name: "Synthetic User",
            hxToken: "synthetic",
          },
        });
      }
      return fetchHandler(url, init);
    },
    ...extras,
  };
  return { ctx, calls };
}

test("normalizeCloudItem preserves both resid and objectId across field casing variants", () => {
  const file = normalizeCloudItem({
    resIdStr: "88001",
    objectid: "obj_abc123",
    filename: "slides.PDF",
    isfile: 1,
    size: "20480",
    modifyDate: 1760000000,
  });
  assert.deepEqual(file, {
    resid: "88001",
    objectId: "obj_abc123",
    name: "slides.PDF",
    isFolder: false,
    size: 20480,
    suffix: "pdf",
    modifiedAt: new Date(1760000000 * 1000).toISOString(),
    forbidDownload: false,
    parentId: "",
  });

  const folder = normalizeCloudItem({
    id: "99001",
    name: "课程资料",
    isfile: false,
    pntid: "0",
  });
  assert.equal(folder.isFolder, true);
  assert.equal(folder.resid, "99001");
  assert.equal(folder.objectId, "");
  assert.equal(folder.size, 0);
});

test("normalizeTransferUrl upgrades Chaoxing/Cldisk HTTP links to HTTPS and rejects foreign hosts", () => {
  assert.equal(
    normalizeTransferUrl("http://d0.ananas.chaoxing.com/download/obj1?at_=1"),
    "https://d0.ananas.chaoxing.com/download/obj1?at_=1",
  );
  assert.equal(
    normalizeTransferUrl("http://pan-yz.cldisk.com/file/obj2"),
    "https://pan-yz.cldisk.com/file/obj2",
  );
  assert.equal(normalizeTransferUrl("https://evil.example.com/file"), null);
  assert.equal(normalizeTransferUrl("javascript:alert(1)"), null);
});

test("page.query lists files with capacity, retries once on expired token, searches, and lists recycle bin", async () => {
  let tokenCount = 0;
  let listCalls = 0;
  const { ctx } = makeCtx((url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/token/uservalid") {
      tokenCount++;
      return makeResponse({ result: true, _token: `tok_${tokenCount}` });
    }
    if (parsed.pathname === "/api/info") {
      return makeResponse({
        code: 0,
        result: true,
        data: { usedsize: 512000, disksize: 10737418240, root: "1001" },
      });
    }
    if (parsed.pathname === "/api/getMyDirAndFiles") {
      listCalls++;
      if (listCalls === 1) {
        return makeResponse({ result: false, msg: "token失效" });
      }
      assert.equal(parsed.searchParams.get("_token"), "tok_2");
      return makeResponse({
        result: true,
        totalCount: 2,
        data: [
          { resid: "2002", objectId: "obj_2", name: "notes.pdf", isfile: true, size: 4096 },
          { resid: "2001", name: "作业", isfile: false },
        ],
      });
    }
    if (parsed.pathname === "/api/searchByName") {
      assert.equal(parsed.searchParams.get("kw"), "notes");
      return makeResponse({
        result: true,
        totalCount: 1,
        data: [{ resid: "2002", objectId: "obj_2", name: "notes.pdf", isfile: true, size: 4096 }],
      });
    }
    if (parsed.pathname === "/api/recyclebin/list") {
      return makeResponse({
        result: true,
        totalCount: 1,
        data: [{ resid: "3001", name: "old.docx", isfile: true, size: 1200 }],
      });
    }
    throw new Error(`unexpected url: ${url}`);
  });

  const listed = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.list",
    input: JSON.stringify({ fldid: "", page: 1, size: 50, includeInfo: true }),
  });
  assert.equal(tokenCount, 2);
  assert.deepEqual(listed.data.capacity, {
    usedBytes: 512000,
    totalBytes: 10737418240,
    rootId: "1001",
  });
  // Folders are sorted ahead of files.
  assert.equal(listed.data.items[0].name, "作业");
  assert.equal(listed.data.items[0].isFolder, true);
  assert.equal(listed.data.items[1].resid, "2002");
  assert.equal(listed.data.items[1].objectId, "obj_2");

  const searched = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.search",
    input: JSON.stringify({ kw: "notes" }),
  });
  assert.equal(searched.data.items.length, 1);

  const recycle = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.recycle.list",
    input: JSON.stringify({ page: 1, size: 20 }),
  });
  assert.equal(recycle.data.items[0].resid, "3001");
});

test("page.action performs mkdir, rename, move, delete, recycle operations, upload, download refresh, and preview", async () => {
  let downloadAttempts = 0;
  const uploadCalls = [];
  const downloadCalls = [];
  const browserCalls = [];
  const { ctx, calls } = makeCtx(
    (url, init) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/token/uservalid") {
        return makeResponse({ result: true, _token: "tok_act" });
      }
      if (parsed.pathname === "/api/newfld") {
        assert.equal(init.method, "POST");
        assert.match(init.body, /name=%E6%96%B0%E7%9B%AE%E5%BD%95/);
        return makeResponse({ result: true, data: { resid: "5001", name: "新目录", isfile: false } });
      }
      if (parsed.pathname === "/api/rename") {
        assert.equal(init.method, "POST");
        return makeResponse({ result: true });
      }
      if (parsed.pathname === "/api/move") {
        assert.equal(parsed.searchParams.get("fldid"), "5001");
        assert.equal(parsed.searchParams.get("resids"), "2002");
        return makeResponse({ result: true });
      }
      if (parsed.pathname === "/api/delete") {
        assert.equal(parsed.searchParams.get("resids"), "2002");
        return makeResponse({ result: true });
      }
      if (parsed.pathname === "/api/recyclebin/restore") {
        return makeResponse({ result: true });
      }
      if (parsed.pathname === "/api/recyclebin/delres") {
        return makeResponse({ result: true });
      }
      if (parsed.pathname === "/api/recyclebin/empty") {
        return makeResponse({ result: true });
      }
      if (parsed.pathname === "/api/getDownloadUrl") {
        return makeResponse({
          result: true,
          url: "http://d0.ananas.chaoxing.com/download/stale_signed",
        });
      }
      if (parsed.pathname === "/api/extfilesInfo") {
        return makeResponse({
          result: true,
          data: [{ objectid: "obj_9", download: "https://d0.ananas.chaoxing.com/download/fresh_signed" }],
        });
      }
      throw new Error(`unexpected url: ${url}`);
    },
    {
      ui: {
        async pickFile() {
          return {
            handleId: "f1",
            name: "lab1.pdf",
            size: 1024,
            mimeType: "application/pdf",
          };
        },
      },
      files: {
        async uploadMultipart(req) {
          uploadCalls.push(req);
          return makeResponse({
            result: true,
            data: { resid: "7001", objectId: "obj_7001", name: "lab1.pdf", size: 1024, isfile: true },
          });
        },
        async downloadFile(req) {
          downloadCalls.push(req);
          downloadAttempts++;
          if (downloadAttempts === 1) {
            return {
              saved: false,
              status: 403,
              bytes: 0,
              filename: req.filename,
              mimeType: "application/pdf",
            };
          }
          return {
            saved: true,
            status: 200,
            bytes: 4096,
            filename: req.filename,
            mimeType: "application/pdf",
          };
        },
      },
      browser: {
        async setCookies(url, cookies) {
          browserCalls.push({ op: "setCookies", url, count: cookies.length });
        },
        async interact(opts) {
          browserCalls.push({ op: "interact", url: opts.url, title: opts.title });
          return { status: "closed", value: null, cookies: [] };
        },
      },
    },
  );

  const mkdirRes = await chaoxingPageAction(ctx, {
    action: "clouddisk.mkdir",
    input: JSON.stringify({ name: "新目录", pntid: "0" }),
  });
  assert.equal(mkdirRes.status, "succeeded");
  assert.equal(mkdirRes.referenceId, "5001");

  const renameRes = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.rename",
    input: JSON.stringify({ resid: "2002", name: "notes-v2.pdf" }),
  });
  assert.equal(renameRes.status, "succeeded");

  const moveRes = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.move",
    input: JSON.stringify({ resids: ["2002"], targetFldId: "5001" }),
  });
  assert.equal(moveRes.status, "succeeded");

  const deleteRes = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.delete",
    input: JSON.stringify({ resids: ["2002"] }),
  });
  assert.equal(deleteRes.status, "succeeded");

  assert.equal(
    (
      await runCloudDiskPageAction(ctx, {
        action: "clouddisk.recycle.restore",
        input: JSON.stringify({ resids: ["2002"] }),
      })
    ).status,
    "succeeded",
  );
  assert.equal(
    (
      await runCloudDiskPageAction(ctx, {
        action: "clouddisk.recycle.delete",
        input: JSON.stringify({ resids: ["2002"] }),
      })
    ).status,
    "succeeded",
  );
  assert.equal(
    (await runCloudDiskPageAction(ctx, { action: "clouddisk.recycle.empty", input: "{}" })).status,
    "succeeded",
  );

  const uploadRes = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.upload",
    input: JSON.stringify({ fldid: "5001" }),
  });
  assert.equal(uploadRes.status, "succeeded");
  assert.equal(uploadRes.referenceId, "7001");
  assert.equal(uploadRes.data.file.objectId, "obj_7001");
  assert.equal(uploadCalls.length, 1);
  const parsedUploadUrl = new URL(uploadCalls[0].url);
  assert.equal(parsedUploadUrl.pathname, "/upload/uploadfile");
  assert.deepEqual([...parsedUploadUrl.searchParams.keys()], ["_token"]);
  assert.equal(parsedUploadUrl.searchParams.get("_token"), "tok_act");
  assert.deepEqual(uploadCalls[0].fields, { fldid: "5001", puid: "100001" });
  assert.match(uploadCalls[0].headers.Cookie, /_uid=100001/);

  const dlRes = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.download",
    input: JSON.stringify({ resid: "2002", objectId: "obj_9", name: "notes.pdf" }),
  });
  assert.equal(dlRes.status, "succeeded");
  assert.equal(dlRes.data.bytes, 4096);
  assert.equal(downloadCalls.length, 2);
  assert.equal(downloadCalls[0].url, "https://d0.ananas.chaoxing.com/download/stale_signed");
  assert.equal(downloadCalls[1].url, "https://d0.ananas.chaoxing.com/download/fresh_signed");

  const previewRes = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.preview",
    input: JSON.stringify({ objectId: "obj_9", name: "notes.pdf" }),
  });
  assert.equal(previewRes.status, "succeeded");
  assert.ok(browserCalls.some((c) => c.op === "interact" && c.url.includes("objectshowpreview.html")));

  const unknownRes = await chaoxingPageAction(ctx, { action: "other.unknown", input: "{}" });
  assert.equal(unknownRes.status, "unsupported");
  assert.ok(calls.length > 0);
});

test("quoteUnsafeJsonIntegers and parsePanJson preserve 64-bit Chaoxing IDs without corrupting safe numbers or strings", () => {
  const raw =
    '{"result":true,"curDir":9876543210987654321,"safeMax":9007199254740991,"overMax":9007199254740992,' +
    '"neg":-1234567890123456789,"ratio":123456789012345678.5,"ts":1760000000123,' +
    '"text":"keep 1234567890123456789 and \\"escaped\\" 9999999999999999999",' +
    '"arr":[1234567890123456789,42],"data":[{"resid":1234567890123456789,"size":2048}]}';
  const parsed = parsePanJson(raw);
  assert.equal(parsed.curDir, "9876543210987654321");
  assert.equal(parsed.safeMax, 9007199254740991);
  assert.equal(parsed.overMax, "9007199254740992");
  assert.equal(parsed.neg, "-1234567890123456789");
  assert.equal(typeof parsed.ratio, "number");
  assert.equal(parsed.ts, 1760000000123);
  assert.equal(parsed.text, 'keep 1234567890123456789 and "escaped" 9999999999999999999');
  assert.deepEqual(parsed.arr, ["1234567890123456789", 42]);
  assert.equal(parsed.data[0].resid, "1234567890123456789");
  assert.equal(parsed.data[0].size, 2048);
  assert.equal(quoteUnsafeJsonIntegers('{"ok":true}'), '{"ok":true}');
});

test("normalizeCloudItem prefers residstr over rounded numeric resid and extracts shared RW folder metadata", () => {
  const folder = normalizeCloudItem({
    resid: 1234567890123456800,
    residstr: "1234567890123456789",
    name: "实验报告",
    isfile: false,
    restype: "RES_TYPE_YUNPAN_FOLDER",
  });
  assert.equal(folder.resid, "1234567890123456789");
  assert.equal(folder.isFolder, true);
  assert.equal("shareId" in folder, false);

  const shared = normalizeCloudItem({
    resid: "9007199254740993101",
    name: "课程共享",
    isfile: false,
    restype: "RES_TYPE_YUNPAN_SHARED_RWFOLDER",
    shareInfo: { shareid: "9007199254740993201", owner: "200009", type: "SHARE_FOLDER_RW" },
  });
  assert.equal(shared.shareId, "9007199254740993201");
  assert.equal(shared.shareOwner, "200009");

  const linkSharedPersonal = normalizeCloudItem({
    resid: "9007199254740993102",
    name: "个人分享链接目录",
    isfile: false,
    restype: "RES_TYPE_YUNPAN_FOLDER",
    shareInfo: { shareid: "445566", owner: "100001", type: "SHARE_APP" },
  });
  assert.equal("shareId" in linkSharedPersonal, false);
});

test("computeChaoxingCrc matches Chaoxing APK MD5-variant for <=1 MiB and >1 MiB files", async () => {
  const small = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x2d, 0x43, 0x58]);
  const expectedSmall = createHash("md5")
    .update(small)
    .update(Buffer.from(small.byteLength.toString(16), "utf8"))
    .digest("hex");
  const smallCrc = await computeChaoxingCrc(
    {
      files: {
        async readSlice(handleId, { offset, length }) {
          assert.equal(handleId, "f1");
          return small.subarray(offset, offset + length);
        },
      },
    },
    "f1",
    small.byteLength,
  );
  assert.equal(smallCrc, expectedSmall);

  const largeSize = 1024 * 1024 + 257;
  const large = new Uint8Array(largeSize);
  for (let i = 0; i < largeSize; i++) large[i] = (i * 31 + 7) & 0xff;
  const sliceCalls = [];
  const largeCrc = await computeChaoxingCrc(
    {
      files: {
        async readSlice(_handleId, req) {
          sliceCalls.push(req);
          return large.subarray(req.offset, req.offset + req.length);
        },
      },
    },
    "f2",
    largeSize,
  );
  assert.deepEqual(sliceCalls, [
    { offset: 0, length: 512 * 1024 },
    { offset: largeSize - 512 * 1024, length: 512 * 1024 },
  ]);
  const expectedLarge = createHash("md5")
    .update(large.subarray(0, 512 * 1024))
    .update(large.subarray(largeSize - 512 * 1024))
    .update(Buffer.from(largeSize.toString(16), "utf8"))
    .digest("hex");
  assert.equal(largeCrc, expectedLarge);
});

test("64-bit folder navigation, virtual shared root (-1000), and shared folder APIs work end-to-end", async () => {
  const seen = [];
  const { ctx } = makeCtx(
    (url, init) => {
      const parsed = new URL(url);
      seen.push({
        path: parsed.pathname,
        query: Object.fromEntries(parsed.searchParams),
        method: init.method,
      });
      if (parsed.pathname === "/api/token/uservalid") {
        return makeResponse({ result: true, _token: "tok_64" });
      }
      if (parsed.pathname === "/api/getMyDirAndFiles" && parsed.searchParams.get("fldid") === "") {
        return makeResponse(
          '{"result":true,"curDir":9876543210987654321,"shareCount":1,"data":[' +
            '{"resid":1234567890123456789,"name":"大数目录","isfile":false}' +
            "]}",
        );
      }
      if (
        parsed.pathname === "/api/getMyDirAndFiles" &&
        parsed.searchParams.get("fldid") === "1234567890123456789"
      ) {
        return makeResponse(
          '{"result":true,"data":[{"resid":1234567890123456795,"objectId":"obj_sub","name":"inside.pdf","isfile":true,"size":512}]}',
        );
      }
      if (parsed.pathname === "/api/getSharedDirAndFiles") {
        assert.equal(parsed.searchParams.get("fldid"), "0");
        return makeResponse(
          '{"result":true,"data":[{"resid":5555555555555555551,"name":"团队共享","isfile":false,' +
            '"restype":"RES_TYPE_YUNPAN_SHARED_RWFOLDER",' +
            '"shareInfo":{"shareid":7777777777777777771,"owner":"300001","type":"SHARE_FOLDER_RW"}}]}',
        );
      }
      if (parsed.pathname === "/api/share/content") {
        assert.equal(parsed.searchParams.get("shareid"), "7777777777777777771");
        assert.equal(parsed.searchParams.get("fldid"), "5555555555555555551");
        assert.equal(parsed.searchParams.get("showCollect"), "1");
        return makeResponse(
          '{"result":true,"shareInfo":{"owner":"300001"},"data":[' +
            '{"resid":5555555555555555559,"name":"子共享目录","isfile":false},' +
            '{"resid":5555555555555555560,"objectId":"obj_sh","name":"guide.pdf","isfile":true,"size":800}' +
            "]}",
        );
      }
      if (parsed.pathname === "/api/share/newfld") {
        assert.match(init.body, /shareid=7777777777777777771/);
        assert.match(init.body, /fldid=5555555555555555551/);
        return makeResponse(
          '{"result":true,"data":{"resid":5555555555555555570,"name":"新建共享子目录","isfile":false}}',
        );
      }
      if (parsed.pathname === "/api/share/downloadUrl") {
        assert.equal(parsed.searchParams.get("sarepuid"), "300001");
        assert.equal(parsed.searchParams.get("fleid"), "5555555555555555560");
        return makeResponse({ result: true, url: "https://d0.ananas.chaoxing.com/download/shared_doc" });
      }
      throw new Error(`unexpected url: ${url}`);
    },
    {
      files: {
        async downloadFile(req) {
          assert.equal(req.url, "https://d0.ananas.chaoxing.com/download/shared_doc");
          return {
            saved: true,
            status: 200,
            bytes: 800,
            filename: req.filename,
            mimeType: "application/pdf",
          };
        },
      },
    },
  );

  const root = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.list",
    input: JSON.stringify({ fldid: "", page: 1, size: 50 }),
  });
  assert.equal(root.data.curDir, "9876543210987654321");
  assert.equal(root.data.items[0].resid, "-1000");
  assert.equal(root.data.items[0].isSharedRoot, true);
  assert.equal(root.data.items[1].resid, "1234567890123456789");

  const sub = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.list",
    input: JSON.stringify({ fldid: root.data.items[1].resid, page: 1, size: 50 }),
  });
  assert.equal(sub.data.items[0].resid, "1234567890123456795");

  const sharedRoot = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.list",
    input: JSON.stringify({ fldid: "-1000", page: 1, size: 50 }),
  });
  assert.equal(sharedRoot.data.items[0].resid, "5555555555555555551");
  assert.equal(sharedRoot.data.items[0].shareId, "7777777777777777771");
  assert.equal(sharedRoot.data.items[0].shareOwner, "300001");

  const sharedContent = await runCloudDiskPageQuery(ctx, {
    query: "clouddisk.list",
    input: JSON.stringify({
      fldid: sharedRoot.data.items[0].resid,
      shareId: sharedRoot.data.items[0].shareId,
      page: 1,
      size: 50,
    }),
  });
  assert.equal(sharedContent.data.items[0].resid, "5555555555555555559");
  assert.equal(sharedContent.data.items[0].shareId, "7777777777777777771");
  assert.equal(sharedContent.data.items[0].shareOwner, "300001");

  const mkdirShared = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.mkdir",
    input: JSON.stringify({
      name: "新建共享子目录",
      pntid: "5555555555555555551",
      shareId: "7777777777777777771",
    }),
  });
  assert.equal(mkdirShared.status, "succeeded");
  assert.equal(mkdirShared.referenceId, "5555555555555555570");

  const dlShared = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.download",
    input: JSON.stringify({
      resid: "5555555555555555560",
      objectId: "obj_sh",
      name: "guide.pdf",
      shareId: "7777777777777777771",
      shareOwner: "300001",
    }),
  });
  assert.equal(dlShared.status, "succeeded");
  assert.ok(seen.length > 0);
});

test("clouddisk.upload fetches fresh token post-picker, supports CRC fast-upload, resolves root fldid, and handles shared/error paths", async () => {
  const events = [];
  const fileBytes = new TextEncoder().encode("synthetic-upload-body");
  let crcExists = true;
  let uploadStatus = 200;
  let uploadBody =
    '{"result":true,"data":{"resid":8888888888888888881,"objectId":"obj_up","name":"report.pdf","size":21,"isfile":true}}';
  const uploadRequests = [];

  const { ctx } = makeCtx(
    (url, init) => {
      const parsed = new URL(url);
      events.push(`http:${parsed.pathname}`);
      if (parsed.pathname === "/api/token/uservalid") {
        return makeResponse({ result: true, _token: "tok_fresh" });
      }
      if (parsed.pathname === "/api/getMyDirAndFiles") {
        return makeResponse('{"result":true,"curDir":9007199254740993301,"data":[]}');
      }
      if (parsed.pathname === "/api/crcStorageStatus") {
        return makeResponse({ result: true, exist: crcExists });
      }
      if (parsed.pathname === "/api/newfle") {
        assert.equal(init.method, "POST");
        assert.match(init.body, /fldid=9007199254740993301/);
        assert.match(init.body, /fndest=report.pdf/);
        return makeResponse(
          '{"result":true,"data":{"resid":8888888888888888882,"objectId":"obj_fast","name":"report.pdf","size":21,"isfile":true}}',
        );
      }
      throw new Error(`unexpected url: ${url}`);
    },
    {
      ui: {
        async pickFile() {
          events.push("pickFile");
          return {
            handleId: "f1",
            name: "report.pdf",
            size: fileBytes.byteLength,
            mimeType: "application/octet-stream",
          };
        },
      },
      files: {
        async readSlice(_handleId, { offset, length }) {
          return fileBytes.subarray(offset, offset + length);
        },
        async uploadMultipart(req) {
          events.push(`upload:${new URL(req.url).pathname}`);
          uploadRequests.push(req);
          return makeResponse(uploadBody, { status: uploadStatus });
        },
      },
    },
  );

  // 1. Root upload -> fast-upload via /api/newfle, token fetched AFTER pickFile.
  const fast = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.upload",
    input: JSON.stringify({ fldid: "" }),
  });
  assert.equal(fast.status, "succeeded");
  assert.equal(fast.referenceId, "8888888888888888882");
  assert.equal(fast.data.fastUploaded, true);
  assert.equal(uploadRequests.length, 0);
  assert.ok(events.indexOf("pickFile") < events.indexOf("http:/api/token/uservalid"));

  // 2. CRC miss inside shared folder -> multipart POST /upload/share?_token=... with inferred PDF MIME.
  crcExists = false;
  const sharedUpload = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.upload",
    input: JSON.stringify({ fldid: "5555555555555555551", shareId: "7777777777777777771" }),
  });
  assert.equal(sharedUpload.status, "succeeded");
  assert.equal(sharedUpload.referenceId, "8888888888888888881");
  assert.equal(uploadRequests.length, 1);
  const sharedUrl = new URL(uploadRequests[0].url);
  assert.equal(sharedUrl.pathname, "/upload/share");
  assert.deepEqual([...sharedUrl.searchParams.keys()], ["_token"]);
  assert.deepEqual(uploadRequests[0].fields, {
    fldid: "5555555555555555551",
    puid: "100001",
    shareid: "7777777777777777771",
  });
  assert.equal(uploadRequests[0].contentType, "application/pdf");

  // 3. Server HTTP 400 error message surfaces cleanly in rejected payload.
  uploadStatus = 400;
  uploadBody = '{"result":false,"msg":"目录不存在"}';
  const failed = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.upload",
    input: JSON.stringify({ fldid: "5001" }),
  });
  assert.equal(failed.status, "rejected");
  assert.equal(failed.reason, "upload_failed");
  assert.equal(failed.data.msg, "目录不存在");

  // 4. Virtual shared root rejects direct upload.
  const rejectedRoot = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.upload",
    input: JSON.stringify({ fldid: "-1000" }),
  });
  assert.equal(rejectedRoot.status, "rejected");
});

test("Android WebView pathKnown=false browser-login cookies still authenticate pan-yz API, upload, and preview", async () => {
  const capturedCookies = [
    {
      name: "_uid",
      value: "100001",
      domain: "learn.chaoxing.com",
      hostOnly: true,
      path: "/apis/user/getUserImToken",
      pathKnown: false,
      capturedUrl: "https://learn.chaoxing.com/apis/user/getUserImToken",
    },
    {
      name: "_uid",
      value: "100001",
      domain: "pan-yz.chaoxing.com",
      hostOnly: true,
      path: "/api/token/uservalid",
      pathKnown: false,
      capturedUrl: "https://pan-yz.chaoxing.com/api/token/uservalid",
    },
    {
      name: "uf",
      value: "webview_cookie",
      domain: "pan-yz.chaoxing.com",
      hostOnly: true,
      path: "/api/token/uservalid",
      pathKnown: false,
      capturedUrl: "https://pan-yz.chaoxing.com/api/token/uservalid",
    },
  ];
  const creds = new Map([
    [
      "xidian.services/chaoxing",
      {
        value: JSON.stringify({
          version: 1,
          serviceId: "chaoxing",
          accountId: "100001",
          accountLabel: "Android WebView User",
          cookies: capturedCookies,
        }),
      },
    ],
  ]);
  const seenCookies = [];
  const previewCookies = [];
  const ctx = {
    now: () => 1760000000000,
    log() {},
    credentials: {
      async get(key, opts) {
        return creds.get(`${opts?.namespace ?? "default"}/${key}`) ?? null;
      },
      async set(key, value, opts) {
        creds.set(`${opts?.namespace ?? "default"}/${key}`, { value });
      },
      async delete(key, opts) {
        creds.delete(`${opts?.namespace ?? "default"}/${key}`);
      },
    },
    async fetch(url, init = {}) {
      const parsed = new URL(url);
      if (url === "https://learn.chaoxing.com/apis/user/getUserImToken") {
        return makeResponse({
          msg: { puid: 100001, uid: 200002, fid: 3003, name: "Android WebView User", hxToken: "hx" },
        });
      }
      seenCookies.push({ path: parsed.pathname, cookie: init.headers?.Cookie || "" });
      if (parsed.pathname === "/api/token/uservalid") {
        return makeResponse({ result: true, _token: "tok_wv" });
      }
      if (parsed.pathname === "/api/getMyDirAndFiles") {
        return makeResponse({ result: true, data: [] });
      }
      throw new Error(`unexpected url: ${url}`);
    },
    ui: {
      async pickFile() {
        return { handleId: "f1", name: "a.txt", size: 4, mimeType: "text/plain" };
      },
    },
    files: {
      async uploadMultipart(req) {
        seenCookies.push({ path: new URL(req.url).pathname, cookie: req.headers.Cookie || "" });
        return makeResponse({ result: true, data: { resid: "901", name: "a.txt", size: 4, isfile: true } });
      },
    },
    browser: {
      async setCookies(url, cookies) {
        previewCookies.push({ url, cookies });
      },
      async interact() {
        return { status: "closed", value: null, cookies: [] };
      },
    },
  };

  await runCloudDiskPageQuery(ctx, { query: "clouddisk.list", input: JSON.stringify({ fldid: "" }) });
  const up = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.upload",
    input: JSON.stringify({ fldid: "10" }),
  });
  assert.equal(up.status, "succeeded");
  const pv = await runCloudDiskPageAction(ctx, {
    action: "clouddisk.preview",
    input: JSON.stringify({ objectId: "obj_1", name: "a.txt" }),
  });
  assert.equal(pv.status, "succeeded");

  const listCookie = seenCookies.find((entry) => entry.path === "/api/getMyDirAndFiles")?.cookie;
  const uploadCookie = seenCookies.find((entry) => entry.path === "/upload/uploadfile")?.cookie;
  assert.match(listCookie, /uf=webview_cookie/);
  assert.match(uploadCookie, /uf=webview_cookie/);
  assert.equal(previewCookies.length, 1);
  assert.ok(previewCookies[0].cookies.some((c) => c.name === "uf" && c.path === "/"));
});

test("sanitizeRemoteFilename cleans slashes and truncates >128-char remote names while keeping extension", () => {
  const longName = `${"a".repeat(160)}/sub\\notes.pdf`;
  const cleaned = sanitizeRemoteFilename(longName);
  assert.ok(cleaned.length <= 128);
  assert.ok(cleaned.endsWith(".pdf"));
  assert.ok(!/[/\\]/.test(cleaned));
  assert.equal(sanitizeRemoteFilename("   ", "fallback.bin"), "fallback.bin");
});

test("upload does not replay multipart upload when newfle write outcome is unknown or cancelled", async () => {
  let multipartCalls = 0;
  const { ctx } = makeCtx(
    async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/token/uservalid") {
        return makeResponse({ result: true, _token: "tok_fast" });
      }
      if (parsed.pathname === "/api/crcStorageStatus") {
        return makeResponse({ result: true, exist: true });
      }
      if (parsed.pathname === "/api/newfle") {
        throw Object.assign(new Error("request_timeout"), { code: "request_timeout" });
      }
      throw new Error(`unexpected url: ${url}`);
    },
    {
      ui: {
        async pickFile() {
          return { handleId: "f_fast", name: "slides.pdf", size: 8, mimeType: "application/pdf" };
        },
      },
      files: {
        async readSlice() {
          return new Uint8Array(8);
        },
        async uploadMultipart() {
          multipartCalls++;
          return makeResponse({ result: true, data: { resid: "1" } });
        },
      },
    },
  );

  await assert.rejects(
    runCloudDiskPageAction(ctx, { action: "clouddisk.upload", input: JSON.stringify({ fldid: "10" }) }),
    (error) => error?.code === "request_timeout",
  );
  assert.equal(multipartCalls, 0);
});

test("302 login redirect maps to authentication_required and long remote filenames download cleanly", async () => {
  const { ctx: redirectCtx } = makeCtx(async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/token/uservalid") {
      return makeResponse("", {
        status: 302,
        headers: { location: "https://passport2.chaoxing.com/login?fid=3003" },
      });
    }
    throw new Error(`unexpected url: ${url}`);
  });
  await assert.rejects(
    runCloudDiskPageQuery(redirectCtx, { query: "clouddisk.list", input: JSON.stringify({ fldid: "" }) }),
    (error) => error?.code === "authentication_required",
  );

  let downloadedName = "";
  const longRemote = `${"课".repeat(150)}/第1章.pdf`;
  const { ctx: dlCtx } = makeCtx(
    async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/token/uservalid") {
        return makeResponse({ result: true, _token: "tok_dl" });
      }
      if (parsed.pathname === "/api/getDownloadUrl") {
        return makeResponse({ result: true, url: "https://d0.ananas.chaoxing.com/download/long" });
      }
      throw new Error(`unexpected url: ${url}`);
    },
    {
      files: {
        async downloadFile(req) {
          downloadedName = req.filename;
          return { saved: true, status: 200, bytes: 12, filename: req.filename, mimeType: "application/pdf" };
        },
      },
    },
  );
  const res = await runCloudDiskPageAction(dlCtx, {
    action: "clouddisk.download",
    input: JSON.stringify({ resid: "123", name: longRemote }),
  });
  assert.equal(res.status, "succeeded");
  assert.ok(downloadedName.length <= 128);
  assert.ok(downloadedName.endsWith(".pdf"));
  assert.ok(!/[/\\]/.test(downloadedName));
});
