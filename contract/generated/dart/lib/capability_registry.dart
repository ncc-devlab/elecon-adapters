// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

library;

/// 所有合法 capability id —— 契约单源 contract/capability/registry.json。
/// 客户端加载器据此拒绝 catalog 引入 registry 之外的新能力（ADR-010 §3.3.2(a)，红线 #6）。
const Set<String> kCapabilityIds = {
  'account.session',
  'attendance.checkin',
  'calendar.academic',
  'card.balance',
  'card.qr',
  'card.transactions',
  'classroom.available',
  'classroom.buildings',
  'classroom.prefetch',
  'climate.command',
  'climate.devices',
  'climate.status',
  'directory.phones',
  'energy.meters',
  'energy.usage',
  'exam.list',
  'faculty.review.submit',
  'faculty.reviews',
  'faculty.search',
  'forum.session',
  'generic.section',
  'gpa.summary',
  'grades.list',
  'library.loans',
  'library.search',
  'messages.conversations',
  'messages.enrich',
  'messages.history',
  'messages.image',
  'messages.list',
  'messages.open',
  'messages.send',
  'messages.session',
  'notice.detail',
  'notice.list',
  'profile.me',
  'query.controls',
  'query.prefetch',
  'schedule.week',
  'term.list',
};
