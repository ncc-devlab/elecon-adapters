/*! Copyright 2026 elecon contributors. SPDX-License-Identifier: MPL-2.0 */

// Lazy per-capability module loaders so QuickJS compiles only the chunks needed
// by the invoked capability instead of parsing the entire school adapter.
const loadAcademic = () => import("./academic.js");
const loadAccountDerivation = () => import("./account_derivation.js");
const loadAccounts = () => import("./accounts.js");
const loadCampus = () => import("./campus.js");
const loadFaculty = () => import("./faculty.js");
const loadFacultyReviews = () => import("./faculty_reviews.js");
const loadLibrarySession = () => import("./library_session.js");
const loadLogin = () => import("./login.js");
const loadNotices = () => import("./notices.js");
const loadPhoneDirectory = () => import("./phone_directory.js");
const loadProfile = () => import("./profile.js");
const loadQueryControls = () => import("./query_controls.js");
const loadQueryPrefetch = () => import("./query_prefetch.js");
const loadRuisi = () => import("./ruisi.js");

const lazy =
  (loader, pick) =>
  async (ctx, params = {}) =>
    (await loader())[pick](ctx, params);

const lazyRole =
  (loader, factory, role) =>
  async (ctx, params = {}) =>
    (await loader())[factory](role)(ctx, params);

// ADR-034 §3 / ADR-035 §2: the installed school owns the academic route.
// A saved role or invocation parameter must never switch school identities.
function authenticated(loader, pick, role) {
  return async (ctx, params = {}) => {
    if (params.role != null && params.role !== role) throw new Error("xidian_school_role_mismatch");
    const handler = (await loader())[pick];
    const loggedIn = new Set();
    for (;;) {
      try {
        return await handler(ctx, { ...params, role });
      } catch (error) {
        const system = /^xidian_login_required_(ehall|yjspt|card|library)$/.exec(error?.message ?? "")?.[1];
        // Retry read-only business work once per required system. Cancellation,
        // invalid inputs and unexpected school responses must remain failures.
        if (!system || loggedIn.has(system)) throw error;
        loggedIn.add(system);
        const login = await loadLogin();
        if (["ehall", "yjspt"].includes(system)) await login.recoverAcademicSession(ctx, role, system);
        else await login.createLogin(role)(ctx, { ...params, system });
      }
    }
  };
}

// SDK19: only a storage key and an exported handler name survive this call.
// The role argument is reconstructed from the approved entry module each run.
async function scheduledCardQr(ctx, params, role) {
  const execution = ctx.execution;
  if (execution?.stateKey != null) {
    const state = await execution.state.get(execution.stateKey);
    if (!state || state.role !== role) throw new Error("xidian_school_role_mismatch");
    params = {};
  }
  const data = await authenticated(loadCampus, "cardQr", role)(ctx, params);
  if (execution) {
    if (execution.stateKey == null) {
      await execution.state.set("cardQr", { role });
      await execution.register({ id: "cardQr", handler: "renewCardQr", stateKey: "cardQr" });
    }
    const now = ctx.now();
    const remaining = Math.min(Date.parse(data.expiresAt) - now, 60000);
    if (remaining > 2000) await execution.schedule("cardQr", now + Math.floor(remaining * 0.8));
  }
  return data;
}

export function createHandlers(role) {
  return {
    verifyIds: async (ctx) => (await loadAccountDerivation()).createAccountDerivationHandlers(role).verifyIds(ctx),
    acquireIds: async (ctx) => (await loadAccountDerivation()).createAccountDerivationHandlers(role).acquireIds(ctx),
    acquireHermes: async (ctx) => (await loadAccounts()).acquireHermes(ctx),
    exchangeLibrary: async (ctx) => (await loadLibrarySession()).exchangeLibrary(ctx),
    verifyLibrary: async (ctx) => (await loadLibrarySession()).verifyLibrary(ctx),
    verifyHermes: async (ctx) => (await loadAccounts()).verifyHermes(ctx),
    renewCardQr: async (ctx) => scheduledCardQr(ctx, {}, role),
  };
}

export function createCapabilities(role) {
  if (role !== "undergraduate" && role !== "postgraduate") throw new Error("academic_role_invalid");
  return {
    "account.session": lazyRole(loadAccounts, "createAccountSession", role),
    "profile.me": lazyRole(loadProfile, "createProfile", role),
    "library.search": lazy(loadCampus, "librarySearch"),
    "query.controls": lazyRole(loadQueryControls, "createQueryControls", role),
    "classroom.prefetch": lazy(loadQueryPrefetch, "queryPrefetch"),
    "forum.session": lazy(loadRuisi, "forumSession"),
    "faculty.search": lazy(loadFaculty, "facultySearch"),
    "faculty.reviews": lazy(loadFacultyReviews, "facultyReviews"),
    "faculty.review.submit": lazy(loadFacultyReviews, "facultyReviewSubmit"),
    "directory.phones": lazy(loadPhoneDirectory, "phoneDirectory"),
    "notice.list": lazy(loadNotices, "noticeList"),
    "notice.detail": lazy(loadNotices, "noticeDetail"),
    "generic.section": lazyRole(loadLogin, "createLogin", role),
    "schedule.week": authenticated(loadAcademic, "scheduleWeek", role),
    "grades.list": authenticated(loadAcademic, "gradesList", role),
    "exam.list": authenticated(loadAcademic, "examList", role),
    "classroom.buildings": authenticated(loadAcademic, "classroomBuildings", role),
    "classroom.available": authenticated(loadAcademic, "classroomAvailable", role),
    "card.qr": (ctx, params = {}) => scheduledCardQr(ctx, params, role),
    "card.balance": authenticated(loadCampus, "cardBalance", role),
    "card.transactions": authenticated(loadCampus, "cardTransactions", role),
    "library.loans": lazy(loadCampus, "libraryLoans"),
    "term.list": authenticated(loadAcademic, "termList", role),
    "calendar.academic": authenticated(loadAcademic, "calendarAcademic", role),
  };
}

export const capabilities = createCapabilities("undergraduate");
