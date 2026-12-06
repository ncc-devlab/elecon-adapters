// DO NOT EDIT —— 由 tools/src/codegen 从 contract/schema/ 生成。
// 改动请改 schema 并重跑 `npm run codegen`（红线 #6：契约即承重墙）。

library;

class ClassroomPrefetch {
  const ClassroomPrefetch({
    required this.target,
    required this.queries,
  });

  /// 同包已有且允许缓存的只读能力，须与请求目标一致；本版本仅支持空教室。
  final String target;
  /// 至多三项可直接执行的完整查询；学校不能证明保留用户明确楼栋及其他条件时返回空数组。日期与完整参数均不得重复。
  final List<ClassroomPrefetchQueries> queries;
}

class ClassroomPrefetchQueries {
  const ClassroomPrefetchQueries({
    required this.date,
    required this.params,
  });

  /// 候选查询对应的学校当地日历日，YYYY-MM-DD；晚于种子，不超过种子加days或学校今日加三日。
  final String date;
  /// 目标能力的完整JSON参数；由学校验证并保留明确楼栋和可复用条件，宿主不合并、删除或推断字段。
  final Map<String, Object?> params;
}
