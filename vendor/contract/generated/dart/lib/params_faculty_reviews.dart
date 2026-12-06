// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

library;

class ParamsFacultyReviews {
  const ParamsFacultyReviews({
    required this.teacherId,
    required this.teacherName,
    this.groupId,
    this.cursor,
  });

  /// 同来源教师ID。
  final String teacherId;
  /// 搜索结果教师名称，仅用于独立历史分组检索。
  final String teacherName;
  /// 用户选择的历史分组ID；缺失表示当前教师评价。
  final String? groupId;
  /// 同一查询上一页返回的游标。
  final String? cursor;
}
